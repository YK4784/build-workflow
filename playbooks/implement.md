# Mode: implement (land an improvement on the stack)

Implement {{REPO}}#{{ISSUE}} (labeled `agent:improvement`) on top of `{{STACK_BRANCH}}`. Improvements stack on that branch, behind one umbrella PR into `{{DEFAULT_BRANCH}}`, until the owner merges it. Your change reaches the stack through its own reviewed PR, which you squash-merge into the stack yourself. You never touch `{{DEFAULT_BRANCH}}`.

1. **Workspace (stack check first):** run `agentctl workspace {{JOB_ID}}` before anything else. It merges `{{DEFAULT_BRANCH}}` into `{{STACK_BRANCH}}`, checks for conflicts, and only then creates your branch `agent/imp-{{ISSUE}}` from `origin/{{STACK_BRANCH}}`. (The pump already synced the owner's local checkout with origin.)
   - **`STACK_CONFLICT`:** new commits on `{{DEFAULT_BRANCH}}` conflict with the stack. Follow the printed steps:
     1. `agentctl stack sync {{JOB_ID}}`
     2. resolve the conflicts, keeping both sides' intent
     3. run the tests with `agentctl heavy`
     4. `git add` the files and `git commit --no-edit`
     5. `agentctl stack push-sync {{JOB_ID}}`
     6. run `agentctl workspace {{JOB_ID}}` again
   - **`STACK_REJECTED`:** the owner closed the umbrella PR without merging it. Follow the printed steps: pause the repo via the vision issue, take the needs-human path, and finish `blocked`.
   - **Previous attempt:** if a previous attempt pushed `agent/imp-{{ISSUE}}`, you continue from it, so check what's already done.
2. **Read** the issue and its comments, and the vision issue it links to. Comment on the issue that you've started: one line starting with 🤖, with the job id.
3. **Implement** to the issue's acceptance criteria, with tests, and verify it using the issue's verification plan plus the repo's own checks. Respect "Out of scope". If `{{TEAM_ALLOWED}}` is `true`, you may split clearly independent parts across up to 2 subagents.
4. **Push and open the PR.**
   - Base is **`{{STACK_BRANCH}}`**. Title is the issue title.
   - Body covers:
     - what and why
     - how you verified it, with the exact commands and results
     - risk and rollback
     - `Refs #{{ISSUE}}`
     - a line saying this is a stacked improvement into `{{STACK_BRANCH}}`
   - Then call `link_pull_request`.
5. **Reviews and CI:** follow the runbook's Review section exactly, using `agentctl pr-wait --job {{JOB_ID}} {{REPO}} <pr>` with base `origin/{{STACK_BRANCH}}`.
   - Wait until every reviewer and check has finished before changing anything.
   - Fix all findings in one round per push, then wait again.
   - Some repos only run CI on PRs into `{{DEFAULT_BRANCH}}`. If no checks run, your local verification is the gate, so make sure you really ran it.
   - The same goes for checks pr-wait lists under `notStarted` (GitHub refused to start them, for billing): follow pr-wait's `next`, and if they still can't run, your local runs of those suites are their gate.
6. **Stack it.** Do this only after a pr-wait that came back complete, with checks passing (or `complete-ci-blocked`, with your local runs of the blocked suites passing) and every substantive finding addressed: `agentctl stack merge {{REPO}} <pr>`. It squash-merges into the stack and refuses any other target. Never merge while a review is still running.
7. **Label and comment:**
   - Run `gh issue edit {{ISSUE}} --repo {{REPO}} --add-label agent:stacked --remove-label agent:working`.
   - Comment on the issue (starting with 🤖) with what landed and the PR link.
   - Don't close the issue: the umbrella PR closes it when the owner merges.
8. **Umbrella:** run `agentctl stack pr {{REPO}}`. It creates or refreshes the umbrella PR (`{{STACK_BRANCH}}` → `{{DEFAULT_BRANCH}}`), which lists every stacked issue with `Closes #N`.
9. **Vision log:** append a dated Log line to the vision issue, e.g. "stacked #{{ISSUE}} via PR #<n>". Read the body right before you edit it and change nothing else, so you don't overwrite an owner decision recorded while you worked.
10. **Finish:** `agentctl job finish {{JOB_ID}} --status done --summary "stacked: <title>"`.

If you can't make it work after an honest effort, or the issue turns out infeasible or needs the owner: push your branch, record what you learned on the issue, and take the needs-human path. A product question bigger than the issue is different: follow the runbook's **Asking the owner** (close the issue as not planned for the next plan turn; no needs-human).
