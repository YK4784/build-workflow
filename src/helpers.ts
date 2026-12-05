import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { proxyRoute, readProxyKey } from "./cliproxy";
import { PATHS, type Config } from "./config";
import { codexReviewErrorText, trackCodexReview, type CodexReviewOutcome } from "./faults";
import { beat } from "./jobs";
import { fetchQuota } from "./quota";
import { groupAndTree, killTree, memAvailableMb, run, sleep } from "./sh";
import { updateState } from "./store";

const beatQuiet = (jobId: string | undefined, note?: string) => {
  if (jobId) beat(jobId, note, !note);
};

/** `heavy` exit codes of its own. Any other code is the command's (124 = it hit heavyTimeoutMinutes). */
export const HEAVY_LOCK_TIMEOUT = 75;
export const HEAVY_STOPPED = 76;
/** How long `heavy` waits for the machine-wide lock: a full heavyTimeoutMinutes run of the holder, plus this margin. */
export const HEAVY_LOCK_MARGIN_MINUTES = 15;

/** A spawned process, as heavy() uses it. */
export type HeavyProc = { pid: number; exited: Promise<number>; kill: (signal: NodeJS.Signals) => void };

/** What heavy() reads, runs and talks to, injectable for tests (tests/heavy.test.ts); the defaults are the real ones. */
export type HeavyIO = {
  lockPath: string;
  memAvailableMb: () => number;
  /** Heartbeat the job: a note says what it is waiting on; `ok: false` means STOP. */
  beat: (jobId: string, note?: string) => { ok: boolean; text: string };
  spawn: (cmd: string[]) => HeavyProc;
  sleep: (ms: number) => Promise<unknown>;
  now: () => number;
  /** Heartbeat (and STOP check) interval while the lock is waited for or the command runs. */
  beatMs: number;
  /** How long to wait for the lock; defaults to heavyTimeoutMinutes plus HEAVY_LOCK_MARGIN_MINUTES. */
  lockWaitMs?: number;
  /** After a STOP, how long the command's processes get to exit on SIGTERM before they are SIGKILLed. */
  stopGraceMs: number;
};

const realHeavyIO = (): HeavyIO => ({
  lockPath: PATHS.heavyLock,
  memAvailableMb,
  beat: (jobId, note) => beat(jobId, note, !note),
  spawn: (cmd) => Bun.spawn(cmd, { stdio: ["inherit", "inherit", "inherit"] }),
  sleep,
  now: Date.now,
  beatMs: 60_000,
  stopGraceMs: 30_000,
});

/** The pid the command runs under (that of `timeout`, the group leader), once it holds the lock; null before. */
function startedPid(marker: string): number | null {
  try {
    const pid = Number(readFileSync(marker, "utf8").trim());
    return Number.isInteger(pid) && pid > 0 ? pid : null;
  } catch {
    return null;
  }
}

const signal = (pid: number, sig: NodeJS.Signals) => {
  try {
    process.kill(pid, sig);
  } catch {}
};

/** Whether `proc` exits within `ms`. */
async function exitsWithin(proc: HeavyProc, ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const gone = await Promise.race([proc.exited.then(() => true), new Promise<boolean>((r) => (timer = setTimeout(() => r(false), ms)))]);
  clearTimeout(timer);
  return gone;
}

/**
 * The command line heavy() runs. flock -o holds the lock itself and keeps it out of the command; -w bounds the
 * wait. The wrapper runs only once the lock is held: it records its pid in `marker`, then execs `timeout` unless
 * `stopFile` exists. `timeout` keeps that pid and makes it its own process group, so the marker says the wait is
 * over and names what to signal on a STOP. Marker first, stop check second (and the reverse in stopRun): whichever
 * side comes second sees the other, so a wrapper that gets the lock while a STOP is being handled never runs the command.
 */
export function heavyCommand(o: { lockPath: string; lockWaitMs: number; marker: string; stopFile: string; timeoutMinutes: number; cmd: string[] }): string[] {
  return [
    "flock", "-o", "-w", String(o.lockWaitMs / 1000), "-E", String(HEAVY_LOCK_TIMEOUT), o.lockPath,
    "sh", "-c", 'echo $$ > "$1" && [ ! -e "$2" ] && shift 2 && exec "$@"', "agentctl-heavy", o.marker, o.stopFile,
    "timeout", "-k", "20s", `${o.timeoutMinutes}m`, ...o.cmd,
  ];
}

/**
 * Run a memory-heavy command (install, build, test suite): waits for free RAM, holds the machine-wide
 * heavy lock so only one runs at a time, keeps the job's heartbeat alive, and enforces a timeout.
 *
 * `flock -o` keeps the lock's descriptor out of the command, so something the command leaves running in the
 * background can't go on holding the lock after it exits. The wait for the lock is bounded (HEAVY_LOCK_TIMEOUT),
 * the beat says when it is only waiting, and a STOP from the beat ends the wait or kills the command (HEAVY_STOPPED).
 */
export async function heavy(jobId: string | undefined, cmd: string[], cfg: Config, io: HeavyIO = realHeavyIO()): Promise<number> {
  if (!cmd.length) throw new Error("usage: agentctl heavy [--job ID] -- <command...>");
  const beatJob = (note?: string) => (jobId ? io.beat(jobId, note) : { ok: true, text: "ok" });
  const stopped = (text: string) => {
    console.error(`agentctl heavy: stopped: ${text}`);
    return HEAVY_STOPPED;
  };
  const deadline = io.now() + 20 * 60_000;
  while (io.memAvailableMb() < cfg.minFreeMemMb) {
    if (io.now() > deadline) {
      console.error(`agentctl heavy: only ${io.memAvailableMb()} MB free after waiting 20 min; running anyway`);
      break;
    }
    const b = beatJob("heavy: waiting for free memory");
    if (!b.ok) return stopped(b.text);
    await io.sleep(30_000);
  }

  const lockWaitMs = io.lockWaitMs ?? (cfg.heavyTimeoutMinutes + HEAVY_LOCK_MARGIN_MINUTES) * 60_000;
  const dir = mkdtempSync(join(tmpdir(), "agentctl-heavy-"));
  const marker = join(dir, "started");
  const stopFile = join(dir, "stop");
  const proc = io.spawn(heavyCommand({ lockPath: io.lockPath, lockWaitMs, marker, stopFile, timeoutMinutes: cfg.heavyTimeoutMinutes, cmd }));
  try {
    let stopText: string | undefined;
    for (;;) {
      if (await exitsWithin(proc, io.beatMs)) break;
      const b = beatJob(startedPid(marker) === null ? "heavy: waiting for the heavy lock" : undefined);
      if (!b.ok) {
        stopText = b.text;
        await stopRun(proc, marker, stopFile, io.stopGraceMs);
        break;
      }
    }
    const code = await proc.exited;
    if (stopText !== undefined) return stopped(stopText);
    if (code === HEAVY_LOCK_TIMEOUT && startedPid(marker) === null) {
      console.error(
        `agentctl heavy: gave up waiting ${Math.round(lockWaitMs / 1000)} s for the heavy lock ${io.lockPath}: ` +
          `another heavy command, or something one left running, still holds it (\`fuser -v ${io.lockPath}\` shows the holder)`,
      );
      return HEAVY_LOCK_TIMEOUT;
    }
    if (code === 124) console.error(`agentctl heavy: timed out after ${cfg.heavyTimeoutMinutes} min`);
    return code;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * End a run after a STOP, keeping the lock until nothing of the command is left, so the next heavy command can't
 * start beside a cancelled one that is still shutting down.
 */
async function stopRun(proc: HeavyProc, marker: string, stopFile: string, graceMs: number) {
  writeFileSync(stopFile, "");
  const pid = startedPid(marker);
  if (pid === null) {
    // Still waiting: a wrapper that gets the lock from here on finds the stop file and exits without running the command.
    killTree(proc.pid, "SIGTERM");
    if (!(await exitsWithin(proc, graceMs))) killTree(proc.pid, "SIGKILL");
    await proc.exited;
    return;
  }
  // Running. Freeze `timeout` first: flock holds the lock until `timeout` exits, so it holds it while the command's
  // processes stop. TERM them all (its process group and anything under it), give them the grace period, then KILL
  // what is left, `timeout` included, which lets flock exit and release the lock.
  signal(pid, "SIGSTOP");
  signal(-pid, "SIGTERM");
  for (const p of groupAndTree(pid)) signal(p, "SIGTERM");
  for (const end = Date.now() + graceMs; groupAndTree(pid).length && Date.now() < end; ) await sleep(50);
  for (const p of groupAndTree(pid)) signal(p, "SIGKILL");
  signal(-pid, "SIGKILL");
  signal(pid, "SIGKILL");
  if (!(await exitsWithin(proc, 5_000))) killTree(proc.pid, "SIGKILL");
  await proc.exited;
}

/**
 * The `codex review` command line and the extra environment it needs.
 * With review.proxyUrl and a key, Codex sends its model calls to CLIProxyAPI as a custom model provider. The
 * proxy spreads requests over every ChatGPT account signed in to it and moves off one that hits its limit.
 * Without either, or with a URL the key mustn't go to (plain http off loopback), Codex uses its own login, as before.
 */
export function reviewCommand(base: string, cfg: Config, proxyKey: string | null): { cmd: string[]; env: Record<string, string>; viaProxy: boolean } {
  const cmd = [
    "timeout", "-k", "20s", `${cfg.review.timeoutMinutes}m`,
    "codex", "review", "--base", base,
    "-c", `model="${cfg.review.codexModel}"`, "-c", `model_reasoning_effort="${cfg.review.codexEffort}"`,
  ];
  const route = proxyRoute(cfg, proxyKey);
  if (route.url === null) return { cmd, env: {}, viaProxy: false };
  const { url, key } = route;
  cmd.push(
    "-c", `model_provider="cliproxyapi"`,
    "-c", `model_providers.cliproxyapi.name="CLIProxyAPI"`,
    "-c", `model_providers.cliproxyapi.base_url="${url}"`,
    "-c", `model_providers.cliproxyapi.wire_api="responses"`,
    "-c", `model_providers.cliproxyapi.env_key="CLIPROXYAPI_KEY"`,
  );
  return { cmd, env: { CLIPROXYAPI_KEY: key }, viaProxy: true };
}

/** What review() reads, runs and writes, injectable for tests (tests/review.test.ts); the defaults are the real ones. */
export type ReviewIO = {
  readProxyKey: typeof readProxyKey;
  fetchQuota: typeof fetchQuota;
  /** Run the review command to completion with the extra environment, collecting its output. */
  spawn: (cmd: string[], env: Record<string, string>) => Promise<{ code: number; out: string; err: string }>;
  updateState: typeof updateState;
  now: () => number;
};

async function spawnReview(cmd: string[], env: Record<string, string>) {
  const proc = Bun.spawn(cmd, { stdin: "ignore", stdout: "pipe", stderr: "pipe", env: { ...process.env, ...env } });
  const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
  return { code: await proc.exited, out, err };
}

const realReviewIO: ReviewIO = {
  readProxyKey, fetchQuota, spawn: spawnReview, now: Date.now,
  // Recording an outcome is optional: never replace a state.json that can't be read with one holding only it.
  updateState: (mutate) => updateState(mutate, { refuseUnreadable: true }),
};

/**
 * Independent review by the other provider (Codex) of the current worktree against base.
 * Exit 3 = Codex unavailable (quota), 4 = Codex failed; the worker then falls back to a fresh-context subagent.
 * A review that ran is recorded in state.codexReview (trackCodexReview), which raises the codex-review-failing fault
 * when they keep failing. A quota-unavailable one isn't. Recording never changes the output or the exit code.
 */
export async function review(jobId: string | undefined, base: string, cfg: Config, io: ReviewIO = realReviewIO): Promise<number> {
  const key = io.readProxyKey();
  const route = proxyRoute(cfg, key);
  const q = await io.fetchQuota(cfg, io.now(), route.url !== null);
  if (!q.codexReview) {
    console.log(`CODEX_REVIEW_UNAVAILABLE: Codex quota is low or unknown (${q.detail}). Use a fresh-context reviewer subagent instead.`);
    return 3;
  }
  if (route.url === null && route.why) console.error(`agentctl review: ${route.why}; using the Codex CLI's own login`);
  const { cmd, env, viaProxy } = reviewCommand(base, cfg, key);
  const hb = setInterval(() => beatQuiet(jobId), 60_000);
  const { code, out, err } = await io.spawn(cmd, env).finally(() => clearInterval(hb));
  const record = (outcome: CodexReviewOutcome) => {
    try {
      io.updateState((s) => trackCodexReview(s, outcome, io.now()));
    } catch (e) {
      console.error(`agentctl review: couldn't record the review's outcome in state.json (${(e as Error)?.message ?? e})`);
    }
  };
  if (code !== 0) {
    console.log(`CODEX_REVIEW_FAILED (exit ${code}${viaProxy ? ", via CLIProxyAPI" : ""}): ${(err || out).trim().slice(-1500)}\nUse a fresh-context reviewer subagent instead.`);
    record({ ok: false, exit: code, viaProxy, error: codexReviewErrorText(err.trim() ? err : out, [key]) });
    return 4;
  }
  console.log(out.trim() || err.trim().slice(-6000));
  record({ ok: true });
  return 0;
}
