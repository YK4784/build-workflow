# Chunk 08 (24:00 - 27:00) [model: gemini-3.8-flash-tiered]

Here is the comprehensive report analyzing chunk #08 of Theo's video ([24:00]–[27:00]):

---

## 1. TRANSCRIPT

**[24:00]** So, when I get a new machine, step one: I set up SSH. Step two: I go to this repo, I open up Claude or Codex or, in my case, usually T3 Code, and I say, "Look, here's a new box. Here's the SSH key. Go set it up the way I like."

**[24:14]** And in not very much time, I'll all of a sudden have a page open in Helium for a Tailscale approval. And I go, "That was probably my agent running." I blindly hit accept, and now I have the machine set up, and it can do inference on these other boxes easily.

**[24:30]** So, now I have what I needed. I have one machine on my home network going through a residential IP address that all five of my Claude accounts and all four of my Codex accounts go through. And all my machines all around the fucking world connect to that over Tailscale, and it is impossible for Anthropic or OpenAI to know that I'm using them for servers.

**[24:50]** And setting this up in Claude Code and Codex is trivial. It's so trivial that I'm not going to tell you how; I'm going to tell you to tell your agent to do it. It will swap two variables in the configs and you're done.

**[24:59]** Thankfully, both Claude Code and Codex have to work with API endpoints because they're being used so heavily with companies that are doing all their inference through Bedrock on AWS, which means they need to put a URL in. So this will work indefinitely. It would be bad for them if it didn't.

**[25:14]** In fact, the Codex desktop app handled this poorly, and enough people on AWS complained when Bedrock happened that they fixed it. And now, if you're using Codex with this setup, not only does it work great, it'll even show you in the corner the name of your proxy. It's pretty legit.

**[25:27]** And if you're skeptical, or you really, really want to have your normal install with a normal auth, you can still do that. And you can make another instance of Codex or Claude Code with a different home directory that has this configured, so you can have a different command for each.

**[25:42]** The other real cool benefit of this is if you do set it up, you get access to all the models that are in that setup inside of your Claude Code. Notice what I said there: inside of Claude Code.

**[25:54]** Do *not*, under any circumstance, use this to use your Claude Code sub in something other than Claude Code unless you really, really like dealing with Anthropic support and getting accounts banned all the time. You will be banned, you will be upset. I highly recommend you only ever use Claude models through your Claude subs in Claude Code over the proxy.

**[26:14]** One last thing I think is worth knowing about the setup because it catches me off guard every time: Anthropic resets work different than Codex ones. The difference is the dates.

**[26:25]** When Codex does a reset, it resets your weekly entirely. So, if your weekly was going to renew in a day or 10 minutes or whatever else anyways, your reset is now 7 days off. So when the reset Tibo just promised hits at midnight, all my accounts that are currently 3 days away from a reset will now be 7 days away from a reset.

**[26:44]** And this means you end up with a weird pacing issue where you can quickly get to a point where you're 6 days away from a reset across all your accounts, which really sucks. It gets kind of balanced out with the banked resets, which across my accounts, I have 3, 6, 7, 8—I have two more in my other...

---

## 2. ON-SCREEN VISUALS

### [24:00] – [25:14] VS Code Markdown Document (`fleet / HOW_TO_SET_UP_A_BOX.md`)
- **VS Code Left Explorer Sidebar**:
  - Folder `fleet`:
    - Folders: `.next`, `.tests`, `thoo-boxes` (expanded with `theo-macbook-pro`, `wsl`), `agents`, `agents.md`, `CLAUDE.md`, `.gitignore`, `complete-setup.sh`, `fleet.vibe-proxy.json`, `HOW_TO_SET_UP_A_BOX.md` (active), `install-xcode-26.0.sh`, `mac-mini-m4-pro-migration-plan.md`, `README.md`, `TAKEOVER_RESEARCH.md`, `takeover.sh`, `TODO.md`, `VIBEPROXY.md`.
- **Main Editor Tab**: `HOW_TO_SET_UP_A_BOX.md`
  - Outline / Breadcrumbs: `fleet > HOW_TO_SET_UP_A_BOX.md > # How to Set Up a Theo Box > ## Target State`
  - Visible markdown text:
    - *"This is the practical runbook for making a new computer feel like the rest of the fleet. It assumes the machine will be used for Codex, Claude Code, GitHub tmux sessions, and fleet-wide 'ccusage' reporting."*
    - Note mentioning: *"ComfyPCV2 is offline for now. ClawMINI is retired, and dev-box-1 is the target for the Prot3ni migration. Target retired retired mac Only when thos are ready for recovery or migration verification."*
    - `## Target State`:
      - Bullet points visible:
        - `Stable hostname and SSH target.`
        - `Tailscale installed, connected, and preferably using MagicDNS.`
        - `Public-key SSH from the primary Mac with 'BatchMode' working.`
        - `A local user account that matches the machine's identity color.`
        - `Git, GitHub CLI, 'rg', 'fd', 'jq', 'tmux', 'btop', Node/bun, Python, and build tools.`
        - `Codex and Claude Code installed.`
        - `'~/.claude/config.json' and the 'skills/universal' skills synced from this repo with hash-checking.`
        - `'ccusage' installed at the path recorded in 'COMPUTERS.md'.`
        - `The machine added to 'COMPUTERS.md', 'bin/ccusage/fleet', and the dashboard.`
- **Bottom Status Bar**: Shows branch `theo-browne`, sync status, and file cursor position `Ln 17, Col 18`.
- **Top Right Camera Inset**: Theo speaking with headphones and microphone.

### [25:15] – [27:00] Browser Tab: CPAMC Dashboard (`bb-1.porpoise-micro.ts.net:8318/management.html#quota`)
- **URL**: `bb-1.porpoise-micro.ts.net:8318/management.html#quota`
- **Header**: "CPAMC" (Claude Proxy Account Management Console), "bb-1 · porpoise-micro.ts.net:8318", battery / status indicators, reload, and full-screen controls.
- **Left Navigation**:
  - *Operate*: Dashboard, Gateway, AI Providers, Auth Files, OAuth Login
  - *Observe*: Quota Management (Active tab), Logs Viewer
  - *Control*: Config Panel, Plugins, Plugin Store, Management Center v...
- **Main View**: **Quota Management** table displaying connected subscriptions and limits:
  - **Claude Accounts**:
    - `claude-t-***...ccv.json` (Max: Pro 20x ($200)): Weekly limit: 7-day Fable 5, 100% (reset in 4 days); 5-hour limit: 100% (no reset pending); 7-day limit: 100% (reset 09/14, 13:00); Reset quota button.
    - `claude-t-***...gg.json` (Max: Pro 20x ($200)): Weekly limit: 7-day Fable 5, 88% (reset in 4 days); 5-hour limit: 100% (no reset pending); 7-day limit: 100% (reset 09/14, 14:00); Reset quota button.
    - `claude-t-***...gg-2.json` (Max: Pro 20x ($200)): Weekly limit: 7-day Fable 5, 100% (reset in 4 days); 5-hour limit: 86% (reset in 00:51, 23:50); 7-day limit: 100% (reset 09/13, 23:00); Reset quota button.
    - `claude-t-***...gg.json` (Max: Pro 20x ($200)): Weekly limit: 7-day Fable 5, 88% (reset in 4 days); 5-hour limit: 51% (reset in 00:01, 23:00); 7-day limit: 100% (reset 09/14, 15:00); Reset quota button.
    - `claude-t-***...con.json` (Max: Pro 20x ($200)): Weekly limit: 7-day Fable 5, 100% (reset in 4 days); 5-hour limit: 100% (no reset pending); 7-day limit: 100% (reset 09/14, 14:00); Reset quota button.
  - **Codex Accounts**:
    - `codex-asd456f-c17e-4021-...c9ev.pr...` (Pro 20x): Weekly limit: 17% (reset in 3 days, 18:00); Manual resets: 2 available (1 reset in 22 days, 09:00); Reset quota button.
    - `codex-t-***...gg-pro-1.json` (Pro 20x): Weekly limit: 17% (reset in 3 days, 17:00); Manual resets: 0 available (1 reset in 8 days, 09:00); Reset quota button.
    - `codex-t-***...gg-pro.json` (Pro 20x): Weekly limit: 17% (reset in 3 days, 18:00); Manual resets: 3 available (reset now); Reset quota button.
    - `codex-t-***...co-pro.json` (Pro 20x): Weekly limit: 0% (reset in 3 days, 18:00); Manual resets: 3 available (reset now); Reset quota button.
  - **Kimi Section** (partially visible below Codex):
    - `xmi-1-***...com.json` (Control): Weekly limit: 5 days; Monthly credits: $0.00 / $0.00 (renews 1st of month).

---

## 3. WORKFLOW & TECHNICAL BREAKDOWN

### Workflow Steps
1. **Automated Box Provisioning via Agent** ([24:00]–[24:29]):
   - Set up SSH on the target machine.
   - Open coding agent (T3 Code / Claude Code / Codex) in the `fleet` repository.
   - Provide the SSH key and instruct the agent to run the runbook (`HOW_TO_SET_UP_A_BOX.md`).
   - The agent sets up Git, tmux, Node/Bun, Python, build tools, ccusage, and Tailscale.
   - Theo approves the incoming device authentication in Helium browser for Tailscale.
2. **Centralized Residential Proxy Architecture** ([24:30]–[24:49]):
   - All external server/dev boxes across the world connect over Tailscale back to a single machine located on Theo's home residential network.
   - Outbound API/agent requests egress through this residential IP address to prevent Anthropic and OpenAI from flagging connections as data center/server abuse.
3. **Configuring Endpoints in Claude Code & Codex** ([24:50]–[25:26]):
   - Point the agent's base URL and API endpoints to the proxy URL (enabled natively by vendors because enterprise users route through AWS Bedrock).
   - In Codex desktop app, the proxy name displays directly in the corner.
4. **Isolating Environments via Home Directory** ([25:27]–[25:41]):
   - To keep an official auth setup alongside the proxied setup, create an alternate home directory (`HOME=/path/to/alt`) with custom config files for Claude Code/Codex.
5. **Managing Rate Limit Resets across Providers** ([26:14]–[27:00]):
   - Anthropic and OpenAI Codex handle manual/scheduled resets differently.
   - When a Codex reset is applied, it resets the full weekly window to 7 days from the reset moment, which can synchronize all accounts into an unfavorable multi-day cooldown.

### Tools, Models, CLIs, Services
- **T3 Code / Claude Code / Codex CLI**: AI coding agents used for development and system orchestration ([24:06], [24:50]).
- **Tailscale & MagicDNS**: Mesh VPN used to securely link all global machines to the residential proxy node ([24:18], [24:44]).
- **Helium**: Browser used by Theo for managing Tailscale authorization ([24:19]).
- **AWS Bedrock**: AWS service for enterprise Claude routing; the primary reason Anthropic supports custom API endpoints in Claude Code ([25:06]).
- **CPAMC Dashboard**: Custom web dashboard for managing multiple pooled Claude and Codex accounts, OAuth tokens, and tracking weekly/5-hour quota percentages and manual resets ([25:15]).
- **Kimi**: AI model/provider visible in the proxy quota dashboard ([25:56]).

### Concrete Practices, Rules of Thumb, Prompts & Configs
- **Prompt to Provision a Machine**: "Look, here's a new box. Here's the SSH key. Go set it up the way I like." ([24:10]).
- **Config Swapping**: Direct your agent to configure the proxy rather than doing it manually: *"It will swap two variables in the configs and you're done"* ([24:56]).
- **Separate CLI Commands**: Set up an alias/command pointing to a different `HOME` directory to easily switch between raw cloud auth and proxied multi-account pool ([25:34]).

### Tradeoffs, Caveats, Costs, Failure Modes & What NOT To Do
- **Strict Ban Warning**: **NEVER** route Claude Code subscription credentials into a generic third-party tool, IDE, or non-Claude Code interface ([25:54]–[26:07]). Anthropic aggressively detects non-Claude-Code usage and bans accounts without recourse.
- **Quota Alignment Trap**: Triggering Codex resets immediately sets the next reset date 7 days away from that exact moment, potentially aligning all fallback accounts to have the same prolonged downtime ([26:25]–[26:52]).

### Comparisons
- **Anthropic vs. OpenAI Codex Resets** ([26:19]–[26:44]): Codex weekly limits reset 7 full days from the moment of a triggered reset, altering the schedule, whereas Anthropic accounts reset on fixed interval cycles (e.g., rolling 5-hour and 7-day windows).

### Sponsor Segment
- *None in this segment.*

### Open Questions / Ambiguities
- Theo cuts off mid-sentence at [27:00] while counting his banked Codex resets across secondary accounts (*"I have two more in my other..."*), which continues into the next segment.

### Notable Verbatim Quotes
- **[24:44]**: *"All my machines all around the fucking world connect to that over Tailscale, and it is impossible for Anthropic or OpenAI to know that I'm using them for servers."*
- **[25:54]**: *"Do not, under any circumstance, use this to use your Claude Code sub in something other than Claude Code unless you really, really like dealing with Anthropic support and getting accounts banned all the time."*
