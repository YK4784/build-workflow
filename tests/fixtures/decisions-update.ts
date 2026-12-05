// Exercises the decisions.json lock (updateJson in src/store.ts, used by recordAnswer and settleDecisions in
// src/decisions.ts) on the scratch state folder in AGENT_HOME, and prints what it saw as JSON for
// tests/decisions-lock.test.ts. A separate process so the concurrent writers below are real processes, like a tick
// recording an owner answer and a plan job's `job finish`. With the arguments "write <p> <n>" it only records n answers
// and settles n decisions, each in a repo of its own, for the concurrency test.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { decisionsLockPath } from "../../src/config";
import { recordAnswer, settleDecisions, type Recorded } from "../../src/decisions";
import { updateJson } from "../../src/store";

const HOME = process.env.AGENT_HOME ?? "";
if (!HOME.startsWith(tmpdir())) {
  console.error("decisions-update: run only with AGENT_HOME set to a scratch folder");
  process.exit(2);
}
mkdirSync(HOME, { recursive: true });
const LOG = join(HOME, "decisions.json");
const LOCK = decisionsLockPath();
type Log = { repos: Record<string, { decidedAt: string; decided: Recorded[] }> };
const read = (): Log => JSON.parse(readFileSync(LOG, "utf8"));
const answer = (n: number, a = "A: Yes.") => ({ number: n, question: "Ship it?", answer: a });
const leftovers = () => readdirSync(HOME).filter((f) => f.startsWith("decisions.") && f !== "decisions.json");

if (process.argv[2] === "write") {
  const [p, n] = [process.argv[3], Number(process.argv[4])];
  for (let i = 0; i < n; i++) {
    recordAnswer(`o/a${p}-${i}`, answer(1));
    const r = settleDecisions(`o/s${p}-${i}`, [1], `job-${p}`);
    if (r.handled.length !== 1) throw new Error(`settle o/s${p}-${i}: ${JSON.stringify(r)}`);
  }
  process.exit(0);
}

const out: Record<string, unknown> = {};
const old = () => new Date(Date.now() - 60_000);
// Each scenario starts without a lock, so one that leaves its lock behind (reported in its leftovers) doesn't break the next.
const fresh = () => rmSync(LOCK, { recursive: true, force: true });

// 1. A plain answer and a plain settle: applied, written, the return value as before, no lock or temp file left.
{
  recordAnswer("o/x", answer(7));
  const settled = settleDecisions("o/x", [7], "job-1");
  const again = settleDecisions("o/x", [7], "job-2"); // already handled: nothing left to settle
  const missing = settleDecisions("o/none", [1], "job-3"); // no answers for the repo: nothing written
  // The same answer again (decide retried after the close failed) needs no lock: it returns at once even while another
  // process holds one, and leaves the file as it is.
  const before = readFileSync(LOG, "utf8");
  mkdirSync(LOCK);
  const t0 = Date.now();
  recordAnswer("o/x", answer(7));
  const sameAnswer = { ms: Date.now() - t0, unchanged: readFileSync(LOG, "utf8") === before };
  rmSync(LOCK, { recursive: true, force: true });
  out.plain = { settled, again, missing, sameAnswer, onDisk: read().repos["o/x"].decided, repos: Object.keys(read().repos), leftovers: leftovers() };
}
// 2. A lock left behind by a crashed process is taken over.
{
  fresh();
  mkdirSync(LOCK);
  utimesSync(LOCK, old(), old());
  const t0 = Date.now();
  recordAnswer("o/x", answer(8));
  out.stale = { ms: Date.now() - t0, onDisk: read().repos["o/x"].decided.map((d) => d.number), leftovers: leftovers() };
}
// 3. A lock another process holds right now is waited for, not broken.
{
  fresh();
  mkdirSync(LOCK);
  const holder = Bun.spawn(["bash", "-c", `sleep 0.3; rmdir '${LOCK}'`]);
  const t0 = Date.now();
  const settled = settleDecisions("o/x", [8], "job-4");
  await holder.exited;
  out.held = { ms: Date.now() - t0, settled, handledBy: read().repos["o/x"].decided.find((d) => d.number === 8)?.handledBy, leftovers: leftovers() };
}
// 4. Four processes each recording 25 answers and settling 25 decisions at the same time: no update is lost.
// 4b. The same, starting from a stale lock that all four see at once.
async function concurrent(staleLock: boolean) {
  const seeded: Log = { repos: {} };
  for (let p = 0; p < 4; p++) for (let i = 0; i < 25; i++) {
    seeded.repos[`o/s${p}-${i}`] = { decidedAt: "2026-12-01T00:00:00.000Z", decided: [{ ...answer(1), at: "2026-12-01T00:00:00.000Z" }] };
  }
  writeFileSync(LOG, JSON.stringify(seeded));
  fresh();
  if (staleLock) {
    mkdirSync(LOCK);
    utimesSync(LOCK, old(), old());
  }
  const procs = Array.from({ length: 4 }, (_, p) => Bun.spawn(["bun", import.meta.path, "write", String(p), "25"], { env: process.env, stderr: "pipe" }));
  const codes = await Promise.all(procs.map((p) => p.exited));
  const errors = (await Promise.all(procs.map((p) => new Response(p.stderr).text()))).filter(Boolean);
  const repos = Object.entries(read().repos);
  const answered = repos.filter(([k, v]) => k.startsWith("o/a") && v.decided[0]?.answer === "A: Yes.").length;
  const settled = repos.filter(([k, v]) => k.startsWith("o/s") && v.decided[0]?.handledAt).length;
  return { codes, errors, answered, settled, leftovers: leftovers() };
}
out.concurrent = await concurrent(false);
out.concurrentStale = await concurrent(true);
// 5. A writer that stalled past the stale limit while someone else took its lock over, wrote and still holds it:
// it neither writes its out-of-date copy nor removes the other's lock, but waits and applies its change again.
{
  fresh();
  writeFileSync(LOG, JSON.stringify({ repos: {} }));
  let calls = 0;
  let t0 = 0;
  let waitedMs = 0;
  updateJson<Log>(LOG, LOCK, { repos: {} }, (dl) => {
    calls++;
    if (calls === 1) {
      rmSync(LOCK, { recursive: true, force: true });
      mkdirSync(LOCK);
      writeFileSync(join(LOCK, "owner"), "someone-else");
      writeFileSync(LOG, JSON.stringify({ repos: { "o/theirs": { decidedAt: "t", decided: [] } } }));
      Bun.spawn(["bash", "-c", `sleep 0.3; rm -rf '${LOCK}'`]);
      t0 = Date.now();
    } else waitedMs = Date.now() - t0;
    dl.repos["o/ours"] = { decidedAt: "t", decided: [] };
  });
  out.overran = { calls, waitedMs, repos: Object.keys(read().repos).sort(), leftovers: leftovers() };
}
// 6. A missing decisions.json is created from the fallback, which the update doesn't change for the next caller.
{
  rmSync(LOG);
  const fallback: Log = { repos: {} };
  updateJson<Log>(LOG, LOCK, fallback, (dl) => void (dl.repos["o/new"] = { decidedAt: "t", decided: [] }));
  out.created = { repos: Object.keys(read().repos), fallback, leftovers: leftovers() };
}
out.lockGone = !existsSync(LOCK);
console.log(JSON.stringify(out));
