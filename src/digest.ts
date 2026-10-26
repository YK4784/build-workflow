import { existsSync } from "node:fs";
import { PATHS, type Config } from "./config";
import { blockedByDecisions, isExcluded, openDecisions, pendingDecisions, renderDecisions, saveIndex } from "./decisions";
import { prsForHead, searchOpenIssues } from "./github";
import { syncProblem } from "./localsync";
import { describeProjection, fetchQuota, projectWeek } from "./quota";
import { ACTIVE, listJobs, loadState, readJson } from "./store";
import { readWebhook } from "./pump";

const ICON: Record<string, string> = { done: "✅", blocked: "⛔", failed: "❌", stalled: "💤", running: "🏃", launched: "🚀" };

/** Morning summary: what needs the owner first (blockers, then decisions to make), then what's ready to merge, then what happened. */
export async function digest(cfg: Config, hours = 24): Promise<string> {
  const since = Date.now() - hours * 3_600_000;
  const jobs = listJobs();
  const finished = jobs.filter((j) => j.finishedAt && Date.parse(j.finishedAt) >= since);
  const active = jobs.filter((j) => ACTIVE.includes(j.status));
  const search = (label: string) => cfg.owners.flatMap((o) => searchOpenIssues(o, label));
  const needs = search("agent:needs-human");
  const review = search("agent:review");
  const stacked = search("agent:stacked");
  const decisions = openDecisions(cfg);
  saveIndex(decisions);
  const waiting = blockedByDecisions(decisions);
  const quota = await fetchQuota(cfg);
  const status = readJson<Record<string, any>>(PATHS.status, {});

  const out: string[] = [`# 🤖 Agent digest — ${new Date().toISOString().slice(0, 16).replace("T", " ")}`, ""];
  if (existsSync(PATHS.paused)) out.push("> ⏸ **The pipeline is paused.** Run `agentctl resume` to restart it.", "");
  if (!readWebhook()) out.push("> ⚠️ **Not configured:** no webhook URL, so no jobs can launch.", "");

  const state = loadState();
  const localIssues = Object.entries(state.repos).filter(([, r]) => syncProblem(r.localSync));
  out.push(`## ⚠️ Needs you (${needs.length + localIssues.length})`);
  out.push(...needs.map((i) => {
    const on = waiting.get(`${i.repo.toLowerCase()}#${i.number}`);
    return `- [${i.repo}#${i.number}](${i.url}) ${i.title}${on ? ` — waiting on your decision ${on.map((n) => `#${n}`).join(", ")} below` : ""}`;
  }));
  for (const [slug, r] of localIssues) {
    const blocking = r.localSync!.status !== "behind-dirty";
    out.push(`- **${slug}** local checkout: ${r.localSync!.detail}${blocking ? " — agents skip this repo until it's fixed" : ""}`);
  }
  if (!needs.length && !localIssues.length) out.push("- nothing");
  out.push("");

  out.push(...renderDecisions(decisions));
  const pending = Object.entries(pendingDecisions()).filter(([r]) => !isExcluded(cfg, r));
  if (pending.length) {
    const n = pending.reduce((a, [, v]) => a + v.length, 0);
    out.splice(out.length - 1, 0, `_Agents are acting on ${n} answer(s) you already gave: ${pending.map(([r, v]) => `${r.split("/")[1]} (${v.map((d) => `#${d.number}`).join(", ")})`).join("; ")}._`);
  }

  const repos = [...new Set(stacked.map((i) => i.repo))].sort();
  out.push(`## 👀 Ready for your review`);
  for (const r of repos) {
    const pr = prsForHead(r, cfg.stackBranch, "open")[0];
    const n = stacked.filter((i) => i.repo === r).length;
    out.push(pr ? `- **${r}**: [${n} stacked improvement(s)](${pr.url}) — merge to land them` : `- **${r}**: ${n} stacked improvement(s) (umbrella PR not open yet)`);
  }
  for (const i of review) out.push(`- [${i.repo}#${i.number}](${i.url}) ${i.title} — agent PR waiting for you`);
  if (!repos.length && !review.length) out.push("- nothing");
  out.push("");

  out.push(`## Last ${hours}h (${finished.length} job(s) finished)`);
  out.push(...(finished.length
    ? finished.map((j) => `- ${ICON[j.status] ?? "•"} ${j.mode} **${j.repo}**${j.issue ? `#${j.issue}` : j.filedIssue ? ` → filed ${(j.filedIssues ?? [j.filedIssue]).map((n) => `#${n}`).join(", ")}` : ""}: ${j.summary ?? ""}`)
    : ["- no jobs finished"]), "");

  out.push(`## Running now (${active.length})`);
  out.push(...(active.length ? active.map((j) => `- ${ICON[j.status]} ${j.mode} **${j.repo}**${j.issue ? `#${j.issue}` : ""} (started ${j.createdAt.slice(11, 16)} UTC)`) : ["- idle"]), "");

  out.push(`## Capacity`);
  out.push(`- Quota: **${quota.state}** — ${quota.detail}`);
  out.push(`- Weekly projection: ${describeProjection(projectWeek(quota, state.quotaSamples, Date.now(), cfg), quota.week?.budget)}`);
  if (status.decision) out.push(`- Last pump decision (${String(status.at).slice(11, 16)} UTC): ${status.decision}`);
  return out.join("\n");
}
