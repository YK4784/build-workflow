import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { REPO_ROOT } from "../src/config";
import { pipelineFaults, trackStuckWorktrees } from "../src/faults";
import type { Job, State } from "../src/store";
import { errorCode, sweepWorktrees, type SweepIO } from "../src/workspace";

const job = (id: string, status: Job["status"]): Job => ({
  id, mode: "implement", repo: "o/a", issue: 1, defaultBranch: "main", status, attempt: 1, quotaState: "normal", teamAllowed: false,
  codexReview: true, createdAt: "2026-12-01T00:00:00.000Z", notes: [],
});
const JOBS = Object.fromEntries([
  job("20261201-0000-implement-a-1-done", "done"),
  job("20261201-0000-implement-a-2-fail", "failed"),
  job("20261201-0000-implement-a-3-blkd", "blocked"),
  job("20261201-0000-implement-a-4-stal", "stalled"),
  job("20261201-0000-implement-a-5-runn", "running"),
  job("20261201-0000-implement-a-6-lnch", "launched"),
  // An id that itself ends in "-sync".
  job("20261201-0000-plan-a-sync", "done"),
].map((j) => [j.id, j]));

const roots: string[] = [];
afterEach(() => {
  for (const r of roots.splice(0)) {
    chmodSync(r, 0o700);
    for (const e of readdirSync(r)) chmodSync(join(r, e), 0o700);
    rmSync(r, { recursive: true, force: true });
  }
});
/** A worktrees folder holding a directory (with a file in it) for each name, and the sweep's IO over it. */
function setup(names: string[]) {
  const root = mkdtempSync(join(tmpdir(), "sweep-"));
  roots.push(root);
  for (const n of names) {
    mkdirSync(join(root, n));
    writeFileSync(join(root, n, "f"), "x");
  }
  const calls: string[] = [];
  const io: SweepIO = {
    root,
    loadJob: (id) => JOBS[id] ?? null,
    remove: (slug, path) => {
      calls.push(`${slug} ${path.slice(root.length + 1)}`);
      rmSync(path, { recursive: true, force: true });
    },
  };
  const left = () => readdirSync(root).sort();
  return { root, io, calls, left };
}

describe("sweepWorktrees", () => {
  test("removes every finished job's leftover directory, and its -sync sibling", () => {
    const ids = Object.values(JOBS).filter((j) => !["running", "launched"].includes(j.status)).map((j) => j.id);
    const { root, io, calls, left } = setup([...ids, `${ids[0]}-sync`]);
    const r = sweepWorktrees(io);
    expect(r.failed).toEqual([]);
    expect(r.removed.sort()).toEqual([...ids, `${ids[0]}-sync`].map((n) => join(root, n)).sort());
    expect(calls.every((c) => c.startsWith("o/a "))).toBe(true);
    expect(left()).toEqual([]);
  });

  test("leaves active jobs' directories (and their -sync siblings), unknown names, odd names and plain files alone", () => {
    const keep = [
      "20261201-0000-implement-a-5-runn", "20261201-0000-implement-a-5-runn-sync", "20261201-0000-implement-a-6-lnch",
      "20261201-0000-implement-a-9-gone", "stack-sync-o-a-1764547200000", "Not A Job",
    ];
    const { root, io, calls, left } = setup(keep);
    writeFileSync(join(root, "20261201-0000-implement-a-1-done"), "a file, not a worktree");
    expect(sweepWorktrees(io)).toEqual({ removed: [], failed: [] });
    expect(calls).toEqual([]);
    expect(left()).toEqual([...keep, "20261201-0000-implement-a-1-done"].sort());
  });

  test("a missing worktrees folder is nothing to sweep", () => {
    expect(sweepWorktrees({ root: join(tmpdir(), "sweep-does-not-exist"), loadJob: () => null, remove: () => {} })).toEqual({ removed: [], failed: [] });
  });

  test("a removal that throws, or that leaves the directory behind, is reported with its job and error; the rest still go", () => {
    const { root, io, left } = setup(["20261201-0000-implement-a-1-done", "20261201-0000-implement-a-2-fail", "20261201-0000-implement-a-3-blkd"]);
    const remove = io.remove;
    io.remove = (slug, path) => {
      if (path.endsWith("-1-done")) throw Object.assign(new Error(`EACCES: permission denied, rmdir '${path}/f'`), { code: "EACCES" });
      if (path.endsWith("-2-fail")) return; // git and rm both quietly did nothing
      remove(slug, path);
    };
    const r = sweepWorktrees(io);
    expect(r.removed).toEqual([join(root, "20261201-0000-implement-a-3-blkd")]);
    expect(r.failed).toEqual([
      { path: join(root, "20261201-0000-implement-a-1-done"), jobId: "20261201-0000-implement-a-1-done", error: "EACCES" },
      { path: join(root, "20261201-0000-implement-a-2-fail"), jobId: "20261201-0000-implement-a-2-fail", error: "still there after removal" },
    ]);
    expect(left()).toEqual(["20261201-0000-implement-a-1-done", "20261201-0000-implement-a-2-fail"]);
  });

  test.skipIf(process.getuid?.() === 0)("a directory it has no permission to empty stays stuck until the permission is fixed, then goes", () => {
    const id = "20261201-0000-implement-a-1-done";
    const { root, io, left } = setup([id]);
    chmodSync(join(root, id), 0o500); // like a root-owned directory: its file can't be unlinked
    const state: Pick<State, "stuckWorktrees"> = {};
    const t0 = Date.parse("2026-12-03T08:00:00Z");
    const first = sweepWorktrees(io);
    expect(first.failed).toEqual([{ path: join(root, id), jobId: id, error: "EACCES" }]);
    trackStuckWorktrees(state, first.failed, t0);
    trackStuckWorktrees(state, sweepWorktrees(io).failed, t0 + 61 * 60_000);
    expect(state.stuckWorktrees).toEqual([{ path: join(root, id), jobId: id, error: "EACCES", since: new Date(t0).toISOString() }]);
    expect(pipelineFaults({ now: t0 + 61 * 60_000, statusAt: new Date(t0 + 60 * 60_000).toISOString(), jobs: [], stuckWorktrees: state.stuckWorktrees }).map((f) => f.kind)).toEqual(["leftover-worktrees"]);

    chmodSync(join(root, id), 0o700);
    const fixed = sweepWorktrees(io);
    expect(fixed).toEqual({ removed: [join(root, id)], failed: [] });
    trackStuckWorktrees(state, fixed.failed, t0 + 70 * 60_000);
    expect("stuckWorktrees" in state).toBe(false);
    expect(left()).toEqual([]);
  });
});

describe("errorCode", () => {
  test("the errno code when there is one, otherwise the first line without absolute paths", () => {
    expect(errorCode(Object.assign(new Error("EACCES: permission denied, rmdir '/home/u/.agent-workflow/worktrees/x/f'"), { code: "EACCES" }))).toBe("EACCES");
    expect(errorCode(new Error("cannot remove '/home/u/.agent-workflow/worktrees/x' (busy)\nmore"))).toBe("cannot remove '<path>' (busy)");
    expect(errorCode("boom")).toBe("boom");
  });
});

describe("the pump's tick", () => {
  test("sweeps and records stuck worktrees on every real tick, before it can return early for a pause or a missing webhook", () => {
    const src = readFileSync(join(REPO_ROOT, "src", "pump.ts"), "utf8");
    const sweep = src.indexOf("const swept = sweepWorktrees();");
    expect(sweep).toBeGreaterThan(src.indexOf("if (!dryRun) {"));
    expect(src.indexOf("trackStuckWorktrees(state, swept.failed, now);")).toBeGreaterThan(sweep);
    expect(sweep).toBeLessThan(src.indexOf("if (existsSync(PATHS.paused) && !dryRun) return"));
  });
});
