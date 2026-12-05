import { beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { REPO_ROOT } from "../src/config";

// `decide` and syncAnswers run for real in their own process (tests/fixtures/decide-retry.ts), against a fake `gh`
// (tests/fixtures/fake-gh.ts) first on PATH, so the retry goes through every GitHub step `decide` takes.
type Pass = { recorded: string[]; pending: string[]; state: Record<string, any>; gh: { calls: string[]; lockedCalls?: string[]; issues: Record<string, { state: string; body: string; labels: string[]; comments: { body: string }[] }> } };
let out: Record<"first" | "early" | "retry", Pass> & { changed: Record<"first" | "early" | "retry", Pass>; stale: string; reconciled: string };
beforeAll(() => {
  const bin = mkdtempSync(join(tmpdir(), "fake-gh-bin-"));
  writeFileSync(join(bin, "gh"), `#!/bin/sh\nexec "${process.execPath}" "${join(REPO_ROOT, "tests", "fixtures", "fake-gh.ts")}" "$@"\n`);
  chmodSync(join(bin, "gh"), 0o755);
  const p = Bun.spawnSync(["bun", join(REPO_ROOT, "tests", "fixtures", "decide-retry.ts")], {
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, AGENT_HOME: mkdtempSync(join(tmpdir(), "decide-test-")), FAKE_GH: mkdtempSync(join(tmpdir(), "fake-gh-")) },
    stdout: "pipe", stderr: "pipe",
  });
  if (p.exitCode !== 0) throw new Error(p.stderr.toString());
  out = JSON.parse(p.stdout.toString());
});

describe("decide, retried by syncAnswers after a later step failed", () => {
  test("the failed pass records a failure, not a seen key; the blocked issue got its comment, the decision stayed open", () => {
    const { first } = out;
    expect(first.recorded).toEqual([]);
    expect(first.state.decisionSeen).toEqual({});
    expect(first.state.decisionFailures["o/a#7"]).toMatchObject({ count: 1, since: "2026-12-04T10:00:00.000Z" });
    expect(first.state.decisionFailures["o/a#7"].error).toContain("HTTP 502: Bad Gateway");
    expect(first.gh.issues["7"].state).toBe("OPEN");
    expect(first.gh.issues["8"].comments.map((c) => c.body)).toEqual(["Owner decision on #7 (Ship it?): A: Yes."]);
    // The decision log is written before the close, so the planner has the answer even though the close failed.
    expect(first.pending).toEqual(["A: Yes."]);
  });

  test("10 min later nothing is fetched; 30 min later the retry records it, without a second comment on the blocked issue", () => {
    expect(out.early.gh.calls).toEqual(out.first.gh.calls);
    const { retry } = out;
    expect(retry.recorded).toEqual(["o/a#7"]);
    expect(retry.state.decisionFailures).toBeUndefined();
    expect(retry.state.decisionSeen).toEqual({ "o/a#7": "t1" });
    expect(retry.gh.issues["7"].state).toBe("CLOSED");
    expect(retry.gh.issues["8"].comments.map((c) => c.body)).toEqual(["Owner decision on #7 (Ship it?): A: Yes."]);
    expect(retry.gh.issues["8"].labels).toEqual([]);
    // The vision issue holds the decision once.
    expect(retry.gh.issues["1"].body.match(/you decided \(#7\)/g)).toHaveLength(1);
  });

  test("no GitHub call runs while decisions.json's lock is held", () => {
    for (const pass of [out.first, out.retry, out.changed.first, out.changed.retry]) {
      expect(pass.gh.calls.length).toBeGreaterThan(0);
      expect(pass.gh).not.toHaveProperty("lockedCalls");
    }
  });

  test("an answer the owner changed before the retry replaces the first one in the vision issue and is posted on the blocked issue", () => {
    const { retry } = out.changed;
    expect(retry.recorded).toEqual(["o/a#7"]);
    expect(retry.gh.issues["7"].state).toBe("CLOSED");
    expect(retry.gh.issues["8"].comments.map((c) => c.body)).toEqual(["Owner decision on #7 (Ship it?): A: Yes.", "Owner decision on #7 (Ship it?): B: No."]);
    const vision = retry.gh.issues["1"].body;
    expect(vision.match(/you decided \(#7\)/g)).toHaveLength(1);
    expect(vision).toContain("you decided (#7):** Ship it? → **B: No.**");
    expect(out.changed.first.pending).toEqual(["A: Yes."]);
    expect(retry.pending).toEqual(["B: No."]);
  });

  test("a job that writes back the vision with the first answer is reconciled to the logged one", () => {
    expect(out.stale).toContain("you decided (#7):** Ship it? → **A: Yes.**");
    expect(out.reconciled.match(/you decided \(#7\)/g)).toHaveLength(1);
    expect(out.reconciled).toContain("you decided (#7):** Ship it? → **B: No.**");
  });
});
