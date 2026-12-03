import { existsSync, mkdirSync, readFileSync, rmdirSync, statSync } from "node:fs";
import { loadConfig, PATHS, type Config } from "./config";
import { pendingCounts, syncAnswers, urgentPending } from "./decisions";
import { comment, editLabels, ensureLabels, issueView, LABELS_VERSION, searchOpenIssues, type IssueRef } from "./github";
import { trackQuotaUnknown, trackStuckWorktrees } from "./faults";
import { describe } from "./jobs";
import { syncLocalCheckout, type LocalSync } from "./localsync";
import { describeProjection, fetchQuota, projectWeek, type QuotaView } from "./quota";
import { allRepos } from "./repos";
import { reconcileRoadmaps } from "./roadmap";
import { selectLaunches, type Launch } from "./select";
import { reconcileUmbrellas } from "./stack";
import { log, memAvailableMb } from "./sh";
import {
  ACTIVE, dayKey, describeWebhookError, ensureDirs, failedAttempts, listJobs, loadState, newJobId, recordWebhookFailure, repoState,
  saveJob, saveState, writeJson, type Job, type RepoInfo, type State,
} from "./store";
import { removeWorkspace, sweepWorktrees } from "./workspace";

export function readWebhook(): string | null {
  try {
    const url = readFileSync(PATHS.webhook, "utf8").trim();
    return url.startsWith("https://") ? url : null;
  } catch {
    return null;
  }
}

function acquireLock(): boolean {
  try {
    mkdirSync(PATHS.tickLock);
    return true;
  } catch {
    // A crashed tick can leave the lock behind; ticks never take 15 minutes.
    if (Date.now() - statSync(PATHS.tickLock).mtimeMs > 15 * 60_000) {
      rmdirSync(PATHS.tickLock);
      return acquireLock();
    }
    return false;
  }
}

export async function tick(opts: { dryRun?: boolean } = {}) {
  ensureDirs();
  if (!acquireLock()) return log("tick: another tick is running; skipping");
  try {
    // A worker that finishes mid-tick writes KICK; run another pass so its slot is refilled right away.
    for (let pass = 0; pass < 3; pass++) {
      const started = Date.now();
      await tickOnce(!!opts.dryRun);
      const kicked = existsSync(PATHS.kick) ? statSync(PATHS.kick).mtimeMs : 0;
      if (opts.dryRun || kicked < started) break;
    }
  } finally {
    rmdirSync(PATHS.tickLock);
  }
}

async function tickOnce(dryRun: boolean) {
  const cfg = loadConfig();
  const state = loadState();
  const now = Date.now();
  const status: Record<string, unknown> = { at: new Date(now).toISOString(), dryRun };
  const done = (decision: string) => {
    status.decision = decision;
    if (dryRun) console.log(JSON.stringify(status, null, 2));
    else {
      writeJson(PATHS.status, status);
      saveState(state);
    }
    log(`tick${dryRun ? " (dry run)" : ""}: ${decision}`);
  };

  if (!dryRun) {
    // Answers the owner wrote on decision issues on GitHub. Recorded even while paused (it only records),
    // and before selection, so the repo gets the next improvement turn.
    try {
      const got = syncAnswers(cfg, state);
      if (got.length) status.decisionsRecorded = got;
    } catch (e) {
      log(`decision sync failed: ${(e as Error).message}`);
    }
    // Finished jobs' worktrees that finish() or the reaper couldn't delete. Also while paused: it only cleans up.
    try {
      const swept = sweepWorktrees();
      for (const p of swept.removed) log(`sweep: removed leftover worktree ${p}`);
      for (const f of swept.failed) if (!state.stuckWorktrees?.some((s) => s.path === f.path)) log(`sweep: can't remove ${f.path} (${f.jobId}): ${f.error}`);
      trackStuckWorktrees(state, swept.failed, now);
    } catch (e) {
      log(`worktree sweep failed: ${(e as Error).message}`);
    }
  }
  if (existsSync(PATHS.paused) && !dryRun) return done("paused (agentctl resume to restart)");
  const webhook = readWebhook();
  if (!webhook && !dryRun) return done("not configured: no webhook URL in ~/.agent-workflow/secrets/webhook-url");
  if (!dryRun) reap(cfg, state, now);
  try {
    // Before the slot checks, so it runs while every worker is busy too.
    const fixed = reconcileUmbrellas(allRepos(cfg, state).filter((r) => r.eligible), cfg, dryRun);
    if (fixed.length) {
      status.umbrellas = fixed;
      if (!dryRun) for (const f of fixed) log(`umbrella: ${f}`);
    }
  } catch (e) {
    log(`umbrella check failed: ${(e as Error).message.split("\n")[0]}`);
  }
  try {
    // After the umbrella check, so issues it just closed show as done.
    const roadmaps = reconcileRoadmaps(allRepos(cfg, state).filter((r) => r.eligible).map((r) => r.slug), dryRun);
    if (roadmaps.length) {
      status.roadmaps = roadmaps;
      if (!dryRun) for (const r of roadmaps) log(`roadmap: ${r}`);
    }
  } catch (e) {
    log(`roadmap check failed: ${(e as Error).message.split("\n")[0]}`);
  }

  const jobs = listJobs();
  const active = jobs.filter((j) => ACTIVE.includes(j.status));
  const quota = await fetchQuota(cfg, now);
  trackQuotaUnknown(state, quota.state, now);
  const projection = projectWeek(quota, now);
  const mem = memAvailableMb();
  const limit = Math.min(cfg.maxWorkers, quota.maxWorkers);
  // Free memory is read once per tick, so don't start more workers than it can hold above the floor.
  const memSlots = Math.max(1, Math.floor((mem - cfg.minFreeMemMb) / (cfg.memPerWorkerMb ?? 500)));
  const slots = Math.min(limit - active.length, memSlots);
  Object.assign(status, { quota, projection: describeProjection(projection, quota.week?.budget), memMb: mem, limit, memSlots, slots, active: active.map(describe) });
  if (slots <= 0)
    return done(quota.state === "exhausted" ? `quota exhausted, waiting: ${quota.detail}` : cfg.maxWorkers <= 0 ? "maxWorkers is 0, so nothing launches" : "all worker slots busy");
  if (mem < cfg.minFreeMemMb) return done(`low memory: ${mem} MB free (< ${cfg.minFreeMemMb})`);

  const repos = allRepos(cfg, state).filter((r) => r.eligible);
  const search = (label: string): IssueRef[] => cfg.owners.flatMap((o) => searchOpenIssues(o, label));
  const ready = search("agent:ready");
  const improvements = search("agent:improvement");
  const stacked = search("agent:stacked");
  const pausedRepos = new Set(search("agent:paused").filter((i) => i.labels.includes("agent:vision")).map((i) => i.repo.toLowerCase()));
  const planBlocked = new Set<string>();
  const blockedRepos = new Set<string>();
  const synced = new Map<string, LocalSync>();
  const select = () =>
    selectLaunches({ cfg, now, slots, repos, jobs, ready, improvements, stacked, pausedRepos, planBlocked, blockedRepos, planAllowed: projection.planAllowed, answered: pendingCounts(), answeredUrgent: urgentPending(), state });

  // Pick launches, re-selecting whenever a candidate turns out to be unusable:
  //  - a plan whose repo's last filed improvement isn't stacked/closed yet (GitHub search can lag), or
  //  - a repo whose local checkout in grindDir can't be brought in sync with origin.
  let sel = select();
  for (let i = 0; i < repos.length * 2 + 2; i++) {
    let retry = false;
    const plan = sel.launches.find((l) => l.mode === "plan");
    const last = plan && state.repos[plan.repo]?.lastPlanIssue;
    if (plan && last) {
      const v = issueView(plan.repo, last);
      if (v && v.state === "OPEN" && !v.labels.includes("agent:stacked")) {
        planBlocked.add(plan.repo.toLowerCase());
        retry = true;
      }
    }
    for (const l of retry ? [] : sel.launches) {
      const k = l.repo.toLowerCase();
      if (synced.has(k)) continue;
      // Local first: if the owner's checkout is ahead, push it; if behind, pull it. Dry runs only check.
      const res = syncLocalCheckout(repos.find((r) => r.slug === l.repo)!, cfg, dryRun);
      synced.set(k, res);
      if (!dryRun) repoState(state, l.repo).localSync = { status: res.status, detail: res.detail, at: new Date().toISOString() };
      if (!["in-sync", "no-local"].includes(res.status)) log(`local checkout ${l.repo}: ${res.status} — ${res.detail}`);
      if (res.blocking) {
        blockedRepos.add(k);
        retry = true;
        break;
      }
    }
    if (!retry) break;
    sel = select();
  }
  Object.assign(status, {
    pipelineEmpty: sel.pipelineEmpty,
    planAllowed: projection.planAllowed,
    queue: { ready: ready.length, improvements: improvements.length, stacked: stacked.length, pausedRepos: [...pausedRepos] },
    localSync: Object.fromEntries([...synced].map(([k, v]) => [k, `${v.status}: ${v.detail}`])),
    launches: sel.launches,
  });
  if (dryRun) return done(sel.launches.length ? `would launch ${sel.launches.length}` : "nothing to launch");
  const { launched, held } = await launchAll(cfg, state, sel.launches, quota, webhook!, repos);
  for (const d of Object.keys(state.plansByDay)) if (Date.parse(d) < now - 14 * 86_400_000) delete state.plansByDay[d];
  const idleWhy = !sel.pipelineEmpty || projection.planAllowed
    ? ""
    : Number.isNaN(projection.projectedPct)
      ? ` (queue empty; no new improvement ideas without a fresh quota reading: ${quota.detail})`
      : " (queue empty; no new improvement ideas while the week is on track to run out early)";
  const refused = held >= 0 && state.webhookError ? `the webhook refused a launch (${describeWebhookError(state.webhookError)})${held ? `; ${held} more held for the next tick` : ""}` : "";
  if (refused) status.webhookError = state.webhookError;
  done(launched ? `launched ${launched} job(s)${refused ? `; ${refused}` : ""}` : refused || (sel.launches.length ? "launch failed" : `nothing to launch${idleWhy}`));
}

/** What launching talks to outside the pump: the webhook POST and GitHub labels. Tests swap these out. */
export type LaunchIO = {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  editLabels: typeof editLabels;
  ensureLabels: typeof ensureLabels;
};
const realIO: LaunchIO = { fetch: (url, init) => fetch(url, init), editLabels, ensureLabels };

/**
 * Launch in order, stopping at the first launch the webhook refuses: a dead webhook refuses the rest too, and each
 * try would add and remove agent:working on an issue for nothing. The next tick tries again.
 * `held` is how many launches were left out after a refusal, or -1 when none was refused.
 */
export async function launchAll(cfg: Config, state: State, launches: Launch[], quota: QuotaView, webhook: string, repos: RepoInfo[], io: LaunchIO = realIO) {
  let launched = 0;
  for (const [i, l] of launches.entries()) {
    const r = await launch(cfg, state, l, quota, webhook, repos, io);
    if (r === "launched") launched++;
    if (r === "webhook-failed") return { launched, held: launches.length - i - 1 };
  }
  return { launched, held: -1 };
}

/** Keep any URL, and above all the secret webhook URL, out of what is stored and logged. */
function scrubUrls(text: string, webhook: string): string {
  return text.split(webhook).join("<webhook>").replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, "<url>").replace(/\s+/g, " ").trim().slice(0, 200);
}

/** The short reason a webhook gave, e.g. "hook_not_found" from {"error":"hook_not_found"}. */
function webhookReason(body: string): string {
  try {
    const j = JSON.parse(body);
    if (typeof j?.error === "string") return j.error;
  } catch {}
  return body;
}

export async function launch(cfg: Config, state: State, l: Launch, quota: QuotaView, webhook: string, repos: RepoInfo[], io: LaunchIO = realIO): Promise<"launched" | "webhook-failed" | "failed"> {
  const repo = repos.find((r) => r.slug === l.repo)!;
  const rs = repoState(state, repo.slug);
  const now = new Date().toISOString();
  if (rs.labelsVersion !== LABELS_VERSION) {
    io.ensureLabels(repo.slug);
    rs.labelsVersion = LABELS_VERSION;
  }
  const prior = l.issue ? failedAttempts(listJobs(), repo.slug, l.issue) : 0;
  const job: Job = {
    id: newJobId(l.mode, repo.slug, l.issue),
    mode: l.mode,
    repo: repo.slug,
    issue: l.issue,
    title: l.title,
    defaultBranch: repo.defaultBranch,
    status: "launched",
    attempt: prior + 1,
    quotaState: quota.state,
    teamAllowed: quota.teamAllowed,
    codexReview: quota.codexReview,
    createdAt: now,
    notes: [`${now} launched: ${l.reason}${l.title ? ` — ${l.title}` : ""}`],
  };
  saveJob(job);
  // Set once the POST is sent: only a failure from there on means the webhook refused the launch.
  let posting = false;
  let httpStatus: number | null = null;
  let reason = "";
  try {
    if (l.issue) io.editLabels(repo.slug, l.issue, ["agent:working"]);
    posting = true;
    const res = await io.fetch(webhook, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ job_id: job.id }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      httpStatus = res.status;
      reason = scrubUrls(webhookReason(await res.text().catch(() => "")), webhook);
      throw new Error(`webhook HTTP ${res.status}: ${reason}`);
    }
    // Only a launch T3 accepted uses up the repo's plan turn and a slot of the daily plan cap.
    if (l.mode === "plan") {
      rs.lastPlannedAt = now;
      state.plansByDay[dayKey()] = (state.plansByDay[dayKey()] ?? 0) + 1;
    }
    delete state.webhookError;
    log(`launched ${job.id} (${l.reason})`);
    return "launched";
  } catch (e) {
    const msg = scrubUrls((e as Error).message, webhook);
    // A POST that failed before any thread existed isn't an attempt (failedAttempts skips it).
    Object.assign(job, { status: "failed", finishedAt: new Date().toISOString(), summary: `launch failed: ${msg}`, ...(posting ? { launchFailed: true } : {}) });
    saveJob(job);
    if (posting) recordWebhookFailure(state, webhook, httpStatus, httpStatus ? reason : msg);
    try {
      if (l.issue) io.editLabels(repo.slug, l.issue, [], ["agent:working"]);
    } catch (e2) {
      log(`launch of ${job.id}: label cleanup failed: ${(e2 as Error).message}`);
    }
    log(`launch of ${job.id} failed: ${msg}`);
    return posting ? "webhook-failed" : "failed";
  }
}

/** What reaping talks to outside the pump: GitHub labels and comments, and the job's worktrees. Tests swap these out. */
export type ReapIO = {
  editLabels: typeof editLabels;
  comment: typeof comment;
  removeWorkspace: typeof removeWorkspace;
};
const realReapIO: ReapIO = { editLabels, comment, removeWorkspace };

/** Mark jobs whose thread never started or stopped heartbeating as stalled, and free their issues. */
export function reap(cfg: Config, state: State, now: number, io: ReapIO = realReapIO) {
  for (const job of listJobs().filter((j) => ACTIVE.includes(j.status))) {
    // A plan job waiting on its council can't beat; council-check gave it a lease.
    const hb = Math.max(Date.parse(job.heartbeatAt ?? job.startedAt ?? job.createdAt), job.councilUntil ? Date.parse(job.councilUntil) : 0);
    let reason: string | null = null;
    if (job.status === "launched" && now - Date.parse(job.createdAt) > cfg.launchTimeoutMinutes * 60_000)
      reason = `its thread never started within ${cfg.launchTimeoutMinutes} min`;
    if (job.status === "running" && now - hb > cfg.staleMinutes * 60_000)
      reason = `no heartbeat for ${cfg.staleMinutes} min${job.councilUntil ? "; its council members may still be running" : ""}`;
    if (!reason) continue;
    Object.assign(job, { status: "stalled", finishedAt: new Date(now).toISOString(), summary: reason });
    saveJob(job);
    try {
      io.removeWorkspace(job);
    } catch (e) {
      // The pump's sweep retries it every tick, and reports it if it stays stuck.
      log(`reap ${job.id}: workspace removal failed: ${(e as Error).message}`);
    }
    if (job.mode === "plan") repoState(state, job.repo).cooldownUntil = new Date(now + cfg.planCooldownHours * 3_600_000).toISOString();
    if (job.issue) {
      const fails = failedAttempts(listJobs(), job.repo, job.issue);
      try {
        if (fails >= cfg.maxAttempts) {
          io.editLabels(job.repo, job.issue, ["agent:needs-human"], ["agent:working"]);
          io.comment(job.repo, job.issue, `🤖 Agent job \`${job.id}\` stalled (${reason}). That was attempt ${fails} of ${cfg.maxAttempts}, so the pipeline has stopped retrying. Remove \`agent:needs-human\` to let it try again.`);
        } else {
          io.editLabels(job.repo, job.issue, [], ["agent:working"]);
          io.comment(job.repo, job.issue, `🤖 Agent job \`${job.id}\` stalled (${reason}). It will be retried.`);
        }
      } catch (e) {
        log(`reap ${job.id}: label update failed: ${(e as Error).message}`);
      }
    }
    log(`reaped ${job.id}: ${reason}`);
  }
}
