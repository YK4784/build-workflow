import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import type { Config } from "../src/config";
import { review, type ReviewIO } from "../src/helpers";
import type { QuotaView } from "../src/quota";
import type { State } from "../src/store";

// review() driven through its injected IO: no real codex, quota feed, key file or state.json.
const NOW = Date.parse("2026-12-05T01:00:00Z");
const KEY = "cpk-test-0123456789abcdef";
const cfg = (proxyUrl?: string) => ({ review: { codexModel: "gpt-test", codexEffort: "high", timeoutMinutes: 30, ...(proxyUrl ? { proxyUrl } : {}) } }) as unknown as Config;
const PROXY = "http://127.0.0.1:8317/v1";
const quota = (codexReview: boolean): QuotaView => ({ state: "normal", maxWorkers: 2, teamAllowed: true, codexReview, detail: "Codex 40%" });

type Run = { code: number; stdout: string[]; stderr: string[]; state: Pick<State, "codexReview">; spawned: { cmd: string[]; env: Record<string, string> }[] };

let logs: string[];
let errs: string[];
let restore: (() => void)[] = [];
beforeEach(() => {
  logs = [];
  errs = [];
  const l = spyOn(console, "log").mockImplementation((...a: unknown[]) => void logs.push(a.join(" ")));
  const e = spyOn(console, "error").mockImplementation((...a: unknown[]) => void errs.push(a.join(" ")));
  restore = [() => l.mockRestore(), () => e.mockRestore()];
});
afterEach(() => restore.forEach((r) => r()));

async function run(opts: {
  result?: { code: number; out?: string; err?: string };
  quotaOk?: boolean;
  key?: string | null;
  proxyUrl?: string;
  state?: Pick<State, "codexReview">;
  updateThrows?: boolean;
}): Promise<Run> {
  const state: Pick<State, "codexReview"> = structuredClone(opts.state ?? {});
  const spawned: Run["spawned"] = [];
  const io: ReviewIO = {
    readProxyKey: () => (opts.key === undefined ? KEY : opts.key),
    fetchQuota: async () => quota(opts.quotaOk ?? true),
    spawn: async (cmd, env) => {
      spawned.push({ cmd, env });
      const r = opts.result ?? { code: 0 };
      return { code: r.code, out: r.out ?? "", err: r.err ?? "" };
    },
    updateState: ((mutate: (s: State) => void) => {
      if (opts.updateThrows) throw new Error("EACCES: permission denied, open state.json");
      mutate(state as State);
      return state as State;
    }) as ReviewIO["updateState"],
    now: () => NOW,
  };
  const code = await review(undefined, "origin/agent/improvements", cfg(opts.proxyUrl ?? PROXY), io);
  return { code, stdout: logs, stderr: errs, state, spawned };
}

const at = (ms: number) => new Date(ms).toISOString();
const failure = (count: number, since = at(NOW - 3_600_000)) =>
  ({ since, lastAt: at(NOW - 600_000), count, exit: 1, viaProxy: true, error: "earlier" });

describe("review() output and exit codes", () => {
  test("exit 0: prints the review, records lastOkAt and clears a failure", async () => {
    const r = await run({ result: { code: 0, out: "  no issues found  \n", err: "progress" }, state: { codexReview: { failure: failure(3) } } });
    expect(r.code).toBe(0);
    expect(r.stdout).toEqual(["no issues found"]);
    expect(r.state.codexReview).toEqual({ lastOkAt: at(NOW) });
    // It went through the proxy, with the key in the environment, not on the command line.
    expect(r.spawned[0].env).toEqual({ CLIPROXYAPI_KEY: KEY });
    expect(r.spawned[0].cmd.join(" ")).not.toContain(KEY);
  });

  test("exit 0 with nothing on stdout prints stderr's tail, as before", async () => {
    const r = await run({ result: { code: 0, out: "", err: "review on stderr\n" } });
    expect(r.stdout).toEqual(["review on stderr"]);
  });

  test("exit 3 (quota unavailable): the same line as before, codex isn't run, and state is left alone", async () => {
    const r = await run({ quotaOk: false, state: { codexReview: { failure: failure(1) } } });
    expect(r.code).toBe(3);
    expect(r.stdout).toEqual(["CODEX_REVIEW_UNAVAILABLE: Codex quota is low or unknown (Codex 40%). Use a fresh-context reviewer subagent instead."]);
    expect(r.spawned).toEqual([]);
    expect(r.state).toEqual({ codexReview: { failure: failure(1) } });
  });

  test("exit 4 on a codex failure: the same output as before, and a failure recorded; the next one counts up from the same since", async () => {
    const err = "OpenAI Codex v1\nERROR: stream error: error sending request for url (http://127.0.0.1:8317/v1/responses)\n";
    const r = await run({ result: { code: 1, err } });
    expect(r.code).toBe(4);
    expect(r.stdout).toEqual([`CODEX_REVIEW_FAILED (exit 1, via CLIProxyAPI): ${err.trim()}\nUse a fresh-context reviewer subagent instead.`]);
    expect(r.state.codexReview).toEqual({
      failure: { since: at(NOW), lastAt: at(NOW), count: 1, exit: 1, viaProxy: true, error: "ERROR: stream error: error sending request for url (<url>" },
    });
    const again = await run({ result: { code: 1, err }, state: { codexReview: { lastOkAt: at(NOW - 86_400_000), failure: failure(1) } } });
    expect(again.state.codexReview).toMatchObject({ lastOkAt: at(NOW - 86_400_000), failure: { since: at(NOW - 3_600_000), lastAt: at(NOW), count: 2 } });
  });

  test("exit 124 (timed out) is a failure too, recorded with its exit; without the proxy, viaProxy is false", async () => {
    const r = await run({ result: { code: 124, out: "partial" }, key: null });
    expect(r.code).toBe(4);
    expect(r.stdout[0]).toStartWith("CODEX_REVIEW_FAILED (exit 124): partial\n");
    expect(r.state.codexReview!.failure).toMatchObject({ exit: 124, viaProxy: false, count: 1, error: "partial" });
    expect(r.stderr.join("\n")).toContain("no CLIProxyAPI key");
  });

  test("a key echoed in stderr never reaches state", async () => {
    const err = `ERROR: 401 Unauthorized: invalid api key ${KEY} (Authorization: Bearer ${KEY})`;
    const r = await run({ result: { code: 1, err } });
    const stored = JSON.stringify(r.state);
    expect(stored).not.toContain(KEY);
    expect(stored).not.toContain("0123456789");
    expect(r.state.codexReview!.failure!.error).toBe("ERROR: 401 Unauthorized: invalid api key <redacted> (Authorization: Bearer <redacted>)");
    expect(r.state.codexReview!.failure!.error.length).toBeLessThanOrEqual(300);
  });

  test("a state write that throws changes neither stdout nor the exit code", async () => {
    const ok = await run({ result: { code: 0, out: "LGTM" }, updateThrows: true });
    expect([ok.code, ok.stdout]).toEqual([0, ["LGTM"]]);
    logs.length = 0;
    errs.length = 0;
    const failed = await run({ result: { code: 2, err: "boom" }, updateThrows: true });
    expect([failed.code, failed.stdout]).toEqual([4, ["CODEX_REVIEW_FAILED (exit 2, via CLIProxyAPI): boom\nUse a fresh-context reviewer subagent instead."]]);
    expect(failed.stderr.join("\n")).toContain("couldn't record the review's outcome");
  });
});
