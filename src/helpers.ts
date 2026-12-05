import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { proxyRoute, readProxyKey } from "./cliproxy";
import { PATHS, type Config } from "./config";
import { codexReviewErrorText, trackCodexReview, type CodexReviewOutcome } from "./faults";
import { beat } from "./jobs";
import { fetchQuota } from "./quota";
import { killTree, memAvailableMb, run, sleep } from "./sh";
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
  /** After a STOP, how long what is left of the command's process group gets to exit on SIGTERM before it is SIGKILLed. */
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
  stopGraceMs: 10_000,
});

/** The wrapper's pid, written once flock holds the lock; null before. */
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
 * Runs under flock, so only once the lock is held, and flock (holding the lock) waits for it to exit. Args:
 * marker, go file, grace in tenths of a second, then the `timeout …` command line.
 * - It records its pid in the marker, then starts `timeout` only while the go file exists. heavy() deletes the go file
 *   on a STOP before it reads the marker, so whichever side comes second sees the other: a wrapper that gets the lock
 *   while a STOP is being handled, or after heavy() has cleaned up, never starts the command.
 * - `timeout` makes its own process group. On SIGTERM (heavy()'s STOP) the wrapper passes it on, `timeout` stops the
 *   command (SIGKILL 20 s later if it hangs on), and then the wrapper TERMs whatever is left in that group, waits up
 *   to the grace period and KILLs the rest. The lock is released only after that, and the wrapper finishes the cleanup
 *   even if agentctl itself is gone by then.
 * - Whenever it cancels the run (no go file, a STOP before the start, or the sweep) it writes `<marker>.stopped`, so a
 *   STOP that comes just after the command finished normally isn't reported as one.
 * - A normal exit passes the command's code through and leaves its background processes alone: they don't hold the lock.
 * - A background job in sh reads /dev/null unless told otherwise, so the command gets the real stdin through fd 3.
 */
const HEAVY_WRAPPER = `
t= stopping=
trap 'stopping=1; [ -z "$t" ] || kill -TERM "$t" 2>/dev/null' TERM
m=$1
cancelled() { { echo stopped > "$m.stopped"; } 2>/dev/null; }
echo $$ > "$m" || exit 1
[ -e "$2" ] || { cancelled; exit 1; }
ticks=$3
shift 3
[ -z "$stopping" ] || { cancelled; exit 1; }
if (: <&0) 2>/dev/null; then exec 3<&0; else exec 3</dev/null; fi
"$@" 0<&3 3<&- &
t=$!
exec 3<&-
[ -z "$stopping" ] || kill -TERM "$t" 2>/dev/null
wait "$t"; rc=$?
while kill -0 "$t" 2>/dev/null; do wait "$t"; rc=$?; done
if [ -n "$stopping" ]; then
  cancelled
  kill -TERM -"$t" 2>/dev/null
  i=0
  while kill -0 -"$t" 2>/dev/null && [ "$i" -lt "$ticks" ]; do sleep 0.1; i=$((i + 1)); done
  kill -KILL -"$t" 2>/dev/null
  # SIGKILL is sent, not yet done: keep the lock until the group is gone (bounded, for a process stuck in the kernel).
  i=0
  while kill -0 -"$t" 2>/dev/null && [ "$i" -lt 50 ]; do sleep 0.1; i=$((i + 1)); done
fi
exit "$rc"
`;

/** The command line heavy() runs: flock -o holds the lock itself and keeps it out of the command; -w bounds the wait. */
export function heavyCommand(o: { lockPath: string; lockWaitMs: number; marker: string; goFile: string; graceMs: number; timeoutMinutes: number; cmd: string[] }): string[] {
  return [
    "flock", "-o", "-w", String(o.lockWaitMs / 1000), "-E", String(HEAVY_LOCK_TIMEOUT), o.lockPath,
    "sh", "-c", HEAVY_WRAPPER, "agentctl-heavy", o.marker, o.goFile, String(Math.ceil(o.graceMs / 100)),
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
  const goFile = join(dir, "go");
  writeFileSync(goFile, "");
  const proc = io.spawn(heavyCommand({ lockPath: io.lockPath, lockWaitMs, marker, goFile, graceMs: io.stopGraceMs, timeoutMinutes: cfg.heavyTimeoutMinutes, cmd }));
  try {
    let stopText: string | undefined;
    for (;;) {
      if (await exitsWithin(proc, io.beatMs)) break;
      const b = beatJob(startedPid(marker) === null ? "heavy: waiting for the heavy lock" : undefined);
      if (!b.ok) {
        stopText = b.text;
        // A STOP that came just after the command finished normally isn't one: its code stands.
        if (!(await stopRun(proc, marker, goFile, io.stopGraceMs))) stopText = undefined;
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
 * End a run after a STOP. The lock is released only once nothing of the command is left (see HEAVY_WRAPPER), so the
 * next heavy command can't start beside a cancelled one that is still shutting down. Returns whether the run was
 * cancelled: false when the command had already finished normally.
 */
async function stopRun(proc: HeavyProc, marker: string, goFile: string, graceMs: number): Promise<boolean> {
  rmSync(goFile, { force: true });
  const pid = startedPid(marker);
  // Still waiting: a wrapper that gets the lock from here on finds no go file and exits without starting the command.
  // Running: the wrapper stops `timeout`, then sweeps its process group.
  if (pid === null) killTree(proc.pid, "SIGTERM");
  else signal(pid, "SIGTERM");
  // `timeout`'s own SIGKILL comes 20 s after the TERM, then the wrapper's sweep takes up to the grace period and 5 s more.
  if (!(await exitsWithin(proc, (pid === null ? 0 : 20_000) + graceMs + 10_000))) {
    killTree(proc.pid, "SIGKILL");
    await proc.exited;
    return true;
  }
  return pid === null || existsSync(`${marker}.stopped`);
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
