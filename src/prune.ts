import { existsSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { PATHS } from "./config";
import { log } from "./sh";
import { ACTIVE, countsAsAttempt, removeJobRecord, type Job } from "./store";

/** Finished job records older than this are deleted, except counted failed attempts (see pickPrunableJobs). */
export const JOB_RETENTION_DAYS = 30;
/** pump.log past this size is renamed to pump.log.1, replacing the older one, so at most about twice this is kept. */
export const LOG_MAX_BYTES = 1024 * 1024;

const DAY_MS = 86_400_000;

/**
 * The jobs whose records can go: finished (not ACTIVE) more than JOB_RETENTION_DAYS ago, by `finishedAt`, or
 * `createdAt` when that's missing. A failed or stalled run on an issue that counts toward maxAttempts is kept however
 * old, so failedAttempts() gives the same count after pruning. A job without a readable date is kept.
 */
export function pickPrunableJobs(jobs: Job[], now: number): Job[] {
  const cutoff = now - JOB_RETENTION_DAYS * DAY_MS;
  return jobs.filter((j) => {
    if (ACTIVE.includes(j.status) || countsAsAttempt(j)) return false;
    const at = Date.parse(j.finishedAt ?? j.createdAt);
    return !Number.isNaN(at) && at < cutoff;
  });
}

/** A parsed job file that has what pickPrunableJobs reads; anything else is left on disk. */
function asJob(v: unknown): Job | null {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const j = v as Partial<Job>;
  return typeof j.status === "string" && typeof j.createdAt === "string" ? (j as Job) : null;
}

/**
 * Delete the job records in `dir` that pickPrunableJobs picks. A file that doesn't parse as a job is left alone, and so
 * is the record of a job whose worktree (or its -sync sibling) is still in `worktrees`: the pump's sweep needs it to
 * recognise that directory, retry it and report it as stuck. Each record is deleted under its per-job lock, which also
 * clears a lock a crashed writer left. Returns the file names removed.
 */
export function pruneJobRecords(now: number, dir = PATHS.jobs, worktrees = PATHS.worktrees): string[] {
  if (!existsSync(dir)) return [];
  const byFile = new Map<Job, string>();
  for (const f of readdirSync(dir)) {
    if (!f.endsWith(".json")) continue;
    let job: Job | null = null;
    try {
      job = asJob(JSON.parse(readFileSync(join(dir, f), "utf8")));
    } catch {}
    if (job) byFile.set(job, f);
  }
  const hasWorktree = (job: Job) => typeof job.id === "string" && [job.id, `${job.id}-sync`].some((n) => existsSync(join(worktrees, n)));
  // Checked again on the record as it is under its lock: a writer that changed it since the read above wins.
  const stillPrunable = (v: unknown) => {
    const job = asJob(v);
    return !!job && pickPrunableJobs([job], now).length === 1 && !hasWorktree(job);
  };
  const removed: string[] = [];
  for (const job of pickPrunableJobs([...byFile.keys()], now)) {
    if (hasWorktree(job)) continue;
    const f = byFile.get(job)!;
    if (removeJobRecord(join(dir, f), stillPrunable)) removed.push(f);
  }
  return removed;
}

/**
 * Rename `pump.log` in `dir` to `pump.log.1` (replacing any older one) once it is over `maxBytes`. log() keeps
 * appending, which starts a fresh pump.log. Returns the rotated file's size, or null when nothing was rotated.
 * Run it only under the tick lock, so two ticks can't rotate at once.
 */
export function rotatePumpLog(dir = PATHS.logs, maxBytes = LOG_MAX_BYTES): number | null {
  const path = join(dir, "pump.log");
  let size: number;
  try {
    size = statSync(path).size;
  } catch {
    return null;
  }
  if (size <= maxBytes) return null;
  renameSync(path, `${path}.1`);
  return size;
}

/**
 * The tick's bounded-state cleanup: rotate pump.log and prune old job records. Runs on every tick, paused or not, and
 * only logs its failures, so neither can stop a tick.
 */
export function housekeep(now = Date.now()) {
  // Rotation first, so this tick's lines land in the fresh log.
  try {
    const size = rotatePumpLog();
    if (size !== null) log(`log: rotated pump.log (${size} bytes) to pump.log.1`);
  } catch (e) {
    log(`log rotation failed: ${(e as Error).message}`);
  }
  try {
    const removed = pruneJobRecords(now);
    if (removed.length) log(`prune: removed ${removed.length} job records older than ${JOB_RETENTION_DAYS}d`);
  } catch (e) {
    log(`prune failed: ${(e as Error).message}`);
  }
}
