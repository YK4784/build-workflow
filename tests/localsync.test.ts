import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { freshRepoStates, recheckLocalSync, syncLocalCheckout } from "../src/localsync";
import { runOk } from "../src/sh";
import type { RepoInfo } from "../src/store";

// Real git repos: a bare "origin", the owner's checkout, and a second clone that plays "someone else pushed".
function setup() {
  const dir = mkdtempSync(join(tmpdir(), "localsync-"));
  const origin = join(dir, "origin.git");
  const local = join(dir, "local");
  const other = join(dir, "other");
  const git = (cwd: string, ...a: string[]) => runOk(["git", "-C", cwd, "-c", "user.email=t@t", "-c", "user.name=t", ...a]);
  runOk(["git", "init", "--bare", "-b", "main", origin]);
  runOk(["git", "clone", "-q", origin, local]);
  const commit = (cwd: string, file: string) => {
    writeFileSync(join(cwd, file), file);
    git(cwd, "add", file);
    git(cwd, "commit", "-qm", file);
  };
  commit(local, "a");
  git(local, "push", "-q", "origin", "main");
  runOk(["git", "clone", "-q", origin, other]);
  const repo: RepoInfo = { slug: "o/r", localPath: local, defaultBranch: "main", hasWorkflows: false, pushedAt: "", eligible: true };
  return { repo, local, other, git, commit };
}
const head = (cwd: string, ref = "HEAD") => runOk(["git", "-C", cwd, "rev-parse", ref]).trim();

describe("syncLocalCheckout", () => {
  test("in sync does nothing", () => {
    expect(syncLocalCheckout(setup().repo, {}).status).toBe("in-sync");
  });
  test("ahead: pushes local main", () => {
    const { repo, local, commit } = setup();
    commit(local, "b");
    expect(syncLocalCheckout(repo, {}, true).status).toBe("would-push");
    const r = syncLocalCheckout(repo, {});
    expect(r.status).toBe("pushed");
    expect(head(local, "origin/main")).toBe(head(local));
  });
  test("behind: fast-forwards local main, leaving unrelated uncommitted work alone", () => {
    const { repo, local, other, git, commit } = setup();
    commit(other, "c");
    git(other, "push", "-q", "origin", "main");
    writeFileSync(join(local, "wip.txt"), "uncommitted");
    const r = syncLocalCheckout(repo, {});
    expect(r.status).toBe("pulled");
    expect(head(local)).toBe(head(other));
    expect(runOk(["git", "-C", local, "status", "--porcelain"])).toContain("wip.txt");
  });
  test("behind while on another branch: updates main without switching", () => {
    const { repo, local, other, git, commit } = setup();
    git(local, "checkout", "-qb", "feature");
    commit(other, "d");
    git(other, "push", "-q", "origin", "main");
    expect(syncLocalCheckout(repo, {}).status).toBe("pulled");
    expect(head(local, "refs/heads/main")).toBe(head(other));
    expect(runOk(["git", "-C", local, "branch", "--show-current"]).trim()).toBe("feature");
  });
  test("diverged: blocks and changes nothing", () => {
    const { repo, local, other, git, commit } = setup();
    commit(other, "e");
    git(other, "push", "-q", "origin", "main");
    commit(local, "f");
    const before = head(local);
    const r = syncLocalCheckout(repo, {});
    expect(r.status).toBe("diverged");
    expect(r.blocking).toBe(true);
    expect(head(local)).toBe(before);
  });
});

describe("recheckLocalSync", () => {
  const behindDirty = { status: "behind-dirty", detail: "local main is 1 commit(s) behind origin but couldn't fast-forward", at: "2026-01-01T00:00:00.000Z" };

  test("a checkout the owner fixed by hand reads as in sync", () => {
    const { repo, local, other, git, commit } = setup();
    commit(other, "g");
    git(other, "push", "-q", "origin", "main");
    expect(recheckLocalSync(repo, {})).toBeNull();
    git(local, "pull", "-q", "--ff-only");
    expect(recheckLocalSync(repo, {})?.status).toBe("in-sync");
  });
  test("still behind, ahead or diverged: keeps the stored result, and never fetches or moves anything", () => {
    const { repo, local, other, git, commit } = setup();
    commit(other, "h");
    git(other, "push", "-q", "origin", "main");
    const before = [head(local), head(local, "origin/main")];
    expect(recheckLocalSync(repo, {})).toBeNull();
    commit(local, "i");
    expect(recheckLocalSync(repo, {})).toBeNull();
    expect(head(local, "origin/main")).toBe(before[1]);
    expect(head(local, "HEAD~1")).toBe(before[0]);
  });
  test("freshRepoStates replaces only problems that are gone, without touching the input", () => {
    const { repo, local, other, git, commit } = setup();
    commit(other, "j");
    git(other, "push", "-q", "origin", "main");
    const states = { "o/r": { lastPlanIssue: 3, localSync: behindDirty }, "o/gone": { localSync: behindDirty } };
    expect(freshRepoStates(states, [repo], {})).toEqual(states);
    git(local, "pull", "-q", "--ff-only");
    const now = new Date("2026-02-02T00:00:00.000Z");
    const fresh = freshRepoStates(states, [repo], {}, now);
    expect(fresh["o/r"]).toEqual({ lastPlanIssue: 3, localSync: { status: "in-sync", detail: "local main matches origin", at: now.toISOString() } });
    expect(fresh["o/gone"]).toBe(states["o/gone"]);
    expect(states["o/r"].localSync).toBe(behindDirty);
  });
});
