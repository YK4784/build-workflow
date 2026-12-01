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
  /** CLIProxyAPI's client API key, for the Codex review (review.proxyUrl). */
  cliproxyKey: join(AGENT_HOME, "secrets", "cliproxyapi-key"),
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
    /** Points ahead of the weekly pace at which quota counts as tight. */
    aheadOfPacePct: number;
    maxStaleMinutes: number;
  };
  review: {
    codexModel: string;
    codexEffort: string;
    timeoutMinutes: number;
    /**
     * CLIProxyAPI's OpenAI-compatible base URL. When set, and its key is in secrets/cliproxyapi-key, the Codex
     * review sends its model calls there, so it can use every ChatGPT account signed in to the proxy.
     * Unset, or with no key, the review uses the Codex CLI's own login.
     */
    proxyUrl?: string;
  };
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

// `quota: true` marks the ones config.json keeps under "quota"; the settings file names every setting flat.
export const OWNER_SETTINGS = {
  maxPlansPerDay: { min: 0, max: 100, describe: "plan launches per UTC day (0 = no new plans)" },
  reservePct: { min: 0, max: 100, quota: true, describe: "% of the weekly Claude limit kept for the owner (the pump stops at 100 minus this)" },
  maxWorkers: { min: 0, max: 10, describe: "agents running at once when quota is normal (0 = launch nothing)" },
  maxConcurrentPlans: { min: 0, max: 10, describe: "planners running at once, within maxWorkers (0 = no planning at all, including turns that act on answered decisions)" },
  fiveHourTightPct: { min: 0, max: 100, quota: true, describe: "Claude 5-hour use at which only 1 agent runs (0 = always, while there is a 5-hour window)" },
  aheadOfPacePct: { min: 0, max: 100, quota: true, describe: "points ahead of the weekly pace at which only 1 agent runs" },
  fiveHourStopPct: { min: 0, max: 100, quota: true, describe: "Claude 5-hour use at which nothing launches (0 = never launch, while there is a 5-hour window)" },
  maxStaleMinutes: { min: 10, max: 1440, quota: true, describe: "minutes before a quota reading counts as missing (then only 1 agent runs)" },
  minFreeMemMb: { min: 0, max: 8000, describe: "MB of free RAM below which no agent or heavy command starts" },
  memPerWorkerMb: { min: 100, max: 4000, describe: "MB each new agent is expected to take; limits how many one pump run starts" },
} as const;
export type OwnerSettingName = keyof typeof OWNER_SETTINGS;
export type OwnerSettings = Partial<Record<OwnerSettingName, number>>;

const inQuota = (name: OwnerSettingName) => "quota" in OWNER_SETTINGS[name];
/** Where each owner setting lives in Config. */
export function configValue(cfg: Config, name: OwnerSettingName): number {
  return (inQuota(name) ? (cfg.quota as Record<string, unknown>)[name] : (cfg as Record<string, unknown>)[name]) as number;
}
function setConfigValue(cfg: Config, name: OwnerSettingName, value: number) {
  if (inQuota(name)) cfg.quota = { ...cfg.quota, [name]: value };
  else (cfg as Record<string, unknown>)[name] = value;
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
