import type { Config } from "./config";

export type QuotaState = "ample" | "normal" | "tight" | "exhausted" | "unknown";

export type QuotaView = {
  state: QuotaState;
  maxWorkers: number; // cap from quota alone; the pump also applies config.maxWorkers
  teamAllowed: boolean;
  codexReview: boolean;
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

type Window = { id: string; usedPct: number; resetsAt: number; windowSec: number };
type Account = { provider: string; windows: Window[]; limitReached?: boolean; fetchedAt?: number };

const HOUR = 3_600_000;

/**
 * Turn the ai-quota-dashboard reading into a pacing decision.
 * Claude does the building, so its 5-hour and weekly windows drive the state.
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

  const unknown = (why: string): QuotaView => ({ state: "unknown", maxWorkers: 1, teamAllowed: false, codexReview, detail: why });
  if (!claude) return unknown("no Claude account in quota data");
  if (claude.fetchedAt && nowMs - claude.fetchedAt > q.maxStaleMinutes * 60_000) return unknown("Claude quota reading is stale");

  const five = claude.windows.find((w) => w.id === "five_hour");
  const week = claude.windows.find((w) => w.id === "seven_day");
  if (!five || !week) return unknown("Claude quota windows missing");

  const budget = 100 - q.reservePct;
  const weekLeftMs = Math.max(0, week.resetsAt - nowMs);
  const elapsed = Math.min(1, Math.max(0, 1 - weekLeftMs / (week.windowSec * 1000)));
  const pace = budget * elapsed;
  const codexText = codex
    ? `Codex 5h ${codex.windows.find((w) => w.id === "primary")?.usedPct ?? "?"}% · week ${codex.windows.find((w) => w.id === "secondary")?.usedPct ?? "?"}%`
    : "Codex n/a";
  const detail = `Claude 5h ${five.usedPct}% · week ${week.usedPct}% (pace ${pace.toFixed(0)}%, budget ${budget}%, resets in ${(weekLeftMs / HOUR).toFixed(0)}h) · ${codexText}`;
  const base = { codexReview, detail, week: { used: week.usedPct, resetsAt: week.resetsAt, windowSec: week.windowSec, budget } };

  if (claude.limitReached || five.usedPct >= q.fiveHourStopPct || week.usedPct >= budget)
    return { ...base, state: "exhausted", maxWorkers: 0, teamAllowed: false };
  if (five.usedPct >= q.fiveHourTightPct || week.usedPct > pace + 10)
    return { ...base, state: "tight", maxWorkers: 1, teamAllowed: false };
  if (week.usedPct < pace - 15 || (weekLeftMs < 24 * HOUR && week.usedPct < budget - 15))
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
    return { state: "unknown", maxWorkers: 1, teamAllowed: false, codexReview: true, detail: `quota dashboard unreachable (${(e as Error).message})` };
  }
}
