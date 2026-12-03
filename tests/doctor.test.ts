import { describe, expect, test } from "bun:test";
import { type Config } from "../src/config";
import { doctorExitCode, renderChecks, runDoctor, type Check, type DoctorIO } from "../src/doctor";
import { webhookHash } from "../src/store";
import type { T3Inventory, T3Worktree } from "../src/t3worktrees";

const HOOK = "https://t3.example/hooks/agent-job";
const PROXY = "http://127.0.0.1:8317/v1";

type Fake = DoctorIO & { fetched: string[] };

/** A healthy machine: every check passes. Each test breaks one thing. */
function fakeIO(over: Partial<DoctorIO> & { proxyUrl?: string } = {}): Fake {
  const fetched: string[] = [];
  const { proxyUrl = PROXY, ...io } = over;
  const cfg = { owners: ["octo"], grindDir: "/grind", review: { proxyUrl } } as unknown as Config;
  return {
    fetched,
    which: () => true,
    ghAuthed: () => true,
    loadConfig: () => cfg,
    exists: () => true,
    readWebhook: () => HOOK,
    loadState: () => ({}),
    readProxyKey: () => "proxy-key",
    fetch: async (url) => {
      fetched.push(url);
      return { ok: true, status: 200 };
    },
    fetchQuota: async () => ({ state: "normal", detail: "fine" }),
    timerActive: () => true,
    paused: () => false,
    t3Worktrees: () => t3inv(12, 2),
    ...io,
  };
}

/** An inventory of n T3 worktrees, r of them removable. */
function t3inv(n: number, r: number, readable = true): T3Inventory {
  const worktrees = Array.from({ length: n }, (_, i) => ({ path: `/t3/worktrees/p/w${i}`, removable: readable && i < r }) as T3Worktree);
  return {
    t3Home: "/t3",
    worktreesDir: "/t3/worktrees",
    state: readable ? { readable: true, threads: 40 } : { readable: false, reason: "database is locked" },
    worktrees,
    removable: worktrees.filter((w) => w.removable).length,
    errors: [],
  };
}

const line = (checks: Check[], label: string) => checks.find((c) => c.label === label);
const statuses = (checks: Check[]) => checks.filter((c) => c.status !== "ok").map((c) => `${c.status} ${c.label}`);

describe("doctor", () => {
  test("a healthy machine passes every check, in today's order, and exits 0", async () => {
    const io = fakeIO();
    const checks = await runDoctor(io);
    expect(checks.map((c) => c.label)).toEqual([
      "gh on PATH", "git on PATH", "claude on PATH", "codex on PATH", "flock on PATH", "timeout on PATH", "systemctl on PATH",
      "gh is authenticated", "this machine's config", "repos folder exists", "council skill installed",
      "webhook URL configured", "webhook accepting launches",
      "CLIProxyAPI URL safe for its key", "CLIProxyAPI key for the Codex review", "CLIProxyAPI answering",
      "quota dashboard reachable", "agent-pump.timer active", "agentctl wrapper on PATH", "not paused",
      "live checkout self-update", "T3 worktrees",
    ]);
    expect(statuses(checks)).toEqual([]);
    expect(doctorExitCode(checks)).toBe(0);
    expect(io.fetched).toEqual([`${PROXY}/models`]);
  });

  test("lines keep the `<glyph> <label> — <detail>` format", () => {
    expect(renderChecks([
      { status: "ok", label: "gh on PATH" },
      { status: "warn", label: "not paused", detail: "x" },
      { status: "fail", label: "webhook URL configured", detail: "/s/webhook-url" },
    ])).toBe("✓ gh on PATH\n⚠ not paused — x\n✗ webhook URL configured — /s/webhook-url");
  });

  test("proxyUrl set without a key file is a warning that says the Codex CLI's own login is used, and exits 0", async () => {
    const io = fakeIO({ readProxyKey: () => null });
    const checks = await runDoctor(io);
    expect(statuses(checks)).toEqual(["warn CLIProxyAPI key for the Codex review"]);
    expect(line(checks, "CLIProxyAPI key for the Codex review")?.detail).toContain("the Codex review uses the Codex CLI's own login");
    expect(line(checks, "CLIProxyAPI answering")).toBeUndefined();
    expect(doctorExitCode(checks)).toBe(0);
    expect(io.fetched).toEqual([]);
  });

  test("without proxyUrl no CLIProxyAPI line is printed and nothing is fetched", async () => {
    for (const proxyUrl of ["", "  "]) {
      const io = fakeIO({ proxyUrl, readProxyKey: () => null });
      const checks = await runDoctor(io);
      expect(checks.filter((c) => c.label.startsWith("CLIProxyAPI"))).toEqual([]);
      expect(doctorExitCode(checks)).toBe(0);
      expect(io.fetched).toEqual([]);
    }
  });

  test("a proxyUrl unsafe for its key is a warning and the key is never sent", async () => {
    const io = fakeIO({ proxyUrl: "http://10.0.0.5:8317/v1" });
    const checks = await runDoctor(io);
    expect(statuses(checks)).toEqual(["warn CLIProxyAPI URL safe for its key"]);
    expect(doctorExitCode(checks)).toBe(0);
    expect(io.fetched).toEqual([]);
  });

  test("a proxy that doesn't answer, or answers with an error, is a warning", async () => {
    const down = await runDoctor(fakeIO({ fetch: async () => Promise.reject(new Error("ECONNREFUSED")) }));
    expect(statuses(down)).toEqual(["warn CLIProxyAPI answering"]);
    expect(line(down, "CLIProxyAPI answering")?.detail).toBe(`no answer from ${PROXY}`);
    expect(doctorExitCode(down)).toBe(0);
    const refused = await runDoctor(fakeIO({ fetch: async () => ({ ok: false, status: 401 }) }));
    expect(line(refused, "CLIProxyAPI answering")).toEqual({ status: "warn", label: "CLIProxyAPI answering", detail: `HTTP 401 from ${PROXY}` });
    expect(doctorExitCode(refused)).toBe(0);
  });

  test("paused, codex missing, no council skill and no agentctl wrapper are warnings only", async () => {
    const checks = await runDoctor(fakeIO({
      paused: () => true,
      which: (bin) => bin !== "codex" && bin !== "agentctl",
      exists: (p) => !p.endsWith("SKILL.md"),
    }));
    expect(statuses(checks)).toEqual(["warn codex on PATH", "warn council skill installed", "warn agentctl wrapper on PATH", "warn not paused"]);
    expect(line(checks, "not paused")?.detail).toContain("agentctl resume");
    expect(doctorExitCode(checks)).toBe(0);
  });

  test("a refused launch recorded for the current webhook URL fails", async () => {
    const webhookError = { urlHash: webhookHash(HOOK), status: 404, message: "hook_not_found", since: "2026-12-01T06:00:00Z", lastAt: "2026-12-01T06:10:00Z", count: 3 };
    const io = fakeIO({ loadState: () => ({ webhookError }) });
    const checks = await runDoctor(io);
    expect(statuses(checks)).toEqual(["fail webhook accepting launches"]);
    expect(line(checks, "webhook accepting launches")?.detail).toContain("HTTP 404 (hook_not_found)");
    expect(doctorExitCode(checks)).toBe(1);
    expect(io.fetched).not.toContain(HOOK); // only the proxy probe uses fetch
    // A record for an older URL doesn't count.
    const old = await runDoctor(fakeIO({ loadState: () => ({ webhookError: { ...webhookError, urlHash: webhookHash("https://old") } }) }));
    expect(doctorExitCode(old)).toBe(0);
  });

  test("a missing webhook URL fails", async () => {
    const checks = await runDoctor(fakeIO({ readWebhook: () => null }));
    expect(statuses(checks)).toEqual(["fail webhook URL configured"]);
    expect(doctorExitCode(checks)).toBe(1);
  });

  test("an inactive timer fails", async () => {
    const checks = await runDoctor(fakeIO({ timerActive: () => false }));
    expect(statuses(checks)).toEqual(["fail agent-pump.timer active"]);
    expect(doctorExitCode(checks)).toBe(1);
  });

  test("quota state unknown fails", async () => {
    const checks = await runDoctor(fakeIO({ fetchQuota: async () => ({ state: "unknown", detail: "quota dashboard unreachable (ECONNREFUSED)" }) }));
    expect(statuses(checks)).toEqual(["fail quota dashboard reachable"]);
    expect(doctorExitCode(checks)).toBe(1);
  });

  test("a missing required binary, gh logged out, a config that won't load or a missing repos folder fail", async () => {
    for (const bin of ["gh", "git", "claude", "flock", "timeout", "systemctl"])
      expect(doctorExitCode(await runDoctor(fakeIO({ which: (b) => b !== bin })))).toBe(1);
    expect(statuses(await runDoctor(fakeIO({ ghAuthed: () => false })))).toEqual(["fail gh is authenticated"]);
    const noConfig = await runDoctor(fakeIO({ loadConfig: () => { throw new Error("not configured"); } }));
    expect(statuses(noConfig)).toEqual(["fail this machine's config"]);
    expect(noConfig.some((c) => c.label === "quota dashboard reachable")).toBe(false);
    expect(statuses(await runDoctor(fakeIO({ exists: (p) => p !== "/grind" })))).toEqual(["fail repos folder exists"]);
  });

  test("doctorExitCode: 1 on any fail, 0 for warnings alone", () => {
    expect(doctorExitCode([])).toBe(0);
    expect(doctorExitCode([{ status: "ok", label: "a" }, { status: "warn", label: "b" }])).toBe(0);
    expect(doctorExitCode([{ status: "warn", label: "b" }, { status: "fail", label: "c" }])).toBe(1);
  });
});

describe("doctor: T3 worktrees", () => {
  test("✓ with counts; ⚠ at 10 or more removable or with T3's state unreadable; never ✗, so the exit code stays 0", async () => {
    const cases: [T3Inventory | (() => never), Check["status"], string][] = [
      [t3inv(12, 2), "ok", "12 worktrees, 2 removable"],
      [t3inv(30, 9), "ok", "30 worktrees, 9 removable"],
      [t3inv(30, 10), "warn", "30 worktrees, 10 removable; run agentctl t3-worktrees --prune"],
      [t3inv(5, 0, false), "warn", "5 worktrees; T3 thread state unreadable (database is locked): cleanup disabled"],
      [() => { throw new Error("git missing"); }, "warn", "inventory failed (git missing): cleanup disabled"],
    ];
    for (const [inv, status, detail] of cases) {
      const checks = await runDoctor(fakeIO({ t3Worktrees: typeof inv === "function" ? inv : () => inv }));
      expect(line(checks, "T3 worktrees")).toEqual({ status, label: "T3 worktrees", detail });
      expect(doctorExitCode(checks)).toBe(0);
    }
  });

  test("gets the pump's cached repo list, so it stays local", async () => {
    const repoCache = { at: "2026-12-03T00:00:00Z", repos: [] };
    let seen: unknown;
    await runDoctor(fakeIO({ loadState: () => ({ repoCache }), t3Worktrees: (_cfg, state) => ((seen = state.repoCache), t3inv(0, 0)) }));
    expect(seen).toBe(repoCache);
  });
});

describe("doctor: the live checkout's self-update", () => {
  const SHA = "b".repeat(40);
  const withSelfUpdate = (selfUpdate: boolean, state: Record<string, unknown>) =>
    fakeIO({ loadConfig: () => ({ owners: ["octo"], grindDir: "/grind", review: {}, selfUpdate }) as unknown as Config, loadState: () => state });
  test("off: ✓", async () => {
    expect(line(await runDoctor(withSelfUpdate(false, { selfUpdate: { target: SHA } })), "live checkout self-update")?.status).toBe("ok");
  });
  test("on and nothing held: ✓; holding or skipped: ⚠; a failed update still holding: ✗ and exit 1", async () => {
    const at = "2026-12-03T10:00:00.000Z";
    const cases: [Record<string, unknown>, string][] = [
      [{ checkedAt: at }, "ok"],
      [{ target: SHA, since: at }, "warn"],
      [{ skipped: { reason: "dirty", target: SHA, detail: "live checkout has uncommitted changes; update to bbbbbbb skipped", at } }, "warn"],
      [{ skipped: { reason: "diverged", target: SHA, detail: "live checkout has diverged from origin/main; update to bbbbbbb skipped", at } }, "warn"],
      [{ target: SHA, since: at, failed: { target: SHA, from: "a".repeat(40), step: "bun test", at } }, "fail"],
    ];
    for (const [su, status] of cases) {
      const checks = await runDoctor(withSelfUpdate(true, { selfUpdate: su }));
      expect(line(checks, "live checkout self-update")?.status).toBe(status as Check["status"]);
      expect(doctorExitCode(checks)).toBe(status === "fail" ? 1 : 0);
    }
    const failed = await runDoctor(withSelfUpdate(true, { selfUpdate: cases[4][0] }));
    expect(line(failed, "live checkout self-update")?.detail).toStartWith("self-update to bbbbbbb failed at bun test; rolled back to aaaaaaa");
  });
});
