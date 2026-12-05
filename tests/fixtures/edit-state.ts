// Exercises editState (src/store.ts): a CLI command's slow change to state.json (a repo scan, `gh` or git calls) that
// must not erase what locked writers save meanwhile. Runs on the scratch state folder in AGENT_HOME, for the same reason
// as state-update.ts, and prints what it saw as JSON for tests/store.test.ts. With "increment <n>" it only adds 1 to a
// counter n times under the lock, as the concurrent writer of the cross-process cases.
import { readFileSync, rmSync, statSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { PATHS } from "../../src/config";
import { editState, ensureDirs, loadState, saveState, updateState, type State } from "../../src/store";

if (!process.env.AGENT_HOME?.startsWith(tmpdir())) {
  console.error("edit-state: run only with AGENT_HOME set to a scratch folder");
  process.exit(2);
}
ensureDirs();

if (process.argv[2] === "increment") {
  for (let i = 0; i < Number(process.argv[3]); i++) updateState((s) => void (s.plansByDay.counter = (s.plansByDay.counter ?? 0) + 1));
  process.exit(0);
}

const out: Record<string, unknown> = {};
const CACHE = { at: "2026-12-05T00:00:00.000Z", repos: [] };
const seed = (s: State) => {
  rmSync(PATHS.state, { force: true });
  saveState(s);
};

// 1. A locked write made while fn runs survives, and fn's own change lands too. fn calling updateState also shows no
// lock is held while it runs: otherwise it would wait for the stale takeover (STATE_LOCK_STALE_MS).
{
  seed({ repos: { "o/a": {} }, plansByDay: {} });
  const t0 = Date.now();
  const returned = editState((s) => {
    updateState((w) => {
      w.repos["o/a"].lastPlanIssue = 7;
      w.repos["o/a"].cooldownUntil = "2026-12-05T06:00:00.000Z";
      w.plansByDay["2026-12-05"] = 1;
    });
    s.repoCache = CACHE;
    return "fn's result";
  });
  out.concurrent = { ms: Date.now() - t0, returned, state: loadState() };
}
// 2. Per-repo fields a command sets merge into repo entries another writer changed or added meanwhile.
{
  seed({ repos: { "o/a": { lastPlanIssue: 1 } }, plansByDay: {} });
  editState((s) => {
    updateState((w) => {
      w.repos["o/a"].cooldownUntil = "theirs";
      w.repos["o/b"] = { lastPlanIssue: 2 };
    });
    (s.repos["o/a"] ??= {}).labelsVersion = 3;
    (s.repos["o/b"] ??= {}).localSync = { status: "ok", detail: "up to date", at: "2026-12-05T00:00:00.000Z" };
  });
  out.perRepo = loadState().repos;
}
// 3. fn that changes nothing writes nothing: the file keeps its bytes and its (backdated) mtime.
{
  seed({ repos: { "o/a": { labelsVersion: 3 } }, plansByDay: {}, repoCache: CACHE });
  const old = new Date(Date.now() - 60_000);
  utimesSync(PATHS.state, old, old);
  const before = readFileSync(PATHS.state, "utf8");
  const mtime = statSync(PATHS.state).mtimeMs;
  editState((s) => void (s.repos["o/a"].labelsVersion = 3));
  out.unchanged = { same: readFileSync(PATHS.state, "utf8") === before, mtimeKept: statSync(PATHS.state).mtimeMs === mtime };
}
// 4. fn that throws saves nothing, even what it changed before throwing.
{
  seed({ repos: {}, plansByDay: { d: 1 } });
  const before = readFileSync(PATHS.state, "utf8");
  let threw = "";
  try {
    editState((s) => {
      s.repoCache = CACHE;
      s.plansByDay.d = 2;
      throw new Error("gh failed");
    });
  } catch (e) {
    threw = (e as Error).message;
  }
  out.threw = { threw, same: readFileSync(PATHS.state, "utf8") === before };
}
// 5. Cross-process: another process makes N locked writes while fn is slow. With editState none is lost; the old
// loadState / slow step / saveState pattern loses them all.
const N = 40;
const slowAcrossWriter = (save: (fn: (s: State) => void) => void) => {
  seed({ repos: {}, plansByDay: { counter: 0 } });
  let writer: ReturnType<typeof Bun.spawn> | undefined;
  save((s) => {
    // Started only now, once the copy is loaded, so none of its writes can land before.
    writer = Bun.spawn(["bun", import.meta.path, "increment", String(N)], { env: process.env, stderr: "pipe" });
    // The slow step: wait until the other process has made all its writes.
    const until = Date.now() + 20_000;
    while (loadState().plansByDay.counter !== N && Date.now() < until) Bun.sleepSync(10);
    s.repoCache = CACHE;
  });
  return writer!;
};
{
  const writer = slowAcrossWriter((fn) => editState(fn));
  const code = await writer.exited;
  const s = loadState();
  out.crossProcess = { code, counter: s.plansByDay.counter, repoCache: s.repoCache };
}
{
  const writer = slowAcrossWriter((fn) => {
    const s = loadState();
    fn(s);
    saveState(s);
  });
  const code = await writer.exited;
  const s = loadState();
  out.crossProcessUnlocked = { code, counter: s.plansByDay.counter, repoCache: s.repoCache };
}
console.log(JSON.stringify(out));
