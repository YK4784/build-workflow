import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PATHS, type Config } from "./config";
import { prsForHead, prView } from "./github";
import { run, runOk } from "./sh";
import { assertNotSelf } from "./repos";
import { saveJob, type Job } from "./store";
import { clonePath, deleteLocalBranch, ensureClone, prepareWorkspace, remoteHas, removeWorktreePath } from "./workspace";

export class StackBlocked extends Error {
  constructor(public code: "STACK_CONFLICT" | "STACK_REJECTED", message: string) {
    super(message);
  }
}

/**
 * The workspace step for every job. Plan and implement jobs first bring the improvement stack up to date
 * with the default branch and check it for conflicts; no vision work or implementation starts until the
 * stack merges cleanly with the default branch.
 */
export function prepareJobWorkspace(job: Job, cfg: Config): NonNullable<Job["workspace"]> & { stack?: StackStatus } {
  assertNotSelf(job.repo);
  if (job.mode === "task" || (job.workspace && existsSync(job.workspace.path))) return prepareWorkspace(job, cfg);
  const st = prepareStack(job.repo, job.defaultBranch, cfg);
  job.notes = [...(job.notes ?? []), `${new Date().toISOString()} stack ${st.status}${st.detail ? `: ${st.detail.split("\n")[0]}` : ""}`].slice(-40);
  saveJob(job);
  if (st.status === "conflict")
    throw new StackBlocked(
      "STACK_CONFLICT",
      [
        `New commits on ${st.defaultBranch} conflict with ${st.stackBranch}. Resolve this before any other work:`,
        `  1. agentctl stack sync ${job.id}    (prints a worktree path with the merge in progress and the conflicted files)`,
        `  2. resolve the conflicts there, keeping the intent of both sides`,
        `  3. run the relevant tests with agentctl heavy`,
        `  4. git add <files> && git commit --no-edit`,
        `  5. agentctl stack push-sync ${job.id}`,
        `  6. agentctl workspace ${job.id}    (again)`,
        "",
        st.detail ?? "",
      ].join("\n"),
    );
  if (st.status === "rejected")
    throw new StackBlocked(
      "STACK_REJECTED",
      `The owner closed umbrella PR #${st.umbrella?.number} without merging it, so the improvement agent is paused for this repo. Don't plan or implement anything: add the agent:paused label to the vision issue, comment there asking whether to resume and what to change, take the needs-human path for this job's issue (if it has one), and finish with --status blocked.`,
    );
  return { ...prepareWorkspace(job, cfg), stack: st };
}

/**
 * The improvement stack: one long-lived branch per repo (cfg.stackBranch) that agents squash-merge
 * reviewed improvements into, plus one "umbrella" PR from it into the default branch. Only the owner
 * merges the umbrella. These helpers keep the branch healthy so workers don't hand-roll git.
 */
export type StackStatus = {
  status: "ok" | "created" | "synced" | "reset" | "conflict" | "rejected";
  stackBranch: string;
  defaultBranch: string;
  ahead?: number;
  behind?: number;
  umbrella?: { number: number; url: string; state: string };
  detail?: string;
};

const count = (clone: string, range: string) => Number(runOk(["git", "-C", clone, "rev-list", "--count", range]).trim());
const fetch = (clone: string) => runOk(["git", "-C", clone, "fetch", "origin", "--prune", "--quiet"]);

export function prepareStack(slug: string, def: string, cfg: Config): StackStatus {
  const clone = ensureClone(slug);
  const stack = cfg.stackBranch;
  const base: StackStatus = { status: "ok", stackBranch: stack, defaultBranch: def };
  const latest = prsForHead(slug, stack, "all")[0];
  const umbrella = latest ? { number: latest.number, url: latest.url, state: latest.state } : undefined;

  if (!remoteHas(clone, stack)) {
    runOk(["git", "-C", clone, "push", "--quiet", "origin", `refs/remotes/origin/${def}:refs/heads/${stack}`]);
    fetch(clone);
    return { ...base, status: "created", ahead: 0, behind: 0, detail: `created ${stack} from ${def}` };
  }

  const ahead = count(clone, `origin/${def}..origin/${stack}`);
  if (latest?.state === "CLOSED" && ahead > 0) {
    return { ...base, status: "rejected", ahead, umbrella, detail: `umbrella PR #${latest.number} was closed without merging` };
  }
  if (latest?.state === "MERGED") {
    const head = runOk(["git", "-C", clone, "rev-parse", `origin/${stack}`]).trim();
    if (head === latest.headRefOid) {
      // Everything on the stack landed (often squash-merged): start a fresh stack from the default branch.
      runOk(["git", "-C", clone, "push", "--quiet", "--force", "origin", `refs/remotes/origin/${def}:refs/heads/${stack}`]);
      fetch(clone);
      return { ...base, status: "reset", ahead: 0, behind: 0, umbrella, detail: `umbrella #${latest.number} merged; restarted ${stack} from ${def}` };
    }
  }

  const behind = count(clone, `origin/${stack}..origin/${def}`);
  if (behind === 0) return { ...base, status: "ok", ahead, behind, umbrella };

  // The default branch moved: merge it into the stack (never rebase; the stack is shared history).
  const tmp = join(PATHS.worktrees, `stack-sync-${slug.replace("/", "-")}-${Date.now()}`);
  runOk(["git", "-C", clone, "worktree", "add", "--detach", tmp, `origin/${stack}`]);
  try {
    const m = run(["git", "-C", tmp, "merge", "--no-ff", "--no-edit", "-m", `Merge ${def} into ${stack}`, `origin/${def}`]);
    if (m.code !== 0) {
      run(["git", "-C", tmp, "merge", "--abort"]);
      return { ...base, status: "conflict", ahead, behind, umbrella, detail: (m.stdout + m.stderr).trim().slice(-1500) };
    }
    runOk(["git", "-C", tmp, "push", "--quiet", "origin", `HEAD:refs/heads/${stack}`]);
    fetch(clone);
    return { ...base, status: "synced", ahead, behind, umbrella, detail: `merged ${behind} new ${def} commit(s) into ${stack}` };
  } finally {
    removeWorktreePath(slug, tmp);
  }
}

/** For a `conflict`: a worktree with the merge of the default branch into the stack left in progress. */
export function syncWorktree(job: Job, cfg: Config): { path: string; conflicted: string[] } {
  const clone = ensureClone(job.repo);
  const path = join(PATHS.worktrees, `${job.id}-sync`);
  if (!existsSync(path)) {
    runOk(["git", "-C", clone, "worktree", "add", "-B", `agent/stack-sync-${job.issue ?? "x"}`, path, `origin/${cfg.stackBranch}`]);
    run(["git", "-C", path, "merge", "--no-ff", "--no-edit", "-m", `Merge ${job.defaultBranch} into ${cfg.stackBranch}`, `origin/${job.defaultBranch}`]);
  }
  const conflicted = runOk(["git", "-C", path, "diff", "--name-only", "--diff-filter=U"]).trim().split("\n").filter(Boolean);
  return { path, conflicted };
}

/** Push a resolved sync worktree to the stack branch, but only as a fast-forward that contains the default branch. */
export function pushSync(job: Job, cfg: Config): string {
  const path = join(PATHS.worktrees, `${job.id}-sync`);
  if (!existsSync(path)) throw new Error("no sync worktree for this job (run `agentctl stack sync <job-id>` first)");
  if (run(["git", "-C", path, "rev-parse", "-q", "--verify", "MERGE_HEAD"]).code === 0) throw new Error("the merge is still in progress: resolve, `git add`, and `git commit` first");
  if (runOk(["git", "-C", path, "status", "--porcelain"]).trim()) throw new Error("the sync worktree has uncommitted changes");
  runOk(["git", "-C", path, "fetch", "origin", "--quiet"]);
  for (const ref of [`origin/${cfg.stackBranch}`, `origin/${job.defaultBranch}`]) {
    if (run(["git", "-C", path, "merge-base", "--is-ancestor", ref, "HEAD"]).code !== 0) throw new Error(`HEAD does not contain ${ref}; refusing to push`);
  }
  runOk(["git", "-C", path, "push", "--quiet", "origin", `HEAD:refs/heads/${cfg.stackBranch}`]);
  removeWorktreePath(job.repo, path);
  return `pushed the resolved merge to ${cfg.stackBranch}`;
}

/** Squash-merge an improvement PR into the stack. Refuses anything that targets another branch. */
export function mergeIntoStack(slug: string, pr: number, cfg: Config): string {
  assertNotSelf(slug);
  const v = prView(slug, pr);
  if (v.baseRefName !== cfg.stackBranch) throw new Error(`refusing: PR #${pr} targets ${v.baseRefName}, not ${cfg.stackBranch}`);
  if (!v.headRefName.startsWith("agent/imp-")) throw new Error(`refusing: PR #${pr} head ${v.headRefName} is not an agent/imp-* branch`);
  if (v.state !== "OPEN") throw new Error(`PR #${pr} is ${v.state}`);
  runOk(["gh", "pr", "merge", String(pr), "--repo", slug, "--squash"], { cwd: tmpdir() });
  run(["gh", "api", "-X", "DELETE", `repos/${slug}/git/refs/heads/${v.headRefName}`]);
  const clone = clonePath(slug);
  run(["git", "-C", clone, "fetch", "origin", "--prune", "--quiet"]);
  deleteLocalBranch(clone, v.headRefName);
  return `squash-merged #${pr} into ${cfg.stackBranch}`;
}

/** Create or refresh the umbrella PR (stack -> default) listing every stacked improvement. */
export function ensureUmbrella(slug: string, def: string, cfg: Config): { number: number; url: string; created: boolean; stacked: number } | null {
  const clone = ensureClone(slug);
  const stack = cfg.stackBranch;
  if (!remoteHas(clone, stack) || count(clone, `origin/${def}..origin/${stack}`) === 0) return null;
  const stacked = JSON.parse(
    runOk(["gh", "issue", "list", "--repo", slug, "--label", "agent:stacked", "--state", "open", "--json", "number,title", "--limit", "100"]),
  ) as { number: number; title: string }[];
  stacked.sort((a, b) => a.number - b.number);
  const vision = JSON.parse(runOk(["gh", "issue", "list", "--repo", slug, "--label", "agent:vision", "--state", "open", "--json", "number", "--limit", "1"]))[0];
  const body = [
    `Improvements made by the build-workflow improvement agent. Each one was filed as an issue, implemented in its own PR into \`${stack}\`, reviewed by a second model, and verified before it was stacked here.`,
    "",
    `**Merging this PR lands all of them on \`${def}\`.** The issues below then close automatically. To drop a change, revert its squash commit on \`${stack}\` before merging. Closing this PR without merging pauses the improvement agent for this repo.`,
    "",
    "## Stacked improvements",
    ...(stacked.length ? stacked.map((i) => `- Closes #${i.number} — ${i.title}`) : ["- (none labeled yet)"]),
    "",
    vision ? `Vision and roadmap: #${vision.number}` : "",
    "",
    "🤖 Generated with [Claude Code](https://claude.com/claude-code)",
  ].join("\n");
  const title = `🤖 Agent improvements (${stacked.length} stacked)`;
  const open = prsForHead(slug, stack, "open")[0];
  if (open) {
    runOk(["gh", "pr", "edit", String(open.number), "--repo", slug, "--title", title, "--body-file", "-"], { input: body, cwd: tmpdir() });
    return { number: open.number, url: open.url, created: false, stacked: stacked.length };
  }
  const url = runOk(["gh", "pr", "create", "--repo", slug, "--base", def, "--head", stack, "--title", title, "--body-file", "-"], {
    input: body,
    cwd: tmpdir(),
  }).trim();
  return { number: Number(url.split("/").pop()), url, created: true, stacked: stacked.length };
}
