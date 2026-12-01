import { describe, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { insideStateFolder, REPO_ROOT } from "../src/config";

// When the pipeline works on build-workflow itself, agents have their own copies of this code inside the state
// folder (~/.agent-workflow/repos, ~/.agent-workflow/worktrees). None of those copies may run the live pipeline.
const scratch = (name: string) => mkdtempSync(join(tmpdir(), `${name}-`));

describe("an agent's copy of build-workflow", () => {
  test("is told apart by where it lives", () => {
    const home = scratch("state");
    expect(insideStateFolder(join(home, "worktrees", "job-1"), home)).toBe(true);
    expect(insideStateFolder(join(home, "repos", "someone", "build-workflow"), home)).toBe(true);
    expect(insideStateFolder(home, home)).toBe(true);
    expect(insideStateFolder(`${home}-sibling`, home)).toBe(false);
    expect(insideStateFolder(REPO_ROOT, home)).toBe(false);
  });

  test("refuses to run agentctl on the state folder it sits in, and runs on a scratch one", () => {
    const home = scratch("state");
    const copy = join(home, "worktrees", "job-1");
    mkdirSync(copy, { recursive: true });
    for (const f of ["agentctl.ts", "config.json", "package.json", "src", "playbooks"]) cpSync(join(REPO_ROOT, f), join(copy, f), { recursive: true });
    const agentctl = (stateFolder: string, ...args: string[]) =>
      Bun.spawnSync(["bun", join(copy, "agentctl.ts"), ...args], { env: { ...process.env, AGENT_HOME: stateFolder }, stdout: "pipe", stderr: "pipe" });

    const refused = agentctl(home, "settings", "--json");
    expect(refused.exitCode).toBe(1);
    expect(refused.stderr.toString()).toMatch(/agent's copy .* live pipeline's state folder/);
    expect(readdirSync(home).sort()).toEqual(["worktrees"]); // nothing created before refusing

    const other = scratch("scratch-state");
    writeFileSync(join(other, "config.json"), JSON.stringify({ grindDir: scratch("repos"), owners: ["someone"] }));
    const ok = agentctl(other, "settings", "--json");
    expect(ok.stderr.toString()).not.toMatch(/refusing/);
    expect(ok.exitCode).toBe(0);
  });
});

describe("install.sh", () => {
  // Only the refusals are run here: they exit before writing anything. A fake HOME keeps the real wrapper out of it.
  const install = (root: string, home: string, ...args: string[]) =>
    Bun.spawnSync(["bash", join(root, "install.sh"), ...args], { env: { PATH: process.env.PATH, HOME: home }, stdout: "pipe", stderr: "pipe" });
  const wrapperFor = (home: string, root: string) => {
    mkdirSync(join(home, ".local", "bin"), { recursive: true });
    writeFileSync(join(home, ".local", "bin", "agentctl"), `#!/usr/bin/env bash\nexec "/usr/bin/bun" "${root}/agentctl.ts" "$@"\n`);
  };

  test("refuses to install from an agent's clone or worktree", () => {
    const home = scratch("home");
    const copy = join(home, ".agent-workflow", "worktrees", "job-1");
    mkdirSync(copy, { recursive: true });
    cpSync(join(REPO_ROOT, "install.sh"), join(copy, "install.sh"));
    const r = install(copy, home, "--replace", join(home, "code"));
    expect(r.exitCode).toBe(1);
    expect(r.stderr.toString()).toMatch(/agent's clone or worktree/);
    expect(existsSync(join(home, ".local"))).toBe(false);
  });

  test("won't move agentctl to another checkout unless told to", () => {
    const home = scratch("home");
    const installed = scratch("installed-checkout");
    writeFileSync(join(installed, "agentctl.ts"), "");
    wrapperFor(home, installed);
    const r = install(REPO_ROOT, home, join(home, "code"));
    expect(r.exitCode).toBe(1);
    expect(r.stderr.toString()).toMatch(/agentctl is installed from .*--replace/);
  });
});
