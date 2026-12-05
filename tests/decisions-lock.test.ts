import { beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { REPO_ROOT } from "../src/config";

// The decisions.json writers run for real, in their own processes (tests/fixtures/decisions-update.ts), on a scratch
// state folder: a tick recording an owner answer (decide → recordAnswer) and a plan job's finish (settleDecisions).
describe("decisions.json updates", () => {
  let out: Record<string, any>;
  beforeAll(() => {
    const p = Bun.spawnSync(["bun", join(REPO_ROOT, "tests", "fixtures", "decisions-update.ts")], {
      env: { ...process.env, AGENT_HOME: mkdtempSync(join(tmpdir(), "decisions-lock-test-")) }, stdout: "pipe", stderr: "pipe",
    });
    if (p.exitCode !== 0) throw new Error(p.stderr.toString());
    out = JSON.parse(p.stdout.toString());
  });

  test("an answer and a settle are applied and written, return what they did, and leave no lock or temp file", () => {
    expect(out.plain.settled).toEqual({ handled: [7], left: [] });
    expect(out.plain.again).toEqual({ handled: [], left: [] });
    expect(out.plain.missing).toEqual({ handled: [], left: [] });
    expect(out.plain.sameAnswer.unchanged).toBe(true);
    expect(out.plain.sameAnswer.ms).toBeLessThan(100); // didn't wait for the held lock
    expect(out.plain.repos).toEqual(["o/x"]);
    expect(out.plain.onDisk).toHaveLength(1);
    expect(out.plain.onDisk[0]).toMatchObject({ number: 7, answer: "A: Yes.", handledBy: "job-1" });
    expect(out.plain.leftovers).toEqual([]);
    expect(out.lockGone).toBe(true);
  });
  test("a stale decisions.lock is recovered at once", () => {
    expect(out.stale).toMatchObject({ onDisk: [7, 8], leftovers: [] });
    expect(out.stale.ms).toBeLessThan(1000);
  });
  test("a decisions.lock that is held is waited for", () => {
    expect(out.held).toMatchObject({ settled: { handled: [8], left: [] }, handledBy: "job-4", leftovers: [] });
    expect(out.held.ms).toBeGreaterThanOrEqual(200);
  });
  test("concurrent answer and settle writers in separate processes lose no update", () => {
    expect(out.concurrent).toEqual({ codes: [0, 0, 0, 0], errors: [], answered: 100, settled: 100, leftovers: [] });
  });
  test("concurrent writers that all find a stale decisions.lock take it over one at a time, losing no update", () => {
    expect(out.concurrentStale).toEqual({ codes: [0, 0, 0, 0], errors: [], answered: 100, settled: 100, leftovers: [] });
  });
  test("a writer whose decisions.lock was taken over writes nothing stale, leaves the new owner's lock, and retries", () => {
    expect(out.overran).toMatchObject({ calls: 2, repos: ["o/ours", "o/theirs"], leftovers: [] });
    expect(out.overran.waitedMs).toBeGreaterThanOrEqual(200);
  });
  test("a missing decisions.json is created, and the fallback object isn't changed", () => {
    expect(out.created).toEqual({ repos: ["o/new"], fallback: { repos: {} }, leftovers: [] });
  });
});
