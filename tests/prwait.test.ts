import { describe, expect, test } from "bun:test";
import { analyzePr } from "../src/prwait";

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
