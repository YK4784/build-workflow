// `agentctl t3-worktrees`: the git worktrees (and `t3/*` branches) T3 Code creates for its threads and keeps after the
// thread is gone. The inventory only reads: git through T3WorktreeIO.git, and T3's thread state through a read-only
// sqlite handle. Removal happens only on `--prune`, and only for worktrees T3's own record says no open thread uses.
import { Database } from "bun:sqlite";
import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve, sep } from "node:path";
import { REPO_ROOT } from "./config";
import { run, type Result } from "./sh";
import { listJobsStrict, type Job, type RepoInfo } from "./store";

/** A worktree younger than this may belong to a thread T3 is still creating, so it is never removable. */
export const MIN_AGE_MINUTES = 60;
/** Removable worktrees at which `doctor` warns. */
export const DOCTOR_WARN_REMOVABLE = 10;
/** How long `doctor` lets the scan run: doctor is one of the self-update's checks, with its own deadline. */
export const DOCTOR_SCAN_BUDGET_MS = 30_000;
/** Each git call doctor's scan makes gets at most this long, so one slow call can't overrun the budget by much. */
export const DOCTOR_GIT_TIMEOUT_MS = 5_000;

/**
 * A worktree linked to a job (job.t3Worktree, recorded by `job brief`) passes the thread gate while its thread is open
 * only once every such job finished this long ago, as well as every row on its path being settled.
 */
export const JOB_FINISHED_MIN_AGE_HOURS = 24;
/** Job statuses a worker confirmed with `job finish`. Not `stalled`: the pump guessed that one, the worker may still be at it. */
export const JOB_FINISHED: Job["status"][] = ["done", "failed", "blocked"];

/** What the job rule reads of a job record. */
export type JobLink = Pick<Job, "id" | "status" | "finishedAt" | "t3Worktree">;

/** One row of T3's thread table, reduced to what the inventory needs. */
export type T3ThreadRef = { worktreePath: string; archived: boolean; deleted: boolean; settled: boolean };
/** A git checkout whose worktrees are scanned. Without `defaultBranch`, origin/HEAD says it, else `main`. */
export type Checkout = { path: string; defaultBranch?: string };

export type T3WorktreeIO = {
  /** T3's home folder (`~/.t3` unless this machine's config sets `t3Home`). */
  t3Home: string;
  checkouts(): Checkout[];
  /** `timeoutMs`, when given, shortens the call's own timeout (never lengthens it). */
  git(cwd: string, args: string[], timeoutMs?: number): Result;
  /** Every thread row T3 has. Throws when the state can't be read (missing file or table, locked, schema changed). */
  readThreads(): T3ThreadRef[];
  /**
   * Every job record (the pipeline's jobs folder). Throws when they can't be read. Without it, no worktree is admitted
   * through the job rule, so an open thread keeps its worktree as before.
   */
  listJobs?(): JobLink[];
  /** The directory's mtime, or null when it doesn't exist. */
  mtimeMs(path: string): number | null;
  cwd(): string;
  now(): number;
};

/** none: no thread row references the worktree. open: a thread that is neither archived nor deleted, settled or not. */
export type ThreadClass = "none" | "archived" | "deleted" | "open" | "unknown";

export type T3Worktree = {
  path: string;
  /** The checkout (main worktree) it belongs to; git commands for it run there. */
  repo: string;
  branch: string | null;
  head: string;
  thread: ThreadClass;
  /**
   * For an open thread: whether T3 shows every open row on its path as settled. T3 may still resume it, so it is kept
   * either way, unless the job rule admits it (see `job`).
   */
  settled?: boolean;
  /**
   * The job linked to it (job.t3Worktree), when one is: the latest by creation if several are. A removable worktree
   * with an open thread was admitted through the job rule: settled, and every linked job finished
   * JOB_FINISHED_MIN_AGE_HOURS or more ago.
   */
  job?: string;
  /** Every job linked to it, oldest first, when any is. The prune requires each still to link to it and be eligible. */
  jobs?: string[];
  /** null when `git status` failed. */
  clean: boolean | null;
  /** The branch (or detached HEAD) is in origin/<default>, or equals its pushed upstream. */
  landed: boolean;
  ageMinutes: number | null;
  isCwd: boolean;
  locked: boolean;
  removable: boolean;
  /** Why it is or isn't removable. */
  why: string;
};

export type T3Inventory = {
  t3Home: string;
  worktreesDir: string;
  state: { readable: true; threads: number } | { readable: false; reason: string };
  worktrees: T3Worktree[];
  removable: number;
  /** Checkouts that couldn't be scanned. */
  errors: string[];
};

const norm = (p: string) => resolve(p);
const inside = (path: string, dir: string) => path === dir || path.startsWith(dir + sep);

type Listed = { path: string; head: string; branch: string | null; locked: boolean };

/** `git worktree list --porcelain`, without the first entry: that is the main worktree, which git never removes. */
export function parseWorktreeList(text: string): Listed[] {
  const out: Listed[] = [];
  for (const block of text.split(/\n\s*\n/).slice(1)) {
    const lines = block.split("\n");
    const path = lines.find((l) => l.startsWith("worktree "))?.slice("worktree ".length);
    if (!path) continue;
    const ref = lines.find((l) => l.startsWith("branch "))?.slice("branch ".length) ?? null;
    out.push({
      path,
      head: lines.find((l) => l.startsWith("HEAD "))?.slice("HEAD ".length) ?? "",
      branch: ref?.startsWith("refs/heads/") ? ref.slice("refs/heads/".length) : ref,
      locked: lines.some((l) => l === "locked" || l.startsWith("locked ")),
    });
  }
  return out;
}

function defaultBranchOf(io: T3WorktreeIO, c: Checkout): string {
  if (c.defaultBranch) return c.defaultBranch;
  const r = io.git(c.path, ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"]);
  const ref = r.code === 0 ? r.stdout.trim() : "";
  return ref.startsWith("origin/") ? ref.slice("origin/".length) : "main";
}

function landed(io: T3WorktreeIO, repo: string, def: string, w: Listed): boolean {
  const target = `refs/remotes/origin/${def}`;
  const tip = w.branch ? `refs/heads/${w.branch}` : w.head;
  if (!tip) return false;
  if (io.git(repo, ["merge-base", "--is-ancestor", tip, target]).code === 0) return true;
  if (!w.branch) return false;
  const up = io.git(repo, ["rev-parse", "--verify", "--quiet", `${w.branch}@{upstream}`]);
  const own = io.git(repo, ["rev-parse", "--verify", "--quiet", tip]);
  return up.code === 0 && own.code === 0 && up.stdout.trim() !== "" && up.stdout.trim() === own.stdout.trim();
}

/** T3's rows count as readable only when one references a path under the worktrees folder (else the field likely moved). */
const referencesWorktrees = (threads: T3ThreadRef[], worktreesDir: string) => threads.some((t) => t.worktreePath && inside(norm(t.worktreePath), worktreesDir));

/** How T3's rows classify one worktree path. An open row wins over archived, archived over deleted. */
function classify(rows: T3ThreadRef[] | undefined): { thread: ThreadClass; settled?: boolean } {
  if (!rows?.length) return { thread: "none" };
  const open = rows.filter((r) => !r.archived && !r.deleted);
  if (open.length) return { thread: "open", settled: open.every((r) => r.settled) };
  return { thread: rows.some((r) => r.archived && !r.deleted) ? "archived" : "deleted" };
}

/**
 * The job rule for one worktree path whose thread is open and settled: `ok` when at least one job is linked to it and
 * every linked job is finished (done, failed or blocked) with a valid finishedAt JOB_FINISHED_MIN_AGE_HOURS or more
 * before `now`. Otherwise `why` says what keeps it. `job` names the latest linked job, if any.
 */
export function jobGate(jobs: JobLink[], path: string, now: number): { ok: boolean; job?: string; ids: string[]; why: string } {
  const linked = jobs.filter((j) => typeof j.t3Worktree === "string" && j.t3Worktree !== "" && norm(j.t3Worktree) === path).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (!linked.length) return { ok: false, ids: [], why: "thread open (settled; T3 may resume it)" };
  const job = linked[linked.length - 1].id;
  const ids = linked.map((j) => j.id);
  const minMs = JOB_FINISHED_MIN_AGE_HOURS * 3_600_000;
  for (const j of linked) {
    if (j.status === "launched" || j.status === "running") return { ok: false, job, ids, why: `thread open (settled); its job ${j.id} is still ${j.status}` };
    if (!JOB_FINISHED.includes(j.status)) return { ok: false, job, ids, why: `thread open (settled); its job ${j.id} is ${j.status}, not finished by its worker` };
    const at = Date.parse(j.finishedAt ?? "");
    if (Number.isNaN(at)) return { ok: false, job, ids, why: `thread open (settled); its job ${j.id} has no valid finish time` };
    if (now - at < minMs) return { ok: false, job, ids, why: `thread open (settled); its job ${j.id} finished ${formatAge(Math.max(0, Math.floor((now - at) / 60_000)))} ago (< ${JOB_FINISHED_MIN_AGE_HOURS}h)` };
  }
  return { ok: true, job, ids, why: `thread open (settled), ${ids.length > 1 ? `jobs ${ids.join(", ")}` : `job ${ids[0]}`} finished ${JOB_FINISHED_MIN_AGE_HOURS}h+ ago` };
}

/**
 * Every worktree under `<t3Home>/worktrees/` of the scanned checkouts, classified against T3's thread state. Changes
 * nothing. When T3's state can't be read, or no thread row references any path under that folder (so the field was
 * likely renamed), the thread state is `unknown` and nothing is removable. A worktree whose thread is open is kept,
 * unless it is settled and linked to jobs that all finished a day or more ago (`jobGate`). `minAgeMinutes` raises the age floor for a
 * removable worktree (the pump's automatic prune asks for a day); it never goes below MIN_AGE_MINUTES.
 */
export function inventoryT3Worktrees(io: T3WorktreeIO, opts: { budgetMs?: number; minAgeMinutes?: number } = {}): T3Inventory {
  const minAge = Math.max(MIN_AGE_MINUTES, opts.minAgeMinutes ?? MIN_AGE_MINUTES);
  const worktreesDir = norm(join(io.t3Home, "worktrees"));
  const start = io.now();
  let threads: T3ThreadRef[] | null = null;
  let state: T3Inventory["state"];
  try {
    threads = io.readThreads();
    state = referencesWorktrees(threads, worktreesDir)
      ? { readable: true, threads: threads.length }
      : { readable: false, reason: `no thread references a worktree under ${worktreesDir}` };
  } catch (e) {
    state = { readable: false, reason: (e as Error).message };
  }
  const byPath = new Map<string, T3ThreadRef[]>();
  if (state.readable)
    for (const t of threads!) {
      if (!t.worktreePath) continue;
      const key = norm(t.worktreePath);
      byPath.set(key, [...(byPath.get(key) ?? []), t]);
    }

  const errors: string[] = [];
  const worktrees: T3Worktree[] = [];
  const seenRepos = new Set<string>();
  const seenPaths = new Set<string>();
  const cwd = norm(io.cwd());
  const now = start;
  // The job records, read once and only when a settled open thread needs them. A failed read admits nothing.
  let jobs: { list: JobLink[] } | { error: string } | undefined;
  const jobRecords = () => {
    if (jobs) return jobs;
    try {
      jobs = io.listJobs ? { list: io.listJobs() } : { list: [] };
    } catch (e) {
      jobs = { error: (e as Error).message };
    }
    return jobs;
  };
  const overBudget = () => opts.budgetMs !== undefined && io.now() - start > opts.budgetMs;
  let stopped = false;
  for (const c of io.checkouts()) {
    if (stopped) break;
    if (overBudget()) {
      errors.push(`scan stopped after ${opts.budgetMs! / 1000}s; checkouts from ${c.path} on weren't checked`);
      break;
    }
    // Two checkouts of one repository (a clone's worktree and its main checkout) list the same worktrees.
    const common = io.git(c.path, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
    if (common.code !== 0) {
      errors.push(`${c.path}: not a git checkout (${(common.stderr || common.stdout).trim().slice(0, 200)})`);
      continue;
    }
    const commonDir = norm(common.stdout.trim());
    if (seenRepos.has(commonDir)) continue;
    seenRepos.add(commonDir);
    const list = io.git(c.path, ["worktree", "list", "--porcelain"]);
    if (list.code !== 0) {
      errors.push(`${c.path}: git worktree list failed (${list.stderr.trim().slice(0, 200)})`);
      continue;
    }
    const t3Listed = parseWorktreeList(list.stdout).filter((w) => inside(norm(w.path), worktreesDir) && norm(w.path) !== worktreesDir);
    if (!t3Listed.length) continue;
    const def = defaultBranchOf(io, c);
    for (const w of t3Listed) {
      // Past the budget the scan stops: what wasn't checked is reported, never guessed at.
      if (overBudget()) {
        stopped = true;
        errors.push(`scan stopped after ${opts.budgetMs! / 1000}s; worktrees from ${w.path} on in ${c.path} weren't checked`);
        break;
      }
      const path = norm(w.path);
      if (seenPaths.has(path)) continue;
      seenPaths.add(path);
      const { thread, settled } = state.readable ? classify(byPath.get(path)) : { thread: "unknown" as const, settled: undefined };
      let gate: { ok: boolean; job?: string; ids?: string[]; why: string } | null = null;
      if (thread === "open" && settled) {
        const recs = jobRecords();
        gate = "error" in recs ? { ok: false, why: `thread open (settled); job records unreadable (${recs.error})` } : jobGate(recs.list, path, now);
      }
      const mtime = io.mtimeMs(path);
      const ageMinutes = mtime === null ? null : Math.floor((now - mtime) / 60_000);
      let clean: boolean | null = null;
      if (mtime !== null) {
        // --no-optional-locks: an inventory must not rewrite the worktree's index.
        const st = io.git(path, ["--no-optional-locks", "status", "--porcelain", "--untracked-files=all"]);
        clean = st.code === 0 ? st.stdout.trim() === "" : null;
      }
      const row: T3Worktree = {
        path,
        repo: c.path,
        branch: w.branch,
        head: w.head,
        thread,
        ...(settled !== undefined ? { settled } : {}),
        ...(gate?.job ? { job: gate.job, jobs: gate.ids } : {}),
        clean,
        landed: landed(io, c.path, def, w),
        ageMinutes,
        isCwd: inside(cwd, path),
        locked: w.locked,
        removable: false,
        why: "",
      };
      const blockers = [
        thread === "unknown" ? `T3 thread state unreadable (${state.readable ? "" : state.reason})` : "",
        thread === "open" && !gate?.ok ? (gate ? gate.why : "thread open") : "",
        mtime === null ? "directory missing (`git worktree prune` clears it)" : "",
        mtime !== null && clean === null ? "git status failed" : "",
        clean === false ? "uncommitted or untracked changes" : "",
        !row.landed ? `${w.branch ? `branch ${w.branch}` : "detached HEAD"} not in origin/${def} nor equal to its pushed upstream` : "",
        ageMinutes !== null && ageMinutes < minAge ? `only ${ageMinutes} min old (< ${minAge})` : "",
        row.isCwd ? "this process's working directory" : "",
        w.locked ? "locked" : "",
      ].filter(Boolean);
      row.removable = blockers.length === 0;
      row.why = row.removable
        ? `${thread === "none" ? "no thread references it" : gate?.ok ? gate.why : `thread ${thread}`}, clean, landed, ${formatAge(ageMinutes!)} old`
        : blockers.join("; ");
      worktrees.push(row);
    }
  }
  return { t3Home: io.t3Home, worktreesDir, state, worktrees, removable: worktrees.filter((w) => w.removable).length, errors };
}

const formatAge = (min: number) => (min < 120 ? `${min} min` : min < 48 * 60 ? `${Math.floor(min / 60)}h` : `${Math.floor(min / 1440)}d`);

export type PruneOutcome = {
  path: string;
  branch: string | null;
  removed: boolean;
  branchDeleted: boolean;
  /** Set when the worktree was removed but its branch kept on purpose, with why (e.g. not a `t3/*` branch). */
  branchKept?: string;
  error?: string;
};

/** Only branches T3 itself created are deleted; any other branch a T3 worktree had checked out is kept. */
export const T3_BRANCH_PREFIX = "t3/";

/** The ref's current commit, or null when git can't resolve it (or the call fails). */
function branchTip(io: Pick<T3WorktreeIO, "git">, repo: string, branch: string): string | null {
  const r = io.git(repo, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`]);
  return r.code === 0 && r.stdout.trim() ? r.stdout.trim() : null;
}

/**
 * Why git's state no longer matches the inventory row, or null if it does: the worktree's HEAD moved, it has another
 * branch checked out, its branch's ref moved, or git couldn't say.
 */
function movedSinceInventory(io: Pick<T3WorktreeIO, "git">, w: T3Worktree): string | null {
  const head = io.git(w.path, ["rev-parse", "HEAD"]);
  if (head.code !== 0) return `git rev-parse HEAD failed (${(head.stderr || head.stdout).trim().slice(0, 200)}); skipped`;
  if (!w.head || head.stdout.trim() !== w.head) return "HEAD moved since the inventory; skipped";
  // Same commit isn't enough: the worktree may have switched to another branch (or detached) at it.
  // symbolic-ref --quiet exits 1, silently, for a detached HEAD.
  const sym = io.git(w.path, ["symbolic-ref", "--quiet", "HEAD"]);
  const now = sym.code === 0 ? sym.stdout.trim() : sym.code === 1 && !sym.stderr.trim() ? null : undefined;
  if (now === undefined) return `git symbolic-ref HEAD failed (${(sym.stderr || sym.stdout).trim().slice(0, 200)}); skipped`;
  const nowBranch = now?.startsWith("refs/heads/") ? now.slice("refs/heads/".length) : now;
  if (nowBranch !== w.branch) return `${nowBranch ? `branch ${nowBranch}` : "a detached HEAD"} is checked out now, not ${w.branch ? `branch ${w.branch}` : "the detached HEAD"} the inventory saw; skipped`;
  if (!w.branch) return null;
  const tip = branchTip(io, w.repo, w.branch);
  if (tip === null) return `branch ${w.branch} can't be resolved any more; skipped`;
  if (tip !== w.head) return `branch ${w.branch} moved since the inventory; skipped`;
  return null;
}

/**
 * Remove the removable worktrees: `git worktree remove <path>` (never --force), then `git branch -d <branch>` (never
 * -D), so git itself still refuses a dirty tree or an unmerged branch. Right before each removal git's state is read
 * again (the worktree's HEAD, and its branch's ref, must still be the inventoried commit, or the `landed` and `clean`
 * checks no longer hold for it), then T3's, so a thread restored since the inventory keeps its worktree. Only
 * `t3/*` branches are deleted; a worktree on any other branch is removed and its branch kept. A failure is reported
 * and that worktree skipped. With `deadline` (and `now`), no worktree is started, or removed after its re-checks, once
 * `now()` passes it; the ones left are not in the result. With `hardDeadline`, every git call's timeout is cut to the
 * time left before it, and past it a call fails without running, so the batch ends by then. `onRemoved` hears each worktree right after git removed it (before its branch is
 * handled), and `onOutcome` each outcome as it happens, both before the batch ends.
 */
export function pruneT3Worktrees(
  inv: T3Inventory,
  ioIn: Pick<T3WorktreeIO, "git" | "readThreads" | "listJobs">,
  opts: { deadline?: number; hardDeadline?: number; now?: () => number; onRemoved?: (w: T3Worktree) => void; onOutcome?: (o: PruneOutcome) => void } = {},
): PruneOutcome[] {
  const clock = opts.now ?? Date.now;
  const late = () => opts.deadline !== undefined && clock() > opts.deadline;
  // A git call that throws (git couldn't be started) counts as a failed one, so the batch goes on and is still reported.
  const io: Pick<T3WorktreeIO, "git" | "readThreads"> & { listJobs(): JobLink[] } = {
    readThreads: () => ioIn.readThreads(),
    // No job records to re-read means the job rule can't be confirmed: such a worktree is skipped.
    listJobs: () => {
      if (!ioIn.listJobs) throw new Error("no job records to re-check");
      return ioIn.listJobs();
    },
    git: (cwd, args) => {
      const left = opts.hardDeadline === undefined ? undefined : opts.hardDeadline - clock();
      if (left !== undefined && left <= 0) return { code: 124, stdout: "", stderr: "out of time for this run" };
      try {
        return left === undefined ? ioIn.git(cwd, args) : ioIn.git(cwd, args, left);
      } catch (e) {
        return { code: 1, stdout: "", stderr: (e as Error).message };
      }
    },
  };
  const out: PruneOutcome[] = [];
  const push = (o: PruneOutcome) => {
    out.push(o);
    opts.onOutcome?.(o);
  };
  const skip = (w: T3Worktree, error: string) => push({ path: w.path, branch: w.branch, removed: false, branchDeleted: false, error });
  for (const w of inv.worktrees) {
    if (!w.removable) continue;
    if (late()) break;
    // Git first, T3 last: the git calls take time, and T3's record is the one most likely to change meanwhile.
    const moved = movedSinceInventory(io, w);
    if (moved) {
      skip(w, moved);
      continue;
    }
    let now: { thread: ThreadClass; settled?: boolean };
    try {
      const threads = io.readThreads();
      // The inventory's readability rule applies to the fresh read too.
      if (!referencesWorktrees(threads, inv.worktreesDir)) throw new Error(`no thread references a worktree under ${inv.worktreesDir}`);
      now = classify(threads.filter((t) => t.worktreePath && norm(t.worktreePath) === w.path));
    } catch (e) {
      skip(w, `T3 thread state unreadable (${(e as Error).message}); skipped`);
      continue;
    }
    if (now.thread === "open") {
      // Admitted through the job rule (its thread was open at the inventory): every row on the path must still be
      // settled, and the job records, read again, must still link it to jobs that all finished long enough ago.
      if (w.thread !== "open") {
        skip(w, "its thread is open again; skipped");
        continue;
      }
      if (!now.settled) {
        skip(w, "a thread on it is no longer settled; skipped");
        continue;
      }
      let gate: { ok: boolean; ids: string[]; why: string };
      try {
        gate = jobGate(io.listJobs(), w.path, clock());
      } catch (e) {
        skip(w, `job records unreadable (${(e as Error).message}); skipped`);
        continue;
      }
      if (!gate.ok) {
        skip(w, `job rule no longer holds (${gate.why}); skipped`);
        continue;
      }
      // A job the inventory saw linked must still be there and linked: its record gone or changed is no proof it finished.
      const lost = (w.jobs ?? []).filter((id) => !gate.ids.includes(id));
      if (lost.length) {
        skip(w, `job ${lost.join(", ")} no longer links to it; skipped`);
        continue;
      }
    }
    // The re-checks take time too: past the deadline, leave this one for the next run rather than start removing it.
    if (late()) break;
    const rm = io.git(w.repo, ["worktree", "remove", w.path]);
    if (rm.code !== 0) {
      skip(w, `git worktree remove failed: ${(rm.stderr || rm.stdout).trim().slice(0, 300)}`);
      continue;
    }
    opts.onRemoved?.(w);
    if (!w.branch) {
      push({ path: w.path, branch: null, removed: true, branchDeleted: false });
      continue;
    }
    if (!w.branch.startsWith(T3_BRANCH_PREFIX)) {
      push({ path: w.path, branch: w.branch, removed: true, branchDeleted: false, branchKept: `not a ${T3_BRANCH_PREFIX}* branch` });
      continue;
    }
    // The branch is free now; make sure it is still the commit the inventory checked before deleting it.
    const tip = branchTip(io, w.repo, w.branch);
    if (tip !== w.head) {
      const why = tip === null ? "can't be resolved any more" : "moved since the inventory";
      push({ path: w.path, branch: w.branch, removed: true, branchDeleted: false, error: `branch ${w.branch} ${why}; not deleted` });
      continue;
    }
    const br = io.git(w.repo, ["branch", "-d", w.branch]);
    push({
      path: w.path,
      branch: w.branch,
      removed: true,
      branchDeleted: br.code === 0,
      ...(br.code === 0 ? {} : { error: `git branch -d ${w.branch} failed: ${(br.stderr || br.stdout).trim().slice(0, 300)}` }),
    });
  }
  return out;
}

/** The `doctor` line. Never a failure: this is housekeeping, and doctor gates the self-update. */
export function describeT3Worktrees(inv: T3Inventory): { status: "ok" | "warn"; detail: string } {
  const n = inv.worktrees.length;
  if (inv.errors.length) return { status: "warn", detail: `${n} worktrees found, ${inv.removable} removable, but ${inv.errors.length} checkout(s) couldn't be scanned: ${inv.errors.join("; ")}` };
  if (n === 0) return { status: "ok", detail: `no worktrees under ${inv.worktreesDir}` };
  if (!inv.state.readable) return { status: "warn", detail: `${n} worktrees; T3 thread state unreadable (${inv.state.reason}): cleanup disabled` };
  const counts = `${n} worktrees, ${inv.removable} removable`;
  return inv.removable >= DOCTOR_WARN_REMOVABLE ? { status: "warn", detail: `${counts}; run agentctl t3-worktrees --prune` } : { status: "ok", detail: counts };
}

/** Plain-text report for `agentctl t3-worktrees`. */
export function renderT3Inventory(inv: T3Inventory, pruned?: PruneOutcome[]): string {
  const lines = [
    `${inv.worktrees.length} T3 worktrees under ${inv.worktreesDir}, ${inv.removable} removable; T3 thread state: ${inv.state.readable ? `${inv.state.threads} threads read` : `unreadable (${inv.state.reason}), so nothing is removable`}`,
  ];
  for (const w of inv.worktrees) {
    const thread = w.thread === "open" && w.settled ? "open/settled" : w.thread;
    lines.push(`  ${w.removable ? "removable" : "kept     "}  ${thread.padEnd(12)} ${w.path}${w.branch ? ` [${w.branch}]` : ""} — ${w.why}`);
  }
  for (const e of inv.errors) lines.push(`  ! ${e}`);
  if (pruned) {
    const ok = pruned.filter((p) => p.removed).length;
    lines.push(`pruned ${ok} of ${pruned.length}:`);
    for (const p of pruned)
      lines.push(`  ${p.removed ? "removed" : "FAILED "}  ${p.path}${p.branch ? (p.branchDeleted ? `, deleted ${p.branch}` : ` (branch ${p.branch} kept${p.branchKept ? `: ${p.branchKept}` : ""})`) : ""}${p.error ? ` — ${p.error}` : ""}`);
  } else if (inv.removable) lines.push("nothing changed; `agentctl t3-worktrees --prune` removes the removable ones");
  return lines.join("\n");
}

// ---------- the real IO ----------

/** T3's home: `t3Home` from this machine's config, else ~/.t3. */
export const t3HomeOf = (cfg: { t3Home?: string }) => (cfg.t3Home?.trim() ? cfg.t3Home : join(homedir(), ".t3"));

/**
 * T3's thread rows, read from `<t3Home>/userdata/statev2.sqlite`, table `orchestration_v2_projection_threads`, opened
 * read-only. The schema isn't a contract: anything missing or malformed throws, which makes the state `unknown`.
 */
export function readT3Threads(t3Home: string): T3ThreadRef[] {
  const path = join(t3Home, "userdata", "statev2.sqlite");
  if (!existsSync(path)) throw new Error(`${path} not found`);
  const db = new Database(path, { readonly: true });
  try {
    const rows = db.query("SELECT archived_at, deleted_at, payload_json FROM orchestration_v2_projection_threads").all() as {
      archived_at: string | null;
      deleted_at: string | null;
      payload_json: string;
    }[];
    // A field of an unexpected type means the schema changed: throw, so the state is unknown rather than misread.
    const stamp = (v: unknown, what: string): boolean => {
      if (v === null || v === undefined) return false;
      if (typeof v !== "string") throw new Error(`a thread's ${what} isn't a timestamp`);
      return v !== "";
    };
    return rows.map((r) => {
      const p = JSON.parse(r.payload_json) as Record<string, unknown>;
      if (!p || typeof p !== "object" || Array.isArray(p)) throw new Error("a thread's payload_json isn't an object");
      if (p.worktreePath !== null && p.worktreePath !== undefined && typeof p.worktreePath !== "string") throw new Error("a thread's worktreePath isn't a string");
      return {
        worktreePath: typeof p.worktreePath === "string" ? p.worktreePath : "",
        archived: stamp(r.archived_at, "archived_at") || stamp(p.archivedAt, "archivedAt"),
        deleted: stamp(r.deleted_at, "deleted_at") || stamp(p.deletedAt, "deletedAt"),
        settled: stamp(p.settledAt, "settledAt"),
      };
    });
  } finally {
    db.close();
  }
}

/**
 * The T3 worktree a job's worker runs in, from the git toplevel of its cwd: that path, normalized as the inventory
 * normalizes paths, when it is strictly inside `<t3Home>/worktrees/`; null otherwise (no git checkout, the pipeline's
 * checkout, a job clone, /tmp, or the worktrees folder itself).
 */
export function linkedT3Worktree(toplevel: string | null, t3Home: string): string | null {
  if (!toplevel?.trim()) return null;
  const path = norm(toplevel.trim());
  const dir = norm(join(t3Home, "worktrees"));
  return path !== dir && inside(path, dir) ? path : null;
}

/** linkedT3Worktree for this process's cwd: `git rev-parse --show-toplevel` there, with a short timeout. Null when git says no. */
export function currentT3Worktree(cfg: { t3Home?: string }, cwd = process.cwd()): string | null {
  const r = run(["git", "-C", cwd, "rev-parse", "--show-toplevel"], { timeoutMs: 5_000 });
  return r.code === 0 ? linkedT3Worktree(r.stdout, t3HomeOf(cfg)) : null;
}

/** The pipeline's own checkout plus each eligible repo's local checkout. */
export function scanCheckouts(repos: RepoInfo[]): Checkout[] {
  return [{ path: REPO_ROOT }, ...repos.filter((r) => r.eligible).map((r) => ({ path: r.localPath, defaultBranch: r.defaultBranch }))].filter((c) =>
    existsSync(join(c.path, ".git")),
  );
}

export function realT3WorktreeIO(cfg: { t3Home?: string }, repos: RepoInfo[], gitTimeoutMs = 60_000): T3WorktreeIO {
  const t3Home = t3HomeOf(cfg);
  return {
    t3Home,
    checkouts: () => scanCheckouts(repos),
    git: (cwd, args, timeoutMs) => run(["git", "-C", cwd, ...args], { timeoutMs: Math.min(gitTimeoutMs, timeoutMs ?? gitTimeoutMs) }),
    readThreads: () => readT3Threads(t3Home),
    // The strict reader: a job file that can't be read makes the records unreadable, so nothing is admitted on a partial list.
    listJobs: () => listJobsStrict(),
    mtimeMs: (p) => {
      try {
        return statSync(p).mtimeMs;
      } catch {
        return null;
      }
    },
    cwd: () => process.cwd(),
    now: () => Date.now(),
  };
}
