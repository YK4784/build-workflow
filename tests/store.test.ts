import { beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { REPO_ROOT } from "../src/config";
import { applyChanges } from "../src/store";

describe("applying a reader's changes onto a newer state", () => {
  const apply = (base: object, current: object, target: object) => {
    const t = structuredClone(target) as Record<string, unknown>;
    applyChanges(base as Record<string, unknown>, current as Record<string, unknown>, t);
    return t;
  };
  test("copies only the fields the reader changed, keeping everyone else's", () => {
    const base = { repos: { a: { lastPlannedAt: "1" }, b: { cooldownUntil: "x" } }, plansByDay: { d1: 1 }, quotaUnknownSince: "q" };
    const current = { repos: { a: { lastPlannedAt: "2" }, b: { cooldownUntil: "x" } }, plansByDay: { d1: 2 }, quotaUnknownSince: "q" };
    const target = { repos: { a: { lastPlannedAt: "1", lastPlanIssue: 9 }, b: {} }, plansByDay: { d1: 1 } };
    expect(apply(base, current, target)).toEqual({ repos: { a: { lastPlannedAt: "2", lastPlanIssue: 9 }, b: {} }, plansByDay: { d1: 2 } });
  });
  test("deletes what the reader deleted, adds what it added, and replaces arrays whole", () => {
    const base = { webhookError: { count: 1 }, stuckWorktrees: [{ path: "/a" }], repos: {} };
    const current = { stuckWorktrees: [{ path: "/b" }], repos: { n: { labelsVersion: 2 } }, decisionSeen: { "o/r#1": "t" } };
    const target = { webhookError: { count: 1 }, stuckWorktrees: [{ path: "/a" }, { path: "/c" }], repos: { m: {} } };
    expect(apply(base, current, target)).toEqual({ stuckWorktrees: [{ path: "/b" }], repos: { m: {}, n: { labelsVersion: 2 } }, decisionSeen: { "o/r#1": "t" } });
  });
  test("merges a record the reader added into one another writer added meanwhile under the same key", () => {
    const base = { repos: {} };
    const current = { repos: { a: { lastPlannedAt: "2", labelsVersion: 2 } } };
    const target = { repos: { a: { lastPlanIssue: 9 } } };
    expect(apply(base, current, target)).toEqual({ repos: { a: { lastPlanIssue: 9, lastPlannedAt: "2", labelsVersion: 2 } } });
  });
  test("still replaces a value that turned into a record, or a record that turned into something else", () => {
    expect(apply({ x: "s", y: { a: 1 } }, { x: { a: 1 }, y: [1] }, { x: "s", y: { a: 1, b: 2 } })).toEqual({ x: { a: 1 }, y: [1] });
  });
  test("changes nothing when the reader changed nothing", () => {
    const s = { repos: { a: { lastPlannedAt: "1" } }, plansByDay: {} };
    expect(apply(s, structuredClone(s), { repos: {}, plansByDay: { d: 3 } })).toEqual({ repos: {}, plansByDay: { d: 3 } });
  });
});

// The lock and finish() write state.json and job files, so they run in their own process on a scratch state folder.
describe("state.json updates", () => {
  let out: Record<string, any>;
  beforeAll(() => {
    const p = Bun.spawnSync(["bun", join(REPO_ROOT, "tests", "fixtures", "state-update.ts")], {
      env: { ...process.env, AGENT_HOME: mkdtempSync(join(tmpdir(), "state-test-")) }, stdout: "pipe", stderr: "pipe",
    });
    if (p.exitCode !== 0) throw new Error(p.stderr.toString());
    out = JSON.parse(p.stdout.toString());
  });

  test("an update is applied and written, leaving no lock or temp file", () => {
    expect(out.plain).toEqual({ returned: { lastPlanIssue: 3 }, onDisk: { lastPlanIssue: 3 }, leftovers: [] });
    expect(out.lockGone).toBe(true);
  });
  test("a stale lock is recovered at once", () => {
    expect(out.stale).toMatchObject({ onDisk: "2026-12-01T00:00:00.000Z", leftovers: [] });
    expect(out.stale.ms).toBeLessThan(1000);
  });
  test("a lock that is held is waited for", () => {
    expect(out.held).toMatchObject({ onDisk: { lastPlanIssue: 4 }, leftovers: [] });
    expect(out.held.ms).toBeGreaterThanOrEqual(200);
  });
  test("concurrent writers lose no update", () => {
    expect(out.concurrent).toEqual({ codes: [0, 0, 0, 0], counter: 100, leftovers: [] });
  });
  test("concurrent writers that all find a stale lock take it over one at a time, losing no update", () => {
    expect(out.concurrentStale).toEqual({ codes: [0, 0, 0, 0], counter: 100, leftovers: [] });
  });
  test("a writer whose lock was taken over writes nothing stale, leaves the new owner's lock, and retries", () => {
    expect(out.overran).toMatchObject({ calls: 2, theirs: { "o/r#1": "theirs" }, ours: "ours", leftovers: [] });
    expect(out.overran.waitedMs).toBeGreaterThanOrEqual(200); // it waited for the other's lock instead of removing it
  });
  test("a writer that refuses an unreadable state.json throws and leaves it as it was; a missing file is still created", () => {
    expect(out.refuseUnreadable).toEqual({
      threw: true, kept: true, arrayRefused: true, afterRefusal: [], created: { lastOkAt: "2026-12-05T00:00:00.000Z" },
      plain: { d: 1 }, leftovers: [],
    });
  });
  test("a finish between a tick's load and save keeps both the worker's and the tick's changes", () => {
    const s = out.midTick.state;
    expect(s.repos["o/p"].lastPlanIssue).toBe(7); // finish()
    expect(s.repos["o/p"].cooldownUntil).toBeString(); // finish(): blocked plan
    expect(s.webhookError).toMatchObject({ status: 404, message: "hook_not_found", count: 1 }); // the tick
    expect(Object.values(s.plansByDay)).toEqual([1]); // the tick
    expect(s.repos["o/c"]).toEqual({ labelsVersion: 1, lastPlannedAt: "2026-12-01T01:00:00.000Z" }); // the tick
    expect(s.quotaUnknownSince).toBeUndefined(); // cleared meanwhile; the tick's stale copy doesn't bring it back
    // A worker's review recorded meanwhile: the tick's stale copy (count 1) doesn't overwrite it.
    expect(s.codexReview).toEqual({ failure: { since: "2026-12-01T00:00:00.000Z", lastAt: "2026-12-01T02:00:00.000Z", count: 2, exit: 124, viaProxy: true, error: "second" } });
    expect(JSON.stringify(s)).not.toContain("secret-token");
    expect(out.midTick.leftovers).toEqual([]);
  });
});
