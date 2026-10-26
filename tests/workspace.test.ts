import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run, runOk } from "../src/sh";
import { deleteLocalBranch, pruneMergedBranches } from "../src/workspace";

// A bare "origin" and an agent clone with agent/imp-* branches pushed to it, as implement jobs leave them.
function setup() {
  const dir = mkdtempSync(join(tmpdir(), "workspace-"));
  const origin = join(dir, "origin.git");
  const clone = join(dir, "clone");
  const git = (cwd: string, ...a: string[]) => runOk(["git", "-C", cwd, "-c", "user.email=t@t", "-c", "user.name=t", ...a]);
  runOk(["git", "init", "--bare", "-b", "main", origin]);
  runOk(["git", "clone", "-q", origin, clone]);
  writeFileSync(join(clone, "a"), "a");
  git(clone, "add", "a");
  git(clone, "commit", "-qm", "a");
  git(clone, "push", "-q", "origin", "main");
  for (const n of [1, 2, 3]) {
    git(clone, "branch", `agent/imp-${n}`, "main");
    git(clone, "push", "-q", "-u", "origin", `agent/imp-${n}`);
  }
  const mergeOnOrigin = (n: number) => {
    git(clone, "push", "-q", "origin", "--delete", `agent/imp-${n}`);
    git(clone, "fetch", "-q", "origin", "--prune");
  };
  const branches = () => runOk(["git", "-C", clone, "branch", "--list", "agent/*", "--format=%(refname:short)"]).trim().split("\n").filter(Boolean);
  return { dir, clone, git, mergeOnOrigin, branches };
}

describe("merged agent/imp-* branches", () => {
  test("the sweep deletes branches gone from origin and keeps the rest", () => {
    const { dir, clone, git, mergeOnOrigin, branches } = setup();
    git(clone, "worktree", "add", "-q", join(dir, "wt"), "agent/imp-3");
    mergeOnOrigin(1);
    mergeOnOrigin(3);
    git(clone, "branch", "agent/task-9", "main");
    expect(pruneMergedBranches(clone)).toEqual(["agent/imp-1"]);
    // imp-2 is still on origin; imp-3 is checked out in a live worktree.
    expect(branches()).toEqual(["agent/imp-2", "agent/imp-3", "agent/task-9"]);
  });

  test("deleting a merged branch detaches the worktree that holds it and leaves its files", () => {
    const { dir, clone, git, mergeOnOrigin, branches } = setup();
    const wt = join(dir, "wt");
    git(clone, "worktree", "add", "-q", wt, "agent/imp-3");
    writeFileSync(join(wt, "wip"), "uncommitted");
    mergeOnOrigin(3);
    expect(deleteLocalBranch(clone, "agent/imp-3")).toBe(true);
    expect(branches()).toEqual(["agent/imp-1", "agent/imp-2"]);
    expect(run(["git", "-C", wt, "symbolic-ref", "-q", "HEAD"]).code).not.toBe(0);
    expect(existsSync(join(wt, "wip"))).toBe(true);
    expect(deleteLocalBranch(clone, "agent/imp-3")).toBe(false);
  });
});
