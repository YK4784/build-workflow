import { existsSync } from "node:fs";
import { PATHS, searchScopes, type Config } from "./config";
import { ownerAttention, type Attention } from "./attention";
import { faultsFrom, type PipelineFault } from "./faults";
import { isExcluded, openDecisions, pendingDecisions, renderDecisions, saveIndex } from "./decisions";
import { openUmbrella, searchOpenIssues, type IssueRef } from "./github";
import { readCiBlocked, recentCiBlocked } from "./prwait";
import { freshRepoStates } from "./localsync";
import { describeProjection, fetchQuota, projectWeek, type QuotaView } from "./quota";
import { ACTIVE, activeWebhookError, describeWebhookError, listJobs, loadState, readJson, type WebhookError } from "./store";
import { readWebhook } from "./pump";
import { t3PruneLine } from "./t3prune";

const ICON: Record<string, string> = { done: "✅", blocked: "⛔", failed: "❌", stalled: "💤", running: "🏃", launched: "🚀" };

/** The digest's top banner while the worker webhook refuses launches (activeWebhookError), or nothing. */
export function webhookBanner(e: WebhookError | null): string[] {
  if (!e) return [];
  return [`> 🚨 **The worker webhook is refusing launches:** ${describeWebhookError(e)}. No jobs can start until it's fixed: recreate the Agent job webhook from the control thread (\`t3/recreate-agent-job.md\`).`, ""];
}

/** The digest's "Needs you" lines for pipeline faults (src/faults.ts), listed before the repo items. */
export function faultLines(faults: PipelineFault[]): string[] {
  return faults.map((f) => `- 🛠 **Pipeline: ${f.title}.** ${f.detail}. ${f.action}.`);
}

/** The digest's "Needs you" lines for stuck stacks: umbrella attention items with `stuck` set (ownerAttention). */
export function stuckLines(items: Attention[]): string[] {
  return items.filter((a) => a.stuck?.length).map((a) =>
    `- **${a.repo}**: ${a.url ? `[umbrella PR #${a.number}](${a.url})` : "the stack"} is stuck: ${a.detail}. ${a.action}.`);
}

/**
 * Everything the digest reads from outside: job records, state and status, GitHub, the decision log and index, the
 * quota dashboard, the webhook file, the pause marker, pr-wait's CI-block record, local checkouts and the clock.
 * Tests swap these out (tests/digest.test.ts).
 */
export type DigestIO = {
  now: () => number;
  listJobs: typeof listJobs;
  searchOpenIssues: (scope: string, label: string) => IssueRef[];
  openDecisions: typeof openDecisions;
  saveIndex: typeof saveIndex;
  pendingDecisions: () => ReturnType<typeof pendingDecisions>;
  fetchQuota: (cfg: Config, nowMs: number) => Promise<QuotaView>;
  readStatus: () => Record<string, any>;
  loadState: typeof loadState;
  readWebhook: typeof readWebhook;
  isPaused: () => boolean;
  openUmbrella: typeof openUmbrella;
  readCiBlocked: typeof readCiBlocked;
  freshRepoStates: typeof freshRepoStates;
};

export const realDigestIO: DigestIO = {
  now: () => Date.now(),
  listJobs,
  searchOpenIssues: (scope, label) => searchOpenIssues(scope, label),
  openDecisions,
  saveIndex,
  pendingDecisions: () => pendingDecisions(),
  fetchQuota: (cfg, nowMs) => fetchQuota(cfg, nowMs),
  readStatus: () => readJson<Record<string, any>>(PATHS.status, {}),
  loadState,
  readWebhook,
  isPaused: () => existsSync(PATHS.paused),
  openUmbrella,
  readCiBlocked,
  freshRepoStates,
};

/** Morning summary: what needs the owner first (blockers, then decisions to make), then what's ready to merge, then what happened. */
export async function digest(cfg: Config, hours = 24, io: DigestIO = realDigestIO): Promise<string> {
  const now = io.now();
  const since = now - hours * 3_600_000;
  const jobs = io.listJobs();
  const finished = jobs.filter((j) => j.finishedAt && Date.parse(j.finishedAt) >= since);
  const active = jobs.filter((j) => ACTIVE.includes(j.status));
  const search = (label: string) => searchScopes(cfg).flatMap((s) => io.searchOpenIssues(s, label));
  const needs = search("agent:needs-human");
  const review = search("agent:review");
  const stacked = search("agent:stacked");
  const decisions = io.openDecisions(cfg);
  io.saveIndex(decisions);
  const quota = await io.fetchQuota(cfg, now);
  const status = io.readStatus();

  const out: string[] = [`# 🤖 Agent digest — ${new Date(now).toISOString().slice(0, 16).replace("T", " ")}`, ""];
  if (io.isPaused()) out.push("> ⏸ **The pipeline is paused.** Run `agentctl resume` to restart it.", "");
  const webhook = io.readWebhook();
  const state = io.loadState();
  if (!webhook) out.push("> ⚠️ **Not configured:** no webhook URL, so no jobs can launch.", "");
  out.push(...webhookBanner(activeWebhookError(state, webhook)));

  const attention = ownerAttention({
    needs, review, stacked, decisions, repoStates: io.freshRepoStates(state.repos, state.repoCache?.repos ?? [], cfg, new Date(now)),
    ciBlocked: recentCiBlocked(io.readCiBlocked(), now),
    umbrellaFor: (repo) => io.openUmbrella(repo, cfg.stackBranch),
    excluded: (repo) => isExcluded(cfg, repo),
    stackCap: cfg.maxStackedPerRepo,
    now,
  });
  const of = <K extends Attention["kind"]>(kind: K) => attention.filter((a) => a.kind === kind);
  const stuck = of("umbrella").filter((a) => a.stuck);
  const needsYou = [...of("needs-human"), ...of("local-checkout"), ...of("ci-blocked")];
  const faults = faultsFrom(status, state, jobs, now, hours);
  out.push(`## ⚠️ Needs you (${faults.length + needsYou.length + stuck.length})`, ...faultLines(faults));
  for (const a of needsYou) {
    out.push(a.kind === "needs-human"
      ? `- [${a.repo}#${a.number}](${a.url}) ${a.title}${a.waitingOn ? ` — waiting on your decision ${a.waitingOn.map((n) => `#${n}`).join(", ")} below` : ""}`
      : a.kind === "ci-blocked"
        ? `- **${a.repo}**: ${a.title}. ${a.detail}${a.url ? ` ([PR #${a.number}](${a.url}))` : ""}. ${a.action}.`
        : `- **${a.repo}** local checkout: ${a.detail}${a.blocking ? " — agents skip this repo until it's fixed" : ""}`);
  }
  out.push(...stuckLines(stuck));
  if (!faults.length && !needsYou.length && !stuck.length) out.push("- nothing");
  out.push("");

  out.push(...renderDecisions(decisions));
  const pending = Object.entries(io.pendingDecisions()).filter(([r]) => !isExcluded(cfg, r));
  if (pending.length) {
    const n = pending.reduce((a, [, v]) => a + v.length, 0);
    out.splice(out.length - 1, 0, `_Agents are acting on ${n} answer(s) you already gave: ${pending.map(([r, v]) => `${r.split("/")[1]} (${v.map((d) => `#${d.number}`).join(", ")})`).join("; ")}._`);
  }

  out.push(`## 👀 Ready for your review`);
  for (const a of of("umbrella")) out.push(a.url ? `- **${a.repo}**: [${a.title}](${a.url}) — merge to land them` : `- **${a.repo}**: ${a.title} (umbrella PR not open yet)`);
  for (const a of of("review")) out.push(`- [${a.repo}#${a.number}](${a.url}) ${a.title} — agent PR waiting for you`);
  if (!of("umbrella").length && !of("review").length) out.push("- nothing");
  out.push("");

  out.push(`## Last ${hours}h (${finished.length} job(s) finished)`);
  out.push(...(finished.length
    ? finished.map((j) => `- ${ICON[j.status] ?? "•"} ${j.mode} **${j.repo}**${j.issue ? `#${j.issue}` : j.filedIssue ? ` → filed ${(j.filedIssues ?? [j.filedIssue]).map((n) => `#${n}`).join(", ")}` : ""}: ${j.summary ?? ""}`)
    : ["- no jobs finished"]), "");

  out.push(`## Running now (${active.length})`);
  out.push(...(active.length ? active.map((j) => `- ${ICON[j.status]} ${j.mode} **${j.repo}**${j.issue ? `#${j.issue}` : ""} (started ${j.createdAt.slice(11, 16)} UTC)`) : ["- idle"]), "");

  out.push(`## Capacity`);
  out.push(`- Quota: **${quota.state}** — ${quota.detail}`);
  out.push(`- Weekly projection: ${describeProjection(projectWeek(quota, now), quota.week?.budget)}`);
  const pruned = t3PruneLine(cfg, state, now, hours);
  if (pruned) out.push(pruned);
  if (status.decision) out.push(`- Last pump decision (${String(status.at).slice(11, 16)} UTC): ${status.decision}`);
  return out.join("\n");
}
