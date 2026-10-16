# Chunk 15 (45:00 - 48:00) [model: gemini-3.8-flash-tiered]

Here is the complete analysis and breakdown for chunk #15 ([45:00] – [48:00]).

---

### 1. TRANSCRIPT

**[45:00]** And once you work this way, your job becomes different. You're no longer sitting there carefully babysitting the exact change. You are firing off different things you want to have done, and then you go through them when they are ready for your attention. And here is the harshest reality I need you guys to get through your thick fucking skulls, and this was so hard for me, that's why I'm being mean. It took me forever to accept this.

**[45:23]** Agents can be multi-threaded. Humans are single-threaded. You cannot focus on two things at once. You cannot do it. This means our job's a bit different now. We are the bottleneck. So how can you get the agents to unblock themselves as much as possible so you only have to come in when they need you? And how do you make it so they need you less and that you come in later?

**[45:44]** So look at this one that I filed cuz people were mad about how I think about streaming. I wanted to move to a chunked by paragraph solution potentially. So I sent a prompt asking specifically, "How hard would it be to do this?" If I really was committed and wanted this, I would have just told it to go do it. But I wanted to see if there's any difficulty here before doing it, cuz if it's any friction I just don't want this feature.

**[46:05]** So I asked, and it said, "Not hard," and then it hallucinated. It said, "About half a day, all in one server file, no contract or client changes." No, I don't fucking care about what you think half a day of work is. It's kind of funny that these models still don't know how long work takes. Yeah, eventually it'll be fixed. Regardless, it said it would be pretty easy. It said a bunch of variable names that seemed fine.

**[46:21]** I then said, "Can you build it for me? Once you get it working, file a PR and spin up an environment with Tailscale for me to try." Now, and this is very important, imagine I didn't do the second sentence here. Imagine I just said, "Can you build it for me?" And then in 5 minutes it comes back, "Okay, I built it."

**[46:38]** Then I'm like, "Okay, can you spin it up on Tailscale so I can try it quick?" I leave, and then I get the ding. I go back, and then I click the link and I try and I'm like, "Okay, this is great. Can you file the PR?" And then it does. And I look and I'm like, "Oh, cool. You should babysit this, too." I probably should have included babysit here as well, so I'll do that now.

**[46:54]** "Can you babysit this PR and make sure everything is good?" Cool. Now it will continuously monitor that PR, and it's not my problem again. So your goal here is to make sure everything you need is there the next time you click. Ideally, you want to maximize the chance that the next time you check that thread, you're ready to merge.

**[47:14]** And really think about that: what can you add, what context can you give, what tools can you let your agent use to make it more likely that by the time you go back to that thread, you can merge the PR? And this is where one of my favorite T3 Code features comes in.

**[47:28]** When you merge the PR, the thread disappears. Which means if you tell the agent, "You can merge the PR if it passes these conditions or meets these requirements," then you can send the prompt and never see the thread again. I would honestly guess that around half my threads are archived without me ever seeing their final message, because it doesn't fucking matter.

**[47:48]** I see people confused about the agents stepping on each other's toes while they're working. I thought we were developers, guys. We're not vibe coders. We made the right default in T3 Code for this for a reason. By default, *[clears throat]* when you start a new thread, it starts in a...

---

### 2. ON-SCREEN VISUALS

- **[45:00] – [45:44]**: T3 Code desktop application showing the "New thread" screen for repository `pingdotgg/t3code`.
  - **Left Sidebar Threads**:
    - `Build Swift iOS App from Scratch` (`#5176`, Swift icon)
    - `Clarify Device Disconnect and Removal` (`#5178`)
    - `Add Pending Message Queue and Steer` (`#11062`)
    - `Stream Completed Paragraphs Earlier` (`#1062`, branch `feat/paragraph-streaming`)
    - `Fast-Follow for Many Durable Objects`
    - `Clarify Agent Skill and Reasoning Traces`
  - **Main Composer**: Displays placeholder *"What should we build in pingdotgg/t3code..."* with model selectors at the bottom (`GPT-5 Astra`, `Medium` reasoning, `Full access`, `New worktree`, `From origin/train`).
  - **Camera Inset**: Theo in the top right wearing a white shirt and headphones speaking into his microphone.
- **[45:44] – [46:53]**: Theo clicks on the sidebar thread **"Stream Completed Paragraphs Earlier"** (`#1062`).
  - **Top Prompt**: *"How hard would it be for us to start streaming in paragraphs when new lines/codeblocks/formatting is hit? We could potentially buffer and send it when the agents are completing if they're not getting feedback fast enough and it'd be nice to a little bit earlier without having to enable token-by-token streaming"*.
  - **Model Response (Worked for 2m 17s)**: Claude 3.5 Sonnet / Claude Opus style detailed response analyzing paragraph streaming, buffering deltas, server architecture (`BufferedAssistantText` in `ProvidersRunInvocation.ts:L1105`), buffer limit (24k characters), and concluding with an estimated timeline (*"Not hard. About a half day, all in one server file, no contract or client changes."*).
  - **Second Prompt**: *"Can you build it for me? Once you get it working file a PR and spin up an environment with Tailscale for me to try"*.
  - **Agent Action (Worked for 7m 20s)**:
    - *"Done. PR is open and a shared environment is running."*
    - Links PR: `PR: #11082 (feat/paragraph-streaming)`
    - Generates Tailscale funnel/preview link: `https://alvin-purpose-morosina.ts.net/user/t3dotgg/t3code...`
- **[46:54] – [47:55]**: Theo enters a new prompt into the message box at the bottom of the thread:
  - Input: *"Can you babysit this PR and make sure everything is good?"*
  - Active model shown: `Claude Fablo 5.1` (T3 custom spoof label for Claude 3.5/3.7), `High`, `1M context`, `Full access`.
  - Agent status updates in real time:
    - `Working for 10s -> Thinking`
    - `Skill: "babysit-pr"(args={"pr": "11082"})`
    - Shell tool execution logs: `Running gh`, `Running python3`, `Running sed`.
- **[47:56] – [48:00]**: Theo presses a shortcut to open the **T3 Code project switch modal**:
  - Search modal showing local repositories:
    - `pingdotgg/t3code` (`/Users/theo/Code/pingdotgg/t3code`) [⌘1]
    - `t3dodgg/fleet` [⌘2]
    - `melee` [⌘3]
    - `melee4mac` [⌘4]
    - `sandbox` [⌘5]
    - `pingdotgg/lukebed` [⌘6]
  - Theo selects `pingdotgg/t3code` and returns to a fresh thread view before explaining git worktree defaults.

---

### 3. WORKFLOW & TECHNICAL BREAKDOWN

#### Workflow Steps
1. **Feasibility Probe Prompting [45:44 – [46:05]]**:
   - *Actor*: Human (Theo) initiates; Agent analyzes.
   - *Action*: Asking the agent for technical difficulty, blast radius, and potential friction of an architecture change before committing to writing code.
2. **Chained Autonomous Execution Prompting [46:21 – [46:53]]**:
   - *Actor*: Agent (T3 Code autonomous worker).
   - *Action*: In a single prompt, the agent is instructed to: implement the feature, verify it works, open a GitHub pull request (`PR #11082`), and deploy a live preview environment accessible over Tailscale.
3. **Agent "Babysit" Delegation [46:54 – [47:02]]**:
   - *Actor*: Human triggers; Agent executes skill `babysit-pr`.
   - *Action*: Instructing the agent to continuously monitor CI checks, tests, and linter runs, fixing errors automatically so the engineer does not need to intervene.
4. **Autonomous PR Auto-Merge & Thread Archival [47:28 – [47:48]]**:
   - *Actor*: Agent.
   - *Action*: Providing pass/fail criteria to the agent so it can merge the PR once green. In T3 Code, merged PRs automatically close/archive the thread, eliminating clutter.

#### Tools, Models, CLIs, Services
- **T3 Code**: Theo's multi-agent desktop code interface with native worktree, project switching, and PR lifecycle automation (`[45:00]`, `[47:26]`).
- **Tailscale**: Used to spin up secure, authenticated ephemeral preview environments (`ts.net` domain) directly from the agent's worktree (`[46:25]`, `[46:40]`).
- **GitHub CLI (`gh`)**: Called autonomously by the agent to create PRs, query status, and monitor checks (`[47:11]`).
- **Agent Skill `babysit-pr`**: Custom automation tool/skill invoked by the model to poll PR status and apply automated fixes (`[47:06]`).

#### Concrete Practices, Rules of Thumb, Prompts & Configs
- **"Maximize the chance you can merge on your next click" [47:07 – [47:25]]**: Always chain all subsequent steps (building, testing, PR creation, preview deployment, and monitoring) into the initial prompt rather than waiting for each stage to ping you.
- **Decouple from Task Estimates [46:05 – [46:15]]**: Ignore LLM time estimates (e.g., "this takes half a day"); use the model's structural analysis of variable names and affected files instead.
- **Prompt Example (Chained task)**: *"Can you build it for me? Once you get it working, file a PR and spin up an environment with Tailscale for me to try."* (`[46:21]`).
- **Prompt Example (Babysitting)**: *"Can you babysit this PR and make sure everything is good?"* (`[46:54]`).

#### Tradeoffs, Caveats, Costs, Failure Modes & What NOT To Do
- **The Human Bottleneck [45:26 – [45:34]]**: Humans are strictly single-threaded. Babysitting an agent line by line turns the human into an operational bottleneck and destroys multi-agent throughput.
- **Micro-Prompting Anti-Pattern [46:29 – [46:48]]**: Don't ask an agent to do step 1, wait 5 minutes, ask for step 2, wait 5 minutes, ask for step 3. Every manual cycle incurs human context switching and cognitive delay.
- **Model Time Perception Hallucination [46:07 – [46:14]]**: LLMs consistently hallucinate developer-hour estimates (e.g., citing "half a day" for a simple 10-minute task).

#### Comparisons
- **Single-Threaded Humans vs. Multi-Threaded Agents [45:23 – [45:33]]**: Agents can execute multiple tasks simultaneously across separate threads; developers must structure their requests to work asynchronously.
- **Software Developers vs. "Vibe Coders" [47:48 – [47:58]]**: Real developers understand concurrency, branch isolation, and worktrees to prevent parallel agents from conflicting.

#### Sponsor Segment
- None in this segment.

#### Open Questions / Ambiguities
- Theo cuts off mid-sentence at `[48:00]` as he is about to explain the default worktree setup in T3 Code that prevents agents from colliding on the same repo.

#### Notable Verbatim Quotes
- *"Agents can be multi-threaded. Humans are single-threaded. You cannot focus on two things at once."* — [45:23]
- *"Your goal here is to make sure everything you need is there the next time you click. Ideally, you want to maximize the chance that the next time you check that thread, you're ready to merge."* — [47:03]
- *"I would honestly guess that around half my threads are archived without me ever seeing their final message, because it doesn't fucking matter."* — [47:41]
