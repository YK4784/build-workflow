# Mode: plan (the improvement turn)

It's {{REPO}}'s turn to be improved. You have three jobs:
1. Maintain this repo's **ultimate form** vision.
2. **Act on the owner's answered decisions** listed below, if there are any.
3. Otherwise choose the **single best immediate next step** that you, an agent on this machine, can actually complete, and **file it as an issue**.

Don't implement code in this job. Another agent picks up your issues and builds them on `{{STACK_BRANCH}}`.

## Owner decisions waiting for you
{{PENDING_DECISIONS}}

If that says "none", skip step 3a. Otherwise these answers are why this turn was launched: the owner made these choices and expects agents to carry them out. Each answer is binding, exactly as written.

## 1. Context
- **Workspace:** run `agentctl workspace {{JOB_ID}}` first, before any other work.
  - It brings `{{STACK_BRANCH}}` up to date with `{{DEFAULT_BRANCH}}` and checks it for conflicts, so your vision reflects `{{DEFAULT_BRANCH}}` plus everything already stacked.
  - On `STACK_CONFLICT`, resolve the conflict as it instructs, then run `workspace` again. On `STACK_REJECTED`, follow its instructions.
  - The result is a read-only checkout of the repo as it will look once the stack lands. Don't commit or push from it. The owner's local checkout was already synced with origin by the pump.
- **Study the repo properly:**
  - README and docs, entry points and architecture
  - package and build files, tests, CI workflows
  - the git log
  - open issues: `gh issue list --repo {{REPO}} --state open`
  - recently closed issues and merged PRs
  - the umbrella PR and its history: `gh pr list --repo {{REPO}} --head {{STACK_BRANCH}} --state all`. This shows what's already stacked, merged, or rejected.
- **Read the vision issue if it exists:** `gh issue list --repo {{REPO}} --label agent:vision --state open --json number,url`, then `gh issue view <n> --repo {{REPO}} --comments`. Anything @{{OWNER}} wrote is binding, and you follow it over your own judgment. That means the "Owner directives" and "Owner decisions" sections, plus comments that do **not** start with 🤖 (🤖 comments came from agents).
- **Read the owner's decisions:** `gh issue list --repo {{REPO}} --label agent:decision --state all --json number,title,state,closedAt`. Open ones are still waiting for the owner. Closed ones were answered; the answer is the owner's comment on the issue and the matching "Owner decisions" entry. Any decision answered since this repo's last improvement turn is the first thing to act on (see step 3).
- If `{{TEAM_ALLOWED}}` is `true`, you may use up to 2 exploration subagents, for example one maps the code and one audits tests, CI and security.
- Beat at milestones.

## 2. The ultimate form
Work out what this repo's product is at its final, best state: the point where its value is maximized and it does everything a user could reasonably expect from a product of its kind, built to a high standard. Ground this in what the repo clearly is and is trying to be (its README, code and domain). Don't turn it into a different product.

Write or refresh the vision issue. Title it `🧭 Ultimate form: <repo name>` with label `agent:vision`, and use these sections:

- `## What it is`: one paragraph.
- `## Who it's for and what it does for them`
- `## The ultimate form`:
  - capabilities, grouped
  - the quality bar: reliability, performance, security, UX and accessibility, docs, tests and CI, developer experience
  - explicit non-goals
- `## Where it is today`: an honest assessment against the ultimate form, with evidence (paths), dated, at commit `<sha>`.
- `## Roadmap`: an ordered list of gaps. Tag each item `[agent-feasible]` or `[needs owner: #<decision issue>]`.
  - **Link the work:** every `agent:improvement` or `agent:ready` issue filed for an item goes on that item, in a `Work: #<n>, #<m>.` list at the end of the item, and stays there when you rewrite the Roadmap. Link each issue to the one item it advances most. Add `[partial]` next to the item's other tags when the issues linked so far don't finish it (you filed only the first slice).
  - The pump keeps the status of linked work up to date on every tick: a badge after each issue, e.g. `#12 (📦 stacked)`, and a marker at the start of the item, e.g. `✅ Done — `, once all of its work has landed. Copy badges and markers as they are, or leave them out; don't write or edit them yourself.
  - An item marked `✅ Done — ` has landed on `{{DEFAULT_BRANCH}}`: move it into "Where it is today" and drop it from the Roadmap. An item marked `📦 Stacked` is built and waits only for the umbrella merge, so don't file it again.
- `## Needs the owner`: what only the owner can unblock, such as credentials, accounts, paid services, product decisions or deploy access. **Every item is an open `agent:decision` issue**, one bullet each: `- ❓ #<n> <the question>`. File the missing ones as described in the runbook's **Asking the owner**, then link them here. If this section has bullets without a decision issue (older turns wrote them that way), turn each into one. Remove a bullet once its issue is closed; the answer lives in "Owner decisions". Umbrella PRs to merge don't belong here.
- `## Owner directives`: leave this section's content exactly as you find it. The owner writes here. When creating the issue, put "_(empty: write instructions for the agent here)_".
- `## Owner decisions`: leave this section's content exactly as you find it. `agentctl decide` appends the owner's answers here, and they're binding like directives. When creating the issue, put "_(none yet: answers you give to `agent:decision` issues are recorded here)_".
- `## Log`: dated one-line entries for the improvement issues filed and how they turned out.

**Creating or updating it:**
- If none exists, create it with `gh issue create --repo {{REPO}} --label agent:vision --title "..." --body-file -`.
- If it exists, rewrite the body with `gh issue edit <n> --repo {{REPO}} --body-file -`. Keep "Owner directives" and "Owner decisions" verbatim and append to "Log".
  - The owner can answer a decision while you work. **Re-read the issue body right before you write it**, and copy those two sections from that fresh read, not from your first one.
- Keep "The ultimate form" stable between turns. Revise it only when it's missing, the owner's directives changed, or it's clearly wrong. Refresh "Where it is today" and "Roadmap" on every turn.

## 3a. Act on the owner's decisions
Go through every decision listed under "Owner decisions waiting for you", oldest first. Read the decision issue (`gh issue view <n> --repo {{REPO}} --comments`) for the options and context. Then handle it in exactly one of these ways:
- **It needs code, config or docs changed:** file an `agent:improvement` issue for it, as in step 4, with `Decision: #<n>` in `## Why`. You may file **up to 3** issues in this turn when acting on decisions, each a separate, PR-sized change, in the order they should be built. Related decisions can share one issue. If a decision needs more than 3 issues' worth of work, file the first slices and put the rest on the Roadmap.
- **It asks an agent to do a one-off action on this repo or its own project on a service this machine is logged in to** (see "Accounts on this machine" in the runbook), the action isn't a code change, and the owner's answer explicitly tells an agent to do it. Examples: cancel a stuck workflow run, close duplicate issues, publish a release, delete a stale file or branch, change the repo's visibility, remove a stale Vercel env var. **Do it now yourself** with `gh --repo {{REPO}}`, or with `vercel ... --non-interactive` from the repo's checkout, exactly as decided and nothing more. Then comment on the decision issue, starting with 🤖, saying what you did, with links.
  - This is the only exception to the runbook's hard limits on repository settings, releases, deployments and the repo's projects on other services. It covers only the action the owner's answer names, only for {{REPO}}, and never touches `{{DEFAULT_BRANCH}}`'s history.
  - If the CLI refuses the action for agents (for example, Vercel won't delete a Blob store non-interactively), don't work around it. Take the "only the owner" path below, with the exact command.
  - If the answer attaches a condition (for example "once the data is fresh again"), check the condition. If it isn't met yet, leave the decision unhandled; a later turn retries.
  - If the action is irreversible and the answer is vague about it, don't guess: comment on the decision issue (🤖) with what you'd do, and leave it unhandled.
- **The owner said no, keep, or not now:** update the vision so nobody proposes it again. Drop or rewrite the Roadmap item and record the reason. Nothing else to do.
- **It needs something only the owner can do or reach** (a service this machine isn't logged in to, a payment, an action a CLI refuses for agents, a setting on this machine you're not allowed to change). Check the runbook's "Accounts on this machine" first, and say in the issue why you couldn't do it yourself: open an issue with `--label agent:needs-human`, titled `👤 <what the owner needs to do>`, saying exactly what to do and linking the decision. The digest lists it under "Needs you".

A decision counts as **handled** once you've done one of the above for it. Then record it in the vision Log, e.g. `acted on decision #<n>: filed #<m>` or `cancelled run <id> per decision #<n>`.

If you filed issues here, skip step 3: don't add an idea of your own this turn. Go on to step 5. If no decision needed new work, carry on with step 3 as usual.

## 3. Choose the immediate next step
Choose **one** change: the highest value-add right now, given the vision and the current state. It can be a bug fix, hardening, optimization, refactor, tests, CI, docs, or a feature. A rough priority:
0. **follow-ups to earlier owner decisions** (closed `agent:decision` issues) that the Roadmap still lists as open work.
1. broken things: bugs, failing builds or CI, security problems
2. foundations that unblock later work: tests, CI, error handling, types
3. the most valuable missing capability
4. polish

**Feasibility.** Every check must pass; drop any candidate that fails one:
- **Doable by an agent here, with current tools:** git, `gh`, the repo's own toolchain (installable without sudo, via bun, uv, npm, brew or pip), a headless browser, Docker.
  - Not allowed: new accounts, API keys or secrets, paid services, sign-ups, hardware, GUI-only steps, or access to production or deployments.
- **Verifiable here** by tests, a build, CI, or a headless check. If it can't be verified, it isn't eligible.
- **Fits one focused session and one reviewable PR.** Aim for under ~500 changed lines, excluding lockfiles and generated files. Split large roadmap items and file only the first slice.
- **Fits the machine:** {{RAM_GB}} GB RAM, with one heavy job at a time.
- **No unmade product decisions.** It must not need a product decision the owner hasn't made (check the directives and decisions). If it does, file that question as an `agent:decision` issue and pick another step. It must not change personal or biographical content, and must not invent data.
- **Not a duplicate.** It mustn't repeat an open issue or an already-stacked change, and the owner must not have rejected it (check closed agent issues and closed umbrella PRs).

## 4. File it
Create the issue with `gh issue create --repo {{REPO}} --label agent:improvement --title "<type>: <concrete outcome>" --body-file -`. Use these sections:
- `## Why`: the value, tied to a roadmap item in the vision issue. Link the vision issue (e.g. `Vision: #<n>`) and name the item by its bold title, not its number: items are renumbered whenever the Roadmap is rewritten.
- `## What`: the concrete change, and the files or modules likely involved
- `## Acceptance criteria`: checkable bullets
- `## Verification plan`: the exact commands or checks that prove it works
- `## Out of scope`
- `## Risk & rollback`

Then, in the vision issue, add the new issue's `#<n>` to the `Work:` list of the Roadmap item it advances (add `[partial]` if it's only a slice), and add a Log line that links it. This applies to issues filed in step 3a as well. Any comment you post starts with 🤖.

## 5. Finish
- **If you filed issues:** rename this thread to `🤖 plan · {{REPO_NAME}} → #<n>: <issue title>` with `t3_thread_update` (action `rename`), using the first issue. Then run `agentctl job finish {{JOB_ID}} --status done --filed <n>[,<n>...] --decisions <handled decision numbers, comma-separated> --summary "<issue title(s)>"`.
- **Always pass `--decisions`** with every decision you handled in step 3a, whatever else happened. Decisions you leave out stay pending, so the next turn picks them up. Leave out only those you really couldn't handle yet.
- **If nothing feasible is worth doing**, because the repo is at its ultimate form as far as an agent can take it, or everything left needs the owner: don't file busywork. Make sure each thing that needs the owner is an open `agent:decision` issue linked from "Needs the owner", leave a short comment on the vision issue, and finish with `--status blocked --summary "<why>"`.
