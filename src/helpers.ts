import { proxyRoute, readProxyKey } from "./cliproxy";
import { PATHS, type Config } from "./config";
import { codexReviewErrorText, trackCodexReview, type CodexReviewOutcome } from "./faults";
import { beat } from "./jobs";
import { fetchQuota } from "./quota";
import { memAvailableMb, run, sleep } from "./sh";
import { updateState } from "./store";

const beatQuiet = (jobId: string | undefined, note?: string) => {
  if (jobId) beat(jobId, note, !note);
};

/**
 * Run a memory-heavy command (install, build, test suite): waits for free RAM, holds the machine-wide
 * heavy lock so only one runs at a time, keeps the job's heartbeat alive, and enforces a timeout.
 */
export async function heavy(jobId: string | undefined, cmd: string[], cfg: Config): Promise<number> {
  if (!cmd.length) throw new Error("usage: agentctl heavy [--job ID] -- <command...>");
  const deadline = Date.now() + 20 * 60_000;
  while (memAvailableMb() < cfg.minFreeMemMb) {
    if (Date.now() > deadline) {
      console.error(`agentctl heavy: only ${memAvailableMb()} MB free after waiting 20 min; running anyway`);
      break;
    }
    beatQuiet(jobId, "heavy: waiting for free memory");
    await sleep(30_000);
  }
  const proc = Bun.spawn(["flock", PATHS.heavyLock, "timeout", "-k", "20s", `${cfg.heavyTimeoutMinutes}m`, ...cmd], {
    stdio: ["inherit", "inherit", "inherit"],
  });
  const hb = setInterval(() => beatQuiet(jobId), 60_000);
  const code = await proc.exited;
  clearInterval(hb);
  if (code === 124) console.error(`agentctl heavy: timed out after ${cfg.heavyTimeoutMinutes} min`);
  return code;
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
