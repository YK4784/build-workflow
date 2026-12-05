import { beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { REPO_ROOT } from "../src/config";

// reap() reads and writes jobs and pump.log, so it runs in its own process on a scratch state folder.
describe("reaping stalled jobs", () => {
  let out: Record<string, any>;
  const comment = (issue: number) => out.comments.filter((c: string) => c.startsWith(`o/a#${issue} `));
  beforeAll(() => {
    const p = Bun.spawnSync(["bun", join(REPO_ROOT, "tests", "fixtures", "pump-reap.ts")], {
      env: { ...process.env, AGENT_HOME: mkdtempSync(join(tmpdir(), "reap-test-")) }, stdout: "pipe", stderr: "pipe",
    });
    if (p.exitCode !== 0) throw new Error(p.stderr.toString());
    out = JSON.parse(p.stdout.toString());
  });

  test("a launched job past launchTimeoutMinutes is stalled because its thread never started; a younger one is left alone", () => {
    expect(out.jobs["launched-old"]).toEqual({ status: "stalled", summary: "its thread never started within 15 min", finishedAt: new Date(out.now).toISOString() });
    expect(out.jobs["launched-young"]).toMatchObject({ status: "launched", summary: null, finishedAt: null });
  });
  test("a running job without a heartbeat for staleMinutes is stalled; a fresh one is left alone", () => {
    expect(out.jobs["running-stale-3"]).toMatchObject({ status: "stalled", summary: "no heartbeat for 60 min" });
    expect(out.jobs["running-fresh"]).toMatchObject({ status: "running", summary: null });
  });
  test("a council lease in the future keeps a job alive; once it has passed, the summary mentions the council", () => {
    expect(out.jobs["council-leased"]).toMatchObject({ status: "running", summary: null });
    expect(out.jobs["council-expired"]).toMatchObject({ status: "stalled", summary: "no heartbeat for 60 min; its council members may still be running" });
  });
  test("a job whose fresh record has a heartbeat inside the limit isn't stalled, though the reaper's listing showed it stale", () => {
    expect(out.jobs["raced-beat"]).toMatchObject({ status: "running", summary: null, finishedAt: null });
    expect(out.jobs["raced-claim"]).toMatchObject({ status: "running", summary: null, finishedAt: null });
  });
  test("a job finished meanwhile keeps its finish, and gets no workspace removal, label, comment or cooldown", () => {
    expect(out.jobs["raced-finish"]).toMatchObject({ status: "done", summary: "stacked" });
    expect(out.jobs["raced-finish-plan"]).toMatchObject({ status: "done", summary: "filed one" });
    for (const id of ["raced-beat", "raced-claim", "raced-finish", "raced-finish-plan"]) expect(out.removed).not.toContain(id);
    for (const n of [20, 21, 22]) {
      expect(out.labels.filter((l: string) => l.startsWith(`o/a#${n} `))).toEqual([]);
      expect(comment(n)).toEqual([]);
    }
    expect(out.repos["o/f"]).toBeUndefined();
    expect(out.log).not.toContain("reaped raced-");
  });
  test("a stalled plan job puts its repo on plan cooldown; implement jobs and kept plan jobs don't", () => {
    const cooldown = { cooldownUntil: new Date(out.now + 6 * 3_600_000).toISOString() };
    expect(out.repos).toEqual({ "o/c": cooldown, "o/e": cooldown });
  });
  test("below maxAttempts the issue is freed and will be retried", () => {
    expect(out.labels).toContain("o/a#1 + -agent:working");
    expect(comment(1)).toEqual(["o/a#1 🤖 Agent job `launched-old` stalled (its thread never started within 15 min). It will be retried."]);
  });
  test("at maxAttempts the issue goes to the owner and retrying stops", () => {
    expect(out.labels).toContain("o/a#3 +agent:needs-human -agent:working");
    expect(out.labels).not.toContain("o/a#3 + -agent:working");
    expect(comment(3)).toEqual([
      "o/a#3 🤖 Agent job `running-stale-3` stalled (no heartbeat for 60 min). That was attempt 2 of 2, so the pipeline has stopped retrying. Remove `agent:needs-human` to let it try again.",
    ]);
  });
  test("a refused launch on the same issue doesn't count toward maxAttempts", () => {
    expect(out.labels).toContain("o/a#4 + -agent:working");
    expect(comment(4)).toEqual(["o/a#4 🤖 Agent job `running-stale-4` stalled (no heartbeat for 60 min). It will be retried."]);
  });
  test("a label or comment failure is logged and the other jobs are still reaped", () => {
    expect(out.log).toContain("reap label-fails: label update failed: gh: label edit failed");
    expect(out.log).toContain("reap comment-fails: label update failed: gh: comment failed");
    expect(out.jobs["label-fails"].status).toBe("stalled");
    expect(out.jobs["comment-fails"].status).toBe("stalled");
    expect(out.labels).toContain("o/a#6 + -agent:working"); // its label edit went through before the comment failed
    for (const id of ["launched-old", "running-stale-3", "running-stale-4", "council-expired"]) expect(out.log).toContain(`reaped ${id}: `);
  });
  test("a worktree that can't be deleted is logged; the job still gets its labels, comment and cooldown, and reaping goes on", () => {
    expect(out.log).toContain("reap rm-fails: workspace removal failed: EACCES: permission denied");
    expect(out.log).toContain("reap rm-fails-plan: workspace removal failed: EACCES: permission denied");
    expect(out.jobs["rm-fails"]).toMatchObject({ status: "stalled", summary: "no heartbeat for 60 min" });
    expect(out.labels).toContain("o/a#8 + -agent:working");
    expect(comment(8)).toEqual(["o/a#8 🤖 Agent job `rm-fails` stalled (no heartbeat for 60 min). It will be retried."]);
    expect(out.repos["o/e"]).toBeDefined();
    for (const id of ["rm-fails", "rm-fails-plan", "label-fails", "launched-old"]) expect(out.log).toContain(`reaped ${id}: `);
  });
  test("each reaped job's workspace is removed, and finished jobs are never touched", () => {
    expect(out.removed.sort()).toEqual(["comment-fails", "council-expired", "label-fails", "launched-old", "rm-fails", "rm-fails-plan", "running-stale-3", "running-stale-4"]);
    expect(out.finishedUntouched).toBe(true);
    for (const s of ["done", "failed", "blocked", "stalled"]) expect(out.jobs[`finished-${s}`]).toMatchObject({ status: s, summary: `was ${s}` });
    expect(out.labels.concat(out.comments).join("\n")).not.toContain("o/d#");
  });
});
