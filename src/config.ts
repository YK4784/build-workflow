import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { readFileSync } from "node:fs";

export const REPO_ROOT = resolve(import.meta.dir, "..");
export const AGENT_HOME = process.env.AGENT_HOME ?? join(homedir(), ".agent-workflow");

export const PATHS = {
  jobs: join(AGENT_HOME, "jobs"),
  repos: join(AGENT_HOME, "repos"),
  worktrees: join(AGENT_HOME, "worktrees"),
  logs: join(AGENT_HOME, "logs"),
  secrets: join(AGENT_HOME, "secrets"),
  state: join(AGENT_HOME, "state.json"),
  status: join(AGENT_HOME, "status.json"),
  paused: join(AGENT_HOME, "PAUSED"),
  kick: join(AGENT_HOME, "KICK"),
  tickLock: join(AGENT_HOME, "tick.lock"),
  heavyLock: join(AGENT_HOME, "heavy.lock"),
  webhook: join(AGENT_HOME, "secrets", "webhook-url"),
  playbooks: join(REPO_ROOT, "playbooks"),
};

export type Config = {
  grindDir: string;
  owners: string[];
  exclude: string[];
  maxWorkers: number;
  maxConcurrentPlans: number;
  maxPlansPerDay: number;
  minFreeMemMb: number;
  /** Rough RAM a newly launched worker takes; limits how many one tick starts at once. */
  memPerWorkerMb?: number;
  staleMinutes: number;
  launchTimeoutMinutes: number;
  maxAttempts: number;
  maxStackedPerRepo: number;
  planCooldownHours: number;
  stackBranch: string;
  quota: {
    url: string;
    reservePct: number;
    fiveHourStopPct: number;
    fiveHourTightPct: number;
    maxStaleMinutes: number;
    projectionWindowHours: number;
  };
  review: { codexModel: string; codexEffort: string; timeoutMinutes: number };
  heavyTimeoutMinutes: number;
  prWait: { timeoutMinutes: number; minWaitMinutes: number; settleMinutes: number; maxRounds: number };
};

const expandHome = (p: string) => (p.startsWith("~/") ? join(homedir(), p.slice(2)) : p);

export function loadConfig(path = join(REPO_ROOT, "config.json")): Config {
  const cfg = JSON.parse(readFileSync(path, "utf8")) as Config;
  cfg.grindDir = expandHome(cfg.grindDir);
  return cfg;
}
