import { holdLine, localHolds, type Attention } from "./attention";
import { faultLine, faultsFrom, type PipelineFault } from "./faults";
import { recentCiBlocked, type CiBlocked } from "./prwait";
import type { Job, State } from "./store";

/**
 * The signals `agentctl doctor` and `agentctl status` show from local files only (no network, no git): the
 * pipeline's faults and the repos on hold. Same definitions as the digest and `overview --json`
 * (faultsFrom, ownerAttention via localHolds), so the surfaces can't drift.
 */
export type LocalInputs = {
  /** status.json, as read. */
  status: Record<string, any>;
  state: Pick<State, "quotaUnknownSince" | "stuckWorktrees" | "selfUpdate"> & { repos?: State["repos"] };
  jobs: Job[];
  /** ci-blocked.json, as read: recentCiBlocked picks what still counts. */
  ciBlocked: CiBlocked;
  now: number;
  /** Repos out of scope (config `exclude`). */
  excluded?: (repo: string) => boolean;
};

/**
 * Faults and holds, in the digest's order. The `self-update` fault is left out: both commands already show the
 * self-update on a line of their own.
 */
export function localSignals(inp: LocalInputs): { faults: PipelineFault[]; holds: Attention[] } {
  return {
    faults: faultsFrom(inp.status, inp.state, inp.jobs, inp.now).filter((f) => f.kind !== "self-update"),
    holds: localHolds(inp.state.repos ?? {}, recentCiBlocked(inp.ciBlocked, inp.now), inp.excluded),
  };
}

/** `agentctl status`'s `last tick` line, marked stale while the pump-not-ticking fault is raised. */
export function tickLine(status: Record<string, any>, faults: PipelineFault[]): string {
  const stale = typeof status.at === "string" && faults.some((f) => f.kind === "pump-not-ticking");
  return `last tick ${status.at ?? "never"}${stale ? " (STALE: the pump isn't ticking)" : ""}: ${status.decision ?? "-"}`;
}

/** `agentctl status`'s `faults:` and `on hold:` sections; nothing when there are none. */
export function signalLines(faults: PipelineFault[], holds: Attention[]): string[] {
  return [
    ...(faults.length ? ["faults:", ...faults.map((f) => `  ${faultLine(f)}`)] : []),
    ...(holds.length ? ["on hold:", ...holds.map((a) => `  ${holdLine(a)}`)] : []),
  ];
}
