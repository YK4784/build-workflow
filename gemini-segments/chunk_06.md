# Chunk 06 (18:00 - 21:00) [model: gemini-3.8-flash-tiered]

Here is the detailed analysis of the video segment for chunk #06 (timestamps `[18:00]` to `[21:00]`).

---

### 1. VERBATIM TRANSCRIPT

**[18:00]** ...this. And if you want to change that, then congrats, you have your first token maxing task. Give it a screenshot of this, and tell it you want it to look like this, and it'll probably figure it out fine, especially if you use Fable instead of Astra.

**[18:12]** There is one other change you almost have to make, and I would argue these changes combined would be worthwhile if somebody creating a like real fork with an easier setup like flow. Because the other change you need to make is account prioritization.

**[18:27]** By default, the way CLI proxy works is it routes traffic to all of your accounts evenly, and it distributes across them, which sounds great until you look at my usage here, where you see I have one account that expires at 1:00 p.m. tomorrow, and I have another that expires in 4 days. Obviously, I want to burn as much as possible of the one that expires tomorrow, and not touch the ones that have another few days.

**[18:52]** The only reason you wouldn't want to do this is cuz you're constantly hitting 5-hour limits even with multiple accounts. And I can't believe I'm saying this in the token maxing video, but what I would say there is slow down a little, because a 5-hour limit gets you through 40% of your 7-day Fable. I've done the math, I know this one for a fucking fact, so please do not give me shit. I know for sure that 100% of the 5-hour on the 20x plan is exactly 40% on the 7-day.

**[19:18]** It's only 20% of your full 7-day limit, but there's a reason I have this column grayed out. This is the Opus bucket from hell. Ignore that right column, it doesn't matter. We only care about the 5-hour and the 7-day, and we really only care about the Fable 7-day. I often accidentally call my Claude accounts my Fable accounts, because Opus is a trash model and you should avoid it to the best of your ability.

**[19:36]** Sup nerds, less drunk future Theo here. Wanted to call out something that didn't exist when I filmed this a few days ago: Claude Opus 5.5. I'll be clear, all the advice in this video still applies, and Opus 5.5 behaves very similarly to Fable 5.1, so anything I say about Fable for the most part applies here, too.

**[19:53]** The big difference is you might not need 5 to 10 Claude subs anymore, because Opus 5.5 on just one sub, I have found pretty hard to like hit your limits with. So, take that as you will. Maybe you don't need as many subs to take advantage of these patterns now. You might not even need to set up something like the proxy I'm about to teach you about, but yeah, thought it was worth calling this out cuz 5.5 is really solid overall and has changed my way of using things. Opus 5 was a useless dumpster fire that I had to work around a lot. 5.5, pretty good model. Back to whatever drunk Theo was rambling about.

**[20:26]** Once you've got all of these signed in, and you've had one of your models go through and make these changes—changing the routing to optimize for which accounts have the next reset up soonest. And the other one I think is important is, by default, your Codex subs won't go through WebSocket.

**[20:44]** So there's a few changes you can make to fix that, which hugely increases performance just like the time passing messages back and forth goes down a ton. So make sure you have the WebSocket stuff working. It's a little annoying, but you can. One last piece that's important, and thankfully my agents have been smart enough to do it right, is called session affinity...

---

### 2. ON-SCREEN VISUALS

* **[18:00] - [18:37]**: Full dashboard display of **CPAMC** (Claude Proxy Account Management Console) running on a local/Tailscale URL (`bb-1.porpoise-micro.ts.net:8318/management.html#/quota`).
  * **Header**: "Quota Management", subheader "19 credentials | 10 loaded", toggle "Show emails", and "Ledger" (1 credential, weekly limit 100%).
  * **Top Summary Cards**:
    * *Claude*: 5 credentials, 7-day Fable 5: 409% of 500%, 7-day limit: 454% of 500% (resetting in 1 day on 09/12, 23:00).
    * *Antigravity*: 4 credentials, 17% of 300% (resetting in 4 days).
    * *Codex*: 3 credentials, 0% of 100% (weekly limit).
    * *Kimi*: 1 credential, weekly limit -- of 100%.
    * *Ledger*: 1 credential, 100% of 100%.
  * **Claude Section Table**:
    * Row 1: `claude-t***@1***dev.json` (Max plan) – 7-day Fable 5: 58% (resets in 1 day: 09/13, 13:00), 5-hour limit: 100% (No reset pending), 7-day limit: 79% (grayed out).
    * Row 2: `claude-t***@1***gg.json` (Max plan) – 7-day Fable 5: 100% (resets in 4 days: 09/15, 22:00), 5-hour limit: 100%, 7-day limit: 100% (grayed out).
    * Row 3: `claude-t***@2***gg.json` (Max plan) – 7-day Fable 5: 100% (resets in 4 days: 09/16, 14:00), 5-hour limit: 100%, 7-day limit: 100% (grayed out).
    * Row 4: `claude-t***@3***gg.json` (Max plan) – 7-day Fable 5: 51% (resets in 1 day: 09/12, 23:50), 5-hour limit: 99% (resets in 3 hours: 09/11, 23:50), 7-day limit: 75% (grayed out).
  * Theo is in the top-right video feed wearing a black t-shirt and gesturing with his microphone.
* **[18:38] - [19:35]**: Browser zooms in on the Claude table within CPAMC.
  * Theo hovers his mouse over row 1 (`dev.json`, expiring in 1 day, 09/13 at 13:00) and row 2 (`gg.json`, expiring in 4 days, 09/15 at 22:00).
  * At `[19:12]`, he highlights the "5-hour limit 100%" and "7-day Fable 5 100%" text with the cursor to emphasize the 40% math.
  * At `[19:19]`, he highlights the far-right grayed-out column ("7-day limit") labeled "the Opus bucket from hell".
* **[19:36] - [20:25]**: Cut to full-screen slide / mock-up website:
  * **Header**: Anthropic logo, navigation links: `Research`, `Policy`, `Commitments`, `Learn`, `News`.
  * **Main Title**: "SEPTEMBER 22, 2026 / Claude Opus 5.5" over a retro-futuristic desert/sunset Earth horizon background.
  * **TOC Items**: `(1) Introduction`, `(2) Performance and cost`, `(3) Safety`, `(4) Availability`.
  * Theo appears as an overlay in the upper-right corner ("less drunk future Theo") giving a thumbs up at `[20:22]`.
* **[20:26] - [21:00]**: Return to the CPAMC Quota Management dashboard.
  * Theo scrolls down past the Claude section to reveal the **Codex** credentials section at the bottom (`codex-as65d...dev-pro.json`, `codex-as65d...pro.json`, `codex-20b...dev.json`, showing weekly limits, manual resets, and credit balances).

---

### 3. WORKFLOW & TECHNICAL BREAKDOWN

#### Workflow Steps
1. **Customizing the Management Dashboard (`[18:00] - [18:10]`)**:
   * *Actor*: LLM / Coding agent (prompted by human).
   * *Input*: Screenshot of Theo's dashboard layout and UI design.
   * *Prompt/Instruction*: Provide a screenshot of the desired UI and instruct the agent to modify the proxy management frontend to replicate the layout, metrics, and colors.
2. **Account Routing & Prioritization Strategy (`[18:24] - [18:51]`, `[20:26] - [20:38]`)**:
   * *Actor*: CLI proxy routing configuration / custom script.
   * *Problem*: Default CLI proxy round-robins/distributes traffic evenly across all connected accounts.
   * *Optimization*: Route requests preferentially to the account whose 7-day rolling window or billing cycle expires/resets soonest (e.g., burn the account resetting in 24 hours before touching the account resetting in 4 days).
3. **WebSocket Optimization for Codex (`[20:39] - [20:53]`)**:
   * *Actor*: Developer configuration of proxy server.
   * *Action*: Reconfigure Codex proxy endpoints to use persistent WebSockets rather than HTTP polling, reducing latency and message round-trip transit times.

#### Tools, Models, CLIs, Services Mentioned
* **CPAMC (Claude Proxy Account Management Console) / CLI Proxy (`[18:00]`, `[18:27]`)**: Custom proxy management UI and proxy server managing multiple subscription credentials.
* **Anthropic Models / Codenames**:
  * *Claude Opus 5.5 (`[19:36] - [20:25]`) / Opus 5*: Discussed as Anthropic's flagship release.
  * *Fable / Fable 5.1 (`[18:10]`, `[19:04]`, `[19:47]`) & Astra (`[18:11]`)*: In-video code/spoofed names used for Anthropic models (Fable = Sonnet; Opus bucket grayed out).
* **Codex / OpenAI (`[20:41]`)**: OpenAI Codex subscriptions managed through the proxy.
* **Antigravity, Kimi, Ledger (`[18:00]`, dashboard header)**: Additional providers supported in the multi-provider proxy console.

#### Concrete Practices, Rules of Thumb, Prompts & Configs
* **The 40% Rule (`[19:02] - [19:15]`)**: Burning 100% of the 5-hour limit on a Claude 20x plan consumes exactly 40% of the 7-day rolling limit.
* **Priority Routing Rule (`[18:46] - [18:51]`, `[20:33] - [20:38]`)**: Always configure proxy load-balancing to consume tokens from the credential with the earliest upcoming reset date first.
* **WebSocket Streaming (`[20:41] - [20:53]`)**: Always enable WebSocket connections for Codex backends to eliminate request overhead.

#### Tradeoffs, Caveats, Costs, Failure Modes & What NOT To Do
* **Even Distribution Failure Mode (`[18:27] - [18:45]`)**: Do NOT rely on default round-robin routing across accounts. If traffic is distributed evenly, you waste quota on accounts that are about to reset while underutilizing accounts with longer time remaining.
* **Hitting 5-Hour Limits (`[18:53] - [19:04]`)**: If you are constantly hitting 5-hour rate limits across multiple accounts, slow down your pace because each 5-hour burst drains 40% of the account's 7-day allowance.
* **Avoid Opus / The Opus Bucket (`[19:21] - [19:35]`)**: Theo strongly advises avoiding older Opus (calling it a "trash model" and "useless dumpster fire") and ignoring the full 7-day limit column tied to Opus allocation.

#### Comparisons
* **Claude Opus 5.5 vs. Fable 5.1 (Sonnet) (`[19:46] - [20:20]`)**: Opus 5.5 performs very similarly to Fable 5.1 but has much higher/more forgiving headroom per single subscription, potentially reducing the need to maintain 5–10 separate accounts.
* **WebSocket vs. Standard HTTP (`[20:46] - [20:51]`)**: WebSockets drastically lower message round-trip latency compared to default HTTP polling for Codex requests.

#### Sponsor Segment
* None present in this segment.

#### Open Questions / Ambiguities
* Theo mentions that someone should make a "real fork with an easier setup flow" for the CLI proxy and account prioritizer, leaving open whether he or community members will open-source his specific implementation.

#### Notable Verbatim Quotes
* **[18:46 - [18:51]**: *"Obviously, I want to burn as much as possible of the one that expires tomorrow and not touch the ones that have another few days."*
* **[19:02 - [19:06]**: *"A 5-hour limit gets you through 40% of your 7-day Fable. I've done the math. I know this one for a fucking fact..."*
* **[19:32 - [19:35]**: *"...Opus is a trash model and you should avoid it to the best of your ability."*
* **[19:53 - [20:00]**: *"The big difference is you might not need 5 to 10 Claude subs anymore because Opus 5.5 on just one sub, I have found pretty hard to like hit your limits with."*
