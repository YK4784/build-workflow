// `agentctl doctor`: checks the setup. The checks only read; everything they touch comes in through DoctorIO so
// tests can run them without a network, systemctl or a real ~/.agent-workflow.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { holdLine } from "./attention";
import { proxyUrlProblem, readProxyKey } from "./cliproxy";
import { loadConfig, PATHS, type Config } from "./config";
import { isExcluded } from "./decisions";
import { faultLine } from "./faults";
import type { CiBlocked } from "./prwait";
import { readWebhook } from "./pump";
import { fetchQuota, type QuotaView } from "./quota";
import { describeSelfUpdate } from "./selfupdate";
import { run } from "./sh";
import { localSignals } from "./status";
import { activeWebhookError, describeWebhookError, listJobs, loadState, readJson, type Job, type State } from "./store";
import { describeT3Worktrees, DOCTOR_GIT_TIMEOUT_MS, DOCTOR_SCAN_BUDGET_MS, inventoryT3Worktrees, realT3WorktreeIO, type T3Inventory } from "./t3worktrees";

/** fail: jobs can't launch or run. warn: degraded but working. */
export type CheckStatus = "ok" | "warn" | "fail";
export type Check = { status: CheckStatus; label: string; detail?: string };

export type DoctorIO = {
  which(bin: string): boolean;
  ghAuthed(): boolean;
  loadConfig(): Config;
  exists(path: string): boolean;
  readWebhook(): string | null;
  loadState(): Pick<State, "webhookError" | "selfUpdate" | "repoCache" | "quotaUnknownSince" | "stuckWorktrees"> & { repos?: State["repos"] };
  readProxyKey(): string | null;
  fetch(url: string, init: { headers: Record<string, string>; signal: AbortSignal }): Promise<{ ok: boolean; status: number }>;
  fetchQuota(cfg: Config): Promise<Pick<QuotaView, "state" | "detail">>;
  timerActive(): boolean;
  paused(): boolean;
  /** Read-only inventory of T3's worktrees, over the repos the pump last discovered (no network). */
  t3Worktrees(cfg: Config, state: Pick<State, "repoCache">): T3Inventory;
  /** status.json, as the pump last wrote it. */
  readStatus(): Record<string, any>;
  listJobs(): Job[];
  /** ci-blocked.json, as pr-wait last wrote it: {} when there is none; throws when it can't be read. */
  readCiBlocked(): CiBlocked;
  now(): number;
};

export const realDoctorIO: DoctorIO = {
  which: (bin) => run(["which", bin]).code === 0,
  ghAuthed: () => run(["gh", "auth", "status"]).code === 0,
  loadConfig: () => loadConfig(),
  exists: existsSync,
  readWebhook,
  loadState,
  readProxyKey: () => readProxyKey(),
  fetch: (url, init) => fetch(url, init),
  fetchQuota: (cfg) => fetchQuota(cfg),
  timerActive: () => run(["systemctl", "--user", "is-active", "agent-pump.timer"]).stdout.trim() === "active",
  paused: () => existsSync(PATHS.paused),
  t3Worktrees: (cfg, state) => inventoryT3Worktrees(realT3WorktreeIO(cfg, state.repoCache?.repos ?? [], DOCTOR_GIT_TIMEOUT_MS), { budgetMs: DOCTOR_SCAN_BUDGET_MS }),
  readStatus: () => readJson<Record<string, any>>(PATHS.status, {}),
  listJobs,
  readCiBlocked: () => readCiBlockedStrict(),
  now: Date.now,
};

/**
 * ci-blocked.json for doctor. Unlike readCiBlocked (which the digest, overview and pr-wait keep using), only a
 * missing file reads as {}: a corrupt one throws, so doctor warns instead of showing "no repos on hold".
 */
export function readCiBlockedStrict(path = PATHS.ciBlocked): CiBlocked {
  if (!existsSync(path)) return {};
  const v = JSON.parse(readFileSync(path, "utf8"));
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("not a JSON object");
  return v as CiBlocked;
}

/** Binaries jobs can't run without. codex is optional: without it the review falls back to a reviewer subagent. */
const REQUIRED_BINS = new Set(["gh", "git", "claude", "flock", "timeout", "systemctl"]);

export async function runDoctor(io: DoctorIO): Promise<Check[]> {
  const checks: Check[] = [];
  const add = (good: boolean, bad: CheckStatus, label: string, detail = "") =>
    checks.push({ status: good ? "ok" : bad, label, ...(detail ? { detail } : {}) });

  for (const bin of ["gh", "git", "claude", "codex", "flock", "timeout", "systemctl"]) {
    const found = io.which(bin);
    add(found, REQUIRED_BINS.has(bin) ? "fail" : "warn", `${bin} on PATH`, bin === "codex" && !found ? "the review falls back to a reviewer subagent" : "");
  }
  add(io.ghAuthed(), "fail", "gh is authenticated");
  let cfg: Config | undefined;
  try {
    cfg = io.loadConfig();
    add(true, "fail", "this machine's config", `owner @${cfg.owners[0]}${cfg.owners.length > 1 ? ` (+ ${cfg.owners.slice(1).join(", ")})` : ""}, ${PATHS.machineConfig}`);
    add(io.exists(cfg.grindDir), "fail", "repos folder exists", cfg.grindDir);
  } catch (e) {
    add(false, "fail", "this machine's config", (e as Error).message);
  }
  add(io.exists(join(homedir(), ".claude", "skills", "council", "SKILL.md")), "warn", "council skill installed", "plan jobs make product decisions with it");
  const hook = io.readWebhook();
  add(!!hook, "fail", "webhook URL configured", PATHS.webhook);
  // From the pump's record of failed launches only: a test POST would open a real T3 thread.
  const state = io.loadState();
  const hookErr = activeWebhookError(state, hook);
  add(!hookErr, "fail", "webhook accepting launches", hookErr ? `${describeWebhookError(hookErr)}; recreate the Agent job webhook (t3/recreate-agent-job.md)` : "no refused launch recorded for this URL");
  if (cfg) {
    // Every CLIProxyAPI problem is a warning: like proxyRoute(), the review then uses the Codex CLI's own login,
    // and if the proxy is down the worker falls back to a reviewer subagent.
    const proxyUrl = cfg.review.proxyUrl?.trim();
    if (proxyUrl) {
      const problem = proxyUrlProblem(proxyUrl);
      add(!problem, "warn", "CLIProxyAPI URL safe for its key", problem ? `${problem}; the Codex review uses the Codex CLI's own login` : proxyUrl);
      const key = io.readProxyKey();
      add(!!key, "warn", "CLIProxyAPI key for the Codex review", key ? PATHS.cliproxyKey : `none at ${PATHS.cliproxyKey}; the Codex review uses the Codex CLI's own login`);
      if (key && !problem) {
        const res = await io.fetch(`${proxyUrl.replace(/\/+$/, "")}/models`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(5000) }).catch(() => null);
        add(!!res?.ok, "warn", "CLIProxyAPI answering", res ? `HTTP ${res.status} from ${proxyUrl}` : `no answer from ${proxyUrl}`);
      }
    }
    const q = await io.fetchQuota(cfg);
    add(q.state !== "unknown", "fail", "quota dashboard reachable", `${q.state}: ${q.detail}`);
  }
  add(io.timerActive(), "fail", "agent-pump.timer active");
  add(io.which("agentctl"), "warn", "agentctl wrapper on PATH");
  const paused = io.paused();
  add(!paused, "warn", "not paused", paused ? "no new jobs launch; `agentctl resume` to restart" : "");
  if (cfg) {
    // From the pump's record only: doctor runs as one of the update's own checks, so it must not start one.
    const su = describeSelfUpdate(cfg, state.selfUpdate);
    checks.push({ status: su.status, label: "live checkout self-update", detail: su.detail });
    // Housekeeping: at most a warning, so it never fails doctor (and with it the self-update).
    let t3: { status: CheckStatus; detail: string };
    try {
      t3 = describeT3Worktrees(io.t3Worktrees(cfg, state));
    } catch (e) {
      t3 = { status: "warn", detail: `inventory failed (${(e as Error).message}): cleanup disabled` };
    }
    checks.push({ status: t3.status, label: "T3 worktrees", detail: t3.detail });
  }
  // The digest's faults and local holds, from local files only. At most a warning: doctor verifies a self-update,
  // and a fault the update didn't cause must not roll it back. The self-update fault has its own line above.
  let signals: ReturnType<typeof localSignals> | undefined;
  let readError = "";
  // Read on its own, so a bad ci-blocked.json warns on the holds line only and the other holds still show.
  let ciBlocked: CiBlocked = {};
  let ciError = "";
  try {
    ciBlocked = io.readCiBlocked();
  } catch (e) {
    ciError = `couldn't read ci-blocked.json (${(e as Error).message})`;
  }
  try {
    signals = localSignals({
      status: io.readStatus(), state, jobs: io.listJobs(), ciBlocked, now: io.now(),
      ...(cfg ? { excluded: (repo: string) => isExcluded(cfg!, repo) } : {}),
    });
  } catch (e) {
    readError = `couldn't read the pipeline's state (${(e as Error).message})`;
  }
  const listed = (lines: string[]) => (lines.length ? lines.join("; ") : "none");
  checks.push(signals
    ? { status: signals.faults.length ? "warn" : "ok", label: "pipeline faults", detail: listed(signals.faults.map(faultLine)) }
    : { status: "warn", label: "pipeline faults", detail: readError });
  // Holds name repos, so they need the config's exclude list.
  if (cfg) {
    const holds = signals ? [...(ciError ? [ciError] : []), ...signals.holds.map(holdLine)] : [];
    checks.push(signals
      ? { status: holds.length ? "warn" : "ok", label: "repos on hold", detail: listed(holds) }
      : { status: "warn", label: "repos on hold", detail: readError });
  }
  return checks;
}

const GLYPH: Record<CheckStatus, string> = { ok: "✓", warn: "⚠", fail: "✗" };

/** One line per check: `<glyph> <label> — <detail>`. */
export function renderChecks(checks: Check[]): string {
  return checks.map((c) => `${GLYPH[c.status]} ${c.label}${c.detail ? ` — ${c.detail}` : ""}`).join("\n");
}

/** 1 when any check failed; warnings alone don't fail. */
export function doctorExitCode(checks: Check[]): 0 | 1 {
  return checks.some((c) => c.status === "fail") ? 1 : 0;
}
