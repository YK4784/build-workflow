import type { Config } from "./config";

export type QuotaState = "ample" | "normal" | "tight" | "exhausted" | "unknown";

export type QuotaView = {
  state: QuotaState;
  maxWorkers: number; // cap from quota alone; the pump also applies config.maxWorkers
  teamAllowed: boolean;
  codexReview: boolean;
  /** Why the council's Gemini member should be left out, or undefined when it may run. */
  geminiSkip?: string;
  detail: string;
  week?: { used: number; resetsAt: number; windowSec: number; budget: number };
};

export type Projection = {
  projectedPct: number; // Claude weekly usage expected at the reset at the current burn rate
  ratePerHour: number;
  basis: string;
  planAllowed: boolean; // false when the week is on track to run out early: no new improvement ideas
};

export type QuotaSamples = { resetsAt: number; samples: { t: number; used: number }[] };

type Window = { id: string; usedPct: number | null; resetsAt: number; windowSec: number | null };
type Account = { provider: string; windows: Window[]; limitReached?: boolean; fetchedAt?: number };

const HOUR = 3_600_000;

/**
 * Whether the council's Gemini member (Antigravity in T3 Code) has quota left. Antigravity gives no clean
 * error when its Gemini quota is used up: it claims to be signed out and waits on a browser sign-in until T3
 * times it out after 5 minutes and tries again, so the member never answers. Leave it out instead when
 * there is no reading or any Gemini window is nearly full, with the same lines as the Codex check.
 * Gemini 4 Argon has a bucket of its own (gemini-argon-*); the member runs Gemini 4 Neon, which draws on
 * the plain Gemini buckets.
 */
export function geminiSkipReason(accounts: Account[]): string | undefined {
  const ag = accounts.find((a) => a.provider === "antigravity");
  const windows = (Array.isArray(ag?.windows) ? ag.windows : []).filter(
    (w) => typeof w?.id === "string" && w.id.startsWith("gemini-") && !w.id.startsWith("gemini-argon-") && typeof w.usedPct === "number",
  );
  if (!windows.length) return "no Gemini quota reading";
  const full = windows.find((w) => (w.usedPct as number) >= (w.windowSec === 604800 ? 90 : 85));
  if (!full) return undefined;
  const span = full.windowSec === 604800 ? "weekly" : full.windowSec === 18000 ? "5h" : "quota";
  return `Gemini ${span} ${Math.round(full.usedPct as number)}% used`;
}

/**
 * Turn the ai-quota-dashboard reading into a pacing decision.
 * Claude does the building, so its weekly window, and its 5-hour session window when the account has one,
 * drive the state. Anthropic stopped reporting a 5-hour window for some plans (five_hour: null), so a missing
 * one means "no 5-hour cap", not "no reading". If one comes back, as five_hour or as a model-scoped 5-hour
 * limit, the tightest one counts again.
 * reservePct of the weekly limit is never planned for: it's left for the owner's own work.
 * The pace line is how much of the remaining budget the elapsed share of the week "allows".
 */
export function assessQuota(data: any, nowMs: number, cfg: Config): QuotaView {
  const q = cfg.quota;
  const accounts: Account[] = Array.isArray(data?.accounts) ? data.accounts : [];
  const claude = accounts.find((a) => a.provider === "claude");
  const codex = accounts.find((a) => a.provider === "openai");

  const codexReview = (() => {
    if (!codex || codex.limitReached) return false;
    const c5 = codex.windows.find((w) => w.id === "primary");
    const cw = codex.windows.find((w) => w.id === "secondary");
    return (c5?.usedPct ?? 0) < 85 && (cw?.usedPct ?? 0) < 90;
  })();
  const geminiSkip = geminiSkipReason(accounts);

  const unknown = (why: string): QuotaView => ({ state: "unknown", maxWorkers: 1, teamAllowed: false, codexReview, geminiSkip, detail: why });
  if (!claude) return unknown("no Claude account in quota data");
  if (claude.fetchedAt && nowMs - claude.fetchedAt > q.maxStaleMinutes * 60_000) return unknown("Claude quota reading is stale");

  const windows = Array.isArray(claude.windows) ? claude.windows : [];
  const week = windows.find((w) => w.id === "seven_day");
  if (!week || typeof week.usedPct !== "number" || !week.resetsAt || !week.windowSec)
    return unknown("Claude weekly quota window missing");
  // Any 5-hour window with a reading: the plan-wide five_hour, or a model-scoped one such as session_fable.
  const fiveUsed = windows
    .filter((w) => (w.id === "five_hour" || w.windowSec === 5 * 3600) && typeof w.usedPct === "number")
    .reduce<number | null>((max, w) => Math.max(max ?? 0, w.usedPct as number), null);
  const fiveText = fiveUsed === null ? "no 5h limit" : `5h ${fiveUsed}%`;
  const weekUsed = week.usedPct;

  const budget = 100 - q.reservePct;
  const weekLeftMs = Math.max(0, week.resetsAt - nowMs);
  const elapsed = Math.min(1, Math.max(0, 1 - weekLeftMs / (week.windowSec * 1000)));
  const pace = budget * elapsed;
  const codexText = codex
    ? `Codex 5h ${codex.windows.find((w) => w.id === "primary")?.usedPct ?? "?"}% · week ${codex.windows.find((w) => w.id === "secondary")?.usedPct ?? "?"}%`
    : "Codex n/a";
  const detail = `Claude ${fiveText} · week ${weekUsed}% (pace ${pace.toFixed(0)}%, budget ${budget}%, resets in ${(weekLeftMs / HOUR).toFixed(0)}h) · ${codexText}`;
  const base = { codexReview, geminiSkip, detail, week: { used: weekUsed, resetsAt: week.resetsAt, windowSec: week.windowSec, budget } };

  const five = fiveUsed ?? 0;
  if (claude.limitReached || five >= q.fiveHourStopPct || weekUsed >= budget)
    return { ...base, state: "exhausted", maxWorkers: 0, teamAllowed: false };
  if (five >= q.fiveHourTightPct || weekUsed > pace + 10)
    return { ...base, state: "tight", maxWorkers: 1, teamAllowed: false };
  if (weekUsed < pace - 15 || (weekLeftMs < 24 * HOUR && weekUsed < budget - 15))
    return { ...base, state: "ample", maxWorkers: cfg.maxWorkers, teamAllowed: true };
  return { ...base, state: "normal", maxWorkers: cfg.maxWorkers, teamAllowed: false };
}

/** Keep a rolling history of weekly usage readings so the burn rate reflects recent activity. */
export function recordSample(prev: QuotaSamples | undefined, view: QuotaView, nowMs: number): QuotaSamples | undefined {
  if (!view.week) return prev;
  // A different reset time means a new week (or a reset): start the history over.
  const same = prev && Math.abs(prev.resetsAt - view.week.resetsAt) < 10 * 60_000;
  const samples = same ? [...prev!.samples] : [];
  const last = samples[samples.length - 1];
  if (!last || nowMs - last.t >= 5 * 60_000) samples.push({ t: nowMs, used: view.week.used });
  return { resetsAt: view.week.resetsAt, samples: samples.filter((s) => nowMs - s.t <= 48 * HOUR) };
}

/**
 * Project Claude weekly usage at the reset. The burn rate is the higher of the average since the week
 * started (what ai-quota-dashboard's "at this pace" line uses) and the slope over the last
 * projectionWindowHours (when there is at least 2h of history). Usage is bursty: a quiet night must not
 * hide a heavy week, and a heavy last few hours must not hide behind a quiet week. If the projection
 * reaches the budget, the week is "set to run out early" and no new improvement ideas are planned;
 * already-filed issues keep being implemented (the hard stops in assessQuota still apply).
 */
export function projectWeek(view: QuotaView, hist: QuotaSamples | undefined, nowMs: number, cfg: Config): Projection {
  // No fresh reading (dashboard down, unreachable, or stale): we can't tell whether the week runs out early,
  // so be conservative. No new improvement ideas; filed issues still run, capped at 1 worker by assessQuota.
  if (!view.week) return { projectedPct: NaN, ratePerHour: NaN, basis: `no fresh quota reading (${view.detail})`, planAllowed: false };
  const { used, resetsAt, windowSec, budget } = view.week;
  const hoursLeft = Math.max(0, (resetsAt - nowMs) / HOUR);
  const window = (hist?.samples ?? []).filter((s) => nowMs - s.t <= cfg.quota.projectionWindowHours * HOUR);
  let rate = used / Math.max(1, windowSec / 3600 - hoursLeft);
  let basis = "week average";
  if (window.length >= 2 && window[window.length - 1].t - window[0].t >= 2 * HOUR) {
    const a = window[0];
    const b = window[window.length - 1];
    const spanH = (b.t - a.t) / HOUR;
    const recent = Math.max(0, (b.used - a.used) / spanH);
    if (recent > rate) {
      rate = recent;
      basis = `last ${spanH.toFixed(1)}h, above the week average`;
    } else basis = `week average; last ${spanH.toFixed(1)}h was ${recent.toFixed(2)}%/h`;
  }
  const projectedPct = used + rate * hoursLeft;
  return { projectedPct, ratePerHour: rate, basis, planAllowed: view.state !== "exhausted" && projectedPct < budget };
}

export function describeProjection(p: Projection, budget?: number): string {
  if (Number.isNaN(p.projectedPct)) return `${p.basis} → no new improvement ideas; filed issues continue`;
  return `on pace for ${p.projectedPct.toFixed(0)}% at reset (${p.ratePerHour.toFixed(2)}%/h, ${p.basis}; budget ${budget ?? "?"}%) → ${p.planAllowed ? "new improvement ideas allowed" : "no new improvement ideas; filed issues continue"}`;
}

export async function fetchQuota(cfg: Config, nowMs = Date.now()): Promise<QuotaView> {
  try {
    const res = await fetch(cfg.quota.url, { headers: { Host: "localhost" }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return assessQuota(await res.json(), nowMs, cfg);
  } catch (e) {
    return { state: "unknown", maxWorkers: 1, teamAllowed: false, codexReview: true, geminiSkip: "no Gemini quota reading", detail: `quota dashboard unreachable (${(e as Error).message})` };
  }
}
