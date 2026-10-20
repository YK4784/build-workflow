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
  const cmd = [
    "timeout", "-k", "20s", `${cfg.review.timeoutMinutes}m`,
    "codex", "review", "--base", base,
    "-c", `model="${cfg.review.codexModel}"`, "-c", `model_reasoning_effort="${cfg.review.codexEffort}"`,
  ];
  const proc = Bun.spawn(cmd, { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const hb = setInterval(() => beatQuiet(jobId), 60_000);
  const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
  const code = await proc.exited;
  clearInterval(hb);
  if (code !== 0) {
    console.log(`CODEX_REVIEW_FAILED (exit ${code}): ${(err || out).trim().slice(-1500)}\nUse a fresh-context reviewer subagent instead.`);
    return 4;
  }
  console.log(out.trim() || err.trim().slice(-6000));
  return 0;
}
