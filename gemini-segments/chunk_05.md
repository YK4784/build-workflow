# Chunk 05 (15:00 - 18:00) [model: gemini-3.8-flash-tiered]

Here is the complete analysis and breakdown for chunk #05 ([15:00] – [18:00]):

---

### 1. TRANSCRIPT

**[15:00]**  
though. Just don't do this with your Google accounts because when your Google account gets banned, you're fucked. Thankfully, there's no use for Gemini models anyways, so there's no reason to deal with that. Cheers.

**[15:12]**  
As we were saying, it's time to talk about the proxy. CLI proxy API is a thing that's come up in a lot of my videos, but not really been showcased in most of them.

**[15:23]**  
The way that this works is you sign into it using your auth for Codex and Claude. And once you have signed in, it will maintain the auth for you and give you an API that you can use in things like Claude Code and Codex, where you point it to this instead of pointing it to the traditional auth servers, and now everything is routed accordingly. It is very, very convenient.

**[15:46]**  
We'll get back to this in a sec cuz I realized I forgot one other thing we need to talk about in the "getting more tokens" section. So one last thing here so I can actually wrap it up. You might have noticed the subscriptions I was talking about. I was talking about Claude subs and Codex subs. I didn't include other subscriptions here.

**[16:01]**  
Why did I not include other things, like the OpenCode sub, or the subscription to T3 Chat, or the subscription to Cursor even? The subsidies are comically, comically less. Cursor does probably get a deal with Anthropic. The deal is probably 30 to 50 at best percent off.

**[16:23]**  
That is very different from 95 to 98% off. You get a better deal than Cursor does. You get a better deal than OpenCode does. You get a better deal than pretty much everyone does. Did a reset just get announced for Codex? Really?

**[16:37]**  
Kind of crazy that even in a compute crunch like they have right now at OpenAI where they don't have enough compute for all the astras so they had to cancel the subs, they're still giving us resets. I will point out it is currently Friday evening, which makes it a lot easier for them to do this because they are hoping that power users like us—yes, I'm including you now, viewer, you're joining us on this journey—

**[16:56]**  
the power users like us will burn it all to the ground before Monday when the enterprises want to pay API prices again. So, yeah. The only subscriptions that you can really massively benefit from in terms of you put in money, you get more tokens out, are Claude and Codex.

**[17:15]**  
If Grok 4/7 comes out good, it might make sense, but I just... it is hard to tokenmax with Grok because the Grok models just cannot stay coherent for as long yet.

**[17:25]**  
So, back to where we were with accessing the tokens. I gave you the prereqs: you want it on your home network, you want it in one place ideally, and you want everything to route through. CLI Proxy is a very cool place to start.

**[17:38]**  
But CLI Proxy, not necessarily the best UI. The guy who got me into CLI Proxy didn't know it had a dashboard because he has avoided it to the best of his ability. Technically, I think the version he uses and that I started from was a fork called Vibe Proxy, but I have extensively forked this project. I have made a lot of changes, and when you set it up and look at the dashboard, it won't look anything like this.

---

### 2. ON-SCREEN VISUALS

- **[15:00] – [15:07] | Excalidraw Agenda Overview**:  
  Dark background Excalidraw canvas titled `"Tokenmaxxing like it's 2027"`. Lists the 5 topics:  
  `1. Getting more tokens`  
  `2. Accessing your tokens` (with diamond indicator)  
  `3. Using your tokens well`  
  `4. Using your tokens poorly`  
  `5. Using your tokens while sleeping`  
  Theo's camera feed is in the upper-right corner.
- **[15:08] – [15:12] | Full-Screen Studio Camera**:  
  Theo is seated at his wooden desk holding a bottle of Corona with a lime, taking a swig. He is wearing a patterned cream shirt and a black wrist brace on his left forearm/wrist.
- **[15:13] – [15:15] | Agenda Canvas with Arrow**:  
  Whiteboard screen returns with a dashed arrow drawn pointing at item `2. Accessing your tokens`.
- **[15:16] – [15:47] | CPAMC Quota Management Dashboard**:  
  A custom web UI running on a Tailscale node (`bb-1.porpoise-micro.ts.net:8318/management.html#4/quota`).  
  - Left navigation menu includes sections: **Operate** (Dashboard, Quick Start, Gateway), **Configure** (AI Providers, Auth Files, OAuth Login), **Observe** (Quota Management, Logs Viewer), **Plugins** (Plugins, Plugin Store), and **Control** (Management Center...).  
  - Top header displays: `18 credentials | 10 loaded` and tabs for `Claude` (5 credentials), `Antigravity`, `Codex` (6 credentials), `xAI`, `Kimi` (1 credential), and `Ledger`.  
  - Usage progress cards show percentage utilization, reset deadlines (e.g., `7-day Fable 5`, `5-hour limit`, `7-day limit`), and individual credential rows for linked Claude accounts (`claude-t***-dev.json`, etc.).
- **[15:48] – [16:00] | Whiteboard Math Review**:  
  Excalidraw canvas showing the cost-per-token math:  
  - `-- $200 on Claude API -> $200 --`  
  - `$200 Claude sub -> ~$8000 in (total) tokens (only $4000 of Fable)`  
  - `$200 Codex sub -> $12,000 in tokens`  
  - `Fable costs: $10/m in, $50/m out`
- **[16:01] – [16:36] | Twitch Stream Manager & Live Chat**:  
  Twitch dashboard showing live stream monitor, stream statistics, and live chat scrolling rapidly with viewers asking questions about Tailscale, proxy servers, Codex resets, and Cursor subscriptions.
- **[16:37] – [17:05] | X (Twitter) Post by Tibo (@thibaultleou)**:  
  Tweet stating:  
  *"Hi Astra users. A reset and a quick update on quality issues that have been posted around. Working with some of you, we have found and fixed the following issues: that skills written for previous models were triggering too often or preventing the model from checking its work... And of course, a reset is also landing by midnight today! Sept 19, 2025 · 9:19 PM"*.
- **[17:06] – [17:24] | Whiteboard Token Math**:  
  Returns to the cost-comparison whiteboard while Theo discusses token efficiency, OpenAI resets, and Grok limitations.
- **[17:25] – [17:33] | Whiteboard Agenda**:  
  Camera returns to the 5-point agenda, highlighting `2. Accessing your tokens`.
- **[17:34] – [18:00] | CPAMC Quota Management Dashboard (Detailed View)**:  
  Theo scrolls down the dashboard showing Codex tokens (`codex-s***-pro.json`), xAI credentials with `$0.00 / $5.00` balances, Kimi accounts, and Claude credentials with active timers and progress bars.

---

### 3. WORKFLOW & TECHNICAL BREAKDOWN

#### Workflow Steps
- **Centralizing Auth via Proxy Gateway [15:23 – [15:45]**: Instead of pointing developer tools (Claude Code, Codex CLI) directly to commercial OAuth endpoints, authentication tokens from multiple accounts are logged into a centralized self-hosted proxy (`CLI Proxy` / `CPAMC`).  
- **Emulating API Endpoints [15:32 – [15:45]**: The proxy maintains session credentials, refreshes tokens automatically, and exposes standard API interfaces locally/on a private VPN so client tools talk to the proxy as if it were a direct API provider.
- **Weekend Quota Exhaustion Strategy [16:45 – [17:05]**: Taking tactical advantage of weekend quota resets deployed by model providers (who experience lower enterprise load between Friday night and Monday morning) to execute large-scale, token-heavy automated runs.

#### Tools, Models, CLIs, Services
- **CLI Proxy API / CLI Proxy / Vibe Proxy [15:16, 17:34 – [17:55]**: The open-source proxy project (and its fork Vibe Proxy) used to broker and maintain OAuth sessions for LLM CLI tools.
- **CPAMC (Custom Fork) [15:16, 17:34 – [18:00]**: Theo's heavily modified, custom-forked dashboard running on Tailscale (`bb-1.porpoise-micro.ts.net:8318`), monitoring real-time quotas, reset countdowns, and routing across multiple Claude and Codex accounts.
- **Tailscale [15:16, 17:28 – [17:34]**: Private mesh VPN network hosting the centralized proxy service so client machines can access it securely from anywhere.
- **Claude & Claude Code [15:23 – [15:36]**: Anthropic subscriptions and CLI tooling routed via the proxy.
- **Codex / OpenAI [15:23 – [15:36], [16:34 – [17:05]**: OpenAI Codex subscriptions, OAuth handling, and quota management.
- **Cursor, OpenCode, T3 Chat [16:04 – [16:33]**: Third-party wrapper apps and platforms compared against running direct subsidized subscriptions via proxy.
- **Grok / xAI [17:15 – [17:24], [17:34]**: xAI Grok models evaluated for token-maxxing.

#### Concrete Practices, Rules of Thumb, Prompts & Configs
- **Host the proxy in one place on the home network [17:28 – [17:34]**: Run the proxy server centrally on a single home server node, bind it to your private Tailscale network, and route all local and remote coding tools through that single endpoint.
- **Subsidized Subscriptions > Reseller Subscriptions [16:15 – [16:33]**: Never buy intermediate subscriptions like Cursor or third-party wrappers purely for high token volume; first-party consumer/pro subscriptions receive 95%–98% effective discounts versus Cursor's estimated 30%–50% commercial discount.

#### Tradeoffs, Caveats, Costs, Failure Modes & What NOT To Do
- **CRITICAL WARNING – Never Multi-Account with Google Accounts [15:00 – [15:07]**: Never attempt proxying or quota-pooling with personal Google accounts; getting banned by Google nukes your entire digital identity and ecosystem.
- **Grok Coherence Degradation [17:15 – [17:24]**: Grok models are currently unsuitable for heavy token-maxxing agentic workflows because their context coherence degrades quickly across extended sessions.
- **Default CLI Proxy Dashboard Limitations [17:38 – [18:00]**: The vanilla upstream version of CLI Proxy / Vibe Proxy does not provide an advanced UI out-of-the-box like Theo's CPAMC; running upstream requires manual configuration or building custom dashboard tooling.

#### Comparisons
- **First-party Pro/Dev Subscriptions vs. Cursor / OpenCode [16:12 – [16:33]**: First-party subs deliver an effective 95%–98% subsidy on token costs, whereas third-party tools like Cursor negotiate at best a 30%–50% discount from API providers.
- **Claude & Codex vs. Grok / Gemini [15:04 – [15:07], [17:07 – [17:24]**: Claude and Codex are the only viable candidates for multi-account token-maxxing; Gemini is disregarded due to account ban risk, and Grok lacks long-context coherence.

#### Sponsor Segment
- None in this segment.

#### Open Questions / Ambiguities
- Theo notes that his CPAMC setup is an internal, extensive fork of Vibe Proxy / CLI Proxy, but does not provide an official public repository link for his modified dashboard in this chunk.

#### Notable Verbatim Quotes
- **[15:00]**: *"Just don't do this with your Google accounts because when your Google account gets banned, you're fucked."*
- **[16:23]**: *"That is very different from 95 to 98% off. You get a better deal than Cursor does. You get a better deal than OpenCode does. You get a better deal than pretty much everyone does."*
- **[16:56]**: *"The power users like us will burn it all to the ground before Monday when the enterprises want to pay API prices again."*
