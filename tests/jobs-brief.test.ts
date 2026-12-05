// `job brief` records the T3 worktree its worker runs in (job.t3Worktree), best-effort.
import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Config } from "../src/config";
import { brief, type BriefIO } from "../src/jobs";
import { PATHS } from "../src/config";
import { ensureDirs, listJobs, listJobsStrict, loadJob, saveJob, type Job } from "../src/store";
import { currentT3Worktree } from "../src/t3worktrees";

// The preload's scratch AGENT_HOME (tests/preload.ts), never the live one.
ensureDirs();

const cfg = { owners: ["owner"], stackBranch: "agent/improvements", grindDir: "/grind", maxAttempts: 2, minFreeMemMb: 1000 } as unknown as Config;

let n = 0;
function newJob(): string {
  const id = `20261205-0000-implement-x-${++n}-abcd`;
  const job: Job = {
    id,
    mode: "implement",
    repo: "o/x",
    issue: 7,
    title: "t",
    defaultBranch: "main",
    status: "launched",
    attempt: 1,
    quotaState: "ample",
    teamAllowed: false,
    codexReview: false,
    createdAt: new Date().toISOString(),
    notes: [],
  };
  saveJob(job);
  return id;
}

// brief reads the playbooks from PATHS.playbooks, the repo's own folder: fine to read.
const run = (io: BriefIO) => {
  const id = newJob();
  return { id, out: brief(id, cfg, io) };
};

describe("brief: the T3 worktree link", () => {
  const baseline = run({ t3Worktree: () => null });

  test("stores the worktree when the worker runs inside one", () => {
    const { id, out } = run({ t3Worktree: () => "/home/u/.t3/worktrees/repo/t3-abc" });
    expect(out.ok).toBe(true);
    expect(loadJob(id)).toMatchObject({ status: "running", t3Worktree: "/home/u/.t3/worktrees/repo/t3-abc" });
  });

  test("stores nothing when the worker isn't in one", () => {
    const { id, out } = run({ t3Worktree: () => null });
    expect(out.ok).toBe(true);
    const j = loadJob(id)!;
    expect(j.status).toBe("running");
    expect("t3Worktree" in j).toBe(false);
  });

  test("a failure while finding it leaves the output, the exit and the claim unchanged", () => {
    const { id, out } = run({
      t3Worktree: () => {
        throw new Error("git exploded");
      },
    });
    expect(out.ok).toBe(true);
    expect(out.text.replaceAll(id, "ID")).toBe(baseline.out.text.replaceAll(baseline.id, "ID"));
    const j = loadJob(id)!;
    expect(j.status).toBe("running");
    expect("t3Worktree" in j).toBe(false);
  });

  test("the output is the same with and without a link", () => {
    const { id, out } = run({ t3Worktree: () => "/home/u/.t3/worktrees/repo/t3-abc" });
    expect(out.text.replaceAll(id, "ID")).toBe(baseline.out.text.replaceAll(baseline.id, "ID"));
  });

  test("a duplicate brief doesn't look for or change the link", () => {
    const { id } = run({ t3Worktree: () => "/a/.t3/worktrees/r/one" });
    let asked = 0;
    const again = brief(id, cfg, { t3Worktree: () => (asked++, "/a/.t3/worktrees/r/two") });
    expect(again.ok).toBe(false);
    expect(asked).toBe(0);
    expect(loadJob(id)!.t3Worktree).toBe("/a/.t3/worktrees/r/one");
  });
});

describe("currentT3Worktree (the real seam: git's toplevel of the cwd)", () => {
  test("a subfolder of a checkout inside <t3Home>/worktrees/ links that checkout; a checkout elsewhere or no checkout links nothing", () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "bw-t3link-")));
    try {
      const t3Home = join(root, "t3");
      const inT3 = join(t3Home, "worktrees", "repo", "t3-abc");
      const elsewhere = join(root, "clone");
      const plain = join(root, "plain");
      for (const d of [join(inT3, "src"), elsewhere, plain]) mkdirSync(d, { recursive: true });
      for (const d of [inT3, elsewhere]) expect(Bun.spawnSync(["git", "init", "-q", d]).exitCode).toBe(0);
      expect(currentT3Worktree({ t3Home }, join(inT3, "src"))).toBe(inT3);
      expect(currentT3Worktree({ t3Home }, elsewhere)).toBeNull();
      expect(currentT3Worktree({ t3Home }, plain)).toBeNull();
      expect(currentT3Worktree({ t3Home }, join(root, "missing"))).toBeNull();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("listJobsStrict (the T3 worktree prune's job reader)", () => {
  test("reads the same records as listJobs, and throws on a job file it can't parse where listJobs leaves it out", () => {
    newJob();
    expect(listJobsStrict().map((j) => j.id).sort()).toEqual(listJobs().map((j) => j.id).sort());
    const n = listJobs().length;
    // listJobs leaves out what readJson can't parse (and null); it isn't built for other shapes, so it isn't asked about those.
    for (const [name, text, why, lenient] of [
      ["zz-broken.json", "{not json", "isn't valid JSON", true],
      ["zz-null.json", "null", "isn't a job", true],
      ["zz-array.json", "[]", "isn't a job", false],
      ["zz-noid.json", '{"status":"running"}', "isn't a job", false],
    ] as const) {
      const bad = join(PATHS.jobs, name);
      writeFileSync(bad, text);
      try {
        expect(() => listJobsStrict()).toThrow(why);
        if (lenient) expect(listJobs().length).toBe(n);
      } finally {
        rmSync(bad, { force: true });
      }
    }
    // Temp files of a write in progress aren't job records.
    const tmp = join(PATHS.jobs, "x.json.tmp-1");
    writeFileSync(tmp, "{half");
    try {
      expect(() => listJobsStrict()).not.toThrow();
    } finally {
      rmSync(tmp, { force: true });
    }
  });
});
