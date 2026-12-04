import { describe, expect, test } from "bun:test";
import { faultLines } from "../src/digest";
import {
  DECISION_RETRY_MINUTES, faultsFrom, pipelineFaults, shellPath, TICK_ERROR_MAX, trackDecisionFailure, trackQuotaUnknown, trackStuckWorktrees, trackTickFailure,
  type FaultInput,
} from "../src/faults";
import type { DecisionFailure, Job, State, StuckWorktree, TickFailure } from "../src/store";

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

  describe("tick-failing", () => {
    const RATE = "gh search issues --owner octo --label agent:ready failed (1): HTTP 403: You have exceeded a secondary rate limit";
    const tf = (count: number, sinceMin: number, lastMin = 0, error = RATE): TickFailure => ({ since: minAgo(sinceMin), lastAt: minAgo(lastMin), count, error });

    test("only at 3 failures in a row, or once they've gone on for 30 min", () => {
      expect(kinds({ tickFailure: tf(1, 0) })).toEqual([]);
      expect(kinds({ tickFailure: tf(2, 29, 1) })).toEqual([]);
      expect(kinds({ tickFailure: tf(3, 2) })).toEqual(["tick-failing"]);
      expect(kinds({ tickFailure: tf(1, 30) })).toEqual(["tick-failing"]);
      expect(kinds({ tickFailure: tf(2, 45, 5) })).toEqual(["tick-failing"]);
      expect(kinds({ tickFailure: { ...tf(5, 10), since: "garbage" } })).toEqual([]);
      expect(kinds({ tickFailure: undefined })).toEqual([]);
    });

    test("names the error, since when and how many", () => {
      const [f] = pipelineFaults({ ...healthy, tickFailure: tf(4, 40, 10) });
      expect(f).toMatchObject({ kind: "tick-failing", title: "The pump's ticks are failing", since: minAgo(40) });
      expect(f.detail).toBe(`4 tick(s) in a row failed since 2026-12-03 08:20 UTC, the last at 2026-12-03 08:50 UTC: ${RATE}; meanwhile no jobs are launched`);
    });

    test("an action per cause: rate limit, gh auth, anything else", () => {
      const action = (error: string) => pipelineFaults({ ...healthy, tickFailure: tf(3, 5, 0, error) })[0].action;
      expect(action(RATE)).toBe("GitHub is rate-limiting the pump's `gh` calls; it retries every tick, and this usually clears within minutes. If it doesn't, check `gh api rate_limit`");
      expect(action("gh: API rate limit exceeded for user ID 1")).toStartWith("GitHub is rate-limiting");
      for (const auth of ["gh api graphql failed (1): HTTP 401: Bad credentials", "gh: authentication required", "To get started with GitHub CLI, please run:  gh auth login"])
        expect(action(auth)).toBe("Run `gh auth status`, then `gh auth login` if its token is expired or revoked");
      expect(action("ENOENT: no such file or directory, open 'config.json'")).toBe("See `~/.agent-workflow/logs/pump.log` for the failing step");
      expect(action("")).toBe("See `~/.agent-workflow/logs/pump.log` for the failing step");
    });

    test("stands in for pump-not-ticking while the failures are recent; once they're old too, both show", () => {
      const stale = minAgo(60);
      expect(kinds({ statusAt: stale, tickFailure: tf(6, 60, 5) })).toEqual(["tick-failing"]);
      expect(kinds({ statusAt: stale, tickFailure: tf(6, 60, 30) })).toEqual(["tick-failing"]);
      expect(kinds({ statusAt: minAgo(120), tickFailure: tf(6, 120, 31) })).toEqual(["pump-not-ticking", "tick-failing"]);
      expect(kinds({ statusAt: null, tickFailure: tf(3, 5) })).toEqual(["tick-failing"]);
      // Below the threshold it isn't a fault yet, so it hides nothing.
      expect(kinds({ statusAt: stale, tickFailure: tf(1, 1, 1) })).toEqual(["pump-not-ticking"]);
    });

    test("no URLs, and at most TICK_ERROR_MAX chars of the error", () => {
      const long = `gh failed: HTTP 403: secondary rate limit https://api.github.com/search?q=secret request ID ${"A1B2:".repeat(200)}`;
      const [f] = pipelineFaults({ ...healthy, tickFailure: tf(3, 5, 0, long) });
      expect(JSON.stringify(f)).not.toContain("://");
      expect(JSON.stringify(f)).not.toContain("secret");
      expect(f.detail).toContain("<url>");
      const kept = `gh failed: HTTP 403: secondary rate limit <url> request ID ${"A1B2:".repeat(200)}`.slice(0, TICK_ERROR_MAX);
      expect(f.detail).toContain(`: ${kept}; meanwhile`);
    });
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

describe("decision-unrecorded", () => {
  const df = (count: number, sinceMin: number, lastMin = 0, error = "gh issue close 7 --repo o/a failed (1): HTTP 502"): DecisionFailure =>
    ({ since: minAgo(sinceMin), lastAt: minAgo(lastMin), count, error });

  test("only at 2 failed attempts, or once they've gone on for 30 min; one per decision, oldest first", () => {
    expect(kinds({ decisionFailures: { "o/a#7": df(1, 0) } })).toEqual([]);
    expect(kinds({ decisionFailures: { "o/a#7": df(1, 29) } })).toEqual([]);
    expect(kinds({ decisionFailures: { "o/a#7": df(2, 0) } })).toEqual(["decision-unrecorded"]);
    expect(kinds({ decisionFailures: { "o/a#7": df(1, 30) } })).toEqual(["decision-unrecorded"]);
    expect(kinds({ decisionFailures: { "o/a#7": { ...df(5, 90), since: "garbage" } } })).toEqual([]);
    expect(kinds({ decisionFailures: {} })).toEqual([]);
    const two = pipelineFaults({ ...healthy, decisionFailures: { "o/b#3": df(2, 10), "o/a#7": df(3, 70), "o/c#1": df(1, 5) } });
    expect(two.map((f) => f.title)).toEqual(["Your answer on decision o/a#7 isn't recorded", "Your answer on decision o/b#3 isn't recorded"]);
  });

  test("names the issue, how often and since when, and the manual decide command with the last error", () => {
    const [f] = pipelineFaults({ ...healthy, decisionFailures: { "o/a#7": df(2, 40, 10, "can't read https://github.com/o/a/issues/7\nsecond line") } });
    expect(f).toEqual({
      kind: "decision-unrecorded",
      title: "Your answer on decision o/a#7 isn't recorded",
      detail: `2 attempt(s) to record it failed since 2026-12-03 08:20 UTC, the last at 2026-12-03 08:50 UTC; the pump retries every ${DECISION_RETRY_MINUTES} min, and meanwhile the decision stays open and its repo gets no turn for it`,
      action: 'Record it by hand with `agentctl decide o/a#7 "<your answer>"` (last error: can\'t read <url> second line)',
      since: minAgo(40),
    });
  });
});

describe("trackDecisionFailure (syncAnswers' bookkeeping)", () => {
  test("keeps since from the first failure, counts up, moves lastAt, keeps the error like a tick failure's", () => {
    const s: Pick<State, "decisionFailures"> = {};
    trackDecisionFailure(s, "o/a#7", new Error("vision edit failed\nstack"), NOW - 40 * 60_000);
    trackDecisionFailure(s, "o/b#2", "a string", NOW - 20 * 60_000);
    trackDecisionFailure(s, "o/a#7", new Error(`close failed (https://x.test/y) ${"F".repeat(1000)}`), NOW);
    expect(s.decisionFailures!["o/b#2"]).toEqual({ since: minAgo(20), lastAt: minAgo(20), count: 1, error: "a string" });
    const a = s.decisionFailures!["o/a#7"];
    expect([a.since, a.lastAt, a.count]).toEqual([minAgo(40), minAgo(0), 2]);
    expect(a.error).toStartWith("close failed (<url> FFF");
    expect(a.error.length).toBe(TICK_ERROR_MAX);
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
  test("reads state's tickFailure", () => {
    const tickFailure: TickFailure = { since: minAgo(40), lastAt: minAgo(1), count: 4, error: "boom" };
    expect(faultsFrom({ at: minAgo(40) }, { tickFailure }, [], NOW).map((x) => x.kind)).toEqual(["tick-failing"]);
  });
  test("reads state's decisionFailures", () => {
    const decisionFailures = { "o/a#7": { since: minAgo(40), lastAt: minAgo(10), count: 2, error: "boom" } };
    expect(faultsFrom({ at: minAgo(5) }, { decisionFailures }, [], NOW).map((x) => x.kind)).toEqual(["decision-unrecorded"]);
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

  // That the pump's pass records it before it can return early is tested on the pass itself, in tests/tick.test.ts.
});

describe("trackTickFailure (the pump's bookkeeping)", () => {
  test("keeps since across failures in a row, counts them, and keeps the last error's first line", () => {
    const s: Pick<State, "tickFailure"> = {};
    trackTickFailure(s, new Error("gh search issues failed (1): HTTP 403: rate limit\nmore detail\nmore"), NOW - 20 * 60_000);
    expect(s.tickFailure).toEqual({ since: minAgo(20), lastAt: minAgo(20), count: 1, error: "gh search issues failed (1): HTTP 403: rate limit" });
    trackTickFailure(s, new Error("gh: HTTP 401: Bad credentials"), NOW - 10 * 60_000);
    trackTickFailure(s, "a thrown string", NOW);
    expect(s.tickFailure).toEqual({ since: minAgo(20), lastAt: minAgo(0), count: 3, error: "a thrown string" });
  });
  test("strips URLs and caps the error at TICK_ERROR_MAX chars", () => {
    const s: Pick<State, "tickFailure"> = {};
    trackTickFailure(s, new Error(`HTTP 403 (https://api.github.com/search/issues?q=x) request ID ${"F".repeat(1000)}`), NOW);
    expect(s.tickFailure!.error).toStartWith("HTTP 403 (<url> request ID FFF");
    expect(s.tickFailure!.error).toHaveLength(TICK_ERROR_MAX);
    expect(s.tickFailure!.error).not.toContain("://");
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
