# Breakdown: Theo, "If you have a Claude sub, watch this"

- **Video:** https://youtu.be/D8PikZ1KhUo (Theo, t3.gg). Uploaded 2026-10-02, runs 1:06:36.
- **Working title on screen:** "Tokenmaxxing like it's 2027". The video was filmed during a live Twitch stream, and two later inserts from a "future Theo" were edited in.
- **Sources:** the timestamped transcript in `transcript.md` (YouTube captions cleaned up by Gemini), plus Gemini 3.8 Flash's notes on what's on screen in each 3-minute segment (`gemini-segments/`). On-screen details are marked *(visual)*. Treat them as approximate; see "Accuracy notes" at the end.
- **Bias disclosure:** Theo makes T3 Code, and a lot of the workflow is built around it. He also has sponsor ties to Parallel, AI code-review tools, Blacksmith and Depot.

---

## 1. Thesis

Claude and Codex subscriptions give you somewhere between 40x and 100x more inference than the same money spent on the API. So stop optimizing for token efficiency and optimize for throughput instead:

1. Stack many subscriptions.
2. Route them all through one proxy on a single home (residential) IP address.
3. Give every machine you own access to that proxy over Tailscale.
4. Run 10 or more agent threads in parallel, each in its own git worktree, on always-on Linux boxes.

Each agent should own the whole path from "I just heard about this problem" to "PR merged". Spend most of the tokens on verification, not on writing code. Your own job becomes triaging finished threads like an email inbox. His core line is: "Agents can be multi-threaded. Humans are single-threaded… We are the bottleneck."

He says this is how he gets to "100-plus PRs a day… part-time" (03:09).

## 2. Structure (his agenda slide)

| # | Section | Approx. range |
|---|---|---|
| 1 | Getting more tokens | 05:24–17:25 (with a detour at 15:12) |
| 2 | Accessing your tokens | 12:45–29:05 |
| 3 | Using your tokens well | 29:05–50:00 |
| 4 | Using your tokens poorly | 50:00–59:00 |
| 5 | Using your tokens while sleeping | 59:00–66:36 |

Other segments:
- 00:00–01:30: intro
- 01:30–02:43: sponsor
- 03:52–05:24: pre-emptive replies to critics

---

## 3. Getting more tokens: the economics (05:24–17:25)

**His numbers.** These are his claims and haven't been verified.
- Spending $200 on the Claude or OpenAI API gets you $200 of tokens (05:24).
- The $200 Claude subscription (Max 20x) gets you about $8,000 of tokens a month. Only about $4,000 of that can be Fable, because Fable has its own separate cap at 50% (06:16).
- **He advises against the $100 Claude tier.** It gives half the total, but only a quarter of the 5-hour limit, so it's hard to use it all. Buy the $200 tier, use it up, make money from what you built, and reinvest (06:39).
- The $200 Codex subscription gets you about $12,000 of inference. Astra and cheaper models like Sol draw from the same pool (07:01).
  - Codex also hands out frequent resets. He cites 14 resets in 30 days, which effectively doubles it to about $24,000 (10:02).
  - At the time, new $200 Codex signups were paused because of a compute crunch (10:25).
- Fable's list price is $10 per million input tokens and $50 per million output. Anthropic had quoted Mythos-preview customers $25 in and $125 out, so he argues today's price is already about 70% off (07:22–09:00).
  - He cites "napkin math" from friends putting API margins around 95% (08:10).
- His overall ratio is about $1k in for every $50k of tokens out, worst case (04:32).

**What he does and recommends:**
- **Turn off data sharing.** In Codex, go to Settings → Data controls and turn off "Improve the model for everyone". He claims a personal plan then has terms that are effectively the same as a Team plan. Claude has a similar setting, but he doesn't show it (11:00).
  - His framing: "Every dollar you spend on API is 80 to 90 cents you've thrown away" (11:19).
- **Only stack Claude and Codex.**
  - Cursor, OpenCode and T3 Chat subscriptions are subsidized far less. He guesses Cursor gets 30–50% off, while subscribers get 95–98% off (15:46–16:56).
  - Grok models "cannot stay coherent for as long yet" (17:15).
  - Gemini is dismissed as a joke. The real advice is: don't risk your Google account, because a Google ban is catastrophic (14:55).
- **Keep using the API for anything user-facing.** Serving public user traffic from a subscription breaks the rules, and "you deserve your ban" (11:41–12:35).

**Ban risk.**
- Across 30+ Claude accounts held by him and his friends, one friend was banned twice. That friend was on a VPN and used a card belonging to someone else's business. Both accounts were reinstated almost immediately (01:00).
- He gives an explicit disclaimer at 14:41: "this might get you banned… against the terms of service."

**"Future Theo" insert (19:36).** Claude Opus 5.5 came out after filming and "behaves very similarly to Fable 5.1". On a single subscription it's hard to hit the limits, so "you might not need 5 to 10 Claude subs anymore… might not even need… the proxy."

---

## 4. Accessing your tokens: the infrastructure (12:45–29:05)

### Why a proxy
- His previous video's trick was swapping auth on Claude Code mid-task. That works for one or two accounts on one or two machines but doesn't scale (12:45–13:30).
- Claude Code auth breaks every 2–3 days (14:26).
- Anthropic is particularly aggressive toward datacenter IPs (AWS, Hetzner) because of people reselling subscriptions and distillation risk. So:
  - **Don't sign into Claude Code or Codex on a VPS or over a VPN.**
  - **Don't send traffic from many machines' IPs at once** (13:30–14:26).
- The goal is that all traffic comes from **one residential IP address**, no matter which account or machine is in use.

### The stack, step by step

1. **Pick one always-on machine on your home network.**
   - His is "bb-1", a Framework desktop (22:09).
2. **Run CLI Proxy API on it.**
   - He started from a fork called **VibeProxy** and has forked it heavily himself (17:38).
   - *(visual)* His dashboard is titled "CPAMC", at `bb-1.<tailnet>.ts.net:8318/management.html`. It shows each account's 5-hour and weekly usage, reset times and "manual resets available" for Claude, Codex, Kimi and other providers.
   - You sign every Claude and Codex account into the proxy. The proxy keeps their auth alive and exposes a single API endpoint (15:23).
3. **Have an agent make these changes to the proxy:**
   - **Account prioritization (18:12).** By default the proxy spreads traffic evenly across accounts. Change it to drain whichever account's weekly limit resets soonest first, because unused quota disappears at reset.
     - Exception: if you keep hitting 5-hour limits, "slow down a little". He claims 100% of the 5-hour window on 20x equals 40% of the 7-day Fable limit.
   - **Codex over WebSockets (20:26).** Off by default. Turning it on noticeably cuts round-trip latency.
   - **Session and account affinity (20:53).** Keep each thread pinned to one account, because prompt caches belong to a specific account. Switching per prompt or per tool call means rewriting the cache every time.
     - The proxy's default is fine, but a "dumber model" (he names Opus) might break it while modifying the proxy.
     - Watch your cache read/write numbers, or ask the agent "are we writing cache more than we should be?"
   - **Optional: redesign the dashboard UI.** Give an agent a screenshot of the look you want. "Congrats, you have your first token maxing task" (18:00). He says Fable does better at this than Astra.
4. **Reach the proxy over Tailscale (22:09–23:07).**
   - It uses Tailscale's MagicDNS names and the default port 8318.
   - He uses **no API key**, because only devices on his tailnet can reach the endpoint. Adding a key actually broke inference everywhere for him.
5. **Point Claude Code and Codex at the proxy (24:50).**
   - "It will swap two variables in the configs." He tells you to have your agent do it.
   - He expects this to keep working, because both tools have to support custom endpoints for Bedrock customers. The Codex desktop app even shows the proxy's name.
   - Optional: keep a normal install next to it by giving the proxied version its own home directory and command (25:27).
6. **Use a "fleet" repo for your machines (23:07–24:30).** This is a private repo describing every box.
   - *(visual)* It contains `HOW_TO_SET_UP_A_BOX.md`, `COMPUTERS.md`, `VIBEPROXY.md`, `AGENTS.md`/`CLAUDE.md`, `complete-setup.sh`, `TODO.md` and similar files.
   - The "Target State" in `HOW_TO_SET_UP_A_BOX.md` is:
     - a stable hostname and SSH target
     - Tailscale with MagicDNS
     - public-key SSH with BatchMode working
     - a tmux session with a per-machine identity color
     - `rg`, `fd`, `jq`, `tmux` and `btop`, plus Node/Bun, Python and build tools
     - Codex and Claude Code installed and pointed at the proxy
     - synced Claude config and skills
     - `ccusage` installed, and the machine registered in `COMPUTERS.md`
   - **Onboarding a new machine:**
     1. Set up SSH.
     2. Open the fleet repo in T3 Code, Claude or Codex and say: "Here's a new box. Here's the SSH key. Go set it up the way I like."
     3. Approve the Tailscale join request when it pops up in the browser ("I blindly hit accept").
7. **Result (24:30):** 5 Claude and 4 Codex accounts all go out through one residential IP. Machines "all around the world" use them over Tailscale, and "it is impossible for Anthropic or OpenAI to know that I'm using them for servers."

### Hard rule
**"Do *not*, under any circumstance, use this to use your Claude Code sub in something other than Claude Code"** (25:54). The reverse is fine: you can use other models inside Claude Code through the proxy.

### How resets work (26:14–28:44)
- **Codex reset:** the weekly window restarts, so the next reset is 7 days out again. That causes pacing problems: all your accounts can end up about 6 days from a reset at the same time.
  - **Banked resets:** you click them whenever you want.
  - **Immediate resets:** applied straight away.
  - Resets tend to arrive on Friday nights and weekends, when enterprise demand is low.
  - He predicts subsidized use may eventually be pushed to off-peak hours.
- **Claude reset:** only the percentage refills, and the reset date stays the same. If your normal reset is a day away, "turn on the furnace": use it all immediately.
- **Mindset:** "you've been generously gifted $4,000, but every week where you don't spend a thousand of it, it disappears forever." Quota left over at reset is money lost.

---

## 5. Using your tokens well: the core workflow (29:05–50:00)

### Principles
1. **Ask "How can I use more tokens to care less about this?"** (30:00). Bring the agent in as early as you can and let it run as long as you can before you have to look.
2. **De-risk both sides of the Merge button** (30:20–32:42).
   - *Before merging:* he estimates that only 10–15% of his tokens go to writing code and 85–90% go to **verifying** it. Getting the chance that a PR is bad from 5% down to 1% lets you spend much less attention per PR.
   - *After merging:* make reverting cheap and have systems that catch problems before users do. "If undoing a bad change takes more than 15 seconds, you probably shouldn't be vibe coding at all yet."
3. **Bring the agent in when you *start* thinking, not when you're done** (33:00–37:42).
   - Give it the **problem, not your solution**. Hand it a screenshot and say "fix it".
   - Ask: "Is there a stupid simple solution I'm not thinking of?" He once spent 3 weeks on something an agent solved immediately.
   - If the agent fails, *that* tells you the problem deserves your thinking. Some problems he thought were simple turned out not to be.
   - He compares it to managing a team: hand people interesting problems, not solutions.
   - He's explicit that this doesn't mean stop thinking: "I am not saying you should stop thinking." He agrees with a chat comment: "Don't outsource thinking, scale it."
4. **Widen how much of the work the agent owns** (36:14–36:48). Most people let it work only between "I know what I want" and "PR filed". Let it own everything from first hearing about the problem to merging, and eventually let it merge by itself. "Now your job is talking to users, and of course SRE."

### The loop for each task (as he demonstrates it)
1. **A problem shows up:** a bug report DM, a screenshot, an annoyance or an idea.
2. **Open a new thread in T3 Code.**
   - *(visual)* Shortcut: `Cmd+Shift+O`.
   - It defaults to a **new git worktree**.
   - **Pick the machine with "Run on"** (41:44–42:40).
     - Never pick the laptop you'll be closing.
     - Linux boxes are the default. Use Macs for mobile work or computer use.
     - Or turn on **Load balancing** in Settings to spread threads across machines automatically (44:42).
3. **Write the prompt as a problem plus an escape hatch** (43:11–44:11). For example, rethinking the UI for connected devices:
   - describe the exact issue (plus a screenshot)
   - sketch some possible solutions
   - add "if you think this is simple enough, go do it and send me a screenshot. If you aren't sure, make me a few mocks using my HTML skill"
4. **Optionally, probe feasibility first** (45:44). Ask "How hard would it be to do this?" before committing, and drop the idea if there's friction. Ignore the model's time estimates ("half a day"), which he calls hallucinated.
5. **Put the whole end state in the prompt** (46:21–47:14). For example: "Build it. Once you get it working, file a PR and spin up an environment with Tailscale for me to try." Then add: "Can you babysit this PR and make sure everything is good?"
   - *(visual)* That last part triggers a `babysit-pr` skill.
   - Goal: "maximize the chance that the next time you check that thread, you're ready to merge."
   - Optionally say "you can merge if it meets these conditions". Once a PR merges, T3 Code removes the thread. **About half his threads are archived without him ever reading the final message.**
6. **Send with `Cmd+Enter`.** The thread starts in the background and you stay where you are, ready to write the next prompt (44:11).
7. **The agent works unattended,** often for an hour or more. In his example:
   - about 30 minutes building and testing
   - opening a PR
   - about 15 minutes waiting for an AI code review
   - about 10 minutes of fixes
   - another review, then done (37:58–38:36)
8. **Don't look until the thread says "Done" or "Input"** (44:26).
   - *(visual)* Running threads are shown semi-transparent in the sidebar so they don't pull your eye (49:22).
   - "There are few worse uses of your time than watching an agent as it works" (49:46). If it fails, read the reasoning or ask the agent why.
9. **Triage like an inbox** (39:41–41:12, 47:28, 48:41–49:22):
   - **Settle** a finished thread: it disappears.
   - **Snooze** threads you'll come back to later.
   - Threads you haven't touched **auto-settle** after 3 days by default. He uses 7.
   - Merging the PR clears the thread.
   - "Threads are not histories… Threads are tasks. They're to-dos."
10. **End the day at inbox zero.** Every thread is either gone or running, so you wake up to results (40:24, 57:37).

**Parallel threads on the same branch:** let the models sort out the git conflicts. Today's models work around worktree and branch collisions by making a new branch or a fresh clone (48:00–48:41).

### T3 Code features he relies on
- one sidebar for every machine, also available in the mobile app
- the "Run on" machine picker and automatic load balancing
- Settle, Snooze and auto-settle
- running threads dimmed in the sidebar
- `Cmd+Enter` to send in the background
- a new worktree per thread by default

He says competitors "suck when you have more than three threads going" (38:36). Planned additions he mentions:
- queued messages with a "Steer" button (which he files as a live demo)
- Orchestrator v2

**Connecting machines (53:26–54:33):**
- `npx t3 connect` relays through T3's servers. The free tier allows 3 devices.
- `npx t3 serve` (with a `--tailscale` option) connects directly over Tailscale, with no T3 servers involved.
- Or ask your agent to add it to the fleet setup.

---

## 6. Using your tokens poorly (50:00–59:00)

This is half a joke, but he means it: default to tokens instead of your own brain.
- Have agents explain a teammate's hard-to-read PR or summarize a colleague's rewrite that's still in progress, so you don't interrupt them (51:10).
- Have them triage your open PRs and pick today's focus (51:30).
- Have them find an email across five inboxes (ChatGPT) or collect medical records through the browser (Codex, 30+ minutes). Meanwhile, fire off more threads (51:30–52:18).
- **The "where did I leave my keys" test** (54:52): "If you don't find the things you're asking the agents a little bit silly… you're not pushing the limits."
- **Use up quota that's about to expire on exploratory work** (55:19). His example prompt asks agents to go through every GitHub project and unfinished local work, "using lots of sub-agents", to find side projects worth reviving.
  - *(visual)* The result says it used 49 subagents, inventoried 441 repos and 92 worktrees, and recommended QuickPic, Ideas Manager and Skillpad.
- Real-world scale (57:00–58:32): before bed he had 12+ threads running across 5 Claude subscriptions, with usage still left over. Some took 30 minutes and some 18 hours. In the morning he went through them one by one: merge, follow up, or kill.
- Agents are "amazing at triaging large numbers of PRs" (58:32).

---

## 7. Using your tokens while sleeping (59:00–66:36)

- **Move dev work off your laptop** (59:27). Get a cheap Linux box with Ubuntu, Tailscale, CLI Proxy (on your residential IP) and T3 Code, then fire off work from anywhere, including your phone.
- **Minimum hardware:** an old PC from friends or family with 8 GB of RAM and 4 cores (59:51–60:12). Facebook Marketplace also works.
  - *(visual)* His tweet compares Hetzner, at $275/month for 32 GB and 16 threads, with a GMKtec mini PC at about $700–760 to own.
- **Coding agents barely use CPU.** They aren't running inference. *(visual)* `btop` on "alvin" shows 6+ threads (`claude --output-format stream-json` processes) and about 0% CPU (61:26).
- **Avoid VPSes** because of the cost and the ban risk, unless you have a grandfathered deal (60:57).
- **Avoid Macs for parallel work.** He blames the "file system and… security policy" for overheating and bottlenecks (62:01–62:47).
- **Edge case:** local CI, such as Rust builds, can saturate the cores (63:00–63:59). His suggestions:
  - move CI to GitHub, Blacksmith or Depot
  - use a separate CI box
  - queue the CI runs
  - "You're engineers; you can solve those problems."
- **Lifestyle:** start 3 threads before dinner, 7 while waiting in a game queue, check from your phone while skating (64:38).
- **Closing:** what he finds fun is the new engineering problem itself: CI timing, core usage, running the same task eight times on one box (65:00).

---

## 8. Tools, services and models mentioned

| Item | Role in the workflow | Timestamp(s) |
|---|---|---|
| Claude subscription (Max 20x, $200) | Main token source; Fable, and later Opus 5.5 | 05:24, 06:16, 19:36 |
| Codex subscription ($200) | Second token source; Astra and Sol share one pool; resets | 07:01, 10:02, 26:14 |
| Claude Code / Codex CLI and desktop | Agent runtimes, pointed at the proxy | 24:50–25:42 |
| CLI Proxy API (VibeProxy fork; "CPAMC" dashboard) | Keeps auth for many accounts alive; one endpoint; routing, affinity, quota view | 15:12–29:00 |
| Tailscale (MagicDNS) | Private network: every machine reaches the proxy, no API key needed | 22:09, 24:14, 53:05 |
| "fleet" repo (`HOW_TO_SET_UP_A_BOX.md`, `COMPUTERS.md`) | Machine setup as docs plus an agent | 23:07–24:30 |
| T3 Code (+ T3 Connect, `npx t3 connect` / `npx t3 serve`) | Runs threads across many machines; inbox-style triage | 38:36–54:33 |
| Helium browser | Where he approves Tailscale join requests | 24:14 |
| `rg`, `fd`, `jq`, `tmux`, `btop`, `ccusage`, `gh` | Standard tools on every box | 23:38, 61:26 |
| Skills: `babysit-pr`, an "HTML mocks" skill | Reusable agent behaviors referred to in prompts | 43:29, 46:54 |
| AI code review bots ("sponsors") | Review loop on PRs | 38:00 |
| Blacksmith, Depot, GitHub Actions | Keep CI off the agent boxes | 63:20 |
| GMKtec mini PC vs Hetzner | Hardware buy-vs-rent comparison | 60:23 |
| ChatGPT / Codex with a browser | Errands: emails, medical records | 51:30–51:46 |
| Cursor, OpenCode, T3 Chat subscriptions | Dismissed as poorly subsidized | 16:01 |
| Grok 4.7, Gemini, Kimi | Grok: not coherent enough; Gemini: dismissed; Kimi: appears in the dashboard | 15:00, 17:15 |

## 9. Sponsor segment (01:30–02:43): Parallel

This is separate from the workflow content. Parallel is a web search API for agents:
- a demo showing about 1 second versus OpenAI's search endpoint at more than 6 seconds
- a monitor endpoint that alerts agents when pages change, a response API, an extract endpoint that handles JS-heavy pages, and an MCP server
- 5,000 free requests a month plus $80 in credit, at soydev.link/parallel

## 10. Caveats and things he says not to do

- Don't serve user traffic from a subscription. Use the API for that.
- Don't sign into Claude Code or Codex on a VPS, VPN or datacenter IP. Don't spread traffic across many IPs.
- Never use a Claude subscription outside Claude Code.
- Don't risk your Google account.
- Don't stack subscriptions until you're making money. "Burn the money when you have it, burn somebody else's when you don't" (35:44).
- Don't watch threads while they run. Don't hand the agent your solution; hand it the problem.
- Don't over-route accounts per prompt (cache rewrites). If you're always hitting 5-hour limits, slow down.
- Don't vibe-code into production if a revert takes more than 15 seconds.
- Don't use a Mac as a parallel agent box.
- Acknowledged costs and risks: possible ToS violations and bans; Codex reset timing; context-switching costs are reduced but not eliminated ("we have just made it easy to see which context needs your attention", 40:24); local CI saturating the machine.

## 11. Open questions he leaves unanswered

- His actual proxy fork and its routing, affinity and WebSocket patches aren't shown or linked. The dashboard "won't look anything like this" when you set it up yourself.
- He doesn't show the matching Claude data-sharing setting.
- He doesn't show the contents of the `babysit-pr` and HTML-mocks skills or the "merge if conditions" criteria.
- His legal reading (personal plan terms "effectively identical" to Team plans) and his figures ($8k/$12k of tokens, 95% margins, the 40% 5-hour math) are his own assertions.
- The Opus 5.5 insert says the multi-account proxy may now be unnecessary. That undercuts a large part of section 2.
- How he handles secrets and permissions: threads run with "Full access" *(visual)*.

## 12. Notable short quotes

- "Threads are not histories… Threads are tasks. They're to-dos." (39:41)
- "Agents can be multi-threaded. Humans are single-threaded." (45:23)
- "You save your tokens and your brain if you give the agent the problem instead of the solution." (34:22)
- "If undoing a bad change takes more than 15 seconds, you probably shouldn't be vibe coding at all yet." (31:15)
- "There are few worse uses of your time than watching an agent as it works." (49:46)
- "I am not saying you should stop thinking." (33:55)

---

## Accuracy notes

- **Model:** every per-segment video analysis was produced by **Gemini 3.8 Flash**, not Gemini 4 Argon. Argon only orchestrated: it split the video into 23 three-minute clips and pulled in the YouTube caption track.
- **Transcript:** the transcript is built from YouTube's caption track plus Gemini's transcription. Likely mis-hearings include "Soul" (probably Sol), "Grok 4/7" (Grok 4.7) and "Tibo" (the Codex lead's nickname).
- **On-screen details:** these are Flash's reading of the frames and contain inconsistencies:
  - account counts differ between segments
  - the same PR shows up with different numbers
  - model labels are sometimes guessed ("Claude 3.5 Sonnet")
  - a tweet date is read as 2025

  Treat exact UI strings and numbers marked *(visual)* as approximate.
