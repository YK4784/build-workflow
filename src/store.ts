import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AGENT_HOME, PATHS } from "./config";
import type { QuotaState } from "./quota";

export type JobMode = "task" | "plan" | "implement";
export type JobStatus = "launched" | "running" | "done" | "failed" | "blocked" | "stalled";
export const ACTIVE: JobStatus[] = ["launched", "running"];
export const FAILED: JobStatus[] = ["failed", "stalled"];

export type Job = {
  id: string;
  mode: JobMode;
  repo: string;
  issue?: number;
  title?: string; // issue title at launch, used for the worker thread's name
  defaultBranch: string;
  status: JobStatus;
  attempt: number;
  quotaState: QuotaState;
  teamAllowed: boolean;
  codexReview: boolean;
  createdAt: string;
  startedAt?: string;
  heartbeatAt?: string;
  councilUntil?: string; // set by council-check: stall detection counts staleMinutes from this, not from the last heartbeat
  finishedAt?: string;
  summary?: string;
  filedIssue?: number;
  filedIssues?: number[]; // when a plan job filed more than one
  notes: string[];
  /** Its webhook POST failed, so no T3 thread ever started: not an attempt (see failedAttempts). */
  launchFailed?: boolean;
  workspace?: { path: string; branch: string | null; base: string };
};

export type RepoState = {
  lastPlannedAt?: string;
  lastPlanIssue?: number;
  cooldownUntil?: string;
  /** LABELS_VERSION last created in this repo. */
  labelsVersion?: number;
  /** Last result of syncing the owner's checkout in grindDir with origin. */
  localSync?: { status: string; detail: string; at: string };
};

export type RepoInfo = {
  slug: string;
  localPath: string;
  defaultBranch: string;
  hasWorkflows: boolean;
  pushedAt: string;
  eligible: boolean;
  reason?: string;
};

export type State = {
  repos: Record<string, RepoState>;
  plansByDay: Record<string, number>;
  repoCache?: { at: string; repos: RepoInfo[] };
  /** updatedAt of each open agent:decision issue when the pump last checked it for an owner answer. */
  decisionSeen?: Record<string, string>;
  /** The worker webhook's last run of failed launches; cleared by the next successful launch. */
  webhookError?: WebhookError;
  /** When the quota feed started reading `unknown` (src/faults.ts trackQuotaUnknown); cleared by the next good reading. */
  quotaUnknownSince?: string;
  /** Job worktrees the pump's sweep couldn't delete (src/workspace.ts sweepWorktrees); an entry goes once its path is gone. */
  stuckWorktrees?: StuckWorktree[];
};

/** A finished job's worktree directory that couldn't be deleted, e.g. because a container left root-owned files in it. */
export type StuckWorktree = {
  path: string;
  jobId: string;
  /** The error code (EACCES), or a short message without paths when there is none. */
  error: string;
  /** When the sweep first failed on this path; kept while it stays stuck. */
  since: string;
};

/** Consecutive launches the worker webhook refused. Holds a hash of the URL, never the URL itself. */
export type WebhookError = {
  urlHash: string;
  /** HTTP status, or null for a network error or timeout. */
  status: number | null;
  message: string;
  since: string;
  lastAt: string;
  count: number;
};

export const JOB_ID_RE = /^[a-z0-9][a-z0-9-]{5,100}$/;

export function ensureDirs() {
  for (const d of [AGENT_HOME, PATHS.jobs, PATHS.repos, PATHS.worktrees, PATHS.logs, PATHS.secrets]) {
    mkdirSync(d, { recursive: true, mode: 0o700 });
  }
}

export function readJson<T>(path: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    return fallback;
  }
}

export function writeJson(path: string, data: unknown) {
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n");
  renameSync(tmp, path);
}

export function jobPath(id: string): string {
  if (!JOB_ID_RE.test(id)) throw new Error(`invalid job id: ${JSON.stringify(id)}`);
  return join(PATHS.jobs, `${id}.json`);
}

export function loadJob(id: string): Job | null {
  const p = jobPath(id);
  return existsSync(p) ? readJson<Job | null>(p, null) : null;
}

export function saveJob(job: Job) {
  writeJson(jobPath(job.id), job);
}

export function listJobs(): Job[] {
  if (!existsSync(PATHS.jobs)) return [];
  return readdirSync(PATHS.jobs)
    .filter((f) => f.endsWith(".json"))
    .map((f) => readJson<Job | null>(join(PATHS.jobs, f), null))
    .filter((j): j is Job => j !== null)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function loadState(): State {
  const s = readJson<State>(PATHS.state, { repos: {}, plansByDay: {} });
  s.repos ??= {};
  s.plansByDay ??= {};
  return s;
}

export function saveState(s: State) {
  writeJson(PATHS.state, s);
}

export function repoState(s: State, slug: string): RepoState {
  return (s.repos[slug] ??= {});
}

export function slugify(text: string, max = 24): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max)
    .replace(/-+$/g, "");
}

export function newJobId(mode: JobMode, repo: string, issue: number | undefined, now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 13).toLowerCase();
  const name = slugify(repo.split("/")[1] ?? repo);
  const rand = Math.random().toString(36).slice(2, 6);
  return [stamp, mode, name, issue ? String(issue) : null, rand].filter(Boolean).join("-");
}

/** Failed or stalled runs on an issue, which count toward maxAttempts. A launch whose webhook POST failed never ran, so it doesn't. */
export function failedAttempts(jobs: Job[], repo: string, issue: number): number {
  return jobs.filter((j) => j.repo === repo && j.issue === issue && FAILED.includes(j.status) && !j.launchFailed).length;
}

export const webhookHash = (url: string) => createHash("sha256").update(url).digest("hex").slice(0, 12);

/** Record a launch the webhook refused. Failures against the same URL add up; a new URL starts over. */
export function recordWebhookFailure(state: State, url: string, status: number | null, message: string, now = new Date()) {
  const urlHash = webhookHash(url);
  const at = now.toISOString();
  const prev = state.webhookError?.urlHash === urlHash ? state.webhookError : undefined;
  state.webhookError = { urlHash, status, message, since: prev?.since ?? at, lastAt: at, count: (prev?.count ?? 0) + 1 };
}

/** The recorded webhook error, unless the webhook URL has changed since (the owner recreated it) or is missing. */
export function activeWebhookError(state: Pick<State, "webhookError">, url: string | null): WebhookError | null {
  const e = state.webhookError;
  return e && url && e.urlHash === webhookHash(url) ? e : null;
}

/** e.g. "HTTP 404 (hook_not_found) since 2026-12-01 06:00 UTC, 12 failed launch(es)". */
export function describeWebhookError(e: WebhookError): string {
  const what = e.status ? `HTTP ${e.status}${e.message ? ` (${e.message})` : ""}` : e.message || "no answer";
  return `${what} since ${e.since.slice(0, 16).replace("T", " ")} UTC, ${e.count} failed launch(es)`;
}

export const dayKey = (d = new Date()) => d.toISOString().slice(0, 10);
