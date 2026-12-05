import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { faultsFrom, pipelineFaults, SELF_UPDATE_HOLD_MINUTES } from "../src/faults";
import { clearHold, describeSelfUpdate, detect, realSelfUpdateIO, recordedHold, selfUpdateTick, type SelfUpdateIO, type SelfUpdateState } from "../src/selfupdate";
import { run, runOk, type Result } from "../src/sh";

const ok = (stdout = ""): Result => ({ code: 0, stdout, stderr: "" });
const err = (code: number, stderr = ""): Result => ({ code, stdout: "", stderr });

// Shas on origin's main, oldest first. A head outside this list has diverged.
const A = "a".repeat(40);
const B = "b".repeat(40);
const C = "c".repeat(40);
const X = "e".repeat(40);
const T0 = Date.parse("2026-12-03T10:00:00Z");

type World = {
  branch: string;
  head: string;
  origin: string;
  history: string[];
  dirty: boolean;
  lockChanged: boolean;
  fetchFails: boolean;
  mergeFails: boolean;
  resetFails: boolean;
  /** `git reset --keep` refuses on its own (an untracked file in the way). */
  keepRefused: boolean;
  /** Tracked files with uncommitted changes against HEAD. The update itself changes src/pump.ts (and bun.lock if lockChanged). */
  edits: string[];
  /** Tracked files staged against HEAD. */
  staged: string[];
  /** HEAD moves here once the verification starts: the owner committed in the live checkout meanwhile. */
  headDuringVerify?: string;
  /** The step (bun install, bun test, typecheck, doctor) that fails, if any. */
  failStep?: string;
  active: number;
  paused: boolean;
  mem: number;
};

/** A fake live checkout: git commands against a linear history, and the verification steps as scripted. */
function fake(over: Partial<World> = {}) {
  const w: World = { branch: "main", head: A, origin: B, history: [A, B, C], dirty: false, lockChanged: false, fetchFails: false, mergeFails: false, resetFails: false, keepRefused: false, edits: [], staged: [], active: 0, paused: false, mem: 4000, ...over };
  const calls: string[] = [];
  const logs: string[] = [];
  const persisted: SelfUpdateState[] = [];
  let clock = T0;
  const idx = (s: string) => w.history.indexOf(s);
  const git = async (args: string[]): Promise<Result> => {
    calls.push(`git ${args.join(" ")}`);
    const a = args.join(" ");
    if (a === "symbolic-ref --short -q HEAD") return w.branch ? ok(`${w.branch}\n`) : err(1);
    if (a === "fetch --quiet origin") return w.fetchFails ? err(128, "fatal: unable to access 'https://example.test/x.git/': timeout") : ok();
    if (a === "symbolic-ref --short -q refs/remotes/origin/HEAD") return ok("origin/main\n");
    if (a === "rev-parse --verify HEAD^{commit}") return ok(`${w.head}\n`);
    if (a === "rev-parse --verify refs/remotes/origin/main^{commit}") return ok(`${w.origin}\n`);
    if (a === "status --porcelain --untracked-files=no") return ok(w.dirty ? " M src/pump.ts\n" : "");
    if (args[0] === "merge-base") return idx(args[2]) >= 0 && idx(args[3]) >= 0 && idx(args[2]) <= idx(args[3]) ? ok() : err(1);
    if (args[0] === "merge") {
      if (w.mergeFails || !(idx(w.head) >= 0 && idx(w.head) <= idx(args[3]))) return err(128, "fatal: Not possible to fast-forward, aborting.");
      w.head = args[3];
      return ok();
    }
    if (args[0] === "diff" && args[1] === "--name-only") {
      const files = args.includes("--cached") ? w.staged : args.at(-1) === "HEAD" ? w.edits : ["src/pump.ts", ...(w.lockChanged ? ["bun.lock"] : [])];
      return ok(files.map((p) => `${p}\0`).join(""));
    }
    if (args[0] === "diff") return w.lockChanged ? err(1) : ok();
    if (args[0] === "reset") {
      if (args[1] !== "--keep") throw new Error(`unexpected git ${a}`);
      if (w.keepRefused) return err(128, "error: Untracked working tree file 'src/old.ts' would be overwritten by merge.\nfatal: Could not reset index file to revision 'aaaaaaa'.");
      if (w.resetFails) return err(128, "fatal: Unable to create '.git/index.lock': File exists.");
      w.head = args[3];
      return ok();
    }
    throw new Error(`unexpected git ${a}`);
  };
  const io: SelfUpdateIO = {
    git: (args) => git(args),
    exec: async (cmd, timeoutMs) => {
      const name = cmd.includes("install") ? "bun install" : cmd.includes("doctor") ? "doctor" : cmd.includes("typecheck") ? "typecheck" : "bun test";
      calls.push(`exec ${name} (${Math.round(timeoutMs / 1000)}s)`);
      if (w.headDuringVerify) w.head = w.headDuringVerify;
      clock += 5_000;
      return name === w.failStep ? { code: 1, stdout: name === "doctor" ? "✓ gh on PATH\n✗ quota dashboard reachable — unknown: down\n" : "1 fail\n", stderr: "" } : ok();
    },
    activeJobs: () => w.active,
    paused: () => w.paused,
    freeMemMb: () => w.mem,
    persist: (su) => persisted.push(structuredClone(su)),
    log: (m) => logs.push(m),
    now: () => clock,
    bun: "bun",
  };
  return { w, io, calls, logs, persisted, advance: (ms: number) => (clock += ms) };
}

const ON = { selfUpdate: true, minFreeMemMb: 1000 };
const gitCalls = (calls: string[]) => calls.filter((c) => c.startsWith("git "));
const mutating = (calls: string[]) => calls.filter((c) => /^git (merge |reset|stash|checkout)/.test(c));
const faultsOf = (state: { selfUpdate?: SelfUpdateState }, now = T0) => pipelineFaults({ now, statusAt: new Date(now).toISOString(), jobs: [], selfUpdate: state.selfUpdate });

describe("self-update: when it does nothing", () => {
  test("off or missing: no git command runs, and a recorded hold is dropped", async () => {
    for (const cfg of [{ minFreeMemMb: 1000 }, { selfUpdate: false, minFreeMemMb: 1000 }]) {
      const f = fake();
      const state: { selfUpdate?: SelfUpdateState } = { selfUpdate: { target: B, since: "2026-12-03T09:00:00Z" } };
      expect(await selfUpdateTick(cfg, state, f.io)).toEqual({ action: "off" });
      expect(f.calls).toEqual([]);
      expect(state.selfUpdate).toBeUndefined();
      expect(recordedHold(cfg, { target: B })).toBeNull();
      expect(describeSelfUpdate(cfg, { target: B }).status).toBe("ok");
    }
  });

  test("the owner's pause wins: no git, nothing changed", async () => {
    const f = fake({ paused: true });
    const state = { selfUpdate: { target: B, since: "2026-12-03T09:00:00Z" } };
    expect(await selfUpdateTick(ON, state, f.io)).toEqual({ action: "paused" });
    expect(f.calls).toEqual([]);
    expect(state.selfUpdate).toEqual({ target: B, since: "2026-12-03T09:00:00Z" });
  });

  test("up to date: nothing happens, and a manual pull ends a failed hold", async () => {
    const f = fake({ head: B });
    const state: { selfUpdate?: SelfUpdateState } = { selfUpdate: { target: B, since: "x", failed: { target: B, from: A, step: "bun test", at: "x" } } };
    expect(await selfUpdateTick(ON, state, f.io)).toEqual({ action: "none", note: "live checkout is up to date" });
    expect(mutating(f.calls)).toEqual([]);
    expect(state.selfUpdate).toEqual({ checkedAt: new Date(T0).toISOString() });
    expect(faultsOf(state)).toEqual([]);
    expect(describeSelfUpdate(ON, state.selfUpdate)).toMatchObject({ status: "ok", detail: "on; up to date as of 2026-12-03 10:00 UTC" });
  });

  test("ahead of origin (unpushed commits): nothing happens", async () => {
    const f = fake({ head: C, origin: B });
    const state = {};
    expect(await selfUpdateTick(ON, state, f.io)).toMatchObject({ action: "none" });
    expect(mutating(f.calls)).toEqual([]);
  });

  test("off its default branch: no merge, no hold", async () => {
    const f = fake({ branch: "my-experiment" });
    const state: { selfUpdate?: SelfUpdateState } = {};
    expect(await selfUpdateTick(ON, state, f.io)).toMatchObject({ action: "none" });
    expect(mutating(f.calls)).toEqual([]);
    expect(describeSelfUpdate(ON, state.selfUpdate)).toMatchObject({ status: "warn", detail: expect.stringContaining("on my-experiment, not main") });
  });
});

describe("self-update: behind origin", () => {
  test("with active jobs: launches are held, no merge, and the decision says why", async () => {
    const f = fake({ active: 2 });
    const state: { selfUpdate?: SelfUpdateState } = {};
    const r = await selfUpdateTick(ON, state, f.io);
    expect(r).toEqual({ action: "hold", decision: "holding launches to update to bbbbbbb (waiting for 2 active job(s) to finish)" });
    expect(mutating(f.calls)).toEqual([]);
    expect(state.selfUpdate).toMatchObject({ target: B, since: new Date(T0).toISOString() });
    expect(recordedHold(ON, state.selfUpdate)).toStartWith("holding launches to update to bbbbbbb");
    expect(describeSelfUpdate(ON, state.selfUpdate).status).toBe("warn");
    // Held, but not yet a fault: that takes SELF_UPDATE_HOLD_MINUTES.
    expect(faultsOf(state)).toEqual([]);
    const later = faultsOf(state, T0 + SELF_UPDATE_HOLD_MINUTES * 60_000);
    expect(later.map((x) => x.kind)).toEqual(["self-update"]);
    expect(later[0].detail).toContain("bbbbbbb");
  });

  test("with too little free memory: held, no merge", async () => {
    const f = fake({ mem: 500 });
    const r = await selfUpdateTick(ON, {}, f.io);
    expect(r).toMatchObject({ action: "hold", decision: expect.stringContaining("waiting for free memory") });
    expect(mutating(f.calls)).toEqual([]);
  });

  test("idle, clean, checks pass: fast-forward, verify, hold cleared, logged", async () => {
    const f = fake({ active: 1 });
    const state: { selfUpdate?: SelfUpdateState } = {};
    await selfUpdateTick(ON, state, f.io);
    f.w.active = 0;
    f.calls.length = 0;
    const r = await selfUpdateTick(ON, state, f.io);
    expect(r).toEqual({ action: "updated", from: A, to: B, decision: "self-updated aaaaaaa..bbbbbbb; the next tick runs the new code" });
    expect(f.w.head).toBe(B);
    expect(f.calls.filter((c) => !c.startsWith("git ") || /merge |diff|reset/.test(c))).toEqual([
      `git merge --ff-only --quiet ${B}`,
      `git diff --quiet ${A} ${B} -- bun.lock`,
      "exec bun test (300s)",
      "exec typecheck (240s)",
      "exec doctor (120s)",
    ]);
    // The hold and the update in progress were saved before the merge, so a killed tick leaves them behind.
    expect(f.persisted).toEqual([{ target: B, since: new Date(T0).toISOString(), checkedAt: new Date(T0).toISOString(), updating: { from: A, to: B, at: new Date(T0).toISOString() } }]);
    expect(state.selfUpdate).toEqual({ checkedAt: expect.any(String), last: { from: A, to: B, at: expect.any(String) } });
    expect(f.logs).toContain("self-updated aaaaaaa..bbbbbbb");
    expect(faultsOf(state)).toEqual([]);
  });

  test("a changed bun.lock is installed before the tests", async () => {
    const f = fake({ lockChanged: true });
    expect(await selfUpdateTick(ON, {}, f.io)).toMatchObject({ action: "updated" });
    expect(f.calls.filter((c) => c.startsWith("exec"))).toEqual(["exec bun install (240s)", "exec bun test (300s)", "exec typecheck (240s)", "exec doctor (120s)"]);
  });

  for (const step of ["bun test", "typecheck", "doctor"]) {
    test(`${step} fails: rolled back to the old sha, launches held, a fault everywhere, not retried`, async () => {
      const f = fake({ failStep: step });
      const state: { selfUpdate?: SelfUpdateState } = {};
      const r = await selfUpdateTick(ON, state, f.io);
      expect(r).toMatchObject({ action: "hold", decision: expect.stringContaining(`self-update to bbbbbbb failed at ${step}; rolled back to aaaaaaa`) });
      expect(f.w.head).toBe(A);
      expect(mutating(f.calls)).toEqual([`git merge --ff-only --quiet ${B}`, `git reset --keep --quiet ${A}`]);
      expect(state.selfUpdate).toMatchObject({ target: B, failed: { target: B, from: A, step } });
      expect(state.selfUpdate?.updating).toBeUndefined();

      const faults = faultsOf(state);
      expect(faults.map((x) => x.kind)).toEqual(["self-update"]);
      expect(faults[0].detail).toStartWith(`self-update to bbbbbbb failed at ${step}; rolled back to aaaaaaa; launches held`);
      if (step === "doctor") expect(faults[0].detail).toContain("✗ quota dashboard reachable");
      // The digest and overview --json read it from state.json through faultsFrom.
      expect(faultsFrom({ at: new Date(T0).toISOString() }, state, [], T0).map((x) => x.kind)).toEqual(["self-update"]);
      expect(describeSelfUpdate(ON, state.selfUpdate).status).toBe("fail");

      // Next tick: the same sha isn't retried, and launches stay held.
      f.calls.length = 0;
      expect(await selfUpdateTick(ON, state, f.io)).toMatchObject({ action: "hold" });
      expect(mutating(f.calls)).toEqual([]);
      expect(f.calls.filter((c) => c.startsWith("exec"))).toEqual([]);

      // A newer sha on origin is tried.
      f.w.origin = C;
      f.w.failStep = undefined;
      expect(await selfUpdateTick(ON, state, f.io)).toMatchObject({ action: "updated", from: A, to: C });
      expect(faultsOf(state)).toEqual([]);
    });
  }

  test("a failed install of a changed bun.lock re-installs the old one on rollback", async () => {
    const f = fake({ lockChanged: true, failStep: "bun install" });
    const state: { selfUpdate?: SelfUpdateState } = {};
    expect(await selfUpdateTick(ON, state, f.io)).toMatchObject({ action: "hold" });
    expect(f.w.head).toBe(A);
    expect(f.calls.filter((c) => c.startsWith("exec"))).toEqual(["exec bun install (240s)", "exec bun install (240s)"]);
    expect(state.selfUpdate?.failed).toMatchObject({ step: "bun install", rollbackError: expect.stringContaining("bun install of the old bun.lock failed") });
  });

  test("--clear releases a failed hold: launches continue on the current code until a newer sha", async () => {
    const f = fake({ failStep: "bun test" });
    const state: { selfUpdate?: SelfUpdateState } = {};
    await selfUpdateTick(ON, state, f.io);
    expect(clearHold(state.selfUpdate)).toStartWith("released");
    expect(faultsOf(state)).toEqual([]);
    expect(await selfUpdateTick(ON, state, f.io)).toMatchObject({ action: "none", note: expect.stringContaining("released") });
    expect(state.selfUpdate?.target).toBeUndefined();
    expect(clearHold(state.selfUpdate)).toStartWith("nothing to clear");
    f.w.origin = C;
    f.w.failStep = undefined;
    expect(await selfUpdateTick(ON, state, f.io)).toMatchObject({ action: "updated", to: C });
  });

  test("tracked uncommitted changes: no merge, stash or reset; no hold; the fault names the skipped sha", async () => {
    const f = fake({ dirty: true });
    const state: { selfUpdate?: SelfUpdateState } = { selfUpdate: { target: B, since: new Date(T0 - 60_000).toISOString() } };
    const r = await selfUpdateTick(ON, state, f.io);
    expect(r).toEqual({ action: "none", note: "live checkout has uncommitted changes; update to bbbbbbb skipped" });
    expect(mutating(f.calls)).toEqual([]);
    expect(state.selfUpdate?.target).toBeUndefined();
    const faults = faultsOf(state);
    expect(faults).toMatchObject([{ kind: "self-update", detail: "live checkout has uncommitted changes; update to bbbbbbb skipped" }]);
    expect(describeSelfUpdate(ON, state.selfUpdate).status).toBe("warn");
    // Cleaned up by the owner: the next tick updates.
    f.w.dirty = false;
    expect(await selfUpdateTick(ON, state, f.io)).toMatchObject({ action: "updated" });
    expect(faultsOf(state)).toEqual([]);
  });

  test("diverged history: no merge, no hold, and a fault", async () => {
    const f = fake({ head: X });
    const state: { selfUpdate?: SelfUpdateState } = {};
    expect(await selfUpdateTick(ON, state, f.io)).toMatchObject({ action: "none", note: "live checkout has diverged from origin/main; update to bbbbbbb skipped" });
    expect(mutating(f.calls)).toEqual([]);
    expect(faultsOf(state)).toMatchObject([{ kind: "self-update", detail: expect.stringContaining("diverged") }]);
  });

  test("a failed fetch is reported, and the check goes on against the last fetched origin", async () => {
    const f = fake({ fetchFails: true, active: 1 });
    const state: { selfUpdate?: SelfUpdateState } = {};
    expect(await selfUpdateTick(ON, state, f.io)).toMatchObject({ action: "hold" });
    expect(state.selfUpdate?.fetchError?.message).toContain("<url>");
    expect(JSON.stringify(state)).not.toContain("example.test");
  });

  test("an update cut off mid-way (the tick was killed) is rolled back and held on the next tick", async () => {
    const f = fake({ head: B });
    const state: { selfUpdate?: SelfUpdateState } = { selfUpdate: { target: B, since: "2026-12-03T09:00:00.000Z", updating: { from: A, to: B, at: "2026-12-03T09:00:00.000Z" } } };
    const r = await selfUpdateTick(ON, state, f.io);
    expect(r).toMatchObject({ action: "hold", decision: expect.stringContaining("failed at interrupted; rolled back to aaaaaaa") });
    expect(f.w.head).toBe(A);
    expect(state.selfUpdate).toMatchObject({ target: B, failed: { step: "interrupted", target: B, from: A } });
    expect(state.selfUpdate?.updating).toBeUndefined();
  });

  test("a failed rollback keeps launches held, even though HEAD now matches origin, until --clear", async () => {
    const f = fake({ failStep: "bun test", resetFails: true });
    const state: { selfUpdate?: SelfUpdateState } = {};
    expect(await selfUpdateTick(ON, state, f.io)).toMatchObject({ action: "hold" });
    expect(f.w.head).toBe(B); // the rejected code is still checked out
    expect(state.selfUpdate?.failed?.rollbackError).toContain("index.lock");
    // Next ticks: "up to date" by ancestry, but nothing about this checkout was verified. Still held, nothing run.
    for (const origin of [B, C]) {
      f.w.origin = origin;
      f.calls.length = 0;
      expect(await selfUpdateTick(ON, state, f.io)).toMatchObject({ action: "hold", decision: expect.stringContaining("failed at bun test") });
      expect(f.calls).toEqual([]);
    }
    const faults = faultsOf(state);
    expect(faults).toMatchObject([{ kind: "self-update", detail: expect.stringContaining("rollback FAILED") }]);
    expect(faults[0].action).toContain("by hand");
    expect(describeSelfUpdate(ON, state.selfUpdate).status).toBe("fail");
    // The owner looked and released it: the next tick checks the checkout as usual.
    expect(clearHold(state.selfUpdate)).toContain("The rollback had failed");
    expect(faultsOf(state)).toEqual([]);
    f.w.origin = B;
    expect(await selfUpdateTick(ON, state, f.io)).toEqual({ action: "none", note: "live checkout is up to date" });
  });

  test("an interrupted update never resets a HEAD that isn't the update's own commit", async () => {
    const f = fake({ head: C, origin: C });
    const state: { selfUpdate?: SelfUpdateState } = { selfUpdate: { target: B, since: "2026-12-03T09:00:00.000Z", updating: { from: A, to: B, at: "2026-12-03T09:00:00.000Z" } } };
    expect(await selfUpdateTick(ON, state, f.io)).toMatchObject({ action: "hold" });
    expect(mutating(f.calls)).toEqual([]);
    expect(f.w.head).toBe(C);
    expect(state.selfUpdate?.failed?.rollbackError).toBe("HEAD is at ccccccc on main, neither aaaaaaa nor bbbbbbb, so it wasn't reset");
    // Held until the owner clears it, like any failed rollback.
    expect(await selfUpdateTick(ON, state, f.io)).toMatchObject({ action: "hold" });
  });

  test("an update interrupted after its reset still restores the old bun.lock's packages", async () => {
    const f = fake({ head: A, lockChanged: true });
    const state: { selfUpdate?: SelfUpdateState } = { selfUpdate: { target: B, since: "2026-12-03T09:00:00.000Z", updating: { from: A, to: B, at: "2026-12-03T09:00:00.000Z" } } };
    expect(await selfUpdateTick(ON, state, f.io)).toMatchObject({ action: "hold", decision: expect.stringContaining("rolled back to aaaaaaa") });
    expect(mutating(f.calls)).toEqual([]);
    expect(f.calls.filter((c) => c.startsWith("exec"))).toEqual(["exec bun install (240s)"]);
    expect(state.selfUpdate?.failed?.rollbackError).toBeUndefined();
  });

  test("a merge that can't fast-forward counts as a failure and is rolled back", async () => {
    const f = fake({ mergeFails: true });
    const state: { selfUpdate?: SelfUpdateState } = {};
    expect(await selfUpdateTick(ON, state, f.io)).toMatchObject({ action: "hold" });
    expect(state.selfUpdate?.failed).toMatchObject({ step: "merge" });
    expect(f.w.head).toBe(A);
    // HEAD never moved, so there was nothing to reset.
    expect(mutating(f.calls)).toEqual([`git merge --ff-only --quiet ${B}`]);
    expect(state.selfUpdate?.failed?.rollbackError).toBeUndefined();
  });

  test("a commit made during the verify window is never reset: held with a rollbackError until --clear", async () => {
    const f = fake({ failStep: "bun test", headDuringVerify: X });
    const state: { selfUpdate?: SelfUpdateState } = {};
    expect(await selfUpdateTick(ON, state, f.io)).toMatchObject({ action: "hold", decision: expect.stringContaining("rollback to aaaaaaa didn't complete") });
    expect(mutating(f.calls)).toEqual([`git merge --ff-only --quiet ${B}`]);
    expect(f.w.head).toBe(X);
    expect(state.selfUpdate?.failed?.rollbackError).toBe("HEAD is at eeeeeee on main, neither aaaaaaa nor bbbbbbb, so it wasn't reset");
    expect(f.logs.find((l) => l.startsWith("self-update to bbbbbbb failed"))).toContain("so it wasn't reset");
    expect(f.logs.join("\n")).not.toContain("rolled back to");
    expect(describeSelfUpdate(ON, state.selfUpdate)).toMatchObject({ status: "fail", detail: expect.stringContaining("ROLLBACK FAILED: HEAD is at eeeeeee") });
  });

  test("a refused reset --keep is held with a rollbackError, not forced", async () => {
    const f = fake({ failStep: "doctor", keepRefused: true });
    const state: { selfUpdate?: SelfUpdateState } = {};
    expect(await selfUpdateTick(ON, state, f.io)).toMatchObject({ action: "hold" });
    expect(mutating(f.calls)).toEqual([`git merge --ff-only --quiet ${B}`, `git reset --keep --quiet ${A}`]);
    expect(f.w.head).toBe(B);
    expect(state.selfUpdate?.failed?.rollbackError).toStartWith("HEAD is at bbbbbbb and wasn't reset: git reset --keep aaaaaaa refused");
    expect(state.selfUpdate?.failed?.rollbackError).toContain("would be overwritten");
    expect(f.logs.find((l) => l.startsWith("self-update to bbbbbbb failed"))).toContain("wasn't reset");
    expect(describeSelfUpdate(ON, state.selfUpdate).status).toBe("fail");
    expect(faultsOf(state)).toMatchObject([{ kind: "self-update", detail: expect.stringContaining("rollback FAILED") }]);
    // Held on later ticks too, with nothing run, until the owner has looked.
    f.calls.length = 0;
    expect(await selfUpdateTick(ON, state, f.io)).toMatchObject({ action: "hold" });
    expect(f.calls).toEqual([]);
  });

  test("an uncommitted change to a file the update changed (edit or deletion) is never reset over", async () => {
    const f = fake({ failStep: "bun test", headDuringVerify: B });
    f.io.exec = ((exec) => async (cmd: string[], ms: number) => {
      f.w.edits = ["src/pump.ts"];
      return exec(cmd, ms);
    })(f.io.exec);
    const state: { selfUpdate?: SelfUpdateState } = {};
    expect(await selfUpdateTick(ON, state, f.io)).toMatchObject({ action: "hold", decision: expect.stringContaining("held until you've checked the checkout") });
    expect(mutating(f.calls)).toEqual([`git merge --ff-only --quiet ${B}`]);
    expect(f.w.head).toBe(B);
    expect(state.selfUpdate?.failed?.rollbackError).toBe("HEAD is at bbbbbbb and wasn't reset: uncommitted changes to src/pump.ts, which the update changed");
    expect(state.selfUpdate?.failed?.rollbackError).not.toContain("tried automatically");
  });

  test("an edit to a file the update didn't change doesn't stop the rollback", async () => {
    const f = fake({ failStep: "typecheck", edits: ["README.md"] });
    const state: { selfUpdate?: SelfUpdateState } = {};
    expect(await selfUpdateTick(ON, state, f.io)).toMatchObject({ action: "hold", decision: expect.stringContaining("rolled back to aaaaaaa (a newer commit on origin is tried automatically") });
    expect(mutating(f.calls)).toEqual([`git merge --ff-only --quiet ${B}`, `git reset --keep --quiet ${A}`]);
    expect(f.w.head).toBe(A);
    expect(state.selfUpdate?.failed?.rollbackError).toBeUndefined();
  });

  test("anything staged holds the rollback, since reset --keep would replace the index", async () => {
    const f = fake({ failStep: "doctor", staged: ["README.md"], edits: ["README.md"] });
    const state: { selfUpdate?: SelfUpdateState } = {};
    expect(await selfUpdateTick(ON, state, f.io)).toMatchObject({ action: "hold" });
    expect(mutating(f.calls)).toEqual([`git merge --ff-only --quiet ${B}`]);
    expect(f.w.head).toBe(B);
    expect(state.selfUpdate?.failed?.rollbackError).toBe("HEAD is at bbbbbbb and wasn't reset: staged changes to README.md");
  });

  test("an interrupted update held at the old sha still restores the old bun.lock's packages", async () => {
    const f = fake({ head: A, lockChanged: true, edits: ["src/pump.ts"] });
    const state: { selfUpdate?: SelfUpdateState } = { selfUpdate: { target: B, since: "2026-12-03T09:00:00.000Z", updating: { from: A, to: B, at: "2026-12-03T09:00:00.000Z" } } };
    expect(await selfUpdateTick(ON, state, f.io)).toMatchObject({ action: "hold" });
    expect(mutating(f.calls)).toEqual([]);
    expect(f.calls.filter((c) => c.startsWith("exec"))).toEqual(["exec bun install (240s)"]);
    expect(state.selfUpdate?.failed?.rollbackError).toBe("HEAD is at aaaaaaa and wasn't reset: uncommitted changes to src/pump.ts, which the update changed");
    // bun.lock itself edited: it may be the new one, so nothing is installed from it.
    const g = fake({ head: A, lockChanged: true, edits: ["bun.lock"] });
    const s2: { selfUpdate?: SelfUpdateState } = { selfUpdate: { target: B, since: "2026-12-03T09:00:00.000Z", updating: { from: A, to: B, at: "2026-12-03T09:00:00.000Z" } } };
    expect(await selfUpdateTick(ON, s2, g.io)).toMatchObject({ action: "hold" });
    expect(g.calls.filter((c) => c.startsWith("exec"))).toEqual([]);
  });

  test("a merge that stopped part-way (HEAD still old, the update's files in the tree) is held, not reported rolled back", async () => {
    const f = fake({ mergeFails: true, edits: ["src/pump.ts"] });
    const state: { selfUpdate?: SelfUpdateState } = {};
    expect(await selfUpdateTick(ON, state, f.io)).toMatchObject({ action: "hold" });
    expect(mutating(f.calls)).toEqual([`git merge --ff-only --quiet ${B}`]);
    expect(state.selfUpdate?.failed).toMatchObject({ step: "merge", rollbackError: "HEAD is at aaaaaaa and wasn't reset: uncommitted changes to src/pump.ts, which the update changed" });
    expect(f.logs.join("\n")).not.toContain("rolled back to");
    expect(describeSelfUpdate(ON, state.selfUpdate).status).toBe("fail");
  });

  test("an interrupted update is rolled back with reset --keep, and a refusal holds instead", async () => {
    const f = fake({ head: B, keepRefused: true });
    const state: { selfUpdate?: SelfUpdateState } = { selfUpdate: { target: B, since: "2026-12-03T09:00:00.000Z", updating: { from: A, to: B, at: "2026-12-03T09:00:00.000Z" } } };
    expect(await selfUpdateTick(ON, state, f.io)).toMatchObject({ action: "hold" });
    expect(mutating(f.calls)).toEqual([`git reset --keep --quiet ${A}`]);
    expect(f.w.head).toBe(B);
    expect(state.selfUpdate?.failed).toMatchObject({ step: "interrupted", rollbackError: expect.stringContaining("wasn't reset") });
  });

  test("no code path runs git reset --hard", async () => {
    const src = await Bun.file(join(import.meta.dir, "..", "src", "selfupdate.ts")).text();
    expect(src).not.toMatch(/"--hard"/);
  });
});

describe("self-update never touches the owner's PAUSED file", () => {
  test("the module has no way to write it", async () => {
    const src = await Bun.file(join(import.meta.dir, "..", "src", "selfupdate.ts")).text();
    expect(src).not.toMatch(/writeFileSync|rmSync|unlinkSync|renameSync/);
    expect(src.match(/PATHS\.paused/g)).toEqual(["PATHS.paused"]); // only existsSync(PATHS.paused)
    expect(src).toContain("existsSync(PATHS.paused)");
  });
});

describe("the real runner's time limit", () => {
  test("kills a step's whole process tree, even one that left its process group (agentctl heavy's own timeout)", async () => {
    const io = realSelfUpdateIO(() => {}, tmpdir());
    const started = Date.now();
    // GNU timeout puts itself in a new process group, as `agentctl heavy` does inside a step.
    const r = await io.exec(["bash", "-c", "timeout 30 sleep 30; echo after"], 500);
    expect(r.code).toBe(124);
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(r.stdout).not.toContain("after");
  });
  test("passes a step's own exit code and output through", async () => {
    const io = realSelfUpdateIO(() => {}, tmpdir());
    expect(await io.exec(["bash", "-c", "echo out; echo err >&2; exit 3"], 5_000)).toEqual({ code: 3, stdout: "out\n", stderr: "err\n" });
  });
});

// A real bare "origin" and a clone of it standing in for the live checkout, one commit behind.
describe("self-update against a real clone", () => {
  function setup() {
    const dir = mkdtempSync(join(tmpdir(), "selfupdate-"));
    const origin = join(dir, "origin.git");
    const live = join(dir, "live");
    const work = join(dir, "work");
    const git = (cwd: string, ...a: string[]) => runOk(["git", "-C", cwd, "-c", "user.email=t@t", "-c", "user.name=t", ...a]).trim();
    runOk(["git", "init", "--bare", "-q", "-b", "main", origin]);
    runOk(["git", "clone", "-q", origin, work]);
    writeFileSync(join(work, "a"), "1");
    writeFileSync(join(work, "bun.lock"), "lock 1");
    git(work, "add", ".");
    git(work, "commit", "-qm", "one");
    git(work, "push", "-q", "origin", "main");
    runOk(["git", "clone", "-q", origin, live]);
    writeFileSync(join(work, "a"), "2");
    git(work, "commit", "-qam", "two");
    git(work, "push", "-q", "origin", "main");
    const execs: string[][] = [];
    let failStep = "";
    let duringVerify: (() => void) | undefined;
    const io: SelfUpdateIO = {
      git: async (args, timeoutMs) => run(["git", "-C", live, ...args], { timeoutMs }),
      exec: async (cmd) => {
        execs.push(cmd);
        duringVerify?.();
        duringVerify = undefined;
        return cmd.includes(failStep) ? err(1, "1 fail") : ok();
      },
      activeJobs: () => 0,
      paused: () => false,
      freeMemMb: () => 4000,
      persist: () => {},
      log: () => {},
      now: () => Date.now(),
      bun: "bun",
    };
    const fail = (step: string) => (failStep = step);
    /** Runs once, as the first verification step starts: what the owner does in the live checkout meanwhile. */
    const during = (fn: () => void) => (duringVerify = fn);
    return { live, work, git, io, execs, fail, during, head: () => git(live, "rev-parse", "HEAD"), originMain: () => git(work, "rev-parse", "HEAD") };
  }

  test("detects one commit behind, fast-forwards, and leaves the tree clean", async () => {
    const t = setup();
    const old = t.head();
    const d = await detect(t.io);
    expect(d).toMatchObject({ relation: "behind", branch: "main", defaultBranch: "main", head: old, target: t.originMain(), dirty: false });
    const state: { selfUpdate?: SelfUpdateState } = {};
    expect(await selfUpdateTick(ON, state, t.io)).toMatchObject({ action: "updated", from: old, to: t.originMain() });
    expect(t.head()).toBe(t.originMain());
    expect(t.execs.map((c) => c.slice(1).join(" "))).toEqual(["agentctl.ts heavy -- bun test", "agentctl.ts heavy -- bun run typecheck", "agentctl.ts doctor"]);
    expect(t.git(t.live, "status", "--porcelain")).toBe("");
    expect((await detect(t.io)).relation).toBe("up-to-date");
  });

  test("a failing check rolls the real checkout back to the old sha", async () => {
    const t = setup();
    const old = t.head();
    t.fail("doctor");
    const state: { selfUpdate?: SelfUpdateState } = {};
    expect(await selfUpdateTick(ON, state, t.io)).toMatchObject({ action: "hold" });
    expect(t.head()).toBe(old);
    expect(t.git(t.live, "status", "--porcelain")).toBe("");
    expect(state.selfUpdate?.failed).toMatchObject({ step: "doctor", target: t.originMain(), from: old });
  });

  test("an edit during the verify window to a file the update didn't touch survives the rollback", async () => {
    const t = setup();
    const old = t.head();
    t.fail("doctor");
    t.during(() => writeFileSync(join(t.live, "bun.lock"), "owner's edit"));
    const state: { selfUpdate?: SelfUpdateState } = {};
    expect(await selfUpdateTick(ON, state, t.io)).toMatchObject({ action: "hold", decision: expect.stringContaining(`rolled back to ${old.slice(0, 7)}`) });
    expect(t.head()).toBe(old);
    expect(await Bun.file(join(t.live, "bun.lock")).text()).toBe("owner's edit");
    expect(await Bun.file(join(t.live, "a")).text()).toBe("1");
    expect(state.selfUpdate?.failed?.rollbackError).toBeUndefined();
  });

  test("an edit during the verify window to a file the update changed: no reset, edit intact, launches held", async () => {
    const t = setup();
    t.fail("doctor");
    t.during(() => writeFileSync(join(t.live, "a"), "owner's edit"));
    const state: { selfUpdate?: SelfUpdateState } = {};
    expect(await selfUpdateTick(ON, state, t.io)).toMatchObject({ action: "hold" });
    expect(t.head()).toBe(t.originMain());
    expect(await Bun.file(join(t.live, "a")).text()).toBe("owner's edit");
    expect(state.selfUpdate?.failed?.rollbackError).toContain("wasn't reset");
    expect(describeSelfUpdate(ON, state.selfUpdate).status).toBe("fail");
    expect(await selfUpdateTick(ON, state, t.io)).toMatchObject({ action: "hold" });
    expect(await Bun.file(join(t.live, "a")).text()).toBe("owner's edit");
  });

  test("a commit during the verify window stays HEAD: no reset, launches held", async () => {
    const t = setup();
    t.fail("doctor");
    t.during(() => {
      writeFileSync(join(t.live, "b"), "owner's work");
      t.git(t.live, "add", "b");
      t.git(t.live, "commit", "-qm", "owner");
    });
    const state: { selfUpdate?: SelfUpdateState } = {};
    expect(await selfUpdateTick(ON, state, t.io)).toMatchObject({ action: "hold" });
    const mine = t.git(t.live, "log", "-1", "--format=%s");
    expect(mine).toBe("owner");
    expect(t.git(t.live, "rev-parse", "HEAD~1")).toBe(t.originMain());
    expect(await Bun.file(join(t.live, "b")).text()).toBe("owner's work");
    expect(state.selfUpdate?.failed).toMatchObject({ step: "doctor", rollbackError: expect.stringContaining("so it wasn't reset") });
    expect(describeSelfUpdate(ON, state.selfUpdate).status).toBe("fail");
  });

  test("an interrupted update never restores a file the owner deleted since", async () => {
    const t = setup();
    const old = t.head();
    t.git(t.live, "fetch", "-q", "origin");
    t.git(t.live, "merge", "--ff-only", "-q", t.originMain());
    rmSync(join(t.live, "a"));
    const state: { selfUpdate?: SelfUpdateState } = { selfUpdate: { target: t.originMain(), since: new Date().toISOString(), updating: { from: old, to: t.originMain(), at: new Date().toISOString() } } };
    expect(await selfUpdateTick(ON, state, t.io)).toMatchObject({ action: "hold" });
    expect(t.head()).toBe(t.originMain());
    expect(existsSync(join(t.live, "a"))).toBe(false);
    expect(state.selfUpdate?.failed).toMatchObject({ step: "interrupted", rollbackError: expect.stringContaining("uncommitted changes to a,") });
  });

  test("an interrupted update never drops content the owner staged since", async () => {
    const t = setup();
    t.git(t.live, "fetch", "-q", "origin");
    const old = t.head();
    t.git(t.live, "merge", "--ff-only", "-q", t.originMain());
    writeFileSync(join(t.live, "bun.lock"), "staged by the owner");
    t.git(t.live, "add", "bun.lock");
    writeFileSync(join(t.live, "bun.lock"), "lock 1");
    const state: { selfUpdate?: SelfUpdateState } = { selfUpdate: { target: t.originMain(), since: new Date().toISOString(), updating: { from: old, to: t.originMain(), at: new Date().toISOString() } } };
    expect(await selfUpdateTick(ON, state, t.io)).toMatchObject({ action: "hold" });
    expect(t.head()).toBe(t.originMain());
    expect(t.git(t.live, "show", ":bun.lock")).toBe("staged by the owner");
    expect(state.selfUpdate?.failed?.rollbackError).toContain("staged changes to bun.lock");
  });

  test("an interrupted update with an edit to a file it didn't change rolls back and keeps the edit", async () => {
    const t = setup();
    const old = t.head();
    t.git(t.live, "fetch", "-q", "origin");
    t.git(t.live, "merge", "--ff-only", "-q", t.originMain());
    writeFileSync(join(t.live, "bun.lock"), "owner's edit");
    const state: { selfUpdate?: SelfUpdateState } = { selfUpdate: { target: t.originMain(), since: new Date().toISOString(), updating: { from: old, to: t.originMain(), at: new Date().toISOString() } } };
    expect(await selfUpdateTick(ON, state, t.io)).toMatchObject({ action: "hold" });
    expect(t.head()).toBe(old);
    expect(await Bun.file(join(t.live, "bun.lock")).text()).toBe("owner's edit");
    expect(state.selfUpdate?.failed?.rollbackError).toBeUndefined();
  });

  test("tracked changes in the live checkout are left exactly as they are", async () => {
    const t = setup();
    const old = t.head();
    writeFileSync(join(t.live, "a"), "owner's edit");
    const state: { selfUpdate?: SelfUpdateState } = {};
    expect(await selfUpdateTick(ON, state, t.io)).toMatchObject({ action: "none", note: expect.stringContaining("uncommitted changes") });
    expect(t.head()).toBe(old);
    expect(await Bun.file(join(t.live, "a")).text()).toBe("owner's edit");
    expect(t.git(t.live, "stash", "list")).toBe("");
    expect(t.execs).toEqual([]);
  });

  test("diverged: a local commit the origin doesn't have blocks the fast-forward", async () => {
    const t = setup();
    writeFileSync(join(t.live, "b"), "local");
    t.git(t.live, "add", "b");
    t.git(t.live, "commit", "-qm", "local");
    const local = t.head();
    const state: { selfUpdate?: SelfUpdateState } = {};
    expect(await selfUpdateTick(ON, state, t.io)).toMatchObject({ action: "none", note: expect.stringContaining("diverged") });
    expect(t.head()).toBe(local);
  });
});
