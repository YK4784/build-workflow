import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Config } from "../src/config";
import { HEAVY_LOCK_TIMEOUT, HEAVY_STOPPED, heavy, heavyCommand, type HeavyIO } from "../src/helpers";
import { killTree, sleep } from "../src/sh";

// heavy() with a real flock on a scratch lock file; the beat, timings and the lock path are injected.
const cfg = (heavyTimeoutMinutes = 5) => ({ minFreeMemMb: 0, heavyTimeoutMinutes }) as unknown as Config;

let dir: string;
let errs: string[];
let restore: () => void;
// Each kills a lock holder and everything under it (a plain flock passes the lock down to its sleep).
const holders: { kill: () => void }[] = [];
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "bw-heavy-"));
  errs = [];
  const e = spyOn(console, "error").mockImplementation((...a: unknown[]) => void errs.push(a.join(" ")));
  restore = () => e.mockRestore();
});
afterEach(() => {
  for (const h of holders.splice(0)) h.kill();
  restore();
  rmSync(dir, { recursive: true, force: true });
});

type Beat = { jobId: string; note?: string };
function io(opts: { beats?: Beat[]; stopAfter?: number; lockWaitMs?: number; beatMs?: number } = {}): HeavyIO {
  let n = 0;
  return {
    lockPath: join(dir, "heavy.lock"),
    memAvailableMb: () => 1_000_000,
    beat: (jobId, note) => {
      opts.beats?.push({ jobId, note });
      n++;
      return opts.stopAfter !== undefined && n > opts.stopAfter ? { ok: false, text: `STOP: job ${jobId} is done.` } : { ok: true, text: "ok" };
    },
    // Quiet: the command's own output would only clutter the test log.
    spawn: (cmd) => Bun.spawn(cmd, { stdin: "ignore", stdout: "ignore", stderr: "ignore" }),
    sleep,
    now: Date.now,
    beatMs: opts.beatMs ?? 100,
    lockWaitMs: opts.lockWaitMs,
    stopGraceMs: 5_000,
  };
}

const isHeld = (lock: string) => Bun.spawnSync(["flock", "-n", lock, "true"]).exitCode !== 0;

/** Hold the lock from another process until the test ends. */
async function holdLock(lock: string) {
  const p = Bun.spawn(["flock", lock, "sleep", "30"], { stdin: "ignore", stdout: "ignore", stderr: "ignore" });
  holders.push({ kill: () => killTree(p.pid, "SIGKILL") });
  for (let i = 0; i < 100 && !isHeld(lock); i++) await sleep(20);
  expect(isHeld(lock)).toBe(true);
}

/** Running, not a zombie waiting to be reaped. */
const alive = (pid: number) => {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    return !["Z", "X"].includes(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[0]!);
  } catch {
    return false;
  }
};

describe("heavy lock", () => {
  test("a background process the command leaves running doesn't keep the lock", async () => {
    const x = io();
    const pidFile = join(dir, "bg.pid");
    // The leftover sleep would hold an inherited lock descriptor for 4 s.
    const code = await heavy("job-1", ["bash", "-c", `sleep 4 >/dev/null 2>&1 & echo $! > ${pidFile}; echo built`], cfg(), x);
    expect(code).toBe(0);
    const bg = Number(readFileSync(pidFile, "utf8"));
    expect(alive(bg)).toBe(true);
    try {
      expect(isHeld(x.lockPath)).toBe(false);
      const t = Date.now();
      expect(await heavy("job-2", ["true"], cfg(), x)).toBe(0);
      expect(Date.now() - t).toBeLessThan(2_000);
    } finally {
      process.kill(bg, "SIGKILL");
    }
  });

  test("waiting for a held lock gives up after its limit with its own code and names the lock", async () => {
    const x = io({ lockWaitMs: 500, beatMs: 5_000 });
    await holdLock(x.lockPath);
    const t = Date.now();
    const code = await heavy("job-1", ["true"], cfg(), x);
    expect(code).toBe(HEAVY_LOCK_TIMEOUT);
    expect(Date.now() - t).toBeLessThan(3_000);
    expect(errs.join("\n")).toContain(`for the heavy lock ${x.lockPath}`);
    expect(errs.join("\n")).toContain("fuser -v");
  });

  test("the lock wait isn't counted against the command's own timeout", async () => {
    const x = io({ lockWaitMs: 10_000, beatMs: 5_000 });
    const lock = x.lockPath;
    const p = Bun.spawn(["flock", lock, "sleep", "1"], { stdin: "ignore", stdout: "ignore", stderr: "ignore" });
    holders.push({ kill: () => killTree(p.pid, "SIGKILL") });
    for (let i = 0; i < 100 && !isHeld(lock); i++) await sleep(20);
    // 0.02 min = 1.2 s: the 1 s wait plus the 0.5 s command would pass it if the clock started at the wait.
    expect(await heavy("job-1", ["sleep", "0.5"], cfg(0.02), x)).toBe(0);
  });

  test("while waiting for the lock, the beat says so; once running, it's quiet", async () => {
    const beats: Beat[] = [];
    const x = io({ beats, lockWaitMs: 400, beatMs: 100 });
    await holdLock(x.lockPath);
    expect(await heavy("job-1", ["true"], cfg(), x)).toBe(HEAVY_LOCK_TIMEOUT);
    expect(beats.length).toBeGreaterThan(0);
    expect(beats.every((b) => b.jobId === "job-1" && b.note === "heavy: waiting for the heavy lock")).toBe(true);

    holders.splice(0).forEach((h) => h.kill());
    for (let i = 0; i < 100 && isHeld(x.lockPath); i++) await sleep(20);
    const running: Beat[] = [];
    expect(await heavy("job-1", ["sleep", "0.5"], cfg(), io({ beats: running, beatMs: 100 }))).toBe(0);
    expect(running.length).toBeGreaterThan(0);
    expect(running.every((b) => b.note === undefined)).toBe(true);
  });

  test("a STOP while waiting for the lock ends the wait with its own code", async () => {
    const x = io({ stopAfter: 0, lockWaitMs: 20_000, beatMs: 100 });
    await holdLock(x.lockPath);
    const t = Date.now();
    expect(await heavy("job-1", ["true"], cfg(), x)).toBe(HEAVY_STOPPED);
    expect(Date.now() - t).toBeLessThan(3_000);
    expect(errs.join("\n")).toContain("stopped: STOP: job job-1 is done.");
  });

  test("a STOP while the command runs kills it, including its children, and frees the lock", async () => {
    const x = io({ stopAfter: 1, beatMs: 200 });
    const pidFile = join(dir, "child.pid");
    const t = Date.now();
    const code = await heavy("job-1", ["bash", "-c", `sleep 30 & echo $! > ${pidFile}; wait`], cfg(), x);
    expect(code).toBe(HEAVY_STOPPED);
    expect(Date.now() - t).toBeLessThan(5_000);
    const child = Number(readFileSync(pidFile, "utf8"));
    for (let i = 0; i < 50 && alive(child); i++) await sleep(20);
    expect(alive(child)).toBe(false);
    expect(isHeld(x.lockPath)).toBe(false);
  });

  test("after a STOP the lock stays held until a child that ignores SIGTERM is gone", async () => {
    const x = { ...io({ stopAfter: 1, beatMs: 200 }), stopGraceMs: 600 };
    const pidFile = join(dir, "stubborn.pid");
    // The command itself exits on TERM, so `timeout` would exit too; its child ignores TERM and lives on.
    const run = heavy("job-1", ["bash", "-c", `trap "exit 0" TERM; (trap "" TERM; exec sleep 300) & echo $! > ${pidFile}; wait`], cfg(), x);
    let done = false;
    void run.then(() => (done = true));
    let overlap = false;
    while (!done) {
      const child = existsSync(pidFile) ? Number(readFileSync(pidFile, "utf8")) : 0;
      if (child && alive(child) && !isHeld(x.lockPath)) overlap = true;
      await sleep(25);
    }
    expect(await run).toBe(HEAVY_STOPPED);
    const child = Number(readFileSync(pidFile, "utf8"));
    expect(alive(child)).toBe(false);
    expect(overlap).toBe(false);
    expect(isHeld(x.lockPath)).toBe(false);
  });

  test("a wrapper that gets the lock after a STOP was handled, or after cleanup, doesn't run the command", () => {
    const marker = join(dir, "started");
    const goFile = join(dir, "go");
    const ran = join(dir, "ran");
    const lockPath = join(dir, "heavy.lock");
    const run = () => Bun.spawnSync(heavyCommand({ lockPath, lockWaitMs: 1_000, marker, goFile, graceMs: 500, timeoutMinutes: 1, cmd: ["touch", ran] }));
    expect(run().exitCode).not.toBe(0);
    expect(existsSync(marker)).toBe(true);
    expect(existsSync(`${marker}.stopped`)).toBe(true);
    expect(existsSync(ran)).toBe(false);
    expect(isHeld(lockPath)).toBe(false);
    writeFileSync(goFile, "");
    rmSync(`${marker}.stopped`);
    expect(run().exitCode).toBe(0);
    expect(existsSync(ran)).toBe(true);
    expect(existsSync(`${marker}.stopped`)).toBe(false);
  });

  test("once STOPped, the wrapper finishes the cleanup and holds the lock till then, even with agentctl gone", async () => {
    const marker = join(dir, "started");
    const goFile = join(dir, "go");
    const pidFile = join(dir, "stubborn.pid");
    const lockPath = join(dir, "heavy.lock");
    writeFileSync(goFile, "");
    const cmd = ["bash", "-c", `trap "exit 0" TERM; (trap "" TERM; exec sleep 300) & echo $! > ${pidFile}; wait`];
    const p = Bun.spawn(heavyCommand({ lockPath, lockWaitMs: 1_000, marker, goFile, graceMs: 600, timeoutMinutes: 1, cmd }), { stdin: "ignore", stdout: "ignore", stderr: "ignore" });
    holders.push({ kill: () => killTree(p.pid, "SIGKILL") });
    for (let i = 0; i < 100 && !existsSync(pidFile); i++) await sleep(20);
    const child = Number(readFileSync(pidFile, "utf8"));
    // What stopRun does, and nothing after it: no grace-period handling on this side.
    rmSync(goFile);
    process.kill(Number(readFileSync(marker, "utf8")), "SIGTERM");
    let overlap = false;
    let done = false;
    void p.exited.then(() => (done = true));
    while (!done) {
      if (alive(child) && !isHeld(lockPath)) overlap = true;
      await sleep(25);
    }
    expect(alive(child)).toBe(false);
    expect(overlap).toBe(false);
    expect(isHeld(lockPath)).toBe(false);
    expect(existsSync(`${marker}.stopped`)).toBe(true);
  });

  test("a STOP that comes just after the command finished normally keeps the command's code", async () => {
    // The beat answers STOP only once flock has really exited, and that exit is reported to heavy() 300 ms late:
    // so the STOP always comes after the command is done, however slowly it started.
    let reallyDone = false;
    const base = io({ beatMs: 100 });
    const x: HeavyIO = {
      ...base,
      beat: (jobId) => (reallyDone ? { ok: false, text: `STOP: job ${jobId} is done.` } : { ok: true, text: "ok" }),
      spawn: (cmd) => {
        const p = base.spawn(cmd);
        const real = p.exited.then((c) => ((reallyDone = true), c));
        return { pid: p.pid, kill: p.kill, exited: real.then((c) => sleep(300).then(() => c)) };
      },
    };
    expect(await heavy("job-1", ["bash", "-c", "exit 3"], cfg(), x)).toBe(3);
    expect(errs.join("\n")).not.toContain("stopped");
  });

  test("the command gets heavy's stdin, not /dev/null", () => {
    const marker = join(dir, "started");
    const goFile = join(dir, "go");
    writeFileSync(goFile, "");
    const p = Bun.spawnSync(heavyCommand({ lockPath: join(dir, "heavy.lock"), lockWaitMs: 1_000, marker, goFile, graceMs: 500, timeoutMinutes: 1, cmd: ["cat"] }), {
      stdin: Buffer.from("piped input"),
    });
    expect(p.exitCode).toBe(0);
    expect(p.stdout.toString()).toBe("piped input");
  });

  test("a STOP while waiting for free memory stops too", async () => {
    const x = { ...io({ stopAfter: 0 }), memAvailableMb: () => 0 };
    expect(await heavy("job-1", ["true"], { ...cfg(), minFreeMemMb: 100 } as Config, x)).toBe(HEAVY_STOPPED);
  });
});

describe("heavy normal runs", () => {
  test("the command's exit code passes through, its own 75 included", async () => {
    expect(await heavy("job-1", ["bash", "-c", "exit 3"], cfg(), io())).toBe(3);
    expect(await heavy("job-1", ["bash", "-c", `exit ${HEAVY_LOCK_TIMEOUT}`], cfg(), io())).toBe(HEAVY_LOCK_TIMEOUT);
    expect(errs.join("\n")).not.toContain("heavy lock");
  });

  test("124 still means the command hit heavyTimeoutMinutes", async () => {
    expect(await heavy("job-1", ["sleep", "10"], cfg(0.01), io({ beatMs: 5_000 }))).toBe(124);
    expect(errs.join("\n")).toContain("timed out after 0.01 min");
  });

  test("without a job it never beats, and it leaves no marker folder behind", async () => {
    const beats: Beat[] = [];
    const before = new Set(Bun.spawnSync(["ls", tmpdir()]).stdout.toString().split("\n").filter((f) => f.startsWith("agentctl-heavy-")));
    expect(await heavy(undefined, ["sleep", "0.3"], cfg(), io({ beats, beatMs: 50 }))).toBe(0);
    expect(beats).toEqual([]);
    const after = Bun.spawnSync(["ls", tmpdir()]).stdout.toString().split("\n").filter((f) => f.startsWith("agentctl-heavy-") && !before.has(f));
    expect(after.filter((f) => existsSync(join(tmpdir(), f)))).toEqual([]);
  });

  test("an empty command is a usage error", async () => {
    expect(heavy("job-1", [], cfg(), io())).rejects.toThrow("usage: agentctl heavy");
  });
});
