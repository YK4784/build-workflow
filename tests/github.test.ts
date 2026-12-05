import { describe, expect, test } from "bun:test";
import { bucketByLabel, labelSearchCommand, searchOpenIssuesByLabels, type IssueRef } from "../src/github";

const FIVE = ["agent:decision", "agent:ready", "agent:improvement", "agent:stacked", "agent:paused"];
/** One search result row as `gh search issues --json` prints it. */
const row = (repo: string, number: number, labels: string[]) => ({
  repository: { nameWithOwner: repo }, number, title: `i${number}`, labels: labels.map((name) => ({ name })),
  createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-02T00:00:00Z", url: `https://github.test/${repo}/issues/${number}`,
});

describe("labelSearchCommand", () => {
  test("puts the labels in the query as one OR, not in --label, with room for 200 per label", () => {
    expect(labelSearchCommand("o", FIVE)).toEqual([
      "gh", "search", "issues", "label:agent:decision,agent:ready,agent:improvement,agent:stacked,agent:paused", "--owner", "o", "--state", "open",
      "--json", "repository,number,title,labels,createdAt,updatedAt,url", "--limit", "1000",
    ]);
    expect(labelSearchCommand("o", ["agent:decision"], true)).toEqual([
      "gh", "search", "issues", "label:agent:decision", "--owner", "o", "--state", "open",
      "--json", "repository,number,title,labels,createdAt,updatedAt,url,body", "--limit", "200",
    ]);
    expect(labelSearchCommand("o", FIVE)).not.toContain("--label");
  });

  test("searches a contributor repo's slug with --repo instead of its owner's whole account", () => {
    expect(labelSearchCommand("team/moot", FIVE).slice(4, 6)).toEqual(["--repo", "team/moot"]);
  });

  test("refuses what one search can't hold or a query can't carry unquoted", () => {
    expect(() => labelSearchCommand("o", [])).toThrow("no labels");
    expect(() => labelSearchCommand("o", [...FIVE, "agent:vision"])).toThrow("at most 5 labels");
    expect(() => labelSearchCommand("o", ["needs review"])).toThrow("needs quoting");
    expect(() => labelSearchCommand("o", ["a,b"])).toThrow("needs quoting");
  });
});

describe("bucketByLabel", () => {
  const issue = (number: number, labels: string[]) => ({ repo: "o/a", number, labels }) as IssueRef;

  test("an issue with several of the labels goes into each of their buckets, in result order", () => {
    const both = issue(1, ["agent:improvement", "agent:stacked"]);
    const vision = issue(2, ["agent:vision", "agent:paused"]);
    const stacked = issue(3, ["bug", "agent:stacked"]);
    const b = bucketByLabel([both, vision, stacked], FIVE);
    expect([...b.keys()]).toEqual(FIVE);
    expect(b.get("agent:improvement")).toEqual([both]);
    expect(b.get("agent:stacked")).toEqual([both, stacked]);
    expect(b.get("agent:paused")).toEqual([vision]);
    expect(b.get("agent:decision")).toEqual([]);
    expect(b.get("agent:ready")).toEqual([]);
  });

  test("matches label names the way GitHub's search does, ignoring case", () => {
    expect(bucketByLabel([issue(1, ["Agent:Ready"])], ["agent:ready"]).get("agent:ready")).toHaveLength(1);
  });
});

describe("searchOpenIssuesByLabels", () => {
  test("runs one gh search and splits its rows, more than a page of them, into every label's bucket", () => {
    const cmds: string[][] = [];
    const rows = [
      ...Array.from({ length: 150 }, (_, i) => row("o/a", i + 1, ["agent:stacked"])),
      row("o/b", 500, ["agent:improvement", "agent:stacked"]),
      row("o/b", 501, ["agent:vision", "agent:paused"]),
      row("o/c", 502, ["agent:decision"]),
    ];
    const b = searchOpenIssuesByLabels("o", FIVE, false, (cmd) => (cmds.push(cmd), JSON.stringify(rows)));
    expect(cmds).toEqual([labelSearchCommand("o", FIVE)]);
    expect(b.get("agent:stacked")).toHaveLength(151);
    expect(b.get("agent:stacked")!.at(-1)).toMatchObject({ repo: "o/b", number: 500 });
    expect(b.get("agent:improvement")!.map((i) => i.number)).toEqual([500]);
    expect(b.get("agent:paused")).toEqual([
      { repo: "o/b", number: 501, title: "i501", labels: ["agent:vision", "agent:paused"], createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-02T00:00:00Z", url: "https://github.test/o/b/issues/501" },
    ]);
    expect(b.get("agent:decision")!.map((i) => i.repo)).toEqual(["o/c"]);
    expect(b.get("agent:ready")).toEqual([]);
  });

  test("a combined search that comes back full falls back to one search per label, so a rare label isn't crowded out", () => {
    const cmds: string[][] = [];
    // 1000 stacked issues fill the combined search; the paused vision issue didn't make it in.
    const full = Array.from({ length: 1000 }, (_, i) => row("o/a", i + 1, ["agent:stacked"]));
    const paused = row("o/b", 2000, ["agent:vision", "agent:paused"]);
    const perLabel: Record<string, unknown[]> = { "agent:stacked": full.slice(0, 200), "agent:paused": [paused] };
    const b = searchOpenIssuesByLabels("o", FIVE, false, (cmd) => {
      cmds.push(cmd);
      const query = cmd[3]!.slice("label:".length);
      return JSON.stringify(query.includes(",") ? full : (perLabel[query] ?? []));
    });
    expect(cmds).toEqual([labelSearchCommand("o", FIVE), ...FIVE.map((l) => labelSearchCommand("o", [l]))]);
    expect(b.get("agent:paused")!.map((i) => i.number)).toEqual([2000]);
    expect(b.get("agent:stacked")).toHaveLength(200);
    expect(b.get("agent:decision")).toEqual([]);
  });

  test("one row short of full is trusted as complete", () => {
    let n = 0;
    const rows = Array.from({ length: 999 }, (_, i) => row("o/a", i + 1, ["agent:stacked"]));
    expect(searchOpenIssuesByLabels("o", FIVE, false, () => (n++, JSON.stringify(rows))).get("agent:stacked")).toHaveLength(999);
    expect(n).toBe(1);
  });

  test("a failed search throws, so the pump's pass does", () => {
    const fail = () => {
      throw new Error("HTTP 403: You have exceeded a secondary rate limit");
    };
    expect(() => searchOpenIssuesByLabels("o", FIVE, false, fail)).toThrow("secondary rate limit");
  });
});
