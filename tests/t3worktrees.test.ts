import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Result } from "../src/sh";
import type { RepoInfo, State } from "../src/store";
import { AUTO_MIN_AGE_HOURS, PRUNE_BUDGET_MS, T3_PRUNE_MIN_TIME_MS, T3_PRUNE_TICK_DEADLINE_MS, PRUNE_GIT_TIMEOUT_MS, T3_PRUNE_INTERVAL_HOURS, t3PruneDue, t3PruneTick, type T3PruneIO } from "../src/t3prune";
import {
  describeT3Worktrees,
  inventoryT3Worktrees,
  JOB_FINISHED_MIN_AGE_HOURS,
  linkedT3Worktree,
  parseWorktreeList,
  pruneT3Worktrees,
  readT3Threads,
  renderT3Inventory,
  t3HomeOf,
  type JobLink,
  type T3ThreadRef,
  type T3WorktreeIO,
} from "../src/t3worktrees";

// Everything is fake: no test runs git against a real checkout or opens the real ~/.t3.
const T3 = "/fake-t3";
const REPO = "/code/pipeline";
const NOW = Date.parse("2026-12-03T12:00:00Z");
const wt = (name: string) => `${T3}/worktrees/pipeline/${name}`;
const BACKGROUND: T3ThreadRef = { worktreePath: wt("elsewhere"), archived: false, deleted: false, settled: false };

type Spec = {
  name: string;
  branch?: string | null;
  /** Thread row for it; omitted means no row references it. */
  thread?: Partial<T3ThreadRef>;
  status?: string;
  statusFails?: boolean;
  landed?: boolean;
  /** Branch tip equals its pushed upstream (without being in origin/main). */
  pushed?: boolean;
  ageMin?: number | null;
  locked?: boolean;
};

type Fake = T3WorktreeIO & { calls: string[] };

function fake(
  specs: Spec[],
  over: { threads?: T3ThreadRef[] | Error; extraList?: string; cwd?: string; fail?: (cwd: string, args: string[]) => boolean; jobs?: JobLink[] | Error } = {},
): Fake {
  const calls: string[] = [];
  const byPath = new Map(specs.map((s) => [wt(s.name), s]));
  const branchOf = new Map(specs.filter((s) => s.branch !== null).map((s) => [s.branch ?? `t3/${s.name}`, s]));
  const list = [
    `worktree ${REPO}\nHEAD ${"0".repeat(40)}\nbranch refs/heads/main\n`,
    ...specs.map((s) =>
      `worktree ${wt(s.name)}\nHEAD ${s.name}-sha\n${s.branch === null ? "detached" : `branch refs/heads/${s.branch ?? `t3/${s.name}`}`}\n${s.locked ? "locked\n" : ""}`,
    ),
    ...(over.extraList ? [over.extraList] : []),
  ].join("\n");
  const ok = (stdout = ""): Result => ({ code: 0, stdout, stderr: "" });
  const no: Result = { code: 1, stdout: "", stderr: "nope" };
  // Plus one open thread whose worktree no checkout lists, so T3's state reads as readable even when no spec has a row.
  const threads = over.threads ?? [
    BACKGROUND,
    ...specs.filter((s) => s.thread).map((s) => ({ worktreePath: wt(s.name), archived: false, deleted: false, settled: false, ...s.thread })),
  ];
  return {
    calls,
    t3Home: T3,
    checkouts: () => [{ path: REPO }],
    git: (cwd, args) => {
      calls.push(`${cwd}: ${args.join(" ")}`);
      if (over.fail?.(cwd, args)) return { code: 1, stdout: "", stderr: "fatal: refused" };
      const a = args.join(" ");
      if (a === "rev-parse --path-format=absolute --git-common-dir") return ok(`${REPO}/.git\n`);
      if (a === "worktree list --porcelain") return ok(list);
      // Prune's re-check of which branch the worktree has checked out (exit 1 and no output when detached).
      if (a === "symbolic-ref --quiet HEAD") {
        const s = byPath.get(cwd);
        if (!s) return no;
        return s.branch === null ? { code: 1, stdout: "", stderr: "" } : ok(`refs/heads/${s.branch ?? `t3/${s.name}`}\n`);
      }
      if (a.startsWith("symbolic-ref")) return ok("origin/main\n");
      // Prune's re-check of the worktree's HEAD; it runs in the worktree itself.
      if (a === "rev-parse HEAD") {
        const s = byPath.get(cwd);
        return s ? ok(`${s.name}-sha\n`) : no;
      }
      if (args[0] === "merge-base") {
        const tip = args[2];
        const s = tip.startsWith("refs/heads/") ? branchOf.get(tip.slice("refs/heads/".length)) : specs.find((x) => `${x.name}-sha` === tip);
        return s?.landed ?? true ? ok() : no;
      }
      if (args[0] === "rev-parse" && args[3].endsWith("@{upstream}")) {
        const s = branchOf.get(args[3].slice(0, -"@{upstream}".length));
        return s?.pushed ? ok(`${s.name}-sha\n`) : no;
      }
      if (args[0] === "rev-parse" && args[3].startsWith("refs/heads/")) {
        const s = branchOf.get(args[3].slice("refs/heads/".length));
        return s ? ok(`${s.name}-sha\n`) : no;
      }
      if (args[1] === "status") {
        const s = byPath.get(cwd);
        return s?.statusFails ? no : ok(s?.status ?? "");
      }
      if (args[0] === "worktree" && args[1] === "remove") return ok();
      if (args[0] === "branch") return ok();
      throw new Error(`unexpected git ${a}`);
    },
    readThreads: () => {
      if (threads instanceof Error) throw threads;
      return threads;
    },
    ...(over.jobs
      ? {
          listJobs: () => {
            if (over.jobs instanceof Error) throw over.jobs;
            return over.jobs!;
          },
        }
      : {}),
    mtimeMs: (p) => {
      const s = byPath.get(p);
      if (!s) return NOW - 5 * 3_600_000;
      return s.ageMin === null ? null : NOW - (s.ageMin ?? 300) * 60_000;
    },
    cwd: () => over.cwd ?? "/somewhere/else",
    now: () => NOW,
  };
}

const byName = (inv: ReturnType<typeof inventoryT3Worktrees>) => Object.fromEntries(inv.worktrees.map((w) => [w.path.split("/").pop()!, w]));
const removable = (inv: ReturnType<typeof inventoryT3Worktrees>) => inv.worktrees.filter((w) => w.removable).map((w) => w.path.split("/").pop());

describe("inventoryT3Worktrees: thread classes", () => {
  const io = () =>
    fake([
      { name: "gone" },
      { name: "archived", thread: { archived: true } },
      { name: "deleted", thread: { deleted: true } },
      { name: "open", thread: {} },
      { name: "settled", thread: { settled: true } },
      // An open row wins over a deleted one for the same path (e.g. a fork of a deleted thread).
      { name: "shared", thread: { deleted: true } },
    ]);

  test("none, archived and deleted are removable; open (settled or not) never is", () => {
    const f = io();
    const threads = [...(f.readThreads() as T3ThreadRef[]), { worktreePath: wt("shared"), archived: false, deleted: false, settled: false }];
    const inv = inventoryT3Worktrees({ ...f, readThreads: () => threads });
    const w = byName(inv);
    expect(Object.fromEntries(Object.entries(w).map(([k, v]) => [k, v.thread]))).toEqual({
      gone: "none", archived: "archived", deleted: "deleted", open: "open", settled: "open", shared: "open",
    });
    expect(w.settled.settled).toBe(true);
    expect(w.open.settled).toBe(false);
    expect(removable(inv)).toEqual(["gone", "archived", "deleted"]);
    expect(inv.removable).toBe(3);
    expect(w.open.why).toBe("thread open");
    expect(w.settled.why).toBe("thread open (settled; T3 may resume it)");
    expect(w.gone.why).toBe("no thread references it, clean, landed, 5h old");
    expect(w.archived.why).toBe("thread archived, clean, landed, 5h old");
    expect(inv.state).toEqual({ readable: true, threads: 7 });
  });

  test("an unreadable T3 state makes every thread unknown and nothing removable", () => {
    const inv = inventoryT3Worktrees(fake([{ name: "a" }, { name: "b", thread: { deleted: true } }], { threads: new Error("database is locked") }));
    expect(inv.state).toEqual({ readable: false, reason: "database is locked" });
    expect(inv.worktrees.map((w) => w.thread)).toEqual(["unknown", "unknown"]);
    expect(removable(inv)).toEqual([]);
    expect(byName(inv).a.why).toContain("T3 thread state unreadable (database is locked)");
  });

  test("a T3 state where no thread references any worktree (empty, or the field renamed) is unknown too", () => {
    for (const threads of [[], [{ worktreePath: "", archived: false, deleted: false, settled: false }], [{ worktreePath: "/elsewhere/x", archived: false, deleted: false, settled: false }]]) {
      const inv = inventoryT3Worktrees(fake([{ name: "a" }], { threads }));
      expect(inv.state.readable).toBe(false);
      expect(inv.worktrees[0].thread).toBe("unknown");
      expect(inv.removable).toBe(0);
    }
  });
});

describe("inventoryT3Worktrees: the other conditions", () => {
  test("a dirty tree, including untracked files only, isn't removable", () => {
    const inv = inventoryT3Worktrees(fake([{ name: "keep", thread: {} }, { name: "dirty", status: " M src/x.ts\n" }, { name: "untracked", status: "?? notes.txt\n" }, { name: "ok" }]));
    const w = byName(inv);
    expect(w.dirty.clean).toBe(false);
    expect(w.untracked.clean).toBe(false);
    expect(w.untracked.why).toBe("uncommitted or untracked changes");
    expect(removable(inv)).toEqual(["ok"]);
  });

  test("git status runs in the worktree, with untracked files listed and no optional locks", () => {
    const f = fake([{ name: "a" }]);
    inventoryT3Worktrees(f);
    expect(f.calls).toContain(`${wt("a")}: --no-optional-locks status --porcelain --untracked-files=all`);
  });

  test("a failing git status isn't counted as clean", () => {
    const w = byName(inventoryT3Worktrees(fake([{ name: "a", statusFails: true }]))).a;
    expect(w.clean).toBeNull();
    expect(w.removable).toBe(false);
    expect(w.why).toBe("git status failed");
  });

  test("a branch neither merged nor pushed isn't removable; one equal to its pushed upstream is", () => {
    const inv = inventoryT3Worktrees(fake([{ name: "unmerged", landed: false }, { name: "pushed", landed: false, pushed: true }, { name: "merged" }]));
    const w = byName(inv);
    expect(w.unmerged.landed).toBe(false);
    expect(w.unmerged.why).toBe("branch t3/unmerged not in origin/main nor equal to its pushed upstream");
    expect(w.pushed.landed).toBe(true);
    expect(removable(inv)).toEqual(["pushed", "merged"]);
  });

  test("a detached HEAD counts as landed only when it is in origin/<default>", () => {
    const inv = inventoryT3Worktrees(fake([{ name: "det", branch: null }, { name: "det2", branch: null, landed: false }]));
    expect(byName(inv).det).toMatchObject({ branch: null, landed: true, removable: true });
    expect(byName(inv).det2).toMatchObject({ landed: false, removable: false });
  });

  test("a directory younger than 60 minutes isn't removable; one exactly 60 is", () => {
    const inv = inventoryT3Worktrees(fake([{ name: "young", ageMin: 59 }, { name: "hour", ageMin: 60 }]));
    expect(byName(inv).young.why).toBe("only 59 min old (< 60)");
    expect(removable(inv)).toEqual(["hour"]);
  });

  test("minAgeMinutes raises the age floor (the automatic prune's 24h); it never lowers it below 60 minutes", () => {
    const specs = [{ name: "young", ageMin: 59 }, { name: "hours", ageMin: 23 * 60 + 59 }, { name: "day", ageMin: 24 * 60 }];
    expect(removable(inventoryT3Worktrees(fake(specs)))).toEqual(["hours", "day"]);
    const inv = inventoryT3Worktrees(fake(specs), { minAgeMinutes: 24 * 60 });
    expect(removable(inv)).toEqual(["day"]);
    expect(byName(inv).hours.why).toBe("only 1439 min old (< 1440)");
    expect(removable(inventoryT3Worktrees(fake(specs), { minAgeMinutes: 10 }))).toEqual(["hours", "day"]);
  });

  test("the current working directory, or a folder inside it, isn't removable", () => {
    expect(removable(inventoryT3Worktrees(fake([{ name: "here" }, { name: "other" }], { cwd: wt("here") })))).toEqual(["other"]);
    const inv = inventoryT3Worktrees(fake([{ name: "here" }], { cwd: `${wt("here")}/src` }));
    expect(byName(inv).here).toMatchObject({ isCwd: true, removable: false, why: "this process's working directory" });
  });

  test("a locked worktree, or one whose directory is gone, isn't removable", () => {
    const inv = inventoryT3Worktrees(fake([{ name: "locked", locked: true }, { name: "missing", ageMin: null }]));
    expect(byName(inv).locked.why).toBe("locked");
    expect(byName(inv).missing.why).toContain("directory missing");
    expect(inv.removable).toBe(0);
  });

  test("worktrees outside <t3Home>/worktrees/ and the main checkout are ignored", () => {
    const extra = `worktree /home/me/.agent-workflow/worktrees/job-1\nHEAD abc\nbranch refs/heads/agent/imp-1\n\nworktree ${T3}/worktrees-old/x\nHEAD def\nbranch refs/heads/t3/x\n`;
    const inv = inventoryT3Worktrees(fake([{ name: "a" }], { extraList: extra }));
    expect(inv.worktrees.map((w) => w.path)).toEqual([wt("a")]);
  });

  test("past its time budget the scan stops and says what it didn't check", () => {
    const f = fake([{ name: "a" }, { name: "b" }, { name: "c" }]);
    let t = NOW;
    // Each clock read moves 10 s on (start, the checkout, then each worktree); the budget is 35 s.
    const inv = inventoryT3Worktrees({ ...f, now: () => (t += 10_000) - 10_000 }, { budgetMs: 35_000 });
    expect(inv.worktrees.map((w) => w.path.split("/").pop())).toEqual(["a", "b"]);
    expect(inv.errors).toEqual([`scan stopped after 35s; worktrees from ${wt("c")} on in ${REPO} weren't checked`]);
    expect(describeT3Worktrees(inv).status).toBe("warn");
    // The budget is checked before each checkout too, so a slow checkout list stops before the next one's git calls.
    const g = fake([{ name: "a" }]);
    t = NOW;
    const two = inventoryT3Worktrees({ ...g, checkouts: () => [{ path: REPO }, { path: "/code/other" }], now: () => (t += 20_000) - 20_000 }, { budgetMs: 45_000 });
    expect(two.worktrees).toHaveLength(1);
    expect(two.errors).toEqual(["scan stopped after 45s; checkouts from /code/other on weren't checked"]);
    expect(g.calls.some((c) => c.startsWith("/code/other"))).toBe(false);
    // Without a budget everything is checked.
    t = NOW;
    expect(inventoryT3Worktrees({ ...f, now: () => (t += 10_000) - 10_000 }).worktrees).toHaveLength(3);
  });

  test("two checkouts of one repository are scanned once", () => {
    const f = fake([{ name: "a" }]);
    const inv = inventoryT3Worktrees({ ...f, checkouts: () => [{ path: REPO }, { path: REPO }] });
    expect(inv.worktrees).toHaveLength(1);
    expect(f.calls.filter((c) => c.endsWith("worktree list --porcelain"))).toHaveLength(1);
  });

  test("a checkout that isn't a git repo is reported and skipped", () => {
    const f = fake([{ name: "a" }], { fail: (cwd, args) => cwd === "/broken" && args[0] === "rev-parse" });
    const inv = inventoryT3Worktrees({ ...f, checkouts: () => [{ path: "/broken" }, { path: REPO }] });
    expect(inv.errors).toEqual(["/broken: not a git checkout (fatal: refused)"]);
    expect(inv.worktrees).toHaveLength(1);
  });

  test("the inventory changes nothing: no remove, branch delete or write runs", () => {
    const f = fake([{ name: "a" }, { name: "b", thread: { deleted: true } }]);
    const inv = inventoryT3Worktrees(f);
    expect(inv.removable).toBe(2);
    expect(f.calls.filter((c) => / (worktree remove|branch|worktree prune|gc|fetch)\b/.test(c) && !c.includes("worktree list"))).toEqual([]);
    expect(renderT3Inventory(inv)).toContain("nothing changed; `agentctl t3-worktrees --prune` removes the removable ones");
  });
});

/** The git calls that change something: worktree removal and any branch command. */
const mutations = (f: Fake) => f.calls.filter((c) => /: (worktree remove|branch) /.test(c));

describe("pruneT3Worktrees", () => {
  test("runs exactly `git worktree remove <path>` then `git branch -d <branch>` in the repo, removable ones only, never forced", () => {
    const f = fake([{ name: "a" }, { name: "open", thread: {} }, { name: "b", thread: { archived: true } }, { name: "det", branch: null }]);
    const inv = inventoryT3Worktrees(f);
    f.calls.length = 0;
    const out = pruneT3Worktrees(inv, f);
    expect(mutations(f)).toEqual([
      `${REPO}: worktree remove ${wt("a")}`,
      `${REPO}: branch -d t3/a`,
      `${REPO}: worktree remove ${wt("b")}`,
      `${REPO}: branch -d t3/b`,
      `${REPO}: worktree remove ${wt("det")}`,
    ]);
    expect(f.calls.join("\n")).not.toMatch(/--force|-f\b| -D\b/);
    expect(out).toEqual([
      { path: wt("a"), branch: "t3/a", removed: true, branchDeleted: true },
      { path: wt("b"), branch: "t3/b", removed: true, branchDeleted: true },
      { path: wt("det"), branch: null, removed: true, branchDeleted: false },
    ]);
  });

  test("a failing remove is reported, its branch kept, and the rest still pruned", () => {
    const f = fake([{ name: "a" }, { name: "b" }], { fail: (_cwd, args) => args[0] === "worktree" && args[1] === "remove" && args[2] === wt("a") });
    const inv = inventoryT3Worktrees(f);
    f.calls.length = 0;
    const out = pruneT3Worktrees(inv, f);
    expect(mutations(f)).toEqual([`${REPO}: worktree remove ${wt("a")}`, `${REPO}: worktree remove ${wt("b")}`, `${REPO}: branch -d t3/b`]);
    expect(out[0]).toEqual({ path: wt("a"), branch: "t3/a", removed: false, branchDeleted: false, error: "git worktree remove failed: fatal: refused" });
    expect(out[1].removed).toBe(true);
    expect(renderT3Inventory(inv, out)).toContain(`FAILED   ${wt("a")} (branch t3/a kept) — git worktree remove failed: fatal: refused`);
  });

  test("a refused branch -d is reported, the worktree still counts as removed", () => {
    const f = fake([{ name: "a" }], { fail: (_cwd, args) => args[0] === "branch" });
    const out = pruneT3Worktrees(inventoryT3Worktrees(f), f);
    expect(out).toEqual([{ path: wt("a"), branch: "t3/a", removed: true, branchDeleted: false, error: "git branch -d t3/a failed: fatal: refused" }]);
  });

  test("T3's state is read again before each removal: a thread reopened since the inventory, or a state now unreadable, skips that worktree", () => {
    const f = fake([{ name: "a" }, { name: "b", thread: { archived: true } }, { name: "c" }]);
    const inv = inventoryT3Worktrees(f);
    expect(inv.removable).toBe(3);
    let reads = 0;
    const later = {
      git: f.git,
      readThreads: () => {
        reads++;
        if (reads === 3) throw new Error("database is locked");
        return [BACKGROUND, { worktreePath: wt("b"), archived: false, deleted: false, settled: true }];
      },
    };
    f.calls.length = 0;
    const out = pruneT3Worktrees(inv, later);
    expect(reads).toBe(3);
    expect(mutations(f)).toEqual([`${REPO}: worktree remove ${wt("a")}`, `${REPO}: branch -d t3/a`]);
    expect(out.map((o) => [o.path.split("/").pop(), o.removed, o.error ?? ""])).toEqual([
      ["a", true, ""],
      ["b", false, "its thread is open again; skipped"],
      ["c", false, "T3 thread state unreadable (database is locked); skipped"],
    ]);
  });

  test("a fresh read where no thread references any worktree any more is unreadable too: nothing is removed", () => {
    const f = fake([{ name: "a" }]);
    const inv = inventoryT3Worktrees(f);
    f.calls.length = 0;
    const out = pruneT3Worktrees(inv, { git: f.git, readThreads: () => [] });
    expect(mutations(f)).toEqual([]);
    expect(out).toEqual([{ path: wt("a"), branch: "t3/a", removed: false, branchDeleted: false, error: `T3 thread state unreadable (no thread references a worktree under ${T3}/worktrees); skipped` }]);
  });

  test("a t3/* branch: HEAD and branch re-checked before the removal, the branch re-checked again before -d, then deleted", () => {
    const f = fake([{ name: "a" }]);
    const inv = inventoryT3Worktrees(f);
    f.calls.length = 0;
    const out = pruneT3Worktrees(inv, f);
    expect(f.calls).toEqual([
      `${wt("a")}: rev-parse HEAD`,
      `${wt("a")}: symbolic-ref --quiet HEAD`,
      // (T3's state is read here: the last check before the removal.)
      `${REPO}: rev-parse --verify --quiet refs/heads/t3/a`,
      `${REPO}: worktree remove ${wt("a")}`,
      `${REPO}: rev-parse --verify --quiet refs/heads/t3/a`,
      `${REPO}: branch -d t3/a`,
    ]);
    expect(out).toEqual([{ path: wt("a"), branch: "t3/a", removed: true, branchDeleted: true }]);
  });

  test("a branch outside t3/* is never deleted: the worktree is removed and the branch kept on purpose, not as a failure", () => {
    const f = fake([{ name: "imp", branch: "agent/imp-34" }, { name: "own", branch: "feature/x" }, { name: "t3ish", branch: "t3-not-really" }]);
    const inv = inventoryT3Worktrees(f);
    expect(inv.removable).toBe(3);
    f.calls.length = 0;
    const out = pruneT3Worktrees(inv, f);
    expect(f.calls.filter((c) => /: branch /.test(c))).toEqual([]);
    expect(mutations(f)).toEqual([`${REPO}: worktree remove ${wt("imp")}`, `${REPO}: worktree remove ${wt("own")}`, `${REPO}: worktree remove ${wt("t3ish")}`]);
    expect(out[0]).toEqual({ path: wt("imp"), branch: "agent/imp-34", removed: true, branchDeleted: false, branchKept: "not a t3/* branch" });
    expect(out.every((o) => o.removed && !o.branchDeleted && o.branchKept === "not a t3/* branch" && o.error === undefined)).toBe(true);
    const text = renderT3Inventory(inv, out);
    expect(text).toContain("pruned 3 of 3:");
    expect(text).toContain(`removed  ${wt("imp")} (branch agent/imp-34 kept: not a t3/* branch)`);
    expect(text).not.toContain("FAILED");
  });

  /** f's git, except for the calls `over` answers. */
  const answering = (f: Fake, over: (cwd: string, args: string[]) => Result | undefined) => ({
    readThreads: f.readThreads,
    git: (cwd: string, args: string[]) => {
      const r = over(cwd, args);
      if (!r) return f.git(cwd, args);
      f.calls.push(`${cwd}: ${args.join(" ")}`);
      return r;
    },
  });
  const isRef = (args: string[], branch: string) => args.join(" ") === `rev-parse --verify --quiet refs/heads/${branch}`;

  test("a worktree whose HEAD moved since the inventory is skipped with nothing removed; the others still go", () => {
    for (const branch of ["t3/a", null] as const) {
      const f = fake([{ name: "a", branch }, { name: "b" }]);
      const inv = inventoryT3Worktrees(f);
      f.calls.length = 0;
      const out = pruneT3Worktrees(inv, answering(f, (cwd, args) => (cwd === wt("a") && args.join(" ") === "rev-parse HEAD" ? { code: 0, stdout: "newer-sha\n", stderr: "" } : undefined)));
      expect(out[0]).toEqual({ path: wt("a"), branch, removed: false, branchDeleted: false, error: "HEAD moved since the inventory; skipped" });
      expect(mutations(f)).toEqual([`${REPO}: worktree remove ${wt("b")}`, `${REPO}: branch -d t3/b`]);
    }
  });

  test("a worktree that switched branch (or detached, or attached) at the same commit is skipped with nothing removed", () => {
    const sym = (stdout: string, code = 0): Result => ({ code, stdout, stderr: "" });
    for (const [spec, now, error] of [
      [{ name: "a" }, sym("refs/heads/feature/x\n"), "branch feature/x is checked out now, not branch t3/a the inventory saw; skipped"],
      [{ name: "a" }, sym("", 1), "a detached HEAD is checked out now, not branch t3/a the inventory saw; skipped"],
      [{ name: "a", branch: null }, sym("refs/heads/t3/a\n"), "branch t3/a is checked out now, not the detached HEAD the inventory saw; skipped"],
      [{ name: "a" }, { code: 128, stdout: "", stderr: "fatal: not a git repository" }, "git symbolic-ref HEAD failed (fatal: not a git repository); skipped"],
    ] as const) {
      const f = fake([spec]);
      const inv = inventoryT3Worktrees(f);
      f.calls.length = 0;
      const out = pruneT3Worktrees(inv, answering(f, (cwd, args) => (cwd === wt("a") && args.join(" ") === "symbolic-ref --quiet HEAD" ? now : undefined)));
      expect(out).toEqual([{ path: wt("a"), branch: spec.branch === null ? null : "t3/a", removed: false, branchDeleted: false, error }]);
      expect(mutations(f)).toEqual([]);
    }
  });

  test("a branch worktree whose branch ref moved, or no longer resolves, is skipped with nothing removed", () => {
    const moved = { code: 0, stdout: "newer-sha\n", stderr: "" };
    const gone = { code: 1, stdout: "", stderr: "" };
    for (const [ref, error] of [
      [moved, "branch t3/a moved since the inventory; skipped"],
      [gone, "branch t3/a can't be resolved any more; skipped"],
    ] as const) {
      const f = fake([{ name: "a" }]);
      const inv = inventoryT3Worktrees(f);
      f.calls.length = 0;
      const out = pruneT3Worktrees(inv, answering(f, (_cwd, args) => (isRef(args, "t3/a") ? ref : undefined)));
      expect(out).toEqual([{ path: wt("a"), branch: "t3/a", removed: false, branchDeleted: false, error }]);
      expect(mutations(f)).toEqual([]);
    }
  });

  test("a failing re-check (git rev-parse in the worktree or the repo) skips the worktree with nothing removed", () => {
    const head = fake([{ name: "a" }], { fail: (cwd, args) => cwd === wt("a") && args.join(" ") === "rev-parse HEAD" });
    let out = pruneT3Worktrees(inventoryT3Worktrees(head), head);
    expect(out).toEqual([{ path: wt("a"), branch: "t3/a", removed: false, branchDeleted: false, error: "git rev-parse HEAD failed (fatal: refused); skipped" }]);
    expect(mutations(head)).toEqual([]);
    const f = fake([{ name: "a" }]);
    const inv = inventoryT3Worktrees(f);
    out = pruneT3Worktrees(inv, answering(f, (_cwd, args) => (isRef(args, "t3/a") ? { code: 128, stdout: "", stderr: "fatal: bad object" } : undefined)));
    expect(out[0]).toMatchObject({ removed: false, error: "branch t3/a can't be resolved any more; skipped" });
    expect(mutations(f)).toEqual([]);
  });

  test("a git call that throws (git couldn't start) counts as failed: that worktree is skipped and the rest still pruned", () => {
    const f = fake([{ name: "a" }, { name: "b" }]);
    const inv = inventoryT3Worktrees(f);
    f.calls.length = 0;
    const out = pruneT3Worktrees(inv, {
      readThreads: f.readThreads,
      git: (cwd, args) => {
        if (cwd === wt("a")) throw new Error("spawn git ENOENT");
        return f.git(cwd, args);
      },
    });
    expect(out[0]).toEqual({ path: wt("a"), branch: "t3/a", removed: false, branchDeleted: false, error: "git rev-parse HEAD failed (spawn git ENOENT); skipped" });
    expect(out[1]).toEqual({ path: wt("b"), branch: "t3/b", removed: true, branchDeleted: true });
    expect(mutations(f)).toEqual([`${REPO}: worktree remove ${wt("b")}`, `${REPO}: branch -d t3/b`]);
  });

  test("a t3/* branch that moves between the removal and -d is kept, and reported", () => {
    const f = fake([{ name: "a" }]);
    const inv = inventoryT3Worktrees(f);
    f.calls.length = 0;
    let refReads = 0;
    const out = pruneT3Worktrees(inv, answering(f, (_cwd, args) => (isRef(args, "t3/a") && ++refReads === 2 ? { code: 0, stdout: "newer-sha\n", stderr: "" } : undefined)));
    expect(out).toEqual([{ path: wt("a"), branch: "t3/a", removed: true, branchDeleted: false, error: "branch t3/a moved since the inventory; not deleted" }]);
    expect(mutations(f)).toEqual([`${REPO}: worktree remove ${wt("a")}`]);
  });

  test("T3's state is read after git's re-check, so it is the last thing checked before the removal", () => {
    const f = fake([{ name: "a" }]);
    const inv = inventoryT3Worktrees(f);
    const order: string[] = [];
    pruneT3Worktrees(inv, {
      git: (cwd, args) => (order.push(`git ${args.join(" ")}`), f.git(cwd, args)),
      readThreads: () => (order.push("T3"), f.readThreads()),
    });
    expect(order.slice(0, 5)).toEqual(["git rev-parse HEAD", "git symbolic-ref --quiet HEAD", "git rev-parse --verify --quiet refs/heads/t3/a", "T3", `git worktree remove ${wt("a")}`]);
  });

  test("with an unreadable T3 state nothing is pruned", () => {
    const f = fake([{ name: "a" }], { threads: new Error("no such table") });
    const inv = inventoryT3Worktrees(f);
    f.calls.length = 0;
    expect(pruneT3Worktrees(inv, f)).toEqual([]);
    expect(f.calls).toEqual([]);
  });
});

describe("describeT3Worktrees (the doctor line)", () => {
  const inv = (n: number, thread: T3ThreadRef[] | Error | undefined = undefined) =>
    inventoryT3Worktrees(fake(Array.from({ length: n }, (_, i) => ({ name: `w${i}` })), thread ? { threads: thread } : {}));
  const withOpen = fake([{ name: "o", thread: {} }]);

  test("✓ with counts below 10 removable", () => {
    expect(describeT3Worktrees(inv(9, [{ worktreePath: wt("x"), archived: false, deleted: false, settled: false }]))).toEqual({ status: "ok", detail: "9 worktrees, 9 removable" });
    expect(describeT3Worktrees(inventoryT3Worktrees(withOpen))).toEqual({ status: "ok", detail: "1 worktrees, 0 removable" });
  });

  test("⚠ at 10 or more removable, pointing at --prune", () => {
    expect(describeT3Worktrees(inv(10, [{ worktreePath: wt("x"), archived: false, deleted: false, settled: false }]))).toEqual({
      status: "warn",
      detail: "10 worktrees, 10 removable; run agentctl t3-worktrees --prune",
    });
  });

  test("⚠ when T3's state can't be read: cleanup disabled", () => {
    const d = describeT3Worktrees(inv(3, new Error("database is locked")));
    expect(d).toEqual({ status: "warn", detail: `3 worktrees; T3 thread state unreadable (database is locked): cleanup disabled` });
  });

  test("⚠ when a checkout couldn't be scanned, even with no worktrees found", () => {
    const f = fake([], { fail: (_cwd, args) => args[0] === "worktree" });
    const d = describeT3Worktrees(inventoryT3Worktrees(f));
    expect(d.status).toBe("warn");
    expect(d.detail).toBe(`0 worktrees found, 0 removable, but 1 checkout(s) couldn't be scanned: ${REPO}: git worktree list failed (fatal: refused)`);
  });

  test("✓ with no T3 worktrees at all, whatever the state says", () => {
    expect(describeT3Worktrees(inv(0, new Error("not found")))).toEqual({ status: "ok", detail: `no worktrees under ${T3}/worktrees` });
  });
});

describe("parseWorktreeList", () => {
  test("skips the main worktree and reads branch, HEAD and locked", () => {
    const text = "worktree /r\nHEAD 1\nbranch refs/heads/main\n\nworktree /t/a\nHEAD 2\nbranch refs/heads/t3/a\nlocked reason here\n\nworktree /t/b\nHEAD 3\ndetached\nprunable gitdir file points to non-existent location\n";
    expect(parseWorktreeList(text)).toEqual([
      { path: "/t/a", head: "2", branch: "t3/a", locked: true },
      { path: "/t/b", head: "3", branch: null, locked: false },
    ]);
  });
});

describe("readT3Threads", () => {
  const home = () => {
    const h = mkdtempSync(join(tmpdir(), "t3-home-test-"));
    mkdirSync(join(h, "userdata"));
    return h;
  };
  const makeDb = (h: string, schema: string, rows: unknown[][] = []) => {
    const db = new Database(join(h, "userdata", "statev2.sqlite"));
    db.run(schema);
    for (const r of rows) db.run("INSERT INTO orchestration_v2_projection_threads (archived_at, deleted_at, payload_json) VALUES (?, ?, ?)", r as any);
    db.close();
  };
  const SCHEMA = "CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT, archived_at TEXT, deleted_at TEXT, payload_json TEXT NOT NULL)";

  test("maps worktreePath to archived/deleted from the columns or the payload", () => {
    const h = home();
    makeDb(h, SCHEMA, [
      [null, null, JSON.stringify({ worktreePath: "/w/open", settledAt: null })],
      ["2026-12-01", null, JSON.stringify({ worktreePath: "/w/arch" })],
      [null, null, JSON.stringify({ worktreePath: "/w/del", deletedAt: "2026-12-01", settledAt: "2026-12-01" })],
      [null, null, JSON.stringify({ worktreePath: null })],
    ]);
    expect(readT3Threads(h)).toEqual([
      { worktreePath: "/w/open", archived: false, deleted: false, settled: false },
      { worktreePath: "/w/arch", archived: true, deleted: false, settled: false },
      { worktreePath: "/w/del", archived: false, deleted: true, settled: true },
      { worktreePath: "", archived: false, deleted: false, settled: false },
    ]);
  });

  test("a missing file throws and is not created", () => {
    const h = home();
    expect(() => readT3Threads(h)).toThrow(/not found/);
    expect(existsSync(join(h, "userdata", "statev2.sqlite"))).toBe(false);
  });

  test("a missing table or column, or a broken payload, throws", () => {
    const a = home();
    makeDb(a, "CREATE TABLE other (x TEXT)");
    expect(() => readT3Threads(a)).toThrow();
    const b = home();
    makeDb(b, "CREATE TABLE orchestration_v2_projection_threads (archived_at TEXT, payload_json TEXT)");
    expect(() => readT3Threads(b)).toThrow();
    const c = home();
    makeDb(c, SCHEMA, [[null, null, "{not json"]]);
    expect(() => readT3Threads(c)).toThrow();
    // A field of an unexpected type is a schema change, not a timestamp: an open thread mustn't read as archived.
    for (const payload of [{ worktreePath: "/w/x", archivedAt: ["2026"] }, { worktreePath: "/w/x", deletedAt: 1 }, { worktreePath: "/w/x", settledAt: true }, { worktreePath: 5 }, []]) {
      const d = home();
      makeDb(d, SCHEMA, [[null, null, JSON.stringify(payload)]]);
      expect(() => readT3Threads(d)).toThrow();
    }
  });

  test("the T3 database is only ever opened read-only", () => {
    const src = readFileSync(join(import.meta.dir, "..", "src", "t3worktrees.ts"), "utf8");
    const opens = src.match(/new Database\([^)]*\)/g) ?? [];
    expect(opens).toEqual(["new Database(path, { readonly: true })"]);
  });

  test("t3Home defaults to ~/.t3 and can be set in this machine's config", () => {
    expect(t3HomeOf({})).toMatch(/\/\.t3$/);
    expect(t3HomeOf({ t3Home: "/opt/t3" })).toBe("/opt/t3");
  });
});

// The pump's automatic prune (src/t3prune.ts) over the same fake git and T3 state, with an in-memory state.json.
describe("t3PruneTick (the pump's automatic prune)", () => {
  const H = 3_600_000;
  const iso = (ms: number) => new Date(ms).toISOString();
  const SPECS: Spec[] = [{ name: "old", ageMin: 30 * 60 }, { name: "young", ageMin: 5 * 60 }, { name: "open", ageMin: 30 * 60, thread: {} }];

  function setup(o: { cfg?: { t3WorktreePrune?: boolean; exclude?: string[] }; state?: Partial<State>; worktrees?: Fake; worktreeIO?: T3PruneIO["worktreeIO"]; updateFails?: boolean; now?: () => number } = {}) {
    const f = o.worktrees ?? fake(SPECS);
    const state = { repos: {}, plansByDay: {}, repoCache: { at: iso(NOW), repos: [] }, ...o.state } as State;
    const logs: string[] = [];
    const calls = { loadState: 0, updateState: 0, worktreeIO: [] as number[], repos: [] as string[][] };
    const io: T3PruneIO = {
      loadConfig: () => ({ t3Home: T3, exclude: [], ...o.cfg }),
      loadState: () => (calls.loadState++, structuredClone(state)),
      updateState: (mutate) => {
        calls.updateState++;
        if (o.updateFails) throw new Error("state.json is read-only");
        mutate(state);
        return state;
      },
      worktreeIO: o.worktreeIO ?? ((_cfg, repos, ms) => (calls.worktreeIO.push(ms), calls.repos.push(repos.map((r) => r.slug)), f)),
      log: (m) => void logs.push(m),
      now: o.now ?? (() => NOW),
    };
    return { io, f, state, logs, calls };
  }
  const removed = (f: Fake) => f.calls.filter((c) => c.includes("worktree remove")).map((c) => c.split("/").pop());

  test("with t3WorktreePrune unset and no run yet, it runs: a 24h floor on top of every rule, removals logged by path and branch", () => {
    const { io, f, state, logs, calls } = setup();
    const run = t3PruneTick(io);
    expect(run).toEqual({ at: iso(NOW), removed: 1, failed: 0, left: 2 });
    expect(removed(f)).toEqual(["old"]);
    expect(state.t3Prune).toEqual({ lastRunAt: iso(NOW), runs: [run!] });
    expect(logs).toContain(`t3-prune: removed ${wt("old")} [t3/old]`);
    expect(logs.at(-1)).toBe("t3-prune: removed 1 of 3 T3 worktrees, 2 left");
    // The scan's git calls get the doctor's 5 s; removal gets longer, since it may delete a big tree.
    expect(calls.worktreeIO).toEqual([5_000, PRUNE_GIT_TIMEOUT_MS]);
    expect(AUTO_MIN_AGE_HOURS).toBe(24);
  });

  test("runs again only once the last run is 6 hours old", () => {
    expect(T3_PRUNE_INTERVAL_HOURS).toBe(6);
    const recent = setup({ state: { t3Prune: { lastRunAt: iso(NOW - 6 * H + 1) } } });
    expect(t3PruneTick(recent.io)).toBeNull();
    expect(recent.calls).toMatchObject({ updateState: 0, worktreeIO: [] });
    expect(recent.f.calls).toEqual([]);
    const due = setup({ state: { t3Prune: { lastRunAt: iso(NOW - 6 * H) } } });
    expect(t3PruneTick(due.io)?.removed).toBe(1);
    expect(t3PruneDue(undefined, NOW)).toBe(true);
    expect(t3PruneDue({ lastRunAt: "garbage" }, NOW)).toBe(true);
  });

  test('"t3WorktreePrune": false never scans, removes or records anything', () => {
    const { io, f, state, calls } = setup({ cfg: { t3WorktreePrune: false } });
    expect(t3PruneTick(io)).toBeNull();
    expect(calls).toEqual({ loadState: 0, updateState: 0, worktreeIO: [], repos: [] });
    expect(f.calls).toEqual([]);
    expect(state.t3Prune).toBeUndefined();
  });

  test("with T3's state unreadable it removes nothing and records why", () => {
    const { io, f, state } = setup({ worktrees: fake(SPECS, { threads: new Error("statev2.sqlite not found") }) });
    const run = t3PruneTick(io);
    expect(run).toEqual({ at: iso(NOW), removed: 0, failed: 0, left: 3, unreadable: "statev2.sqlite not found" });
    expect(removed(f)).toEqual([]);
    expect(state.t3Prune!.runs).toEqual([run!]);
  });

  test("a removal git refuses is counted and logged by path and branch only", () => {
    const f = fake(SPECS, { fail: (_cwd, args) => args[0] === "worktree" && args[1] === "remove" });
    const { io, logs } = setup({ worktrees: f });
    expect(t3PruneTick(io)).toMatchObject({ removed: 0, failed: 1, left: 3 });
    expect(logs).toContain(`t3-prune: couldn't remove ${wt("old")} [t3/old]`);
    expect(logs.join("\n")).not.toContain("fatal: refused");
  });

  test("a throwing scan is logged and recorded, and the next tick doesn't retry it before the interval", () => {
    const { io, state, logs } = setup({ worktreeIO: () => { throw new Error("git: spawn failed\nmore"); } });
    const run = t3PruneTick(io);
    expect(run).toEqual({ at: iso(NOW), removed: 0, failed: 0, left: 0, error: "git: spawn failed" });
    expect(logs).toEqual(["t3-prune failed: git: spawn failed"]);
    expect(state.t3Prune).toEqual({ lastRunAt: iso(NOW), runs: [run!] });
    expect(t3PruneDue(state.t3Prune, NOW + 5 * 60_000)).toBe(false);
  });

  test("never throws, even when state can't be written or config can't be read", () => {
    const ro = setup({ updateFails: true });
    expect(t3PruneTick(ro.io)).toBeNull();
    expect(ro.logs).toEqual(["t3-prune failed: state.json is read-only"]);
    const bad = setup();
    expect(t3PruneTick({ ...bad.io, loadConfig: () => { throw new Error("config.json isn't valid JSON"); } })).toBeNull();
    expect(bad.logs).toEqual(["t3-prune failed: config.json isn't valid JSON"]);
  });

  test("scans no repo the config excludes now, even when the cached repo list still has it as eligible", () => {
    const repo = (slug: string): RepoInfo => ({ slug, eligible: true, localPath: `/code/${slug}`, defaultBranch: "main", hasWorkflows: false, pushedAt: iso(NOW) });
    const { io, calls } = setup({ cfg: { exclude: ["O/Private"] }, state: { repoCache: { at: iso(NOW), repos: [repo("o/a"), repo("o/private")] } } });
    t3PruneTick(io);
    expect(calls.repos).toEqual([["o/a"], ["o/a"]]);
  });

  test("stops starting removals once its time budget is spent, logs each removal as it happens, and records what it left", () => {
    let spent = false;
    const events: string[] = [];
    const base = fake([{ name: "a", ageMin: 30 * 60 }, { name: "b", ageMin: 30 * 60 }, { name: "c", ageMin: 30 * 60 }]);
    const f: Fake = {
      ...base,
      git: (cwd, args) => {
        if (args[0] === "worktree" && args[1] === "remove") {
          events.push(`git remove ${args[2].split("/").pop()}`);
          spent = true;
        }
        if (args[0] === "branch") events.push(`git branch ${args.slice(1).join(" ")}`);
        return base.git(cwd, args);
      },
    };
    const { io, logs } = setup({ worktrees: f, now: () => (spent ? NOW + PRUNE_BUDGET_MS + 1 : NOW) });
    const log = io.log;
    io.log = (m) => (events.push(`log ${m}`), log(m));
    expect(t3PruneTick(io)).toMatchObject({ removed: 1, failed: 0, left: 2, deferred: 2 });
    // The removal is logged right after git removed the worktree, before its branch is deleted.
    expect(events.slice(0, 3)).toEqual(["git remove a", `log t3-prune: removed ${wt("a")} [t3/a]`, "git branch -d t3/a"]);
    expect(logs.at(-1)).toBe("t3-prune: removed 1 of 3 T3 worktrees, 2 left; 2 left for the next run (out of time)");
    expect(PRUNE_BUDGET_MS).toBe(5 * 60_000);
  });

  test("within a tick: waits for the next tick when too little time is left, and starts no removal past the tick deadline", () => {
    expect(T3_PRUNE_TICK_DEADLINE_MS).toBe(12 * 60_000);
    const late = setup();
    expect(t3PruneTick(late.io, NOW + T3_PRUNE_MIN_TIME_MS - 1)).toBeNull();
    expect(late.calls).toMatchObject({ updateState: 0, worktreeIO: [] });
    expect(late.state.t3Prune).toBeUndefined();
    expect(late.logs).toEqual(["t3-prune: due, but this tick has too little time left; the next tick runs it"]);
    // Enough time to scan, but the clock passes the tick deadline (well before the 5-minute budget) after one removal.
    let removals = 0;
    const base = fake([{ name: "a", ageMin: 30 * 60 }, { name: "b", ageMin: 30 * 60 }]);
    const f: Fake = { ...base, git: (cwd, args) => (args[1] === "remove" && removals++, base.git(cwd, args)) };
    const deadline = NOW + T3_PRUNE_MIN_TIME_MS;
    const tight = setup({ worktrees: f, now: () => (removals ? deadline + 1 : NOW) });
    expect(t3PruneTick(tight.io, deadline)).toMatchObject({ removed: 1, deferred: 1 });
  });

  test("a branch it keeps is logged after the removal line", () => {
    const { io, logs } = setup({ worktrees: fake([{ name: "imp", branch: "agent/imp-1", ageMin: 30 * 60 }]) });
    t3PruneTick(io);
    expect(logs.slice(0, 2)).toEqual([`t3-prune: removed ${wt("imp")} [agent/imp-1]`, `t3-prune: kept branch agent/imp-1 of ${wt("imp")}`]);
  });

  test("writes only state.t3Prune, only through updateState, and keeps 7 days of runs", () => {
    const old = { at: iso(NOW - 7 * 24 * H - 1), removed: 3, failed: 0, left: 9 };
    const week = { at: iso(NOW - 7 * 24 * H), removed: 2, failed: 0, left: 8 };
    const other = { tickFailure: { since: iso(NOW), lastAt: iso(NOW), count: 1, error: "x" }, plansByDay: { "2026-12-03": 2 } };
    const { io, state, calls } = setup({ state: { ...other, t3Prune: { lastRunAt: iso(NOW - 7 * H), runs: [old, week] } } });
    const before = structuredClone(state);
    const run = t3PruneTick(io)!;
    expect(calls.updateState).toBe(2);
    expect(state.t3Prune).toEqual({ lastRunAt: iso(NOW), runs: [week, run] });
    const { t3Prune: _a, ...rest } = state;
    const { t3Prune: _b, ...restBefore } = before;
    expect(rest).toEqual(restBefore);
  });
});

describe("pruneT3Worktrees: deadline and onOutcome", () => {
  test("starts no worktree past the deadline, and reports each outcome as it happens", () => {
    const f = fake([{ name: "a" }, { name: "b" }]);
    const inv = inventoryT3Worktrees(f);
    expect(pruneT3Worktrees(inv, f, { deadline: NOW - 1, now: () => NOW })).toEqual([]);
    expect(f.calls.some((c) => c.includes("worktree remove"))).toBe(false);
    const heard: string[] = [];
    const out = pruneT3Worktrees(inv, f, { deadline: NOW, now: () => NOW, onOutcome: (o) => heard.push(o.path) });
    expect(out.map((o) => o.removed)).toEqual([true, true]);
    expect(heard).toEqual([wt("a"), wt("b")]);
  });
});

describe("pruneT3Worktrees: a deadline reached during a worktree", () => {
  test("past the deadline after the re-checks, the worktree isn't removed and has no outcome (the caller counts it as deferred)", () => {
    let t = NOW;
    const base = fake([{ name: "a" }]);
    const inv = inventoryT3Worktrees(base);
    // The re-check of HEAD is slow: the clock passes the deadline during it.
    const f: Fake = { ...base, git: (cwd, args) => (args.join(" ") === "rev-parse HEAD" && (t = NOW + 2), base.git(cwd, args)) };
    expect(pruneT3Worktrees(inv, f, { deadline: NOW + 1, now: () => t })).toEqual([]);
    expect(base.calls.some((c) => c.includes("worktree remove"))).toBe(false);
  });

  test("hardDeadline cuts each git call's timeout to the time left, and past it no git call runs", () => {
    let t = NOW;
    const timeouts: (number | undefined)[] = [];
    const base = fake([{ name: "a" }]);
    const inv = inventoryT3Worktrees(base);
    const f: Fake = {
      ...base,
      git: (cwd, args, timeoutMs) => {
        timeouts.push(timeoutMs);
        const r = base.git(cwd, args);
        // The removal itself runs until the hard deadline.
        if (args[1] === "remove") t = NOW + 60_000;
        return r;
      },
    };
    const out = pruneT3Worktrees(inv, f, { deadline: NOW, hardDeadline: NOW + 60_000, now: () => t });
    expect(timeouts.every((ms) => ms === 60_000)).toBe(true);
    expect(out).toEqual([{ path: wt("a"), branch: "t3/a", removed: true, branchDeleted: false, error: "branch t3/a can't be resolved any more; not deleted" }]);
    // Only the re-check before removal resolved the branch; after the hard deadline nothing ran.
    expect(base.calls.filter((c) => c.endsWith("refs/heads/t3/a"))).toHaveLength(1);
    expect(base.calls.some((c) => c.includes("branch -d"))).toBe(false);
    expect(base.calls.filter((c) => c.includes("worktree remove"))).toHaveLength(1);
  });
});

// ---------- the job rule: a settled open thread linked to jobs that all finished a day or more ago ----------

const HOUR_MS = 3_600_000;
const finished = (hoursAgo: number) => new Date(NOW - hoursAgo * HOUR_MS).toISOString();
const job = (id: string, name: string, over: Partial<JobLink> = {}): JobLink => ({ id, status: "done", finishedAt: finished(25), t3Worktree: wt(name), ...over });
const SETTLED = { settled: true };

describe("inventoryT3Worktrees: the job rule", () => {
  test("a settled open thread linked to a job finished 24h+ ago, clean and landed, is removable with the job id", () => {
    const inv = inventoryT3Worktrees(fake([{ name: "j", thread: SETTLED }], { jobs: [job("20261201-0000-implement-x-1-aaaa", "j")] }));
    const w = byName(inv).j;
    expect(w).toMatchObject({ thread: "open", settled: true, job: "20261201-0000-implement-x-1-aaaa", jobs: ["20261201-0000-implement-x-1-aaaa"], removable: true });
    expect(w.why).toBe("thread open (settled), job 20261201-0000-implement-x-1-aaaa finished 24h+ ago, clean, landed, 5h old");
    expect(inv.removable).toBe(1);
  });

  test("failed and blocked jobs count as finished too; exactly 24h is old enough", () => {
    const inv = inventoryT3Worktrees(
      fake([{ name: "f", thread: SETTLED }, { name: "b", thread: SETTLED }, { name: "edge", thread: SETTLED }], {
        jobs: [job("f1", "f", { status: "failed" }), job("b1", "b", { status: "blocked" }), job("e1", "edge", { finishedAt: finished(JOB_FINISHED_MIN_AGE_HOURS) })],
      }),
    );
    expect(removable(inv)).toEqual(["f", "b", "edge"]);
  });

  test("a job path is matched after normalizing it as the inventory does", () => {
    const inv = inventoryT3Worktrees(fake([{ name: "j", thread: SETTLED }], { jobs: [job("j1", "j", { t3Worktree: `${wt("j")}/` }), job("other", "elsewhere")] }));
    expect(byName(inv).j).toMatchObject({ job: "j1", removable: true });
  });

  // Each keep case, with its own why.
  const keep = (name: string, spec: Partial<Spec>, jobs: JobLink[] | Error, why: string, over: { cwd?: string; threads?: T3ThreadRef[] | Error } = {}) =>
    test(name, () => {
      const inv = inventoryT3Worktrees(fake([{ name: "j", thread: SETTLED, ...spec }], { jobs, ...over }));
      const w = byName(inv).j;
      expect(w.removable).toBe(false);
      expect(w.why).toBe(why);
      expect(inv.removable).toBe(0);
    });

  keep("no job linked: kept as before", {}, [job("other", "elsewhere")], "thread open (settled; T3 may resume it)");
  keep("no job records at all: kept as before", {}, [], "thread open (settled; T3 may resume it)");
  keep("linked job launched", {}, [job("j1", "j", { status: "launched", finishedAt: undefined })], "thread open (settled); its job j1 is still launched");
  keep("linked job running", {}, [job("j1", "j", { status: "running", finishedAt: undefined })], "thread open (settled); its job j1 is still running");
  keep("linked job stalled", {}, [job("j1", "j", { status: "stalled" })], "thread open (settled); its job j1 is stalled, not finished by its worker");
  keep("linked job without finishedAt", {}, [job("j1", "j", { finishedAt: undefined })], "thread open (settled); its job j1 has no valid finish time");
  keep("linked job with a garbage finishedAt", {}, [job("j1", "j", { finishedAt: "yesterday" })], "thread open (settled); its job j1 has no valid finish time");
  keep("linked job finished under 24h ago", {}, [job("j1", "j", { finishedAt: finished(23) })], "thread open (settled); its job j1 finished 23h ago (< 24h)");
  keep("a row on the path unsettled (the owner reopened it)", { thread: { settled: false } }, [job("j1", "j")], "thread open");
  keep("a second, unsettled row on the path (a council child running)", {}, [job("j1", "j")], "thread open", {
    threads: [BACKGROUND, { worktreePath: wt("j"), archived: false, deleted: false, settled: true }, { worktreePath: wt("j"), archived: false, deleted: false, settled: false }],
  });
  keep("two jobs linked, one still running", {}, [job("a1", "j"), job("a2", "j", { status: "running", finishedAt: undefined })], "thread open (settled); its job a2 is still running");
  keep("two jobs linked, one finished under 24h ago", {}, [job("a1", "j", { finishedAt: finished(2) }), job("a2", "j")], "thread open (settled); its job a1 finished 2h ago (< 24h)");
  keep("job records unreadable", {}, new Error("EACCES"), "thread open (settled); job records unreadable (EACCES)");
  keep("dirty", { status: " M x.ts\n" }, [job("j1", "j")], "uncommitted or untracked changes");
  keep("unlanded", { landed: false }, [job("j1", "j")], "branch t3/j not in origin/main nor equal to its pushed upstream");
  keep("locked", { locked: true }, [job("j1", "j")], "locked");
  keep("this process's cwd", {}, [job("j1", "j")], "this process's working directory", { cwd: wt("j") });
  keep("T3 state unreadable", {}, [job("j1", "j")], "T3 thread state unreadable (database is locked)", { threads: new Error("database is locked") });

  test("the latest linked job is named on a kept worktree too", () => {
    const inv = inventoryT3Worktrees(fake([{ name: "j", thread: SETTLED }], { jobs: [job("20261201-a", "j"), job("20261202-b", "j", { status: "running", finishedAt: undefined })] }));
    expect(byName(inv).j).toMatchObject({ job: "20261202-b", jobs: ["20261201-a", "20261202-b"], removable: false });
  });

  test("archived, deleted and no-row worktrees ignore the job records, and an unsettled open one never reads them", () => {
    let reads = 0;
    const f = fake([{ name: "gone" }, { name: "arch", thread: { archived: true } }, { name: "open", thread: {} }], { jobs: [job("j1", "gone", { status: "running" })] });
    const listJobs = f.listJobs!;
    const inv = inventoryT3Worktrees({ ...f, listJobs: () => (reads++, listJobs()) });
    expect(removable(inv)).toEqual(["gone", "arch"]);
    expect(byName(inv).gone.job).toBeUndefined();
    expect(reads).toBe(0);
  });

  test("the job records are read once per inventory", () => {
    let reads = 0;
    const f = fake([{ name: "a", thread: SETTLED }, { name: "b", thread: SETTLED }], { jobs: [job("a1", "a"), job("b1", "b")] });
    const listJobs = f.listJobs!;
    expect(inventoryT3Worktrees({ ...f, listJobs: () => (reads++, listJobs()) }).removable).toBe(2);
    expect(reads).toBe(1);
  });

  test("the text report names the job rule", () => {
    const inv = inventoryT3Worktrees(fake([{ name: "j", thread: SETTLED }], { jobs: [job("j1", "j")] }));
    expect(renderT3Inventory(inv)).toContain(`removable  open/settled ${wt("j")} [t3/j] — thread open (settled), job j1 finished 24h+ ago`);
  });
});

describe("pruneT3Worktrees: a worktree admitted through the job rule", () => {
  const setup = (jobs: JobLink[] = [job("j1", "j")]) => {
    const f = fake([{ name: "j", thread: SETTLED }, { name: "plain" }], { jobs });
    const inv = inventoryT3Worktrees(f);
    expect(removable(inv)).toEqual(["j", "plain"]);
    f.calls.length = 0;
    return { f, inv };
  };
  const settledRow = (settled = true): T3ThreadRef => ({ worktreePath: wt("j"), archived: false, deleted: false, settled });
  const outcome = (out: ReturnType<typeof pruneT3Worktrees>) => out.map((o) => [o.path.split("/").pop(), o.removed, o.error ?? ""]);

  test("still settled and still eligible: removed with `git worktree remove` and `git branch -d`, never forced", () => {
    const { f, inv } = setup();
    const out = pruneT3Worktrees(inv, f, { now: () => NOW });
    expect(mutations(f)).toEqual([`${REPO}: worktree remove ${wt("j")}`, `${REPO}: branch -d t3/j`, `${REPO}: worktree remove ${wt("plain")}`, `${REPO}: branch -d t3/plain`]);
    expect(f.calls.join("\n")).not.toMatch(/--force|-f\b| -D\b/);
    expect(outcome(out)).toEqual([["j", true, ""], ["plain", true, ""]]);
  });

  const skipped = (name: string, io: (f: Fake) => Partial<Pick<T3WorktreeIO, "readThreads" | "listJobs">>, error: string, now = NOW) =>
    test(name, () => {
      const { f, inv } = setup();
      const out = pruneT3Worktrees(inv, { git: f.git, readThreads: f.readThreads, listJobs: f.listJobs, ...io(f) }, { now: () => now });
      expect(mutations(f)).toEqual([`${REPO}: worktree remove ${wt("plain")}`, `${REPO}: branch -d t3/plain`]);
      expect(outcome(out)).toEqual([["j", false, error], ["plain", true, ""]]);
    });

  skipped("a row on its path became unsettled: skipped", () => ({ readThreads: () => [BACKGROUND, settledRow(false)] }), "a thread on it is no longer settled; skipped");
  skipped("a new unsettled row appeared on its path: skipped", () => ({ readThreads: () => [BACKGROUND, settledRow(), settledRow(false)] }), "a thread on it is no longer settled; skipped");
  skipped("its job record vanished: skipped", () => ({ listJobs: () => [] }), "job rule no longer holds (thread open (settled; T3 may resume it)); skipped");
  skipped(
    "its job is no longer eligible (a second, running job linked): skipped",
    () => ({ listJobs: () => [job("j1", "j"), job("j2", "j", { status: "running", finishedAt: undefined })] }),
    "job rule no longer holds (thread open (settled); its job j2 is still running); skipped",
  );
  skipped(
    "its job's finish time no longer reads as a day old: skipped",
    () => ({ listJobs: () => [job("j1", "j", { finishedAt: finished(1) })] }),
    "job rule no longer holds (thread open (settled); its job j1 finished 60 min ago (< 24h)); skipped",
  );
  skipped(
    "listJobs throws: skipped",
    () => ({
      listJobs: () => {
        throw new Error("EIO");
      },
    }),
    "job records unreadable (EIO); skipped",
  );
  skipped("no job records to re-read at all: skipped", () => ({ listJobs: undefined }), "job records unreadable (no job records to re-check); skipped");

  test("one of two jobs the inventory saw linked is gone (record deleted or relinked) though the other still passes: skipped", () => {
    const f = fake([{ name: "j", thread: SETTLED }], { jobs: [job("a1", "j"), job("a2", "j")] });
    const inv = inventoryT3Worktrees(f);
    expect(byName(inv).j).toMatchObject({ removable: true, jobs: ["a1", "a2"] });
    f.calls.length = 0;
    for (const rest of [[job("a2", "j")], [job("a1", "elsewhere"), job("a2", "j")]]) {
      const out = pruneT3Worktrees(inv, { git: f.git, readThreads: f.readThreads, listJobs: () => rest }, { now: () => NOW });
      expect(outcome(out)).toEqual([["j", false, "job a1 no longer links to it; skipped"]]);
    }
    expect(mutations(f)).toEqual([]);
  });

  test("a job linked since the inventory still has to be eligible", () => {
    const { f, inv } = setup();
    const out = pruneT3Worktrees(inv, { git: f.git, readThreads: f.readThreads, listJobs: () => [job("j1", "j"), job("j0", "j", { finishedAt: finished(3) })] }, { now: () => NOW });
    expect(outcome(out)[0]).toEqual(["j", false, "job rule no longer holds (thread open (settled); its job j0 finished 3h ago (< 24h)); skipped"]);
  });

  test("its thread archived or deleted since the inventory: removed under the old rule", () => {
    const { f, inv } = setup();
    const out = pruneT3Worktrees(inv, { git: f.git, readThreads: () => [BACKGROUND, { ...settledRow(), archived: true }], listJobs: () => [] }, { now: () => NOW });
    expect(outcome(out)).toEqual([["j", true, ""], ["plain", true, ""]]);
  });

  test("a worktree with no thread at the inventory that gets a settled, job-linked thread meanwhile is still skipped", () => {
    const f = fake([{ name: "plain" }], { jobs: [job("j1", "plain")] });
    const inv = inventoryT3Worktrees(f);
    f.calls.length = 0;
    const out = pruneT3Worktrees(inv, { git: f.git, readThreads: () => [BACKGROUND, { worktreePath: wt("plain"), archived: false, deleted: false, settled: true }], listJobs: f.listJobs }, { now: () => NOW });
    expect(mutations(f)).toEqual([]);
    expect(outcome(out)).toEqual([["plain", false, "its thread is open again; skipped"]]);
  });
});

describe("t3PruneTick: job-linked worktrees", () => {
  const SPECS: Spec[] = [
    { name: "eligible", ageMin: 30 * 60, thread: SETTLED },
    { name: "recent", ageMin: 30 * 60, thread: SETTLED },
    { name: "nojob", ageMin: 30 * 60, thread: SETTLED },
  ];
  const JOBS = [job("j-eligible", "eligible"), job("j-recent", "recent", { finishedAt: finished(23) })];
  const tickIO = (f: Fake, cfg: { t3WorktreePrune?: boolean } = {}) => {
    const state = { repos: {}, plansByDay: {}, repoCache: { at: new Date(NOW).toISOString(), repos: [] } } as unknown as State;
    const io: T3PruneIO = {
      loadConfig: () => ({ t3Home: T3, exclude: [], ...cfg }),
      loadState: () => structuredClone(state),
      updateState: (mutate) => (mutate(state), state),
      worktreeIO: () => f,
      log: () => {},
      now: () => NOW,
    };
    return io;
  };

  test("removes the eligible job worktree and keeps the 23h one and the non-job settled one", () => {
    const f = fake(SPECS, { jobs: JOBS });
    const run = t3PruneTick(tickIO(f));
    expect(run).toMatchObject({ removed: 1, failed: 0, left: 2 });
    expect(f.calls.filter((c) => c.includes("worktree remove"))).toEqual([`${REPO}: worktree remove ${wt("eligible")}`]);
  });

  test('does nothing with "t3WorktreePrune": false', () => {
    const f = fake(SPECS, { jobs: JOBS });
    expect(t3PruneTick(tickIO(f, { t3WorktreePrune: false }))).toBeNull();
    expect(f.calls).toEqual([]);
  });
});

describe("linkedT3Worktree", () => {
  test("a toplevel strictly inside <t3Home>/worktrees/ is linked, normalized", () => {
    expect(linkedT3Worktree(`${T3}/worktrees/pipeline/t3-abc\n`, T3)).toBe(`${T3}/worktrees/pipeline/t3-abc`);
    expect(linkedT3Worktree(`${T3}/worktrees/pipeline/x/../t3-abc/`, T3)).toBe(`${T3}/worktrees/pipeline/t3-abc`);
  });

  test("nothing from the pipeline's checkout, a job clone, /tmp, the worktrees folder itself, or no checkout", () => {
    for (const p of [REPO, "/home/u/.agent-workflow/worktrees/20261205-job", "/tmp/x", `${T3}/worktrees`, `${T3}/worktrees/`, `${T3}/worktrees-other/x`, T3, `${T3}/worktrees/..`, "", null])
      expect(linkedT3Worktree(p, T3)).toBeNull();
  });
});
