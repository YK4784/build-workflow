# Chunk 18 (54:00 - 57:00) [model: gemini-3.8-flash-tiered]

Here is the detailed analysis of chunk #18 ([54:00]–[57:00]).

---

## 1. TRANSCRIPT

**[54:00]** on the client, on the website, the mobile app. And then once you're signed in on the mobile app, the website, or the desktop app, you can now control that machine. You don't have to install anything, you just need Claude Code or Codex, ideally with a sub or a proxy. You run the `t3 connect` command, and now you can connect through our layer. Or, you can do `npx t3 serve`, and it will instead let you use Tailscale. We even have a `--tailscale` built in directly. Or, crazy thought—I don't know, kind of risky here, but we are in the "Using your tokens poorly" section—you can just tell your agent to go set it up.

**[54:33]** You have a new server, and you're already building a repo that manages your servers, you can tell Claude or Codex, "When you set up that server with Claude and Codex, you should also probably set it up with T3 Code so I can connect remotely over Tailscale." And it will just do it, and it will just work, and it will be just great. I'm going to frame the stupid prompts a little silly.

**[54:52]** Have you ever found yourself Google searching, "Where did I leave my keys?" because you got so in the habit of Google searching things that you just default to that? If you don't find yourself doing that with agents, you're not offloading to them enough. You need to get to the point where you ask a thing to agents that it obviously can't know, and you feel silly for asking. If you don't find the things you're asking the agents a little bit silly, then you're not asking it silly enough shit, and you're not pushing the limits here yet.

**[55:19]** Here's a fun example. I have a lot of side projects, and I had a bit of inference to burn the day I sent this. So I asked, "I want you to go through all my GitHub projects as well as unfinished work on this machine, using lots of sub-agents to help me figure out what I should be putting more time into. What are some of my ideas and side projects that seem like they're more in demand now that I might have foregone or that are worth bringing back and finishing? They might be half-baked or projects that have been abandoned for a while and deserve another pass. Go through all my work on this machine and GitHub and find things I should potentially revive."

**[55:50]** This is a shitty prompt for a shitty problem. None of this matters, but I feel bad when my limits reset and they weren't at zero. So, I was looking for things to burn them on so that I could have them all dead and not feel bad when they reset. And it found a handful of my things that it thought I should prioritize more. I think that is fun and cool. And I already decided what I want to prioritize, so now the next step: snooze. Well, subtle—I don't need to snooze 'cause I don't want it back.

**[56:14]** "Add Context Usage Breakdown", I decided what I want to do on this one, and what I want to do is kill it. So, we're going to go here and I'm going to close it. And I'm going to archive it 'cause I don't care anymore. "Show Worktree Creation Progress"—I don't know how far we got with this. "How far along is this work? Is the Tailscale dev server still up? Spin it up if you can. I'd also love for you to file a PR and babysit it to make sure everything is good to go." And then I'll come back later.

**[56:37]** Here's one that I've forgotten about 'cause it was a while ago. It says three days, but I'm pretty sure I started this way before then. So, I'm just going to ask: "I'll be so real: haven't kept up with this workflow in a bit. I have no idea what the state of this is or what the value is. Can you give me a rough idea of where this PR is at and why we should merge it?" This one's going to fail 'cause I'm still mostly out of Astra. It might route correctly. I have a weird routing issue right now, we'll figure it out.

---

## 2. ON-SCREEN VISUALS

- **[54:00] – [54:48]**: Terminal screen displaying a session manager interface:
  - Working directory path: `~/Code/p/fleet main*`.
  - Left navigation pane listing active remote/worktree sessions: `main`, `alvin`, `ssh t3-dev`, `_Code/experimental-projects/...`, `ProMidi`, `_Code/experimental-projects/cli...`, and highlighted bottom item `~/Code/p/fleet`.
  - Floating camera feed of Theo speaking into his microphone in the top right corner.
- **[54:49] – [56:14]**: T3 Code desktop application showing the chat thread **"Prioritize Abandoned Side Projects"**:
  - Left sidebar lists active and dormant agent tasks with status tags (`Woke`, `Settle`, `Done`, `Working`):
    - `Stream Compressed Paragraphs Earlier`
    - `Audit and Improve SwiftUI App` (#10843)
    - `Prioritize Abandoned Side Projects` (selected)
    - `Add Context Usage Breakdown` (#10419)
    - `Show Worktree Creation Progress`
    - `Plan T3 Code Extension System`
    - `Durable Object Implementation`
  - Main panel displays agent execution metrics:
    - "Worked for 16m 48s", "Ran 49 subagents".
    - Agent summary text: *"I'd spend today on QuickPic. Ideas Manager and Skillpad are the most interesting local projects to recover. Used 15 lead agents plus specialists. We inventoried 441 GitHub repositories, scanned local projects and 92 worktrees, and checked source and current demand for the strongest candidates."*
    - Table columns displayed: `Project`, `Why it deserves time`, `Useful result today`. Rows include projects `QuickPic`, `Stripe recommendations`, `Ideas Manager`, `Skillpad`.
  - Sub-thread collapsible view: *"Thread woke from snooze. Send a message to continue."*
- **[56:15] – [56:16]**: Quick flash of Excalidraw slide titled **"Tokenmaxxing time"**:
  - Heading: "Tokenmaxxing like it's 2027"
  - Ordered list:
    1. Getting more tokens
    2. Accessing your tokens
    3. Using your tokens well
    `------> 4. Using your tokens poorly`
    5. Using your tokens while sleeping
- **[56:17] – [56:20]**: GitHub browser tab showing PR #10419:
  - Title: `feat(claude): show what fills the context window in the composer meter #10419`
  - Theo clicks the **"Close pull request"** button.
- **[56:21] – [56:36]**: Back in T3 Code application:
  - Theo settles/archives the `Add Context Usage Breakdown` task.
  - Theo selects the thread **"Show Worktree Creation Progress"**:
    - Shows git diffs (`6 changed files +192 -26`), local dev server PID, and PR status.
    - Theo enters prompt into composer: *"How far along is this work? Is the Tailscale dev server still up? Spin it up if you can. I'd also love for you to file a PR and babysit it to make sure everything is good to go."*
    - Hits send; thread switches status to `Working 0s` with a progress spinner.
- **[56:37] – [57:00]**: Switches to thread **"Improve T3 Code Title Generation"**:
  - Shows 13444 changed files (`+751k -91k`).
  - Composer model selector at the bottom reads: `GPT-5 Astra`, reasoning set to `Extra High`, token budget `1M`, and `Full access`.
  - Theo inputs prompt: *"I'll be so real: haven't kept up with this workflow in a bit. I have no idea what the state of this is or what the value is. Can you give me a rough idea of where this PR is at and why we should merge it?"*
  - Clicks send; application displays: `Working for 1s ... 4s (Thinking)`.

---

## 3. WORKFLOW & TECHNICAL BREAKDOWN

### Workflow Steps
1. **Remote Agent Provisioning & Connection** ([54:00]–[54:48]):
   - Set up Claude Code or Codex on remote machines/servers.
   - Use `t3 connect` to bridge sessions to the T3 Code app/layer, or run `npx t3 serve` / `--tailscale` for private direct mesh networking.
   - Alternatively, have the AI agent itself install and configure T3 Code and Tailscale during initial server provisioning.
2. **"Burning" Excess Inference / Offloading Trivially Silly Tasks** ([54:49]–[56:14]):
   - When quota/rate-limits are about to reset without being exhausted, use agents on meta-exploratory tasks.
   - Human inputs an open-ended high-token query asking an agent to orchestrate 40+ sub-agents across 441 GitHub repositories and 92 local worktrees to rank abandoned side projects.
   - Human reviews summary recommendations and decides whether to snooze, discard, or pursue.
3. **Task Lifecycle Management (Close, Babysit, Re-evaluate)** ([56:14]–[57:00]):
   - **Kill/Close**: Abandon unwanted features by closing the PR on GitHub and archiving the agent thread in T3 Code.
   - **Babysit**: Re-activate an existing thread and delegate background execution ("check if dev server is up, spin it up, file PR, babysit CI/tests").
   - **Re-orient / Status Check**: Ask the agent directly to summarize stale PR diffs and explain their intent and merge value in plain English.

### Tools, Models, CLIs, Services
- **T3 Code** ([54:12], [54:43], [54:49], [56:37]): Desktop agent orchestration environment supporting sub-agents, worktrees, thread management, and multi-model routing.
- **Claude Code / Codex** ([54:09], [54:37]): Autonomous CLI coding agents.
- **Tailscale** ([54:19]–[54:45], [56:28]): Secure mesh VPN enabling remote access to dev servers without exposing open ports.
- **CLI Commands Mentioned**: `t3 connect` ([54:13]), `npx t3 serve` ([54:17]), `--tailscale` flag ([54:21]).
- **GitHub** ([55:27], [56:17]): Remote repos, pull requests (#10419), and CI checks.
- **Git Worktrees** ([55:30], [56:23]): Managing parallel isolated code branches for separate agent threads.
- **GPT-5 Astra** ([56:37]–[56:58]): Frontier model selected in composer with "Extra High" reasoning effort.
- **Claude 3.5 Sonnet / Opus (Claude 3.x)** ([54:49], [55:27]): Sub-agent orchestration engine used to parse 441 repos.

### Concrete Practices, Rules of Thumb, Prompts & Configs
- **Rule of Thumb on Offloading** ([55:00]–[55:18]): If you don't catch yourself asking AI agents questions they obviously can't know (comparable to Google searching "where did I leave my keys?"), you are under-utilizing agents and not pushing their operational boundaries.
- **Quota Expiry Burning** ([55:53]–[56:02]): Never let subscription tier rate-limit windows reset at 0% usage; deploy broad autonomous scanning jobs across workspaces to utilize remaining tokens.
- **Status Catch-up Prompt** ([56:42]–[56:53]):
  > *"I'll be so real: haven't kept up with this workflow in a bit. I have no idea what the state of this is or what the value is. Can you give me a rough idea of where this PR is at and why we should merge it?"*

### Tradeoffs, Caveats, Costs, Failure Modes & What NOT To Do
- **Token Burning Inefficiency** ([55:50]–[55:57]): Theo explicitly describes using 49 sub-agents for side-project brainstorming as a "shitty prompt for a shitty problem" that doesn't strictly matter, purely done to avoid wasting reset inference quotas.
- **Routing & Quota Depletion Failures** ([56:54]–[57:00]): Theo notes his request to `GPT-5 Astra` is likely to fail because his Astra allocation is exhausted or experiencing internal routing issues.

### Comparisons
- **Google Search Habit vs. AI Agent Delegation** ([54:52]–[55:04]): Compares reflexively Googling absurd things like "Where did I leave my keys?" to cultivating the reflex of asking AI agents open-ended context retrieval tasks.

### Sponsor Segment
- None in this segment.

### Open Questions / Ambiguities
- Theo mentions a "weird routing issue right now" with Astra failing or routing incorrectly, leaving it unresolved as the agent begins thinking ([56:58]–[57:00]).

### Notable Verbatim Quotes
- **[55:00]**: *"If you don't find yourself doing that with agents, you're not offloading to them enough. You need to get to the point where you ask a thing to agents that it obviously can't know, and you feel silly for asking."*
- **[55:50]**: *"This is a shitty prompt for a shitty problem. None of this matters, but I feel bad when my limits reset and they weren't at zero."*
