import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT } from "../src/config";
import { faultLines } from "../src/digest";
import { faultsFrom, pipelineFaults, shellPath, trackQuotaUnknown, trackStuckWorktrees, type FaultInput } from "../src/faults";
import type { Job, State, StuckWorktree } from "../src/store";

const NOW = Date.parse("2026-12-03T09:00:00Z");
const minAgo = (m: number) => new Date(NOW - m * 60_000).toISOString();
const job = (id: string, status: Job["status"], finishedMinAgo: number, over: Partial<Job> = {}): Job => ({
  id, mode: "implement", repo: "o/a", issue: 1, defaultBranch: "main", status, attempt: 1, quotaState: "normal", teamAllowed: false,
  codexReview: true, createdAt: minAgo(finishedMinAgo + 60), finishedAt: minAgo(finishedMinAgo), notes: [], ...over,
});
const healthy: FaultInput = { now: NOW, statusAt: minAgo(5), jobs: [job("j-done", "done", 30), job("j-stall", "stalled", 60, { summary: "no heartbeat for 45 min" })] };
const kinds = (inp: Partial<FaultInput>) => pipelineFaults({ ...healthy, ...inp }).map((f) => f.kind);

describe("pipelineFaults", () => {
  test("a healthy pipeline has none", () => {
    expect(pipelineFaults(healthy)).toEqual([]);
  });

  test("pump-not-ticking: only past 3 timer intervals (30 min), or with no recorded run", () => {
    expect(kinds({ statusAt: minAgo(29) })).toEqual([]);
    expect(kinds({ statusAt: minAgo(31) })).toEqual(["pump-not-ticking"]);
    expect(kinds({ statusAt: null })).toEqual(["pump-not-ticking"]);
    expect(kinds({ statusAt: "garbage" })).toEqual(["pump-not-ticking"]);
    const [f] = pipelineFaults({ ...healthy, statusAt: minAgo(185) });
    expect(f).toMatchObject({ since: minAgo(185), action: "Check `systemctl --user status agent-pump.timer` and `~/.agent-workflow/logs/pump.log`" });
    expect(f.detail).toContain("finished 3h ago (2026-12-03 05:55 UTC)");
    expect("since" in pipelineFaults({ ...healthy, statusAt: undefined })[0]).toBe(false);
  });

  test("quota-unknown: only once unknown for an hour, with the reading's reason", () => {
    expect(kinds({ quotaUnknownSince: minAgo(59) })).toEqual([]);
    expect(kinds({ quotaUnknownSince: minAgo(61) })).toEqual(["quota-unknown"]);
    expect(kinds({ quotaUnknownSince: undefined })).toEqual([]);
    const [f] = pipelineFaults({ ...healthy, quotaUnknownSince: minAgo(120), quotaDetail: "Claude quota reading is stale" });
    expect(f).toMatchObject({ kind: "quota-unknown", since: minAgo(120) });
    expect(f.detail).toStartWith("Unknown since 2026-12-03 07:00 UTC (Claude quota reading is stale)");
  });

  test("repeated-stalls: 2 or more stalled jobs in the window, with ids, repos and reasons", () => {
    const second = job("j-stall-2", "stalled", 300, { repo: "o/b", issue: 7, summary: "its thread never started within 20 min" });
    expect(kinds({})).toEqual([]); // 1 stall
    expect(kinds({ jobs: [...healthy.jobs, second] })).toEqual(["repeated-stalls"]);
    expect(kinds({ jobs: [...healthy.jobs, job("j-old", "stalled", 25 * 60)] })).toEqual([]); // outside 24h
    expect(kinds({ jobs: [...healthy.jobs, job("j-old", "stalled", 25 * 60)], windowHours: 48 })).toEqual(["repeated-stalls"]);
    expect(kinds({ jobs: [...healthy.jobs, job("j-fail", "failed", 10)] })).toEqual([]); // failed isn't stalled
    const [f] = pipelineFaults({ ...healthy, jobs: [...healthy.jobs, second] });
    expect(f).toMatchObject({ title: "2 jobs stalled in the last 24h", since: minAgo(300) });
    expect(f.detail).toBe("j-stall-2 (o/b#7): its thread never started within 20 min; j-stall (o/a#1): no heartbeat for 45 min");
  });

  test("leftover-worktrees: only once a path has been stuck for an hour; names job ids and error codes, not home paths", () => {
    const home = "/home/someone";
    const w = (id: string, m: number, error = "EACCES", dir = id): StuckWorktree => ({ path: `${home}/.agent-workflow/worktrees/${dir}`, jobId: id, error, since: minAgo(m) });
    const kinds = (inp: Partial<FaultInput>) => pipelineFaults({ ...healthy, home, ...inp }).map((f) => f.kind);
    const faults = (inp: Partial<FaultInput>) => pipelineFaults({ ...healthy, home, ...inp });
    expect(kinds({ stuckWorktrees: [w("j1", 59)] })).toEqual([]);
    expect(kinds({ stuckWorktrees: [] })).toEqual([]);
    expect(kinds({ stuckWorktrees: [w("j1", 60)] })).toEqual(["leftover-worktrees"]);
    expect(kinds({ stuckWorktrees: [{ ...w("j1", 90), since: "garbage" }] })).toEqual([]);
    const [one] = faults({ stuckWorktrees: [w("j1", 90), w("j2", 30)] });
    expect(one).toEqual({
      kind: "leftover-worktrees",
      title: "A finished job's worktree can't be deleted",
      detail: "j1: EACCES; the pump retries every tick, since 2026-12-03 07:30 UTC",
      action: 'Run `sudo chown -R "$USER" ~/.agent-workflow/worktrees/j1`; the next tick removes it',
      since: minAgo(90),
    });
    const [two] = faults({ stuckWorktrees: [w("j2", 61, "EPERM"), w("j1", 120, "EACCES", "j1-sync")] });
    expect(two.title).toBe("2 finished jobs' worktrees can't be deleted");
    expect(two.detail).toBe("j1 (stack sync): EACCES; j2: EPERM; the pump retries every tick, since 2026-12-03 07:00 UTC");
    expect(two.action).toBe('Run `sudo chown -R "$USER" ~/.agent-workflow/worktrees/j1-sync ~/.agent-workflow/worktrees/j2`; the next tick removes them');
    expect(two.since).toBe(minAgo(120));
    expect(JSON.stringify([one, two])).not.toContain("/home/");
    const many = faults({ stuckWorktrees: [1, 2, 3, 4, 5, 6, 7].map((n) => w(`j${n}`, 60 + n)) })[0];
    expect(many.detail).toContain("; and 2 more;");
    // A custom AGENT_HOME: the command names the directory that is actually stuck.
    const custom = faults({ stuckWorktrees: [{ path: "/srv/agents/worktrees/j1", jobId: "j1", error: "EACCES", since: minAgo(90) }] })[0];
    expect(custom.action).toBe('Run `sudo chown -R "$USER" /srv/agents/worktrees/j1`; the next tick removes it');
  });

  test("shellPath: ~ for the home folder, quoting only when needed", () => {
    expect(shellPath("/home/u/.agent-workflow/worktrees/j1", "/home/u")).toBe("~/.agent-workflow/worktrees/j1");
    expect(shellPath("/home/u/.agent-workflow/worktrees/j1", "/home/u/")).toBe("~/.agent-workflow/worktrees/j1");
    expect(shellPath("/home/user2/w/j1", "/home/u")).toBe("/home/user2/w/j1");
    expect(shellPath("/home/u/my state/it's", "/home/u")).toBe(`~/'my state/it'\\''s'`);
    expect(shellPath("/srv/a b", "/home/u")).toBe("'/srv/a b'");
  });

  test("lists every fault at once, pump first, and keeps URLs out", () => {
    const fs = pipelineFaults({
      now: NOW, statusAt: minAgo(60), quotaUnknownSince: minAgo(90), quotaDetail: "quota dashboard unreachable (http://127.0.0.1:8787/api/quota?k=secret refused)",
      jobs: [job("a1", "stalled", 10, { summary: "see https://hooks.example.test/secret-token" }), job("a2", "stalled", 20)],
    });
    expect(fs.map((f) => f.kind)).toEqual(["pump-not-ticking", "quota-unknown", "repeated-stalls"]);
    const text = JSON.stringify(fs);
    expect(text).not.toContain("secret");
    expect(text).not.toContain("://");
    expect(text).toContain("<url>");
  });
});

describe("faultsFrom (what the digest and overview feed it)", () => {
  test("reads status.json's at and its quota reason, and state's quotaUnknownSince", () => {
    const status = { at: minAgo(5), quota: { state: "unknown", detail: "Claude quota reading is stale" } };
    const [f] = faultsFrom(status, { quotaUnknownSince: minAgo(90) }, [], NOW);
    expect(f.kind).toBe("quota-unknown");
    expect(f.detail).toContain("(Claude quota reading is stale)");
    expect(faultsFrom(status, {}, [], NOW)).toEqual([]);
    expect(faultsFrom({}, {}, [], NOW).map((x) => x.kind)).toEqual(["pump-not-ticking"]);
    // A good reading in status.json doesn't lend its detail to a stale quotaUnknownSince.
    expect(faultsFrom({ at: minAgo(5), quota: { state: "normal", detail: "Claude week 30%" } }, { quotaUnknownSince: minAgo(90) }, [], NOW)[0].detail).not.toContain("week 30%");
  });
  test("reads state's stuckWorktrees", () => {
    const stuck: StuckWorktree[] = [{ path: "/x/j1", jobId: "j1", error: "EACCES", since: minAgo(90) }];
    expect(faultsFrom({ at: minAgo(5) }, { stuckWorktrees: stuck }, [], NOW).map((x) => x.kind)).toEqual(["leftover-worktrees"]);
  });
});

describe("trackQuotaUnknown (the pump's bookkeeping)", () => {
  test("sets it when the reading turns unknown, keeps it while unknown, clears it on a good reading", () => {
    const s: Pick<State, "quotaUnknownSince"> = {};
    trackQuotaUnknown(s, "normal", NOW - 3 * 3_600_000);
    expect(s.quotaUnknownSince).toBeUndefined();
    trackQuotaUnknown(s, "unknown", NOW - 2 * 3_600_000);
    expect(s.quotaUnknownSince).toBe(minAgo(120));
    trackQuotaUnknown(s, "unknown", NOW - 3_600_000);
    trackQuotaUnknown(s, "unknown", NOW);
    expect(s.quotaUnknownSince).toBe(minAgo(120));
    trackQuotaUnknown(s, "tight", NOW);
    expect("quotaUnknownSince" in s).toBe(false);
    trackQuotaUnknown(s, "exhausted", NOW);
    expect("quotaUnknownSince" in s).toBe(false);
  });

  test("tickOnce records it right after reading the quota, before it can return early", () => {
    const src = readFileSync(join(REPO_ROOT, "src", "pump.ts"), "utf8");
    expect(src).toMatch(/const quota = await fetchQuota\(cfg, now\);\n\s*trackQuotaUnknown\(state, quota\.state, now\);/);
  });
});

describe("trackStuckWorktrees (the pump's bookkeeping)", () => {
  test("keeps since while a path stays stuck, adds new ones, drops the ones the sweep removed, clears when none are left", () => {
    const s: Pick<State, "stuckWorktrees"> = {};
    const f = (path: string, error = "EACCES") => ({ path, jobId: path, error });
    trackStuckWorktrees(s, [], NOW - 3 * 3_600_000);
    expect("stuckWorktrees" in s).toBe(false);
    trackStuckWorktrees(s, [f("a")], NOW - 2 * 3_600_000);
    trackStuckWorktrees(s, [f("a", "EPERM"), f("b")], NOW - 3_600_000);
    expect(s.stuckWorktrees).toEqual([
      { path: "a", jobId: "a", error: "EPERM", since: minAgo(120) },
      { path: "b", jobId: "b", error: "EACCES", since: minAgo(60) },
    ]);
    trackStuckWorktrees(s, [f("b")], NOW);
    expect(s.stuckWorktrees).toEqual([{ path: "b", jobId: "b", error: "EACCES", since: minAgo(60) }]);
    trackStuckWorktrees(s, [], NOW);
    expect("stuckWorktrees" in s).toBe(false);
  });
});

describe("digest fault lines", () => {
  test("one line per fault: title, detail, action", () => {
    const fs = pipelineFaults({ now: NOW, statusAt: minAgo(45), jobs: [] });
    expect(faultLines(fs)).toEqual([
      "- 🛠 **Pipeline: The pump isn't ticking.** Its last run finished 45 min ago (2026-12-03 08:15 UTC); it should run every 10 min, so no jobs are launched or reaped. Check `systemctl --user status agent-pump.timer` and `~/.agent-workflow/logs/pump.log`.",
    ]);
    expect(faultLines([])).toEqual([]);
  });
});
