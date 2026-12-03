// Runs the pump's launch path against fake webhooks and fake GitHub labels, on the scratch state folder in
// AGENT_HOME, and prints what it saw as JSON for tests/pump.test.ts. It is a separate process because PATHS is
// fixed when src/config is first imported, and bun test shares modules between test files.
import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PATHS, readConfig } from "../../src/config";
import { LABELS_VERSION } from "../../src/github";
import { launchAll, type LaunchIO } from "../../src/pump";
import type { QuotaView } from "../../src/quota";
import type { Launch } from "../../src/select";
import { dayKey, ensureDirs, listJobs, saveJob, type RepoInfo, type State } from "../../src/store";

if (!process.env.AGENT_HOME?.startsWith(tmpdir())) {
  console.error("pump-launch: run only with AGENT_HOME set to a scratch folder");
  process.exit(2);
}

ensureDirs();
const URL_A = "https://hooks.example.test/secret-token-a";
const URL_B = "https://hooks.example.test/secret-token-b";
const cfg = readConfig(undefined, null, null);
const quota: QuotaView = { state: "normal", maxWorkers: 3, teamAllowed: false, codexReview: true, detail: "test" };
const repo = (slug: string): RepoInfo => ({ slug, localPath: `/x/${slug}`, defaultBranch: "main", hasWorkflows: false, pushedAt: "", eligible: true });
const repos = ["o/a", "o/b", "o/c"].map(repo);
const state: State = { repos: Object.fromEntries(repos.map((r) => [r.slug, { labelsVersion: LABELS_VERSION }])), plansByDay: {} };
const impl = (repo: string, issue: number): Launch => ({ mode: "implement", repo, issue, title: `i${issue}`, reason: "filed improvement" });
const plan = (repo: string): Launch => ({ mode: "plan", repo, reason: "pipeline empty: improvement turn" });

type Answer = number | "throw";
function io(answers: Answer[], opts: { labelsThrow?: boolean } = {}) {
  const posts: string[] = [];
  const labels: string[] = [];
  const fake: LaunchIO = {
    fetch: async (url) => {
      posts.push(url === URL_A ? "A" : url === URL_B ? "B" : "?");
      const a = answers.shift() ?? 200;
      if (a === "throw") throw new Error(`Unable to connect to ${url}: ECONNREFUSED`);
      return new Response(a === 404 ? '{"error":"hook_not_found"}' : "{}", { status: a });
    },
    editLabels: (repo, n, add, remove = []) => {
      if (opts.labelsThrow && add.length) throw new Error("label edit failed: gh down");
      labels.push(`${repo}#${n} +${add.join(",")} -${remove.join(",")}`);
    },
    ensureLabels: () => {},
  };
  return { fake, posts, labels };
}
const snap = () => ({
  webhookError: state.webhookError ? { ...state.webhookError } : null,
  lastPlannedAt: state.repos["o/c"].lastPlannedAt ?? null,
  plansToday: state.plansByDay[dayKey()] ?? 0,
});
const out: Record<string, unknown> = {};

// 1. A dead webhook: the first launch is refused, so nothing after it is tried.
{
  const t = io([404]);
  const r = await launchAll(cfg, state, [impl("o/a", 1), impl("o/b", 2), plan("o/c")], quota, URL_A, repos, t.fake);
  out.deadWebhook = { result: r, posts: t.posts, labels: t.labels, ...snap() };
}
// 2. A plan launch refused: no plan turn or plan-cap slot is used up. Failures add up.
{
  const t = io([404]);
  const r = await launchAll(cfg, state, [plan("o/c")], quota, URL_A, repos, t.fake);
  out.planRefused = { result: r, posts: t.posts, ...snap() };
}
// 3. A network error is a webhook failure too, and the URL in its message is not kept.
{
  const t = io(["throw"]);
  const r = await launchAll(cfg, state, [impl("o/b", 2)], quota, URL_A, repos, t.fake);
  out.networkError = { result: r, ...snap() };
}
// 4. A label edit that fails before the POST is an ordinary failed launch: it counts, and the webhook is not blamed.
{
  const before = state.webhookError?.count;
  const t = io([], { labelsThrow: true });
  const r = await launchAll(cfg, state, [impl("o/b", 3), impl("o/a", 4)], quota, URL_A, repos, t.fake);
  out.labelsFailed = { result: r, posts: t.posts, countBefore: before, ...snap() };
}
// 5. The owner recreated the webhook: a failure there starts a new count.
{
  const t = io([404]);
  await launchAll(cfg, state, [impl("o/a", 5)], quota, URL_B, repos, t.fake);
  out.newUrl = snap();
}
// 6. A successful launch clears the error and uses up the plan turn.
{
  const t = io([200, 200]);
  const r = await launchAll(cfg, state, [impl("o/a", 1), plan("o/c")], quota, URL_B, repos, t.fake);
  out.recovered = { result: r, posts: t.posts, ...snap() };
}
// 7. Attempts: issue o/a#1 had a refused launch (1) and then a real launch, which was attempt 1. A real failure counts.
{
  const real = listJobs().find((j) => j.repo === "o/a" && j.issue === 1 && j.status === "launched")!;
  saveJob({ ...real, status: "failed", finishedAt: new Date().toISOString() });
  const t = io([200]);
  await launchAll(cfg, state, [impl("o/a", 1)], quota, URL_B, repos, t.fake);
  // o/b#3's label edit failed before the POST (4): that one is an attempt.
  const t2 = io([200]);
  await launchAll(cfg, state, [impl("o/b", 3)], quota, URL_B, repos, t2.fake);
}
out.jobs = listJobs().map((j) => ({ issue: j.issue, mode: j.mode, status: j.status, attempt: j.attempt, launchFailed: j.launchFailed ?? false, summary: j.summary ?? "" }));
out.stored = [
  ...listJobs().map((j) => JSON.stringify(j)),
  JSON.stringify(state),
  existsSync(join(PATHS.logs, "pump.log")) ? readFileSync(join(PATHS.logs, "pump.log"), "utf8") : "",
].join("\n");
console.log(JSON.stringify(out));
