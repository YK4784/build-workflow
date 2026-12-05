// An owner answer whose recording fails at the last GitHub step (closing the decision issue), retried by syncAnswers
// 30 min later, with `decide` and its GitHub calls real against the fake `gh` (tests/fixtures/fake-gh.ts) that
// tests/decide.test.ts puts first on PATH. Prints what each pass returned and left, as JSON.
// A separate process because PATHS is fixed when src/config is first imported.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readConfig } from "../../src/config";
import { syncAnswers } from "../../src/decisions";
import type { IssueRef } from "../../src/github";
import type { State } from "../../src/store";

const ghFile = join(process.env.FAKE_GH!, "gh.json");
const DECISION = `## Question\nShip it?\n\n## Options\n- **A:** Yes.\n- **B:** No.\n\n## Recommendation\nA.\n\n## Blocks\n#8\n`;
const gh = () => JSON.parse(readFileSync(ghFile, "utf8"));
const cfg = { ...readConfig(undefined, null, null), owners: ["o"] };
const T0 = Date.parse("2026-12-04T10:00:00Z");

/** One decision, o/a#7, answered "A", blocking o/a#8; closing it fails once. `between` runs after the first pass. */
function scenario(between: () => void = () => {}) {
  writeFileSync(ghFile, JSON.stringify({
    failClose: 1,
    calls: [],
    issues: {
      1: { number: 1, title: "Vision", body: "## Owner directives\n\n## Log\n- 2026-12-01: started", state: "OPEN", labels: ["agent:vision"], comments: [] },
      7: { number: 7, title: "❓ Ship it?", body: DECISION, state: "OPEN", labels: ["agent:decision"], comments: [{ author: "o", body: "A" }] },
      8: { number: 8, title: "Blocked", body: "", state: "OPEN", labels: ["agent:needs-human"], comments: [] },
    },
  }));
  const state: State = { repos: {}, plansByDay: {} };
  const open: IssueRef[] = [{ repo: "o/a", number: 7, title: "❓ Ship it?", labels: ["agent:decision"], createdAt: "t0", updatedAt: "t1", url: "" }];
  const pass = (min: number) => {
    const recorded = syncAnswers(cfg, state, open, undefined, T0 + min * 60_000);
    return { recorded, state: structuredClone(state), gh: gh() };
  };
  const first = pass(0);
  between();
  return { first, early: pass(10), retry: pass(30) };
}

// The owner changes the answer to B after the failed attempt (the issue's updatedAt moves with it).
const changed = scenario(() => {
  const db = gh();
  db.issues[7].comments.push({ author: "o", body: "B" });
  writeFileSync(ghFile, JSON.stringify(db));
});
console.log(JSON.stringify({ ...scenario(), changed }));
