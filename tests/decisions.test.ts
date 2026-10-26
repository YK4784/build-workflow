import { describe, expect, test } from "bun:test";
import { loadConfig } from "../src/config";
import {
  clip, cleanTitle, expandAnswer, ownerAnswer, parseDecision, recordInVision, renderDecisions, resolveRef, sortDecisions, type Decision,
} from "../src/decisions";
import { selectLaunches, type SelectInput } from "../src/select";
import type { RepoInfo } from "../src/store";

const cfg = loadConfig();

const BODY = `## Question
Should the phone number stay in the public repo and on the public PDF?

## Options
- **A:** Keep it in both.
- **B:** Remove it from both.
- **C:** Keep it on the PDF only.

## Recommendation
B: keeps personal data out of the public repo.

## Why it matters
Vision: #1, roadmap 10.

## Blocks
#8 and #12

## Context
See main.tex.`;

const VISION = `## What it is
A résumé.

## Roadmap
1. [needs owner: #4] phone number

## Needs the owner
- ❓ #4 Should the phone number stay public?
- ❓ #40 Turkish edition?

## Owner directives
_(empty: write instructions for the agent here)_

## Log
- 2026-10-21: filed #2`;

describe("parseDecision", () => {
  test("reads question, options (relettered), recommendation and blocked issues", () => {
    const d = parseDecision("❓ Phone number?", BODY);
    expect(d.question).toBe("Should the phone number stay in the public repo and on the public PDF?");
    expect(d.options).toEqual(["Keep it in both.", "Remove it from both.", "Keep it on the PDF only."]);
    expect(d.recommendation).toBe("B: keeps personal data out of the public repo.");
    expect(d.blocks).toEqual([8, 12]);
  });
  test("falls back to the title when the body has no Question section", () => {
    expect(parseDecision("❓ [urgent] Redact the public dashboard?", "free text").question).toBe("Redact the public dashboard?");
    expect(cleanTitle("❓ [urgent] X?")).toBe("X?");
  });
  test("'none' under Blocks blocks nothing", () => {
    expect(parseDecision("t", "## Blocks\nnone").blocks).toEqual([]);
  });
});

describe("expandAnswer", () => {
  const opts = ["Keep it in both.", "Remove it from both."];
  test("a bare letter becomes the option it names", () => {
    expect(expandAnswer("b", opts)).toBe("B: Remove it from both.");
    expect(expandAnswer("Option A", opts)).toBe("A: Keep it in both.");
  });
  test("a letter with a remark keeps the remark", () => {
    expect(expandAnswer("B, but only on the PDF", opts)).toBe("B: Remove it from both. — but only on the PDF");
    expect(expandAnswer("A: for now", opts)).toBe("A: Keep it in both. — for now");
  });
  test("an answer that is already expanded is left alone", () => {
    expect(expandAnswer("B: Remove it from both. — but only on the PDF", opts)).toBe("B: Remove it from both. — but only on the PDF");
  });
  test("free text, and letters with no matching option, stay as written", () => {
    expect(expandAnswer("A bit more context please", opts)).toBe("A bit more context please");
    expect(expandAnswer("D", opts)).toBe("D");
    expect(expandAnswer("remove it", opts)).toBe("remove it");
  });
});

describe("recordInVision", () => {
  const d = { number: 4, question: "Should the phone number stay public?", answer: "B: Remove it from both.", date: "2026-10-26" };
  test("adds an Owner decisions section after the directives, drops the Needs-the-owner line, logs it", () => {
    const out = recordInVision(VISION, d);
    expect(out).toContain("## Owner decisions\n\n- **2026-10-26 — you decided (#4):** Should the phone number stay public? → **B: Remove it from both.**\n\n## Log");
    expect(out.indexOf("## Owner directives")).toBeLessThan(out.indexOf("## Owner decisions"));
    expect(out).not.toContain("- ❓ #4 ");
    expect(out).toContain("- ❓ #40 Turkish edition?"); // #40 is not #4
    expect(out).toContain("- 2026-10-21: filed #2\n- 2026-10-26: you decided #4: B: Remove it from both.");
    expect(out).toContain("_(empty: write instructions for the agent here)_"); // directives untouched
  });
  test("is idempotent per decision and appends later ones in order", () => {
    const once = recordInVision(VISION, d);
    expect(recordInVision(once, d)).toBe(once);
    const twice = recordInVision(once, { ...d, number: 40, question: "Turkish edition?", answer: "No" });
    const section = twice.slice(twice.indexOf("## Owner decisions"), twice.indexOf("## Log"));
    expect(section.match(/you decided/g)).toHaveLength(2);
    expect(section.indexOf("(#4)")).toBeLessThan(section.indexOf("(#40)"));
  });
  test("replaces the placeholder in an existing section and flattens multi-line answers", () => {
    const body = "## Owner decisions\n_(none yet: answers you give to `agent:decision` issues are recorded here)_\n\n## Log\n";
    const out = recordInVision(body, { ...d, answer: "Remove it.\nAlso from the README." });
    expect(out).not.toContain("none yet");
    expect(out).toContain("→ **Remove it. / Also from the README.**");
  });
  test("works on a vision issue with no directives or log section", () => {
    expect(recordInVision("## What it is\nx", d)).toContain("## What it is\nx\n\n## Owner decisions\n\n- **2026-10-26");
  });
});

describe("resolveRef", () => {
  const known = ["omertekin2002/resume", "omertekin2002/SignLoop"];
  test("accepts repo#n (any case), owner/repo#n and issue URLs", () => {
    expect(resolveRef(cfg, "resume#7", known)).toEqual({ repo: "omertekin2002/resume", number: 7 });
    expect(resolveRef(cfg, "signloop#31", known)).toEqual({ repo: "omertekin2002/SignLoop", number: 31 });
    expect(resolveRef(cfg, "omertekin2002/resume#7", known)).toEqual({ repo: "omertekin2002/resume", number: 7 });
    expect(resolveRef(cfg, "https://github.com/omertekin2002/resume/issues/7", known)).toEqual({ repo: "omertekin2002/resume", number: 7 });
  });
  test("rejects anything else", () => {
    expect(() => resolveRef(cfg, "resume 7", known)).toThrow();
    expect(() => resolveRef(cfg, "rm -rf /#1", known)).toThrow();
  });
});

describe("ownerAnswer", () => {
  const c = (author: string, body: string) => ({ author, body, createdAt: "2026-10-26T00:00:00Z" });
  test("takes the owner's latest comment, ignoring agents' 🤖 comments and other people", () => {
    expect(ownerAnswer([c("me", "B please"), c("me", "🤖 noted"), c("someone", "A!")], "me")).toBe("B please");
    expect(ownerAnswer([c("me", "🤖 started")], "me")).toBeNull();
  });
  test("unwraps an answer relayed by agentctl decide", () => {
    expect(ownerAnswer([c("me", "**Decision:** B: Remove it.\n\n_@me answered this in the agent digest thread on 2026-10-26._")], "me")).toBe("B: Remove it.");
  });
});

const dec = (repo: string, number: number, over: Partial<Decision> = {}): Decision => ({
  repo, number, title: `❓ q${number}`, labels: ["agent:decision"], createdAt: `2026-10-${10 + number}T00:00:00Z`, url: `https://github.com/${repo}/issues/${number}`,
  question: `q${number}?`, options: [], recommendation: "", blocks: [], urgent: false, ...over,
});

describe("digest decisions", () => {
  test("repos with an urgent decision come first, without repeating repo headers", () => {
    const list = sortDecisions([dec("o/a", 1), dec("o/b", 2), dec("o/a", 3), dec("o/b", 4, { urgent: true })]);
    expect(list.map((d) => `${d.repo}#${d.number}`)).toEqual(["o/b#4", "o/b#2", "o/a#1", "o/a#3"]);
    const text = renderDecisions(list).join("\n");
    expect(text.match(/\*\*b\*\*/g)).toHaveLength(1);
    expect(text).toContain("1. 🔥 **q4?**");
  });
  test("shows options by letter and the agent's suggestion", () => {
    const text = renderDecisions([dec("o/a", 1, { options: ["Keep", "Remove"], recommendation: "B: privacy" })]).join("\n");
    expect(text).toContain("## ❓ Decisions for you (1)");
    expect(text).toContain("   - A: Keep\n   - B: Remove\n   - _Agent suggests:_ B: privacy");
  });
  test("clips long options at a word boundary", () => {
    expect(clip("short")).toBe("short");
    const long = "word ".repeat(60).trim();
    const c = clip(long);
    expect(c.length).toBeLessThanOrEqual(160);
    expect(c.endsWith("word…")).toBe(true);
  });
  test("past the detailed ones, decisions get one line with short options and the suggested letter", () => {
    const list = [dec("o/a", 1, { options: ["Keep"], recommendation: "A" }), dec("o/a", 2, { options: ["Keep it as it is today", "Remove"], recommendation: "B: privacy" })];
    const text = renderDecisions(list, 1).join("\n");
    expect(text).toContain("1. **q1?** ([#1](https://github.com/o/a/issues/1))\n   - A: Keep");
    expect(text).toContain("2. **q2?** ([#2](https://github.com/o/a/issues/2)) — A: Keep it as it is today · B: Remove _(suggests B)_");
  });
  test("says so when nothing is waiting", () => {
    expect(renderDecisions([])).toContain("- nothing to decide");
  });
});

describe("plan priority after a decision", () => {
  const repo = (slug: string): RepoInfo => ({ slug, localPath: `/x/${slug}`, defaultBranch: "main", hasWorkflows: false, pushedAt: "2026-10-01", eligible: true });
  const base = (bLastPlanned: string): SelectInput => ({
    cfg, now: Date.parse("2026-10-26T12:00:00Z"), slots: 1, repos: [repo("o/a"), repo("o/b")], jobs: [], ready: [], improvements: [], stacked: [],
    pausedRepos: new Set(), planBlocked: new Set(), blockedRepos: new Set(), planAllowed: true, decidedAt: { "o/b": "2026-10-26T09:00:00Z" },
    state: { repos: { "o/a": { lastPlannedAt: "2026-10-25T00:00:00Z" }, "o/b": { lastPlannedAt: bLastPlanned } }, plansByDay: {} },
  });
  test("a repo answered since its last turn is planned before one that has waited longer", () => {
    expect(selectLaunches(base("2026-10-26T08:00:00Z")).launches.map((l) => l.repo)).toEqual(["o/b"]);
  });
  test("an answer already acted on (planned since) gives no priority", () => {
    expect(selectLaunches(base("2026-10-26T10:00:00Z")).launches.map((l) => l.repo)).toEqual(["o/a"]);
  });
});
