import type { Config } from "./config";
import { beat } from "./jobs";
import { run, sleep } from "./sh";

/**
 * Wait until every check AND every code review on a PR has finished, so the agent addresses all
 * findings in one round and never merges while a reviewer is still working. Review bots seen on the
 * owner's repos and how they're detected:
 *   Greptile (check run), CodeRabbit (commit status "CodeRabbit"), Copilot (review request),
 *   Codex connector (hidden `codex-review-state` JSON in its comment), plus a generic "in progress" text check.
 * Agents comment through the owner's account, so comments by the owner that start with 🤖 are the
 * agent's own and are ignored.
 */
export type PrSnapshot = { view: any; inline: any[] };
export type PrAnalysis = {
  head: string;
  pending: string[];
  failedChecks: string[];
  checks: { name: string; result: string }[];
  lastActivity: number;
  reviewers: string[];
  reviews: { author: string; state: string; commit?: string; submittedAt: string; body: string }[];
  comments: { author: string; createdAt: string; body: string }[];
  inline: { author: string; path: string; line: number | null; createdAt: string; body: string }[];
};

const IN_PROGRESS = /review(ing)? (is )?(still )?in progress|currently (reviewing|processing)|is reviewing your|reviewing your (changes|pull request|code)|review (has )?started/i;
const DONE_STATES = ["completed", "complete", "skipped", "failed", "error", "cancelled", "canceled"];
const trunc = (s: string | null | undefined, n: number) => {
  const t = (s ?? "").trim();
  return t.length > n ? `${t.slice(0, n)}…` : t;
};

export const isAgentText = (login: string, body: string | null | undefined, owner: string) =>
  login.toLowerCase() === owner.toLowerCase() && /^\s*🤖/u.test(body ?? "");

export function analyzePr(snap: PrSnapshot, owner: string): PrAnalysis {
  const v = snap.view ?? {};
  const pending: string[] = [];
  const failed: string[] = [];
  const checks: { name: string; result: string }[] = [];
  const times: number[] = [];
  const t = (s?: string | null) => {
    const n = s ? Date.parse(s) : NaN;
    if (!Number.isNaN(n)) times.push(n);
  };
  const reviewers = new Set<string>();

  for (const c of v.statusCheckRollup ?? []) {
    if (c.__typename === "StatusContext") {
      const name = c.context ?? "status";
      checks.push({ name, result: c.state });
      if (["PENDING", "EXPECTED"].includes(c.state)) pending.push(`status "${name}" is ${String(c.state).toLowerCase()}`);
      if (["FAILURE", "ERROR"].includes(c.state)) failed.push(name);
      t(c.startedAt);
    } else {
      const name = c.name ?? c.workflowName ?? "check";
      const done = c.status === "COMPLETED";
      checks.push({ name, result: done ? c.conclusion : c.status });
      if (!done) pending.push(`check "${name}" is ${String(c.status ?? "pending").toLowerCase()}`);
      else if (["FAILURE", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE"].includes(c.conclusion)) failed.push(name);
      t(c.startedAt);
      t(c.completedAt);
    }
    const name = c.context ?? c.name ?? "";
    if (/review|rabbit|greptile|copilot|codex|macroscope|sourcery|sonar/i.test(name)) reviewers.add(name);
  }

  for (const r of v.reviewRequests ?? []) pending.push(`review requested from ${r.login ?? r.name ?? r.slug ?? "a reviewer"} not submitted yet`);

  const reviews = (v.reviews ?? [])
    .filter((r: any) => !isAgentText(r.author?.login ?? "", r.body, owner))
    .map((r: any) => ({ author: r.author?.login ?? "?", state: r.state, commit: r.commit?.oid?.slice(0, 7), submittedAt: r.submittedAt, body: trunc(r.body, 1500) }));
  for (const r of v.reviews ?? []) t(r.submittedAt);
  for (const r of reviews) reviewers.add(r.author);

  const comments: PrAnalysis["comments"] = [];
  const latestByAuthor = new Map<string, any>();
  for (const c of v.comments ?? []) {
    t(c.createdAt);
    t(c.lastEditedAt);
    const login = c.author?.login ?? "";
    if (isAgentText(login, c.body, owner)) continue;
    comments.push({ author: login, createdAt: c.createdAt, body: trunc(c.body, 1500) });
    if (login.toLowerCase() !== owner.toLowerCase()) {
      latestByAuthor.set(login, c);
      reviewers.add(login);
    }
  }
  for (const [login, c] of latestByAuthor) {
    const body: string = c.body ?? "";
    const m = body.match(/codex-review-state:v1 (\{[\s\S]*?\})\s*-->/) ?? body.match(/codex-review-state:v1 (\{.*\})/);
    if (m) {
      try {
        const s = JSON.parse(m[1])?.code_review?.status;
        if (s && !DONE_STATES.includes(String(s).toLowerCase())) pending.push(`${login} review is ${s}`);
      } catch {}
    } else if (IN_PROGRESS.test(body)) pending.push(`${login} says its review is in progress`);
  }

  const inline = (snap.inline ?? [])
    .filter((c: any) => !isAgentText(c.user?.login ?? "", c.body, owner))
    .map((c: any) => ({ author: c.user?.login ?? "?", path: c.path, line: c.line ?? c.original_line ?? null, createdAt: c.created_at, body: trunc(c.body, 800) }));
  for (const c of snap.inline ?? []) {
    t(c.created_at);
    t(c.updated_at);
  }
  for (const c of inline) if (c.author.toLowerCase() !== owner.toLowerCase()) reviewers.add(c.author);
  for (const c of v.commits ?? []) t(c.committedDate);

  return {
    head: v.headRefOid ?? "",
    pending,
    failedChecks: failed,
    checks,
    lastActivity: times.length ? Math.max(...times) : 0,
    reviewers: [...reviewers],
    reviews,
    comments,
    inline,
  };
}

/** Exit 0 = everything finished and checks pass, 1 = finished with failing checks, 2 = timed out, 3 = PR not open. */
export async function prWait(jobId: string | undefined, repo: string, pr: number, cfg: Config): Promise<number> {
  const owner = cfg.owners[0];
  const P = cfg.prWait;
  const start = Date.now();
  const deadline = start + P.timeoutMinutes * 60_000;
  for (;;) {
    const vr = run(["gh", "pr", "view", String(pr), "--repo", repo, "--json", "state,url,headRefOid,reviewRequests,reviews,comments,statusCheckRollup,commits"]);
    if (vr.code === 0) {
      const view = JSON.parse(vr.stdout);
      const ir = run(["gh", "api", "--paginate", `repos/${repo}/pulls/${pr}/comments`, "--jq", ".[]"]);
      const inline = ir.code === 0 ? ir.stdout.split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
      const a = analyzePr({ view, inline }, owner);
      const now = Date.now();
      const waited = (now - start) / 60_000;
      const quiet = a.lastActivity ? (now - a.lastActivity) / 60_000 : Infinity;
      const settled = a.pending.length === 0 && waited >= P.minWaitMinutes && quiet >= P.settleMinutes;
      if (view.state !== "OPEN" || settled || now > deadline) {
        const result = view.state !== "OPEN" ? `pr-${String(view.state).toLowerCase()}` : settled ? (a.failedChecks.length ? "complete-with-failures" : "complete") : "timeout";
        const next =
          result === "complete" || result === "complete-with-failures"
            ? "All checks and reviews have finished. Read every finding below (and the full threads with gh if needed), address all substantive ones in ONE round, push once, then run pr-wait again. Merge only after a pr-wait that comes back complete with nothing left to fix."
            : result === "timeout"
              ? `Still pending after ${P.timeoutMinutes} min: ${a.pending.join("; ")}. Run pr-wait once more. If the same reviewers are still pending after that, say so in a PR comment and continue without them.`
              : "The PR is no longer open.";
        console.log(JSON.stringify({
          result, pr: view.url, head: a.head.slice(0, 7), waitedMinutes: Math.round(waited),
          pending: a.pending, failedChecks: a.failedChecks, checks: a.checks, reviewers: a.reviewers,
          reviews: a.reviews, comments: a.comments, inlineComments: a.inline, next,
        }, null, 2));
        if (view.state !== "OPEN") return 3;
        return settled ? (a.failedChecks.length ? 1 : 0) : 2;
      }
    }
    if (jobId) beat(jobId, undefined, true);
    await sleep(45_000);
  }
}
