import { describe, expect, test } from "bun:test";
import { ownerAttention } from "../src/attention";
import {
  analyzePr, CI_BLOCKED_SHOW_MS, noteCiBlocked, notStartedAdvice, notStartedQuery, prWaitOutcome, recentCiBlocked, refusedFromContexts, withNotStarted, type CiBlocked,
} from "../src/prwait";

const OWNER = "omertekin2002";
// Shaped like ttkom-dashboard PR #3: Copilot, CodeRabbit (status), Codex connector (state JSON), Greptile (check run).
const view = (over: any = {}) => ({
  headRefOid: "7aa52c9000",
  reviewRequests: [],
  reviews: [{ author: { login: "copilot-pull-request-reviewer" }, state: "COMMENTED", submittedAt: "2026-10-20T19:17:59Z", commit: { oid: "c1bb9cd000" }, body: "Copilot was unable to review…" }],
  comments: [
    { author: { login: "coderabbitai" }, createdAt: "2026-10-20T19:18:01Z", body: "<!-- skip review by coderabbit.ai --> Review skipped" },
    { author: { login: "chatgpt-codex-connector" }, createdAt: "2026-10-20T19:18:01Z", body: '<!-- codex-review-state:v1 {"code_review":{"commit_sha":"c1bb9cd","status":"completed"}} -->' },
    { author: { login: OWNER }, createdAt: "2026-10-20T19:19:13Z", body: "🤖 Review (Codex): one P2 finding…" },
  ],
  statusCheckRollup: [
    { __typename: "CheckRun", name: "unittest", status: "COMPLETED", conclusion: "SUCCESS", startedAt: "2026-10-20T19:19:16Z", completedAt: "2026-10-20T19:19:21Z" },
    { __typename: "StatusContext", context: "CodeRabbit", state: "SUCCESS", startedAt: "2026-10-20T19:19:22Z" },
    { __typename: "CheckRun", name: "Greptile Review", status: "COMPLETED", conclusion: "SUCCESS", startedAt: "2026-10-20T19:19:18Z", completedAt: "2026-10-20T19:22:51Z" },
  ],
  commits: [{ committedDate: "2026-10-20T19:19:10Z" }],
  ...over,
});

describe("analyzePr", () => {
  test("everything finished: nothing pending, agent's own comment ignored", () => {
    const a = analyzePr({ view: view(), inline: [] }, OWNER);
    expect(a.pending).toEqual([]);
    expect(a.failedChecks).toEqual([]);
    expect(a.comments.map((c) => c.author)).toEqual(["coderabbitai", "chatgpt-codex-connector"]);
    expect(a.lastActivity).toBe(Date.parse("2026-10-20T19:22:51Z")); // Greptile finished last
    expect(a.reviewers).toEqual(expect.arrayContaining(["Greptile Review", "CodeRabbit", "chatgpt-codex-connector"]));
  });
  test("a running Greptile check, a pending CodeRabbit status, a Copilot request and Codex in progress all count as pending", () => {
    const v = view({
      reviewRequests: [{ login: "Copilot" }],
      statusCheckRollup: [
        { __typename: "CheckRun", name: "Greptile Review", status: "IN_PROGRESS", startedAt: "2026-10-20T19:19:18Z" },
        { __typename: "StatusContext", context: "CodeRabbit", state: "PENDING", startedAt: "2026-10-20T19:19:22Z" },
      ],
      comments: [{ author: { login: "chatgpt-codex-connector" }, createdAt: "2026-10-20T19:18:01Z", body: '<!-- codex-review-state:v1 {"code_review":{"status":"in_progress"}} -->' }],
    });
    const a = analyzePr({ view: v, inline: [] }, OWNER);
    expect(a.pending.length).toBe(4);
  });
  test("CodeRabbit as a check run (current installs): pending while it runs; a finished or skipped review is not a failure", () => {
    const rabbit = (status: string, conclusion?: string) =>
      view({ statusCheckRollup: [{ __typename: "CheckRun", name: "CodeRabbit", status, conclusion, startedAt: "2026-12-01T10:47:00Z" }] });
    expect(analyzePr({ view: rabbit("IN_PROGRESS"), inline: [] }, OWNER).pending).toEqual(['check "CodeRabbit" is in_progress']);
    for (const conclusion of ["SUCCESS", "SKIPPED"]) {
      const done = analyzePr({ view: rabbit("COMPLETED", conclusion), inline: [] }, OWNER);
      expect(done.pending).toEqual([]);
      expect(done.failedChecks).toEqual([]);
      expect(done.reviewers).toContain("CodeRabbit");
    }
  });
  test("generic in-progress text from a bot is pending; failed checks are reported", () => {
    const v = view({
      comments: [{ author: { login: "somebot" }, createdAt: "2026-10-20T19:18:01Z", body: "Review in progress… I'll post findings shortly." }],
      statusCheckRollup: [{ __typename: "CheckRun", name: "unittest", status: "COMPLETED", conclusion: "FAILURE", completedAt: "2026-10-20T19:19:21Z" }],
    });
    const a = analyzePr({ view: v, inline: [{ user: { login: "greptile-apps" }, path: "x.py", line: 3, created_at: "2026-10-20T19:22:40Z", body: "possible bug" }] }, OWNER);
    expect(a.pending).toEqual(["somebot says its review is in progress"]);
    expect(a.failedChecks).toEqual(["unittest"]);
    expect(a.inline[0]).toMatchObject({ author: "greptile-apps", path: "x.py", line: 3 });
  });
  test("owner comments without the 🤖 marker are kept (they're the owner's feedback)", () => {
    const v = view({ comments: [{ author: { login: OWNER }, createdAt: "2026-10-20T19:30:00Z", body: "Please rename this." }] });
    expect(analyzePr({ view: v, inline: [] }, OWNER).comments).toEqual([{ author: OWNER, createdAt: "2026-10-20T19:30:00Z", body: "Please rename this." }]);
  });
});

// Shaped like game PR #48 on 2026-11-21, after the account's included Actions minutes ran out: GitHub
// refused every job (FAILURE in 1-4 s, no runner), and the push and pull_request runs share job names.
const REFUSED = "The job was not started because recent account payments have failed or your spending limit needs to be increased. Please check the 'Billing & plans' section in your settings";
const job = (run: number, id: number) => `https://github.com/omertekin2002/game/actions/runs/${run}/job/${id}`;
const blockedRollup = [
  { __typename: "CheckRun", name: "Unit tests (bun test)", workflowName: "CI", status: "COMPLETED", conclusion: "FAILURE", startedAt: "2026-11-21T06:55:27Z", completedAt: "2026-11-21T06:55:30Z", detailsUrl: job(44877813729, 136766293715) },
  { __typename: "CheckRun", name: "Unit tests (bun test)", workflowName: "CI", status: "COMPLETED", conclusion: "FAILURE", startedAt: "2026-11-21T06:55:24Z", completedAt: "2026-11-21T06:55:26Z", detailsUrl: job(44877809176, 136766279437) },
  { __typename: "CheckRun", name: "Build site", workflowName: "Pages", status: "COMPLETED", conclusion: "FAILURE", startedAt: "2026-11-21T06:55:28Z", completedAt: "2026-11-21T06:55:31Z", detailsUrl: job(44877813773, 136766293452) },
  { __typename: "CheckRun", name: "Greptile Review", status: "COMPLETED", conclusion: "SUCCESS", startedAt: "2026-11-21T06:55:30Z", completedAt: "2026-11-21T06:58:00Z", detailsUrl: "https://app.greptile.com/review/1" },
];
const allRefused = [job(44877813729, 136766293715), job(44877809176, 136766279437), job(44877813773, 136766293452)];

describe("checks GitHub refused to start", () => {
  test("without the annotations (gh pr view alone) they look like ordinary failures", () => {
    const a = analyzePr({ view: view({ statusCheckRollup: blockedRollup }), inline: [] }, OWNER);
    expect(a.failedChecks).toEqual(["Unit tests (bun test)", "Unit tests (bun test)", "Build site"]);
    expect(a.notStarted).toEqual([]);
  });
  test("refused checks move to notStarted (one entry per name); Greptile's check isn't an Actions job", () => {
    const a = analyzePr({ view: view({ statusCheckRollup: blockedRollup }), inline: [], notStarted: allRefused }, OWNER);
    expect(a.failedChecks).toEqual([]);
    expect(a.notStarted).toEqual(["Unit tests (bun test)", "Build site"]);
    expect(a.actionsLatest).toBe("refused");
    expect(a.checks.filter((c) => c.result === "NOT_STARTED").length).toBe(3);
    expect(prWaitOutcome("OPEN", true, a)).toEqual({ result: "complete-ci-blocked", code: 4 });
  });
  test("matching is by job URL, so a real failure that shares a refused job's name still counts", () => {
    const a = analyzePr({ view: view({ statusCheckRollup: blockedRollup }), inline: [], notStarted: [job(44877809176, 136766279437)] }, OWNER);
    expect(a.failedChecks).toEqual(["Unit tests (bun test)", "Build site"]);
    expect(a.notStarted).toEqual([]); // the same job ran (and failed) in the other run, so it isn't waiting on anything
    expect(a.actionsLatest).toBe("ran"); // it started at 06:55:27, after the refusal at 06:55:24
    expect(prWaitOutcome("OPEN", true, a)).toEqual({ result: "complete-with-failures", code: 1 });
  });
  test("a refused push-run job that passed in the re-run pull_request run needs nothing (game#34 on 2026-11-21)", () => {
    const rollup = [
      { ...blockedRollup[1] }, // push run: refused
      { ...blockedRollup[0], conclusion: "SUCCESS", startedAt: "2026-11-21T09:20:00Z", completedAt: "2026-11-21T09:21:00Z" }, // pull_request run, re-run: passed
      { ...blockedRollup[2] }, // Pages: refused, and not re-run
    ];
    const a = analyzePr({ view: view({ statusCheckRollup: rollup }), inline: [], notStarted: [job(44877809176, 136766279437), job(44877813773, 136766293452)] }, OWNER);
    expect(a.failedChecks).toEqual([]);
    expect(a.notStarted).toEqual(["Build site"]); // the agent still checks the Pages build locally
    expect(a.actionsLatest).toBe("ran"); // but Actions runs jobs again, so the owner isn't told it's blocked
  });
  test("the newest Actions job decides whether Actions is refusing jobs; skipped jobs and other apps' checks say nothing", () => {
    const latest = (rollup: any[], notStarted: string[] = []) => analyzePr({ view: view({ statusCheckRollup: rollup }), inline: [], notStarted }, OWNER).actionsLatest;
    const passed = { __typename: "CheckRun", name: "Unit tests (bun test)", status: "COMPLETED", conclusion: "SUCCESS", detailsUrl: job(1, 2), completedAt: "2026-11-21T05:10:00Z" };
    expect(latest([passed])).toBe("ran");
    expect(latest([passed, blockedRollup[2]], [blockedRollup[2].detailsUrl])).toBe("refused"); // ran before the block, refused after it
    expect(latest([{ __typename: "CheckRun", name: "deploy", status: "COMPLETED", conclusion: "SKIPPED", detailsUrl: job(1, 3) }])).toBe(null);
    expect(latest([blockedRollup[3]])).toBe(null); // Greptile
  });
  test("outcomes and exit codes", () => {
    const none = { failedChecks: [], notStarted: [] };
    expect(prWaitOutcome("OPEN", true, none)).toEqual({ result: "complete", code: 0 });
    expect(prWaitOutcome("OPEN", false, { ...none, notStarted: ["x"] })).toEqual({ result: "timeout", code: 2 });
    expect(prWaitOutcome("MERGED", true, none)).toEqual({ result: "pr-merged", code: 3 });
  });
  test("the advice: run locally while blocked; re-run once when the block may be over", () => {
    const now = Date.parse("2026-11-21T07:10:00Z");
    const base = { notStarted: ["CI", "Pages"], notStartedRuns: [44877813729, 44877813773], actionsLatest: "refused" as const, refusedAt: "2026-11-21T07:06:00.000Z" };
    const fresh = notStartedAdvice(base, "o/r", now);
    expect(fresh).toContain("refused to start 2 check(s): CI, Pages");
    expect(fresh).toContain("Pushing again won't start them");
    expect(fresh).toContain("agentctl heavy");
    expect(fresh).toContain("the owner sees it in the digest");
    expect(fresh).not.toContain("gh run rerun");
    const stale = notStartedAdvice(base, "o/r", now + 2 * 3_600_000);
    expect(stale).toContain("`gh run rerun 44877813729 --failed --repo o/r`, `gh run rerun 44877813773 --failed --repo o/r`");
    expect(stale).toContain("If they're refused again");
    const lifted = notStartedAdvice({ ...base, actionsLatest: "ran" }, "o/r", now);
    expect(lifted).toContain("the block looks lifted");
    expect(lifted).toContain("gh run rerun 44877813729");
    expect(lifted).not.toContain("the owner sees it in the digest");
  });
  test("a long job that started before a refusal and finished after it doesn't count as Actions working", () => {
    const rollup = [
      { __typename: "CheckRun", name: "e2e", workflowName: "CI", status: "COMPLETED", conclusion: "SUCCESS", startedAt: "2026-11-21T10:00:00Z", completedAt: "2026-11-21T10:30:00Z", detailsUrl: job(7, 1) },
      { __typename: "CheckRun", name: "unit", workflowName: "CI", status: "COMPLETED", conclusion: "FAILURE", startedAt: "2026-11-21T10:12:00Z", completedAt: "2026-11-21T10:12:03Z", detailsUrl: job(7, 2) },
    ];
    const a = analyzePr({ view: view({ statusCheckRollup: rollup }), inline: [], notStarted: [job(7, 2)] }, OWNER);
    expect(a).toMatchObject({ notStarted: ["unit"], notStartedRuns: [7], actionsLatest: "refused", refusedAt: "2026-11-21T10:12:00.000Z", ranAt: "2026-11-21T10:00:00.000Z" });
  });
  test("refusedFromContexts picks failed check runs with GitHub's billing annotation only", () => {
    const ann = (message: string) => ({ nodes: [{ message }] });
    expect(refusedFromContexts([
      { __typename: "CheckRun", detailsUrl: "u1", conclusion: "FAILURE", annotations: ann(REFUSED) },
      { __typename: "CheckRun", detailsUrl: "u2", conclusion: "FAILURE", annotations: ann("Process completed with exit code 1.") },
      { __typename: "CheckRun", detailsUrl: "u3", conclusion: "SUCCESS", annotations: ann(REFUSED) },
      { __typename: "CheckRun", detailsUrl: "u4", conclusion: "FAILURE", annotations: ann("The job was not started because your account is locked due to a billing issue.") },
      { __typename: "StatusContext" },
      null,
    ])).toEqual(["u1", "u4"]);
  });
  test("the GraphQL query quotes the repo and pages with a cursor", () => {
    expect(notStartedQuery('o/r"x', 48, null)).toContain('repository(owner: "o", name: "r\\"x") { pullRequest(number: 48)');
    expect(notStartedQuery("o/r", 48, null)).toContain("contexts(first: 100)");
    expect(notStartedQuery("o/r", 48, null)).toContain("commit { oid statusCheckRollup"); // to check the head didn't move
    expect(notStartedQuery("o/r", 48, "abc")).toContain('contexts(first: 100, after: "abc")');
  });
});

describe("the ci-blocked record", () => {
  const T = (hhmm: string, day = 21) => `2026-11-${day}T${hhmm}:00.000Z`;
  const seen = (refusedAt: string | null, ranAt: string | null, notStarted: string[] = refusedAt ? ["CI"] : []) => ({ notStarted, refusedAt, ranAt });
  test("a refusal starts an entry stamped with GitHub's time; a later one keeps the start and moves the last sighting", () => {
    const one = noteCiBlocked({}, "o/r", 48, seen(T("05:47"), T("05:10")));
    expect(one).toEqual({ "o/r": { lastRan: T("05:10"), since: T("05:47"), lastSeen: T("05:47"), pr: 48, checks: ["CI"] } });
    const two = noteCiBlocked(one, "o/r", 50, seen(T("07:06"), null, ["Pages"]));
    expect(two["o/r"]).toEqual({ lastRan: T("05:10"), since: T("05:47"), lastSeen: T("07:06"), pr: 50, checks: ["Pages"] });
    expect(Object.keys(recentCiBlocked(two, Date.parse(T("08:00"))))).toEqual(["o/r"]);
  });
  test("re-reading an old head changes nothing, and a job a runner took later ends the block", () => {
    const blocked = noteCiBlocked({}, "o/r", 50, seen(T("07:06"), null));
    expect(noteCiBlocked(blocked, "o/r", 48, seen(T("05:47"), null))).toBe(blocked); // older refusal: no change
    const lifted = noteCiBlocked(blocked, "o/r", 52, seen(null, T("00:10", 22)));
    expect(lifted["o/r"].lastRan).toBe(T("00:10", 22));
    expect(recentCiBlocked(lifted, Date.parse(T("01:00", 22)))).toEqual({});
    // A pr-wait on the old blocked head afterwards doesn't bring the alert back.
    expect(recentCiBlocked(noteCiBlocked(lifted, "o/r", 50, seen(T("07:06"), null)), Date.parse(T("01:00", 22)))).toEqual({});
  });
  test("a new block after the last one ended gets a new start time; other repos are untouched", () => {
    const prev: CiBlocked = { "o/r": { since: T("05:47"), lastSeen: T("07:06"), lastRan: T("00:10", 22), pr: 50, checks: ["CI"] }, "o/s": { lastRan: T("01:00") } };
    const next = noteCiBlocked(prev, "o/r", 60, seen(T("00:20", 23), T("00:05", 23)));
    expect(next["o/r"]).toMatchObject({ since: T("00:20", 23), lastSeen: T("00:20", 23), pr: 60 });
    expect(next["o/s"]).toBe(prev["o/s"]);
    expect(noteCiBlocked(prev, "o/r", 61, seen(null, null))).toBe(prev); // no Actions jobs finished: nothing to learn
  });
  test("a job that started between the last refusal and a new one ends the old block, whether one pr-wait sees both or two do", () => {
    const prev: CiBlocked = { "o/r": { since: T("05:47"), lastSeen: T("07:06"), pr: 48, checks: ["CI"] } };
    const together = noteCiBlocked(prev, "o/r", 50, seen(T("09:00"), T("08:00")));
    const apart = noteCiBlocked(noteCiBlocked(prev, "o/r", 49, seen(null, T("08:00"))), "o/r", 50, seen(T("09:00"), null));
    expect(together["o/r"]).toMatchObject({ since: T("09:00"), lastSeen: T("09:00"), lastRan: T("08:00") });
    expect(apart["o/r"]).toEqual(together["o/r"]);
  });
  test("only repos still blocked by a refusal in the last 3 days are shown", () => {
    const now = Date.parse("2026-11-25T00:00:00Z");
    const at = (ago: number) => new Date(now - ago).toISOString();
    const all: CiBlocked = {
      "o/new": { since: at(CI_BLOCKED_SHOW_MS), lastSeen: at(3_600_000), pr: 1, checks: [] },
      "o/old": { since: at(2 * CI_BLOCKED_SHOW_MS), lastSeen: at(CI_BLOCKED_SHOW_MS + 1), pr: 2, checks: [] },
      "o/fixed": { since: at(7_200_000), lastSeen: at(7_200_000), lastRan: at(3_600_000), pr: 3, checks: [] },
      "o/fine": { lastRan: at(60_000) },
    };
    expect(Object.keys(recentCiBlocked(all, now))).toEqual(["o/new"]);
  });
  test("the monthly reset on the 1st ends a block even within its 3 days", () => {
    const all: CiBlocked = { "o/r": { since: "2026-11-30T20:00:00Z", lastSeen: "2026-11-30T22:00:00Z", pr: 60, checks: ["CI"] } };
    expect(Object.keys(recentCiBlocked(all, Date.parse("2026-11-30T23:00:00Z")))).toEqual(["o/r"]);
    expect(recentCiBlocked(all, Date.parse("2026-12-01T00:00:00Z"))).toEqual({});
    // Still refused after the reset (a failed payment): the re-run's refusal is a new sighting this month.
    const again = noteCiBlocked(all, "o/r", 60, { notStarted: ["CI"], refusedAt: "2026-12-01T08:00:00Z", ranAt: null });
    expect(again["o/r"]).toMatchObject({ since: "2026-12-01T08:00:00Z", lastSeen: "2026-12-01T08:00:00Z" });
    expect(Object.keys(recentCiBlocked(again, Date.parse("2026-12-01T09:00:00Z")))).toEqual(["o/r"]);
  });
  test("a failed annotation lookup keeps the old analysis and leaves the record alone", () => {
    const snap = { view: view({ statusCheckRollup: blockedRollup }), inline: [] };
    const a = analyzePr(snap, OWNER);
    expect(a.actionsLatest).toBe("ran"); // without annotations, refused jobs look like jobs that ran and failed
    expect(withNotStarted(snap, OWNER, a, () => null)).toEqual({ a, known: false });
    const r = withNotStarted(snap, OWNER, a, () => allRefused);
    expect(r.known).toBe(true);
    expect(r.a.actionsLatest).toBe("refused");
    let called = false;
    const green = analyzePr({ view: view(), inline: [] }, OWNER);
    expect(withNotStarted({ view: view(), inline: [] }, OWNER, green, () => ((called = true), []))).toEqual({ a: green, known: true });
    expect(called).toBe(false); // no failed checks: no extra GitHub call
  });
  test("it appears under Needs you with the PR, what was refused and what to do; excluded repos are left out", () => {
    const a = ownerAttention({
      needs: [], review: [], stacked: [], decisions: [], repoStates: {}, umbrellaFor: () => undefined,
      ciBlocked: {
        "omertekin2002/SupplementGo": { since: "2026-11-21T05:46:50Z", lastSeen: "2026-11-21T07:06:33Z", pr: 61, checks: ["test", "browser"] },
        "o/gone": { since: "2026-11-21T05:46:50Z", lastSeen: "2026-11-21T07:06:33Z", pr: 1, checks: ["x"] },
      },
      excluded: (r) => r === "o/gone",
    });
    expect(a).toEqual([{
      kind: "ci-blocked", repo: "omertekin2002/SupplementGo", number: 61, url: "https://github.com/omertekin2002/SupplementGo/pull/61",
      title: expect.stringContaining("GitHub Actions is refusing to start CI jobs"),
      detail: "Since 2026-11-21 05:46 UTC, last refused 2026-11-21 07:06 UTC on PR #61: test, browser",
      action: expect.stringContaining("github.com/settings/billing"),
    }]);
  });
});
