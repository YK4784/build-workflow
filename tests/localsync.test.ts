import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { syncLocalCheckout } from "../src/localsync";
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
    expect(syncLocalCheckout(setup().repo).status).toBe("in-sync");
  });
  test("ahead: pushes local main", () => {
    const { repo, local, commit } = setup();
    commit(local, "b");
    expect(syncLocalCheckout(repo, true).status).toBe("would-push");
    const r = syncLocalCheckout(repo);
    expect(r.status).toBe("pushed");
    expect(head(local, "origin/main")).toBe(head(local));
  });
  test("behind: fast-forwards local main, leaving unrelated uncommitted work alone", () => {
    const { repo, local, other, git, commit } = setup();
    commit(other, "c");
    git(other, "push", "-q", "origin", "main");
    writeFileSync(join(local, "wip.txt"), "uncommitted");
    const r = syncLocalCheckout(repo);
    expect(r.status).toBe("pulled");
    expect(head(local)).toBe(head(other));
    expect(runOk(["git", "-C", local, "status", "--porcelain"])).toContain("wip.txt");
  });
  test("behind while on another branch: updates main without switching", () => {
    const { repo, local, other, git, commit } = setup();
    git(local, "checkout", "-qb", "feature");
    commit(other, "d");
    git(other, "push", "-q", "origin", "main");
    expect(syncLocalCheckout(repo).status).toBe("pulled");
    expect(head(local, "refs/heads/main")).toBe(head(other));
    expect(runOk(["git", "-C", local, "branch", "--show-current"]).trim()).toBe("feature");
  });
  test("diverged: blocks and changes nothing", () => {
    const { repo, local, other, git, commit } = setup();
    commit(other, "e");
    git(other, "push", "-q", "origin", "main");
    commit(local, "f");
    const before = head(local);
    const r = syncLocalCheckout(repo);
    expect(r.status).toBe("diverged");
    expect(r.blocking).toBe(true);
    expect(head(local)).toBe(before);
  });
});
