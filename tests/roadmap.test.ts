import { describe, expect, test } from "bun:test";
import { annotateRoadmap, issuesQuery, parseStatuses, roadmapRefs, visionQuery, workStatus, type WorkStatus } from "../src/roadmap";

const vision = (roadmap: string) => `## What it is\nA tool (#3 is mentioned here).\n\n## Roadmap\n\n${roadmap}\n\n## Needs the owner\n- ❓ #7 Which API?\n\n## Log\n- 2026-10-20: filed #12\n`;
const st = (o: Record<number, WorkStatus>) => new Map(Object.entries(o).map(([k, v]) => [Number(k), v]));
const roadmapOf = (body: string) => body.split("## Roadmap\n\n")[1].split("\n\n## Needs")[0];

describe("roadmap statuses", () => {
  test("only issues carrying an agent work label have a status", () => {
    const f = (state: string, labels: string[], stateReason: string | null = null) => workStatus({ state, stateReason, labels });
    expect(f("OPEN", ["agent:decision"])).toBeNull();
    expect(f("OPEN", ["agent:vision"])).toBeNull();
    expect(f("CLOSED", ["agent:improvement"], "COMPLETED")).toBe("done");
    expect(f("CLOSED", ["agent:ready"], "NOT_PLANNED")).toBe("dropped");
    expect(f("CLOSED", ["agent:improvement"], "DUPLICATE")).toBe("dropped");
    expect(f("OPEN", ["agent:improvement", "agent:stacked"])).toBe("stacked");
    expect(f("OPEN", ["agent:ready", "agent:review"])).toBe("review");
    expect(f("OPEN", ["agent:improvement", "agent:needs-human"])).toBe("needs");
    expect(f("OPEN", ["agent:improvement", "agent:working"])).toBe("working");
    expect(f("OPEN", ["agent:improvement"])).toBe("queued");
  });

  test("refs are read from the Roadmap section only, not other repos' issues or HTML entities", () => {
    const body = vision("1. **A.** [agent-feasible] #12, #15\n2. **B.** see other/repo#40 and &#38; [needs owner: #7]");
    expect(roadmapRefs(body)).toEqual([12, 15, 7]);
    expect(roadmapRefs("## What it is\n#4")).toEqual([]);
  });

  test("an item whose work all merged is marked done; one still stacked waits for the umbrella", () => {
    const body = vision("1. **A.** [agent-feasible] #12\n2. **B.** #15, #16\n3. **C.** no work filed yet");
    const out = annotateRoadmap(body, st({ 12: "done", 15: "done", 16: "stacked" }));
    expect(roadmapOf(out)).toBe(
      "1. ✅ Done — **A.** [agent-feasible] #12 (✅ done)\n" +
      "2. 📦 Stacked, merge the umbrella PR to land it — **B.** #15 (✅ done), #16 (📦 stacked)\n" +
      "3. **C.** no work filed yet");
    // Everything outside the Roadmap is untouched.
    expect(out.replace(roadmapOf(out), "")).toBe(body.replace(roadmapOf(body), ""));
  });

  test("open work leaves the item unmarked; decisions and dropped issues don't count", () => {
    const out = annotateRoadmap(vision("1. **A.** #12, #13 [needs owner: #7]\n2. **B.** #14, #20"), st({ 12: "done", 13: "working", 14: "done", 20: "dropped" }));
    expect(roadmapOf(out)).toBe("1. **A.** #12 (✅ done), #13 (🔨 in progress) [needs owner: #7]\n2. ✅ Done — **B.** #14 (✅ done), #20 (✖ dropped)");
  });

  test("a [partial] item is never marked done, only partly done", () => {
    const out = annotateRoadmap(vision("1. **A.** [partial] #12"), st({ 12: "done" }));
    expect(roadmapOf(out)).toBe("1. 🟡 Partly done — **A.** [partial] #12 (✅ done)");
    expect(roadmapOf(annotateRoadmap(vision("1. **A.** [partial] #12"), st({ 12: "queued" })))).toBe("1. **A.** [partial] #12 (⏳ queued)");
  });

  test("re-running is idempotent and replaces stale badges and markers", () => {
    const body = vision("1. **A.** #12\n   continued, also #13\n- **B.** #14");
    const once = annotateRoadmap(body, st({ 12: "stacked", 13: "stacked", 14: "queued" }));
    expect(annotateRoadmap(once, st({ 12: "stacked", 13: "stacked", 14: "queued" }))).toBe(once);
    expect(roadmapOf(once)).toBe("1. 📦 Stacked, merge the umbrella PR to land it — **A.** #12 (📦 stacked)\n   continued, also #13 (📦 stacked)\n- **B.** #14 (⏳ queued)");
    const later = annotateRoadmap(once, st({ 12: "done", 13: "done", 14: "working" }));
    expect(roadmapOf(later)).toBe("1. ✅ Done — **A.** #12 (✅ done)\n   continued, also #13 (✅ done)\n- **B.** #14 (🔨 in progress)");
    // Reopened work takes the marker away again.
    expect(roadmapOf(annotateRoadmap(later, st({ 12: "queued", 13: "done", 14: "working" })))).toBe(
      "1. **A.** #12 (⏳ queued)\n   continued, also #13 (✅ done)\n- **B.** #14 (🔨 in progress)");
  });

  test("a marker the planner wrote on an item without linked work is left alone", () => {
    const body = vision("1. ✅ Done — **A.** shipped by the owner");
    expect(annotateRoadmap(body, st({}))).toBe(body);
  });

  test("CRLF bodies keep their line endings; bodies without a Roadmap are unchanged", () => {
    const body = vision("1. **A.** #12").replace(/\n/g, "\r\n");
    const out = annotateRoadmap(body, st({ 12: "done" }));
    expect(out).toContain("1. ✅ Done — **A.** #12 (✅ done)\r\n");
    expect(out.replace(/\r\n/g, "")).not.toContain("\n");
    expect(annotateRoadmap("## Log\n#12", st({ 12: "done" }))).toBe("## Log\n#12");
  });

  test("queries batch every repo and parse issue nodes, skipping PRs and missing issues", () => {
    expect(visionQuery(["o/a", "o/b"])).toContain('r1: repository(owner: "o", name: "b") { issues(labels: ["agent:vision"], states: OPEN');
    expect(issuesQuery([{ slug: "o/a", numbers: [12, 15] }])).toContain("i12: issue(number: 12)");
    const m = parseStatuses({
      i12: { state: "CLOSED", stateReason: "COMPLETED", labels: { nodes: [{ name: "agent:improvement" }] } },
      i15: null,
      i7: { state: "OPEN", stateReason: null, labels: { nodes: [{ name: "agent:decision" }] } },
    });
    expect([...m]).toEqual([[12, "done"]]);
  });
});
