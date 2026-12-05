import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { run, runOk } from "../src/sh";
import { clonePath, deleteLocalBranch, ensureClone, pinGhToOrigin, pruneMergedBranches } from "../src/workspace";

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

describe("gh default repo in an agent clone", () => {
  const resolved = (clone: string) => run(["git", "-C", clone, "config", "--local", "--get-regexp", "gh-resolved"]).stdout.trim();
  // What `gh repo clone` of a fork leaves: the parent as `upstream`, marked as gh's default repo.
  const forkShaped = (clone: string, git: (cwd: string, ...a: string[]) => string) => {
    git(clone, "remote", "add", "upstream", "https://github.com/parent/repo.git");
    git(clone, "config", "remote.upstream.gh-resolved", "base");
  };

  test("a fork clone's upstream default is replaced by origin, and a second call changes nothing", () => {
    const { clone, git } = setup();
    forkShaped(clone, git);
    pinGhToOrigin(clone);
    expect(resolved(clone)).toBe("remote.origin.gh-resolved base");
    const config = runOk(["git", "-C", clone, "config", "--local", "--list"]);
    pinGhToOrigin(clone);
    expect(runOk(["git", "-C", clone, "config", "--local", "--list"])).toBe(config);
  });

  test("keys holding several values are unset once and collapsed, not a failure", () => {
    const { clone, git } = setup();
    forkShaped(clone, git);
    git(clone, "config", "--add", "remote.upstream.gh-resolved", "base");
    git(clone, "config", "--add", "remote.origin.gh-resolved", "base");
    git(clone, "config", "--add", "remote.origin.gh-resolved", "other");
    pinGhToOrigin(clone);
    expect(resolved(clone)).toBe("remote.origin.gh-resolved base");
  });

  test("a clone with no upstream gets origin pinned", () => {
    const { clone } = setup();
    expect(resolved(clone)).toBe("");
    pinGhToOrigin(clone);
    expect(resolved(clone)).toBe("remote.origin.gh-resolved base");
  });

  test("ensureClone pins origin in an existing fork-shaped clone", () => {
    const { dir, clone: seed, git } = setup();
    const slug = "acme/widgets";
    const dest = clonePath(slug); // under the scratch AGENT_HOME (tests/preload.ts)
    mkdirSync(dirname(dest), { recursive: true });
    runOk(["git", "clone", "-q", join(dir, "origin.git"), dest]);
    forkShaped(dest, git);
    expect(ensureClone(slug, {})).toBe(dest);
    expect(resolved(dest)).toBe("remote.origin.gh-resolved base");
    expect(resolved(seed)).toBe(""); // other clones untouched
  });
});
