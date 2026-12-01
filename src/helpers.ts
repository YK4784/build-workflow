import { readFileSync } from "node:fs";
import { PATHS, type Config } from "./config";
import { beat } from "./jobs";
import { fetchQuota } from "./quota";
import { memAvailableMb, run, sleep } from "./sh";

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

/** CLIProxyAPI's client API key from the secrets folder, or null when it isn't there. */
export function readProxyKey(path = PATHS.cliproxyKey): string | null {
  try {
    return readFileSync(path, "utf8").trim() || null;
  } catch {
    return null;
  }
}

/**
 * The `codex review` command line and the extra environment it needs.
 * With review.proxyUrl and a key, Codex sends its model calls to CLIProxyAPI as a custom model provider. The
 * proxy spreads requests over every ChatGPT account signed in to it and moves off one that hits its limit.
 * Without either, Codex uses its own login, as before.
 */
export function reviewCommand(base: string, cfg: Config, proxyKey: string | null): { cmd: string[]; env: Record<string, string>; viaProxy: boolean } {
  const cmd = [
    "timeout", "-k", "20s", `${cfg.review.timeoutMinutes}m`,
    "codex", "review", "--base", base,
    "-c", `model="${cfg.review.codexModel}"`, "-c", `model_reasoning_effort="${cfg.review.codexEffort}"`,
  ];
  const url = cfg.review.proxyUrl?.trim();
  if (!url || !proxyKey) return { cmd, env: {}, viaProxy: false };
  cmd.push(
    "-c", `model_provider="cliproxyapi"`,
    "-c", `model_providers.cliproxyapi.name="CLIProxyAPI"`,
    "-c", `model_providers.cliproxyapi.base_url="${url}"`,
    "-c", `model_providers.cliproxyapi.wire_api="responses"`,
    "-c", `model_providers.cliproxyapi.env_key="CLIPROXYAPI_KEY"`,
  );
  return { cmd, env: { CLIPROXYAPI_KEY: proxyKey }, viaProxy: true };
}

/**
 * Independent review by the other provider (Codex) of the current worktree against base.
 * Exit 3 = Codex unavailable (quota), 4 = Codex failed; the worker then falls back to a fresh-context subagent.
 */
export async function review(jobId: string | undefined, base: string, cfg: Config): Promise<number> {
  const q = await fetchQuota(cfg);
  if (!q.codexReview) {
    console.log(`CODEX_REVIEW_UNAVAILABLE: Codex quota is low or unknown (${q.detail}). Use a fresh-context reviewer subagent instead.`);
    return 3;
  }
  const key = readProxyKey();
  if (cfg.review.proxyUrl?.trim() && !key)
    console.error(`agentctl review: no CLIProxyAPI key at ${PATHS.cliproxyKey}; using the Codex CLI's own login`);
  const { cmd, env, viaProxy } = reviewCommand(base, cfg, key);
  const proc = Bun.spawn(cmd, { stdin: "ignore", stdout: "pipe", stderr: "pipe", env: { ...process.env, ...env } });
  const hb = setInterval(() => beatQuiet(jobId), 60_000);
  const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
  const code = await proc.exited;
  clearInterval(hb);
  if (code !== 0) {
    console.log(`CODEX_REVIEW_FAILED (exit ${code}${viaProxy ? ", via CLIProxyAPI" : ""}): ${(err || out).trim().slice(-1500)}\nUse a fresh-context reviewer subagent instead.`);
    return 4;
  }
  console.log(out.trim() || err.trim().slice(-6000));
  return 0;
}
