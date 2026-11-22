import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";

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
  settings: join(AGENT_HOME, "settings.json"),
  tickLock: join(AGENT_HOME, "tick.lock"),
  heavyLock: join(AGENT_HOME, "heavy.lock"),
  /** pr-wait's record of GitHub Actions refusing jobs, per repo (src/prwait.ts). */
  ciBlocked: join(AGENT_HOME, "ci-blocked.json"),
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
  };
  review: { codexModel: string; codexEffort: string; timeoutMinutes: number };
  heavyTimeoutMinutes: number;
  prWait: { timeoutMinutes: number; minWaitMinutes: number; settleMinutes: number; maxRounds: number };
};

const expandHome = (p: string) => (p.startsWith("~/") ? join(homedir(), p.slice(2)) : p);

/** Loads config.json, then applies the owner's settings file (changed with `agentctl set`, e.g. from the quota dashboard). */
export function loadConfig(path = join(REPO_ROOT, "config.json"), settingsPath: string | null = PATHS.settings): Config {
  const cfg = JSON.parse(readFileSync(path, "utf8")) as Config;
  cfg.grindDir = expandHome(cfg.grindDir);
  if (settingsPath) for (const [name, value] of Object.entries(readOwnerSettings(settingsPath))) setConfigValue(cfg, name as OwnerSettingName, value);
  return cfg;
}

// ---------- owner settings ----------
// A few config.json values the owner can change at runtime without editing the repo. They're stored in
// AGENT_HOME/settings.json and take precedence over config.json; `agentctl set` validates and writes them.

export const OWNER_SETTINGS = {
  maxPlansPerDay: { min: 0, max: 100, describe: "plan launches per UTC day (0 = no new plans)" },
  // config.json keeps this one under "quota"; the settings file names it flat.
  reservePct: { min: 0, max: 100, describe: "% of the weekly Claude limit kept for the owner (the pump stops at 100 minus this)" },
} as const;
export type OwnerSettingName = keyof typeof OWNER_SETTINGS;
export type OwnerSettings = Partial<Record<OwnerSettingName, number>>;

/** Where each owner setting lives in Config. */
export function configValue(cfg: Config, name: OwnerSettingName): number {
  return name === "reservePct" ? cfg.quota.reservePct : cfg[name];
}
function setConfigValue(cfg: Config, name: OwnerSettingName, value: number) {
  if (name === "reservePct") cfg.quota = { ...cfg.quota, reservePct: value };
  else cfg[name] = value;
}

export const isOwnerSetting = (name: string): name is OwnerSettingName => Object.hasOwn(OWNER_SETTINGS, name);

/** Parses a value for `name`; returns an error message instead when it's out of range or not a whole number. */
export function parseOwnerSetting(name: OwnerSettingName, raw: unknown): number | string {
  const { min, max } = OWNER_SETTINGS[name];
  const n = typeof raw === "number" ? raw : typeof raw === "string" && /^\s*-?\d+\s*$/.test(raw) ? Number(raw) : NaN;
  return Number.isInteger(n) && n >= min && n <= max ? n : `${name} must be a whole number from ${min} to ${max}`;
}

/** The valid entries of the settings file. A missing, unreadable or invalid file or entry is ignored, so config.json applies. */
export function readOwnerSettings(path = PATHS.settings): OwnerSettings {
  if (!existsSync(path)) return {};
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return {};
  }
  const out: OwnerSettings = {};
  if (raw && typeof raw === "object") {
    for (const [name, value] of Object.entries(raw)) {
      if (!isOwnerSetting(name)) continue;
      const v = parseOwnerSetting(name, value);
      if (typeof v === "number") out[name] = v;
    }
  }
  return out;
}

export function writeOwnerSetting(name: OwnerSettingName, value: number, path = PATHS.settings): OwnerSettings {
  const next = { ...readOwnerSettings(path), [name]: value };
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(next, null, 2) + "\n");
  renameSync(tmp, path);
  return next;
}
