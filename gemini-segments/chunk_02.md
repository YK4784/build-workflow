# Chunk 02 (06:00 - 09:00) [model: gemini-3.8-flash-tiered]

Here is the comprehensive technical report for **Chunk #02 (timestamps [06:00] to [09:00])**:

---

### 1. TRANSCRIPT

**[06:00]**  
"...off the setting for data sharing, they'd all be really mad at me because these companies are very private and they don't want these things known, but they're all fucking doing it. You have no idea how many companies are just paying for the subscriptions. And when you do the very basic math, you'll understand why."

**[06:16]**  
"Because a $200 Claude sub gets you around $8,000 in tokens. That's 200 bucks a month for 8K in tokens. There is a catch for this one, though. Only 4,000 of that is Fable, because they have the 50% limit on Fable separately. That still means you're putting in $200 and taking out 4,000 of Fable. That's a very good deal."

**[06:39]**  
"The $100 tier is weird because you do actually get half of this total amount, but you get a fourth of the hourly limits. So the 5-hour limit is much more strict, which means it's harder to burn that all on the $100 account. So personally, I don't really recommend the $100 account. I think you should save a little more, do the 200, burn it, find a way to make money off how you burnt it, and then reinvest and keep going."

**[07:01]**  
"And the $200 Codex sub is even more interesting cuz it's roughly $12,000 of inference. And there is no distinction between what you're doing with Astra and with other cheaper models like Soul. They don't split it that way. You just get the tokens. And if you guys think these subsidies are brutal, I got an even crazier one."

**[07:22]**  
"Y'all know how much Fable costs? It's $10 per mil in and $50 per mil out. That sounds expensive, especially when you compare it to other cheaper models, especially in the open weight world where there are things that are doing real work for a tenth or less that price. What if I told you this number was also more than 50% off?"

**[07:43]**  
"Fun fact, when Anthropic first announced Claude Mythos preview in April, they actually quoted a price. Even though the model wasn't out, this was just for internal use at companies for Project Glasswing for securing their stuff. Those companies were offered to continue using the model after at $25 per million in and $125 per million out. That means the price we're paying is like almost 70% cheaper than what they intended to charge."

**[08:10]**  
"Why would they ever make it so much cheaper? It's cuz their margins are insane. The prior rumored margins for how much money they made selling tokens at API price compared to like the energy costs and the eventual usage of the compute causing it to fail over time roughly calculated from various napkin math aficionados I know to around a 95% profit margin. So if they charge you 100 bucks, they made 95 and they spent five on replacing dead compute and paying for electricity. Or in the case of Anthropic, renting the compute from SpaceX."

**[08:43]**  
"So why would they knock this price down so much? Well, Anthropic knocked the price down because they know everyone has the margins. They were already in the lead, and they wanted to maintain their lead. So they decided to make the price lower in order to make it harder and harder to justify using competitors. I would argue that at 25 in 125 out, this model was—"

---

### 2. ON-SCREEN VISUALS

- **[06:00] – [07:42] Excalidraw Whiteboard Canvas (Dark Mode)**
  - **Header / Meta**: Title bar shows document name `"Tokenmaxxing time"`, standard Excalidraw drawing tool ribbon at top, bottom left shows `100%` zoom.
  - **Webcam Overlay**: Upper-right corner contains Theo speaking into his Shure SM7B dynamic microphone.
  - **Pre-existing text** (drawn previously):
    `-- $200 on Claude API -> $200 --`
  - **[06:16] – [06:25]**: Theo selects the Text tool and writes:
    `$200 Claude sub -> ~$8000 in tokens`
  - **[06:26] – [06:38]**: Theo double-clicks and expands the text line to:
    `$200 Claude sub -> ~$8000 in (total) tokens`
    `(only $4000 of Fable)`
  - **[07:01] – [07:08]**: Theo creates a new text node below:
    `$200 Codex sub -> ~$12,000 in tokens`
  - **[07:22] – [07:30]**: Theo adds another block below:
    `Fable costs:`
    `$10/m in, $50/m out`

- **[07:43] – [09:00] Anthropic Website Article / Blog Post Screen Share**
  - **Page Layout**: Anthropic research blog interface with black background, clean white/gray typography, left-hand sidebar containing **Table of Contents**:
    - *Introduction*
    - *Cybersecurity in the age of AI: Identifying vulnerabilities and exploits with Claude Mythos Preview*
    - *Plans for Project Glasswing*
  - **Article Body Text**:
    - Paragraph 1: Discusses Project Glasswing partners receiving access to *Claude Mythos Preview* to identify and fix critical infrastructure vulnerabilities.
    - Paragraph 2: Mentions Anthropic's commitment of $100M in model usage credits, quoting commercial pricing of **`$25/$125 per million input/output tokens`** on the Claude API, Amazon Bedrock, Google Cloud Vertex AI, and Microsoft Foundry.
    - Theo circles and hovers over **`$25/$125`** with a red box cursor at **[08:00] – [08:04]**.
    - Paragraph 3: Visible text noting $2.5M donations to Alpha-Omega and OpenSSF through Linux Foundation, and $1.5M to Apache Software Foundation.

---

### 3. WORKFLOW & TECHNICAL BREAKDOWN

#### Workflow Steps
- **Subscription Arbitrage (Tokenmaxxing)** ([06:10] – [07:18]): Companies and heavy power users deliberately buy fixed-tier high-end subscriptions ($200/mo) rather than paying metered API rates. By exhausting the rolling rate limits, users extract multiples of the subscription fee in API-equivalent token compute.
- **Model Monetization Reinvestment Loop** ([06:55] – [07:01]): Theo outlines a growth loop for developers: subscribe to the $200 tier, burn through the allocation building or servicing high-leverage workflows, monetize the output to cover the cost, and reinvest the proceeds.

#### Tools, Models, CLIs, Services
- **Claude Pro / Team Subscriptions ($100 & $200 tiers)** ([06:16], [06:40]): Anthropics' subscription plans offering token volume subsidized far below standard API pricing.
- **Fable** ([06:26], [07:22]): Anthropic's flagship model tier (standard API rate: $10/M input, $50/M output). Subscriptions enforce an internal 50% usage allocation cap specifically on Fable.
- **Codex Subscription ($200)** ([07:01]): Competing provider subscription yielding ~$12,000 equivalent token inference per month.
- **Astra & Soul** ([07:11]): Underlying models available on the Codex subscription plan where inference usage across flagship (Astra) and cheaper (Soul) models is unmetered by category.
- **Claude Mythos Preview / Project Glasswing** ([07:43] – [08:05]): Anthropic's cybersecurity research preview program initially pricing the model at $25/M input and $125/M output.
- **Cloud Providers** ([08:02]): Amazon Bedrock, Google Cloud Vertex AI, and Microsoft Foundry.

#### Concrete Practices, Rules of Thumb, Prompts & Configs
- **Choose the $200 Tier over the $100 Tier** ([06:40] – [06:57]): Although the $100 tier ostensibly offers half the token value, it imposes a 4x tighter hourly/5-hour rolling rate limit cap. This throttling makes it practically impossible to exhaust the $4,000 token ceiling.
- **Understand Model Split Rules** ([06:26] – [06:35], [07:09] – [07:17]): Be aware that Claude caps flagship model usage (Fable) to 50% of the total token value ($4,000 of the $8,000 total), whereas Codex does not partition usage between flagship (Astra) and smaller (Soul) models.

#### Tradeoffs, Caveats, Costs, Failure Modes & What NOT To Do
- **Strict 5-Hour Rolling Limit on Lower Tiers** ([06:45] – [06:52]): The $100 account is severely bottle-necked by short-window rate limits, leading to unused tokens before the billing cycle ends.
- **Model-Specific Caps** ([06:26] – [06:33]): In Claude subs, you cannot spend all $8,000 on the flagship tier; it hard-stops at $4,000 on Fable.

#### Comparisons
- **Claude Sub ($200) vs. Claude Direct API ($200)** ([06:16] – [06:22]): Direct API returns exactly $200 in tokens; a $200 sub yields ~$8,000 in equivalent tokens (a 40x multiplier).
- **Claude Sub ($200) vs. Codex Sub ($200)** ([07:01] – [07:16]): Claude yields ~$8,000 ($4,000 capped on flagship), while Codex yields ~$12,000 in inference without model-tier restrictions.
- **Current Fable API Pricing vs. Initial Preview Quotes** ([07:24], [08:00] – [08:08]): Launched at $10/$50 per million tokens versus the initial enterprise preview price of $25/$125 per million tokens (~70% price reduction).

#### Sponsor Segment
- *None* present in this segment.

#### Open Questions / Ambiguities
- Theo mentions rumored ~95% gross margins on API token sales, but cites "napkin math aficionados" and humorously quips about Anthropic "renting the compute from SpaceX" without citing hard public filings.

#### Notable Verbatim Quotes
- **[06:16]**: *"Because a $200 Claude sub gets you around $8,000 in tokens. That's 200 bucks a month for 8K in tokens."*
- **[06:54]**: *"So personally, I don't really recommend the $100 account. I think you should save a little more, do the 200, burn it, find a way to make money off how you burnt it, and then reinvest and keep going."*
- **[08:53]**: *"So, they decided to make the price lower in order to make it harder and harder to justify using competitors."*
