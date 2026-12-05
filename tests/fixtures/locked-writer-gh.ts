// A stand-in for the `gh` CLI that, like a pump pass or a job's finish landing in the middle of a CLI command, makes a
// locked write to state.json (src/store.ts updateState) every time it is called: it counts its calls in
// plansByDay.gh (and the first call's time in plansByDay.ghFirstCallMs) and records the count as repos["o/r1"].lastPlanIssue. It answers `gh repo view` for o/r1, and every
// other call (`gh label create`) with nothing. Used by tests/cli-state.test.ts on a scratch AGENT_HOME.
import { tmpdir } from "node:os";
import { updateState } from "../../src/store";

if (!process.env.AGENT_HOME?.startsWith(tmpdir())) {
  console.error("locked-writer-gh: run only with AGENT_HOME set to a scratch folder");
  process.exit(2);
}
updateState((s) => {
  const n = (s.plansByDay.gh = (s.plansByDay.gh ?? 0) + 1);
  s.plansByDay.ghFirstCallMs ??= Date.now();
  (s.repos["o/r1"] ??= {}).lastPlanIssue = n;
});
const [cmd, sub] = process.argv.slice(2);
if (cmd === "repo" && sub === "view") {
  console.log(JSON.stringify({ nameWithOwner: "o/r1", isArchived: false, hasIssuesEnabled: true, viewerPermission: "ADMIN", defaultBranchRef: { name: "main" }, pushedAt: "2026-12-05T00:00:00Z" }));
}
