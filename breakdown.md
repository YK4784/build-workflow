# Breakdown: Theo, "If you have a Claude sub, watch this"

- **Video:** https://youtu.be/D8PikZ1KhUo by Theo (t3.gg, `@t3dotgg`). Uploaded 2026-10-02; 1:06:36 long.
- **Titles inside the video:**
  - The Excalidraw "slides" are titled *Tokenmaxxing like it's 2027*.
  - The cold open (00:10) shows a staged YouTube page for this same video under a working title, *Real world guide to tokenmaxxing* (1:05:18, "2 days ago"). It's a mock-up, not an older upload.
- **When it was filmed:** almost all screen footage comes from a Twitch stream on **Friday, Sep 11, 2026**, about 5 to 6½ hours into the session, roughly 8:20–9:35 PM local time.
  - Evidence:
    - the menu-bar clock reads "Sep 11 20:29"
    - Tibo's reset post is dated 8:20 PM, Sep 11
    - the snooze-menu times fit
    - the Twitch session timer runs from 5:10 to 6:21 across the video
  - Edited in around the stream footage: a studio cold open and sign-off, a separately shot sponsor read, a "from the future" disclaimer pickup (14:41), and an Opus 5.5 pickup (19:36) recorded over Anthropic's Opus 5.5 page, dated **Sep 22, 2026**.
  - The stream was tightened with many jump cuts.
- **Bias:**
  - Theo's company makes T3 Code, the tool the workflow is built around. Maria and Julius work on it.
  - Parallel sponsors the video. He calls Blacksmith and Depot "partners", and mentions unnamed "AI code review sponsors".
- **Labels:**
  - *(screen)*: visible in the video
  - *(said)*: spoken only
  - *(inference)*: the analyst's reasoning
  - **His claims are his own**; they weren't independently verified.
  - Timestamps point into the video. See "Sources and reliability" at the end.

---

## 1. Section map

| # | Time | Section | What happens |
|---|---|---|---|
| S01 | 00:00–05:20 | Cold open, sponsor, agenda, critics | Hook: "How many agent threads do you have running right now?" (the bar is five). Swaps coffee for a Corona. 30+ Claude accounts; one friend banned twice, temporarily. Parallel ad. Five-part agenda. Five pre-empted "asshole comments". |
| S02 | 05:20–12:41 | **Part 1: Getting more tokens** | API is 1:1; subs are about 1:40 (Claude) and 1:60 (Codex). Fable vs Mythos pricing. Codex resets. Turn off training. API only for user-facing traffic. |
| S03 | 12:41–17:24 | **Part 2a: Why a proxy** | Ban-avoidance rules (spoken only). Disclaimer pickup. CLI Proxy API introduced. Why only Claude and Codex subs are worth it. A Codex reset is announced live. |
| S04 | 17:24–22:03 | Part 2b: Dashboard and routing | Tour of his "CPAMC" dashboard. Route traffic to the account that resets soonest. 5-hour vs weekly math. Opus 5.5 insert. WebSockets and affinity. |
| S05 | 22:03–29:08 | Part 2c: Tailscale, fleet repo, resets | The Tailscale URL, no API key, the private `fleet` repo, the "two variables", the Claude-only rule, how resets work, the "gifted $4,000" mindset. |
| S06 | 29:08–33:10 | **Part 3a: Using tokens well** | Spend tokens to care less. De-risk both sides of the merge button. The 15-second revert rule. Netflix rant. |
| S07 | 33:10–38:35 | Part 3b: Problem, not solution | Bring the agent in early and give it the problem. Its failure is a difficulty signal. Let it own the whole path. |
| S08 | 38:35–44:42 | Part 3c: T3 Code workflow I | Threads as to-dos. Settle, auto-settle. The Run-on machine picker. Two dictated feature requests. ⌘Enter. |
| S09 | 44:42–50:03 | Part 3d: T3 Code workflow II | Load balancing. "Humans are single-threaded." A how-hard probe, then build + PR + test env, then `babysit-pr`. Worktrees, snooze, dimmed rows. |
| S10 | 50:03–55:19 | **Part 4a: Using tokens poorly** | Malware rant. Tokens instead of brain. One sidebar across four machines. `npx t3 connect`. "Where did I leave my keys." |
| S11 | 55:19–59:05 | Part 4b | 49-subagent side-project audit. Live inbox triage. His real Sep 8 sidebar. |
| S12 | 59:05–1:06:36 | **Part 5: Using tokens while sleeping** | An old Linux box. Hetzner vs GMKtec. btop on `alvin`. Avoid Macs. CI options. Close. |

YouTube's own chapter markers are partly off by one:
- "Getting more tokens" (2:43) actually covers the agenda and critics.
- "Accessing tokens effectively" (5:23) is Part 1.
- "Practical token management" (12:41) is Part 2.

## 2. Thesis

Claude and Codex subscriptions buy roughly 40–60× more inference than the same money spent on the API. So optimize for throughput, not token efficiency:
1. Stack subscriptions.
2. Hold every login in **one proxy on one residential IP**.
3. Let every machine you own reach it over **Tailscale**.
4. Run many agent threads in parallel, one worktree each, mostly on always-on boxes rather than your laptop.

Each thread should own the whole path from "I just heard about this problem" to "PR ready to merge", and most tokens should go to verification. Your job becomes triaging finished threads like an email inbox. He describes the result as "100 plus PRs a day … part-time" (03:18), and adds: *"The point here is not to give you the exact formula to copy."* (03:28)

## 3. Part 1: Getting more tokens (05:20–12:41; detour 15:46–17:24)

- **On the board** *(screen)*:
  - `$200 on Claude API -> $200` (struck through)
  - `$200 Claude sub -> ~$8000 in (total) tokens (only $4000 of Fable)`
  - `$200 Codex sub -> $12,000 in tokens`
  - `Fable costs: $10/m in, $50/m out`

  Nothing else he says in this part is written down.
- **The $100 Claude tier:** half the total allowance but a quarter of the 5-hour limit, so it's hard to use up. Buy $200, use it, make money from what you build, reinvest.
- **Codex pool:** Astra and the cheaper Sol share one pool.
- **Fable is already discounted.**
  - *(screen)* Anthropic's Project Glasswing page quotes Claude Mythos Preview at `$25/$125 per million input/output tokens`.
  - He calls today's price "almost 70% cheaper". **The on-screen numbers give exactly 60%.**
- **Unsourced claims** *(said)*:
  - API margins of about 95%, from "napkin math" by people he knows
  - Anthropic rents compute from SpaceX
  - "1 to 40" subsidization; mentally double the numbers
- **Codex resets** *(said)*:
  - Tibo handed out "14 resets in 30 days", which doubles a maxed-out Codex sub to about $24K.
  - New $200 Codex signups are paused. Neither claim is shown.
- **Turn off training.**
  - He says to do it in Codex: Settings → Data controls → "Improve the model for everyone" → off. He says a personal plan's terms then match a team plan's.
  - *(screen)* What's shown is the **ChatGPT** app, with the setting already `Off`; it's never clicked.
  - The Claude Code equivalent isn't shown.
  - *"Every dollar you spend on API is 80 to 90 cents you've thrown away."* (11:28)
- **More accounts; API for user-facing traffic.** Prompts from you, your agents or your codebase are fine on subs. Serving public users from subs breaks the rules, and "you deserve your ban".
- **Detour: only Claude and Codex subs are worth stacking.**
  - Cursor, OpenCode and T3 Chat subs are far less subsidized. His guess is that Cursor gets "30 to 50 at best percent off", against subscribers' 95–98%.
  - Grok "cannot stay coherent for as long yet".
  - Chat posts `RESET ANNOUNCED`, and he opens **Tibo's (@thsottiaux)** post: "Hi Astra users", quality fixes, and "a reset is also landing by midnight today" (8:20 PM · Sep 11, 2026).
  - His theory: Friday-night resets are meant to be burned before Monday's enterprise demand.

## 4. Part 2: Accessing your tokens (12:41–29:08)

**Ban-avoidance rules** *(spoken only; the agenda slide stays on screen)*:
- Swapping logins by hand doesn't scale, and Claude Code's login "breaks every two to three days".
- **No signing in to Claude Code or Codex on a VPS**, especially Claude Code. Anthropic is aggressive toward server IPs (AWS, Hetzner) because of resale and distillation risk.
- **No VPN**, and no cloud you serve traffic from.
- **Don't send traffic from many computers at once.**
- **Send everything out through one residential IP.**
- **Pickup at 14:41:** this may break the terms of service and get you banned; don't hold him liable. Keep Google accounts out of it.

**The proxy** *(screen: "CPAMC · CLI Proxy API Console", in the Helium browser at `bb-1.porpoise-micro.ts.net:8318/management.html#/quota`)*:
- **What it does:** CLI Proxy API holds your Claude and Codex logins, keeps them alive, and exposes one endpoint that Claude Code and Codex point at.
- **Lineage:** his version is heavily forked from VibeProxy. Restyling yours to match is "your first token maxing task": hand an agent a screenshot, ideally using Fable.
- **Inventory:**
  - "10 credentials · 10 loaded": Claude 5 (all "Max"), Codex 3 ("Pro 20x"), xAI 1, Kimi 1, Antigravity 0
  - **Percentages show quota remaining**, and the card totals are sums of the rows. Claude weekly Fable is at 409% of 500%. Codex is nearly drained at 17% of 300%, with 2 + 3 + 3 = **8** manual resets.
- **Routing:** change the default even spread so it burns first the account whose weekly limit resets soonest.
  - The exception: if you keep hitting 5-hour limits, "slow down".
  - His math is that 100% of the 5-hour window on the 20x plan equals 40% of weekly Fable, or 20% of the full weekly limit. The on-screen rows confirm the 2:1 Fable-to-total ratio; the 5-hour figure can't be checked.
  - The grayed "7-day limit" column is the "Opus bucket from hell".
- **The Opus 5.5 pickup (19:36):**
  - Opus 5.5 "behaves very similarly to Fable 5.1".
  - On one sub the limits are hard to hit, so "you might not need five to 10 Claude subs anymore", and perhaps not even the proxy.
  - He calls Opus 5 "a useless dumpster fire".
- **Two more changes** *(spoken only, no settings shown)*:
  - Enable **WebSockets for Codex**, which he says cuts round-trip time a lot.
  - Keep **session and account affinity.** Prompt caches belong to an account, so switching per prompt or per tool call forces new cache writes. Watch your cache read/write numbers, or just ask the agent.

**Tailscale, with no auth:**
- `bb-1` is his Framework desktop at home and `porpoise-micro.ts.net` is his tailnet. The port is 8318; the captions mis-hear it as "4318".
- There's no API key, because only devices on his tailnet can reach it. Adding a key once "broke my inference on everything".
- *(screen)* The Config panel shows `127.0.0.1`, `8318` and `No API keys`.

**The `fleet` repo** *(screen, VS Code)*:
- **What it is:** a private repo describing every machine: `AGENTS.md`, `CLAUDE.md`, `COMPUTERS.md`, `HOW_TO_SET_UP_A_BOX.md`, `VIBEPROXY.md`, `complete-setup.sh`, `TODO.md`, and others.
- **Runbook "Target State":**
  - a stable hostname and SSH
  - Tailscale with MagicDNS
  - key-based SSH with `BatchMode`
  - a `main` tmux session in the machine's identity color
  - `rg`, `fd`, `jq`, `tmux`, `btop`, Node/Bun, Python and build tools
  - Codex and Claude Code installed
  - synced `CLAUDE.md` and skills
  - `ccusage`
  - the machine registered in `COMPUTERS.md` and the dashboard

  **No visible item mentions the proxy**, though he says the boxes use it.
- **Identity table:** 11 machines, including **BB-1** (orange), **cup2** (a Netcup VPS) and **alvin** (an Advin Servers VPS with the "same CLI and proxy setup as cup2", and "T3 Code setup excluded"). So he *does* run agents on VPSes; they route through the home proxy instead of signing in themselves.
- **Onboarding a new box** *(said)*:
  1. Set up SSH.
  2. Open the fleet repo in T3 Code and say: "here's a new box, here's the SSH key, set it up the way I like".
  3. Accept the Tailscale approval when it pops up. No approval page is shown.
- **Result** *(said)*:
  - "all five of my Claude accounts and all four of my Codex accounts" go out through one residential IP, and "it is impossible for Anthropic or OpenAI to know".
  - *(screen: 3 Codex.)*

**Pointing the tools at the proxy:**
- "It will swap two variables in the configs." Let your agent do it. The variables are **never shown**.
- He expects it to keep working because Bedrock customers need custom endpoints. He says the Codex app shows your proxy in a corner (not shown).
- A second install with its own home directory and command keeps a stock setup available.
- **Hard rule:** *"Do not, under any circumstance, use this to use your Claude Code sub in something other than Claude Code"* (25:53). Other models *inside* Claude Code are fine.

**How resets work:**
- **Codex resets restart the weekly window.** That causes pacing problems: every account can end up about 6 days from a reset.
  - **Banked** resets can be clicked any time.
  - **Immediate** resets land off-peak, on Friday and Saturday nights.
  - He predicts subsidized use will get pushed toward off-hours.
  - His tally is "10" resets; 8 are on screen.
- **Claude resets refill only the percentage; the reset date stays.** So when one lands near your natural reset, "turn on the furnace".
- **The mindset:** leftover quota at reset is money lost. *"Think of this as you've been generously gifted $4,000."* He points at an account he says resets "1 p.m. tomorrow". *(screen: 09/13, about 40 h away. A different account resets tomorrow.)*

## 5. Part 3: Using tokens well, the principles (29:08–38:35)

- **Context:** this builds on his other video about coding one-handed after hand surgery. That means no Cmd+Tab, not watching threads, and spending less time at the desk.
- **The guiding question:** *"how can I use more tokens to care less about this?"* How early can the agent start, and how long can it run before you have to look?
- **De-risk both sides of the merge button** *(the canvas shows only a `Merge` box; none of these numbers are written)*:
  - **Before merging:** about 10–15% of his tokens go to coding and 85–90% to verifying. Pushing bad PRs from 5% down to 1% means much less attention per PR.
  - **After merging:** catch or revert fast. *"If undoing a bad change takes more than 15 seconds, you probably shouldn't be vibe coding at all yet."* (31:30)
- **Netflix rant:** chatter `snekwrangler` likens it to binge-watching Netflix ("Burning tokens doesn't inherently create value"). He mocks the analogy but doesn't answer the "no work to do" point.
- **Bring the agent in when you start thinking.**
  - Ask whether there's a stupid-simple fix; he once lost three weeks to a problem an agent solved at once.
  - *"I am not saying you should stop thinking."* (34:05)
  - **Give it the problem, not your solution.** For a T3 Code bug, hand over the screenshot and say "fix it".
  - **If the agent fails, the problem deserves your own thought.**
  - It's like managing a team.
  - "don't stack subs until you're making money."
- **Let the agent own the whole path** from problem to merge, eventually merging on its own. Your job becomes talking to users, plus SRE. *(screen: the boxes `Problem → Knowing what you want → Merge`.)*
- **Chat:**
  - `Cathadan` pushes back that the thinking itself changes you; he calls them "Dan". Theo's answer: think about the problems agents *can't* solve.
  - He agrees with chatter `ryanisbliss`: "dont outsource thinking, scale it".
- **Expect hour-plus runs** (hypothetical): 30 min to build and test, a PR, 15 min of AI review, 10 min of fixes, another review. Spend that time prompting other threads.

## 6. Part 3, continued: the T3 Code workflow (38:35–50:03)

He says alternatives "suck when you have more than three threads going" (38:38).

**The loop as demonstrated:**
1. **Threads are to-dos.** *"Threads are tasks. They're to-dos."* (39:44)
   - **Settle** finished threads (hover a row → `✓ Settle`) and end the day with every thread gone or running.
   - Context switching is only made visible, not cured.
   - *(screen)* Auto-settle runs on PR merge and after **7** days of inactivity. He says the default is 3. New activity un-settles a thread.
2. **Start a thread fast.** ⌘⇧O opens a project picker. He **dictates** the prompt.
   - Pickers: `Claude Fable 5.1 · High · 1M · Full access`.
   - The default is `New worktree · From origin/main`.
3. **Choose where it runs (tip 1).**
   - **Run on** lists `Theo's MacBook Pro`, `alvin`, `bb-1`, `cup2`, `leftbook` and `ProMini`.
   - Never pick a laptop you're about to close. Use the Linux boxes by default and the Macs for mobile work or computer use.
   - **Load balancing** exists ("Automatically balance load", "for new threads in shared projects"). *(screen: off.)*
4. **Write a problem plus an escape hatch.**
   - Example (43:09): redesign the Connections device list.
   - The structure: a screenshot, two numbered problems, candidate fixes, then:
     - if it's "simple enough … go do it and send me a screenshot"
     - if unsure, "make me a few mocks using my HTML skill"
5. **Send with ⌘Enter (tip 2).** *(screen: "✓ Started in background")* You stay in the composer.
6. **Probe first when you're not committed.** Ask "how hard would it be?" and drop it if there's friction. Ignore the model's time estimates.
7. **Put the whole end state in one prompt.** Build it, file a PR, spin up a Tailscale environment to try, and "babysit this PR".
   - The goal: *maximize the chance that the next time you check that thread, you're ready to merge* (47:08).
   - Optionally say "you can merge if …". Merged PRs auto-settle, and he guesses half his threads close without him reading the final message. *(Merge conditions aren't demonstrated.)*
8. **Don't watch.** *"there are few worse uses of your time than watching an agent as it works"* (49:45).
   - Working rows are dimmed. Check only when a thread says Done or Input.
   - Snooze offers 1 h / 3 h / Tomorrow / Next week.
   - Models now sort out worktree and branch collisions themselves.

**What happened to the threads he started** *(screen, followed across sections)*:

| Thread | Outcome |
|---|---|
| Add Pending Message Queue and Steer (dictated 41:12, on `alvin`) | Still "Working" at 13, 18 and 28 min. No result shown. |
| Clarify Device Disconnect and Removal (⌘Enter at 44:21) | Took the escape hatch: "I made mocks instead of changing code directly". Found Disconnect and Remove are the same action, and offered variants A/B/C. Still waiting for his choice at the end. |
| Stream Completed Paragraphs Earlier | The "how hard?" answer was "About a half day". The bundled build + PR + environment prompt **took 7m 20s** (PR #11062). The babysit request made the agent call the **`babysit-pr`** skill itself. Then: "All four bot findings were real. Fixed and pushed." |
| Prioritize Abandoned Side Projects (Sep 4, GPT-5.6-Sol Ultra) | 16m 48s and 49 subagents. Covered 441 repos and 92 worktrees. Picks: QuickPic, Ideas Manager, Skillpad. Settled live. |
| Add Context Usage Breakdown (PR #10419) | The agent reported "Nothing left on my side". He closed the PR and dropped the thread anyway. |
| Improve T3 Code Title Generation (GPT-6 Astra) | He asked where the PR stands, expecting it to fail ("mostly out of Astra"). Outcome not shown. |

**T3 Code features visible on screen:**
- one sidebar for every machine, grouped by git origin, with machine, model, branch, PR and status shown on each row
- Settle and Snooze, plus the auto-settle settings
- Run on, worktree-per-thread, background send
- Settings → Connections: Tailscale HTTPS, T3 Connect, Remote environments (Remove appears only on a failing machine), Load balancing
- `T3 Code (Nightly)`, build `0.0.41-nightly.20260908`
- Planned: the queue/Steer feature (filed live) and Orchestrator V2 (Julius)

## 7. Part 4: Using tokens poorly (50:03–59:05)

- **Malware rant** (reacting to chatter `loresayer`): *"If you think your agent is more likely to install malware than you are, then you are dumber than your agent."* (50:32)
- **Tokens instead of your brain** *(spoken only)*:
  - decode a teammate's PR
  - ask an agent what Julius changed instead of interrupting him
  - triage your own PRs
  - ChatGPT finds an email across five inboxes
  - Codex works through your browser for 30+ minutes to collect medical records
  - meanwhile, fire off more prompts
- **One sidebar, many machines** *(screen)*: 10 threads across `leftbook`, `alvin`, `bb-1` and "Theo's MacBook Pro", mostly on Claude Fable 5.1. He says they're all on the phone app too.
- **Connecting machines:**
  - The free tier allows 3 devices without Tailscale.
  - `npx t3 connect` goes through T3's relay; `npx t3 serve` (plus `--tailscale`, spoken only) connects directly, with no T3 servers.
  - *(screen)* He runs `npx t3 connect` **locally**, not over SSH. It installs `t3@0.0.40` and prints "cloudflared 2026.5.2". It also printed his email ("email leak, great"), which the edit covers. No sign-in link appears.
  - Or have your agent add T3 Code to the fleet setup, which he calls "kind of risky".
- **The "where did I leave my keys" test:** if what you ask agents doesn't feel silly, "you're not pushing the limits".
- **Burn expiring quota on throwaway prompts:** the side-project audit above. *"I feel bad when my limits reset and they weren't at zero."*
- **Live triage:** settle, kill, dictate status/PR/babysit follow-ups into old threads, and leave running threads alone.
- **"What my sidebar looks like when I'm actually working"** *(screen: `SCR-20260908-ftgz.jpeg`, the same image the cold open animates)*:
  - 10 "Working" plus 1 "Monitoring". He says it all ran on five Claude subs with usage to spare, and that he reviewed everything the next morning.
  - **Only 4 of the 10 timers are at 20 minutes or more**, against his "12 plus threads … at least 20 minutes". 4 of the 11 rows show OpenAI/Codex icons.

## 8. Part 5: Using tokens while sleeping (59:05–1:06:36)

- **Move dev work off your laptop:** take an old computer and install Ubuntu, Tailscale and the CLI proxy (for the residential IP). Connect it to T3 Code and fire work at it from anywhere.
- **Minimum hardware:** a free old PC with at least 8 GB RAM and 4 cores. Later he loosens this to "4 to 8 gigs" and an "okay-ish chip". Try Facebook Marketplace.
- **VPS sarcasm** *(screen: his tweet, Aug 29, 2026)*:
  - Hetzner CPX51 (16 vCPU / 32 GB): "$275/month to rent".
  - GMKtec K8 Plus (Ryzen 7 8845HS, 32 GB + 1 TB): "$759 to own (often on sale for $700)".
  - Buying wins within about three months, and server IPs risk bans, so there's "pretty much no reason" for cloud servers unless you're grandfathered into a good deal. *(Yet `alvin` and `cup2` are VPSes; he says he got alvin "for a good deal".)*
- **Agents barely use CPU** *(screen: btop on `alvin`)*: he says six-ish threads on 32 cores, "rounding to 0%".
  - btop shows **24** cores (an EPYC 7B13 VM) at 0–1% total CPU, and 125 GiB RAM.
  - **4** `claude` processes are visible.
  - He says a box draws 60–80 W at worst.
- **Avoid Macs for parallel agents:** he blames macOS's file system and "even shittier security policy". Use Linux.
- **CI is the edge case:** local Rust builds can saturate the cores. Move CI to GitHub, Blacksmith or Depot, use a separate box, or queue the runs. *"Burn your brain and your tokens to solve the problem."*
  - Maria (`maria_rocks`) types "OMG blacksmith cli".
- **Posts:**
  - Maria (`@maria_rcks`) shares Discord user `steven.t`: "please make T3 a less productive experience so that I burn fewer tokens".
  - Her "REMOTE WORK IS SOO GOOD" post, with a Codex Pro 20x card at 64% weekly use. He calls it a DM; the public post is what's shown.
- **Close:** the fun is the *new* engineering problem: CI timing, core usage, the same task eight times on one box. Start 3 threads before dinner, check from your phone while skating. *"get as many of these tokens out as you can before the subsidization ends, if it ever does."* (1:06:15)

## 9. Said vs. shown

| Time | He says | The screen shows |
|---|---|---|
| 08:05 | Fable is "almost 70% cheaper" than Mythos Preview | $10/$50 vs $25/$125 is **60%** |
| 11:03 | Turn off training "in Codex" | The **ChatGPT** app, already **Off**, never clicked |
| 13:30–14:41 | The ban-avoidance tips | No slide; spoken only |
| 18:27, 28:23 | An account resets "1 p.m. tomorrow" | 09/13 13:00, about 40 h away; another account resets tomorrow |
| 19:36 | Filmed "a few days ago" | Stream Sep 11; Opus 5.5 page Sep 22, so at least 11 days |
| 23:54 | The boxes are set up to use the proxy | The runbook's Target State has no proxy item |
| 24:29 | Five Claude, **four** Codex accounts | Dashboard: Claude 5, Codex **3** (+ xAI, Kimi) |
| 24:52 | "Swap two variables"; Codex shows the proxy | Neither is shown |
| 26:56 | 10 Codex resets | **8** on screen (2 + 3 + 3) |
| 30:40–31:30 | 10–15% / 85–90%, 5%→1%, 15 s | None of it is written; only a `Merge` box |
| 36:52, 37:33 | "Dan"; "Don't outsource thinking, scale it" | Chat user **Cathadan**; the line is **ryanisbliss**'s chat message |
| 41:57 | He runs nothing on this MacBook except fleet management | The side-project audit ran on "Theo's MacBook Pro", and new threads default to it |
| 44:50 | Load balancing spreads "across all of the servers" | The setting says "shared projects", and it's **off** |
| 47:31 | Let the agent merge under conditions | Not demonstrated |
| 53:44–54:07 | SSH in, run `npx t3 connect`, click the link; "don't have to install anything" | Run **locally**, no link, and npx installs `t3@0.0.40` |
| 57:26 | Five Claude subs did "all of this" | 4 of 11 rows show OpenAI/Codex icons |
| 58:09–58:23 | "12 plus threads" running 20+ min | 11 rows; **4 of 10** timers at 20 min or more |
| 1:00:15 | A "$700" box | "$759 to own (often on sale for $700)" |
| 1:01:30–1:01:43 | "six threads" on "32 cores" | **4** `claude` processes, **24** cores |
| 1:05:48 | A DM with Maria | Maria's **public** X post |

## 10. Tools, models and people

- **Token sources:** Claude subs ("Max", $200) through Claude Code, and Codex subs ("Pro 20x", $200).
  - Models: Fable 5.1, Opus 5 / 5.5, Claude Mythos Preview, GPT-6 Astra, GPT-5.6-Sol.
  - Dismissed: OpenCode, T3 Chat and Cursor subs, Grok, Gemini. Kimi and xAI are in the dashboard.
- **Infrastructure:**
  - CLI Proxy API (his "CPAMC" fork of VibeProxy)
  - Tailscale (MagicDNS)
  - the `fleet` repo
  - Helium browser, cmux, VS Code, btop, tmux, `ccusage`, `gh`
- **Workflow:**
  - T3 Code (desktop and mobile) and T3 Connect (`npx t3 connect` / `serve`)
  - skills: `babysit-pr`, and an HTML-mocks skill
  - review bots: CodeRabbit, Macroscope
  - CI: Blacksmith, Depot, GitHub Actions
- **Machines:**
  - Theo's MacBook Pro, leftbook and ProMini (Macs)
  - bb-1 (a home Framework desktop that hosts the proxy)
  - alvin and cup2 (VPSes)
  - zbook, TheoRoom (Windows) and others in the runbook
- **Sponsor (01:27–02:42):** Parallel, an agent web-search API.
  - Live test: "parallel fast" took 1.12 s against "openai + luna" at 6.12 s, on one query.
  - Also Monitor, Responses and Extract, and an MCP server.
  - "5,000 requests per month for free" and "Up to $80 in credits*", at soydev.link/parallel.
- **People:** Tibo (@thsottiaux, Codex); Maria (built load balancing); Julius (Orchestrator V2); steven.t; chatters Cathadan, ryanisbliss, snekwrangler, strawman_twitch, loresayer, smeeglestoy.

## 11. Things he says not to do, and the risks he admits

- **Don't:**
  - serve user traffic from subs
  - sign in on a VPS, VPN or datacenter IP
  - spread traffic across IPs
  - use a Claude sub outside Claude Code
  - involve Google accounts
  - stack subs before you earn
  - buy the $100 Claude tier
  - let the proxy switch accounts per prompt
  - vibe code if a revert takes more than 15 s
  - hand the agent your solution
  - watch threads
  - leave long work on a laptop you'll close
  - use a Mac as the agent box
- **Admitted risks:**
  - terms-of-service violations and bans
  - the Codex reset-timing trap
  - context switching is only made visible, not solved
  - subsidies may end
  - the Opus 5.5 pickup suggests the multi-account proxy may no longer be needed

## 12. Open questions

- His proxy fork, its routing, WebSocket and affinity patches, and the "two variables" are never shown or linked.
- What the `babysit-pr` and HTML-mocks skills contain, and what "merge if …" criteria would look like.
- The missing fourth Codex account, and "Auth Files 11" vs "10 credentials".
- How the tailnet reaches a proxy bound to `127.0.0.1` (Tailscale Serve, probably).
- Whether all of `alvin`'s and `cup2`'s traffic really goes through bb-1.
- His figures are all his own assertions: margins, 1:40, "effectively identical" terms, 14 resets in 30 days, 100+ PRs a day.
- Security: every thread runs with "Full access", and one agent-made test URL showed a pairing token on stream.
- Whether he says "Dan" or "Cathadan"; that needs the audio.

## 13. Caption fixes that matter

| Captions | Correct | | Captions | Correct |
|---|---|---|---|---|
| selective.link | soydev.link | | RGFDJQ | `rg`, `fd`, `jq` |
| Soul | Sol | | helium | Helium browser |
| Grok 47 | Grok 4.7 | | my HTML scale | my HTML skill |
| Astro | Astra | | five coders | vibe coders |
| off (servers) | auth | | news feature | snooze feature |
| Claude Coder Codex | Claude Code or Codex | | Well, subtle | Well, settle |
| micro.ts.net, 4318 | porpoise-micro.ts.net, 8318 | | GMK tech | GMKtec |
| reset T | reset Tibo | | Stephen | steven.t |
| common questions and comments | Common questions/asshole comments | | Mac OS is a show | censored "[shit]show" |

## 14. Lines worth remembering

- "How many agent threads do you have running right now?" (00:00)
- "Every dollar you spend on API is 80 to 90 cents you've thrown away." (11:28)
- "If undoing a bad change takes more than 15 seconds, you probably shouldn't be vibe coding at all yet." (31:30)
- "You save your tokens and your brain if you give the agent the problem instead of the solution." (34:30)
- "Threads are tasks. They're to-dos." (39:44)
- "Agents can be multi-threaded. Humans are single-threaded." (45:20)
- "There are few worse uses of your time than watching an agent as it works." (49:45)
- "You don't need a lot, you just need enough." (1:01:51)

---

## Sources and reliability

This document merges two independent analyses.

**Pass 1: Gemini 3.8 Flash.** It produced a cleaned transcript plus notes on 23 three-minute segments.
- It is **reliable for what Theo says.** None of its 55 breakdown-level claims were wrong, though 12 were only partly right.
- It is **unreliable for what's on screen.** About 25% of its per-segment visual claims were wrong, and another 19% only partly right. The errors concentrated in dense UI, and they often echoed his speech rather than the screen. Examples:
  - an invented dashboard ("18–19 credentials", "Codex 6", percentages read as usage)
  - post dates of 2024/2025 instead of 2026, and a wrong handle for Tibo
  - made-up chat usernames
  - downgraded model labels ("GPT-5 Astra", "Opus 4.5", "Fable 4.1")
  - wrong PR numbers
  - a menu that never opens
  - the cold-open page called "his previous video"
  - alvin called a home box
  - btop specs taken from his speech (32 cores, 6 processes)

  Its transcript also swapped "Cursor" for Astra at 27:16.

**Pass 2: Claude Opus 5.5.** Twelve agents each watched one section in full, using one 1080p frame for every second, 2-second contact sheets, and 4K crops for small text, alongside the auto-captions. They worked without access to pass 1. A thirteenth agent then audited 420 of pass 1's claims against the frames.

**How conflicts were resolved:** in favor of the frames. Every correction is already reflected above.

**What was left out:** secrets and personal details visible on screen (a pairing token, private share links, chat history, an email address). No verbatim transcript is included; the content is summarized, with short quotes.
