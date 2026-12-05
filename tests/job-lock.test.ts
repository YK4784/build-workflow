import { beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { REPO_ROOT } from "../src/config";

// The job-record writers run for real, racing each other from separate processes (tests/fixtures/job-update.ts), on a
// scratch state folder: a worker's heartbeat loop against its finish, and against the pump's reaper.
describe("job record updates", () => {
  let out: Record<string, any>;
  beforeAll(() => {
    const p = Bun.spawnSync(["bun", join(REPO_ROOT, "tests", "fixtures", "job-update.ts")], {
      env: { ...process.env, AGENT_HOME: mkdtempSync(join(tmpdir(), "job-lock-test-")) }, stdout: "pipe", stderr: "pipe",
    });
    if (p.exitCode !== 0) throw new Error(p.stderr.toString());
    out = JSON.parse(p.stdout.toString());
  }, 60_000);

  test("a finish racing a beat loop in another process survives in every run, and the loop is told to stop", () => {
    expect(out.beatVsFinish).toEqual({ survived: 10, finished: 10, stopped: 10, beat: true, runs: 10, statuses: Array(10).fill("done") });
  });
  test("a stall racing a beat loop in another process survives in every run, and the loop is told to stop", () => {
    expect(out.beatVsReap).toEqual({ survived: 10, stopped: 10, runs: 10, statuses: Array(10).fill("stalled") });
  });
  // In the "meanwhile" cases the outcome is the same whether the caller waited on the other writer's lock or ran after
  // it, since it reads the record only under the lock; so they assert on the outcome, not on how long the wait took.
  test("finish() on a job another writer finished meanwhile says so, and makes no GitHub call or workspace removal", () => {
    expect(out.finishMeanwhile.text).toBe("job finished-meanwhile was already finished (blocked)");
    expect(out.finishMeanwhile.calls).toEqual([]);
    expect(out.finishMeanwhile.job).toMatchObject({ status: "blocked", summary: "needs the owner" });
  });
  test("beat() on a job finished or stalled meanwhile prints STOP and writes nothing", () => {
    for (const s of ["done", "stalled"]) {
      const r = out[`beat-${s}`];
      expect(r.first).toEqual({ ok: false, text: `STOP: job beat-after-${s} is ${s}. Stop working and end your turn.` });
      expect(r.again.ok).toBe(false);
      expect(r.unchanged).toBe(true);
      expect(r.notes).toEqual([]);
      expect(r.heartbeatAt).toBeNull();
    }
  });
  test("a new workspace is recorded only on a job still active; otherwise it's removed and the worker told to stop", () => {
    const ws = { path: "/nowhere/ws", branch: "agent/imp-1", base: "origin/agent/improvements" };
    expect(out.workspace.running).toEqual({ ok: true, removed: false, workspace: ws });
    expect(out.workspace.stalled).toEqual({ ok: false, removed: true, workspace: null, error: "STOP: job ws-stalled is stalled, so its workspace was removed. Stop working and end your turn." });
    expect(out.workspace.missing).toEqual({ ok: false, removed: true, workspace: null, error: "STOP: job ws-missing is gone, so its workspace was removed. Stop working and end your turn." });
  });
  test("a stale per-job lock is taken over at once", () => {
    expect(out.staleLock).toMatchObject({ ok: true, beat: true, lockGone: true });
    expect(out.staleLock.ms).toBeLessThan(1000);
  });
  test("updating a missing job returns null and writes nothing", () => {
    expect(out.missing).toEqual({ result: null, ran: false, exists: false, lock: false });
  });
  test("no lock or temp file is left in the jobs folder", () => {
    expect(out.leftovers).toEqual([]);
  });
  test("locks never show up as job records, and a pruned record's locks go with it", () => {
    expect(out.locks.listed).toEqual(["prune-kept", "prune-old"]);
    expect(out.locks.strict).toEqual(["prune-kept", "prune-old"]);
    expect(out.locks.allRecords).toBe(true);
    expect(out.locks.removed).toEqual(["prune-old.json"]);
    expect(out.locks.left).toEqual(["prune-kept.json", "prune-kept.lock", "prune-kept.lock.recover"]);
  });
  test("prune deletes a record under its lock, deciding on what another writer left there", () => {
    expect(out.pruneRaced.removed).toEqual(["prune-raced-still.json"]);
    expect(out.pruneRaced.left).toEqual(["prune-raced.json"]);
  });
});
