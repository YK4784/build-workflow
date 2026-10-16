# Chunk 21 (63:00 - 66:00) [model: gemini-3.8-flash-tiered]

Here is a comprehensive breakdown of chunk #21 of the video.

---

### 1. TRANSCRIPT

**[63:00]** ...find a surprisingly good deal. And any old laptop with any real RAM, you're going to be fine. And once you make that change, suddenly you're not bottlenecked the same way. There will obviously be edges, like if your agents run CI on the machine locally and it's a Rust project that saturates all your cores when it compiles, you'll run into problems.

**[63:20]** You're an engineer though, and you have tokens. Burn your brain and your tokens to solve the problem. Maybe you move CI to only run on GitHub, or you use one of our awesome partners like Blacksmith or Depot. Maybe you have a different server that runs the CI. Maybe you set up a queuing system where the CI gets triggered one after another so you don't have five Rust compiles destroying your machine at once.

**[63:41]** You're engineers; you can solve those problems. I don't want to just tell you all the solutions to those things because your problems will be different from mine. Apparently, I succeeded with my goal of moving Maria to the Blacksmith CLI in order to let her run the CI via CLI instead of it running on her machines directly, cuz she was a bit RAM-constrained, and now she's way less RAM-constrained.

**[63:59]** And that's how we end up with posts like this from Steven that Maria shared: *"Request: please make T3 Code less productive an experience so that he burns fewer tokens."* This is where you want to be. And I have one last thing I want to lean into with this bit: this shit's so fun.

**[64:15]** I know a lot of engineers have felt like the thing they loved died, and that everything has changed too much, and now engineering isn't fun anymore because you send off a prompt and then you sit there and watch it make a bunch of mistakes and then get annoyed that the code doesn't work and you could have wrote it faster yourself. I still have that experience. The only difference is I don't watch the thread. I go do something else, and then another thing, and then another thing.

**[64:38]** Maybe I spin up three threads and then I go to dinner with my friends. Maybe I spin up seven threads while I am waiting in the lobby to queue in a game. Maybe I go skate while I have some things running, and when I'm sitting and recharging, I pull out my phone and check on two of them quick and kick them off to go do a bit more work. And the fun isn't in those parts, I'll be clear. The fun isn't that I'm checking my phone and sending prompts.

**[65:00]** The fun is this new type of engineering problem. I can now justify spending more time micro-optimizing how and when I trigger CI. I'm thinking more about my cores and how they're being used. I'm thinking more about how I can work on the same thing eight times on one box and not have to think as much after. And I love doing this. I find it so genuinely fun. And I hope this video helps inspire some more of this fun for y'all, because that's my real goal here.

**[65:27]** All of this chaos has made engineering the most fun I've ever had with it. And if you're not having fun yet, I hope this can help you get there. And maybe, just maybe, you have reason to go spin up a couple more accounts and burn a few more tokens. And if you do want to throw some of those tokens our way to make some real improvements to T3 Code, we'll probably ignore them, but we might merge them, so consider it.

**[65:49]** Oh yeah, I did have this DM back and forth with Maria. I could probably scroll and find it, but I don't want to scroll through our DMs publicly. I set her up to do remote stuff and she got a Linux box so she could do it at her place...

---

### 2. ON-SCREEN VISUALS

- **[63:00] – [63:05]**: Split screen showing Theo's Linux workstation terminal via `btop` on the left and his live stream layout (webcam feed top right, X feed below) on the right:
  - System processor: `EPYC 7R14 64-core` running at ~2.8GHz.
  - Memory: `54.9 GiB / 251.6 GiB` utilized.
  - Process list shows numerous concurrent `claude` CLI processes (`node /home/theo/.local/share/vite-plus/...` and `/usr/share/code/...`).
- **[63:06] – [63:46]**: Theo's **T3 Code** desktop application interface:
  - **Left Sidebar Threads**:
    - `Build Swift/iOS App From Scratch` (12m, 25.7k tokens)
    - `Clarify Device Disconnect and Removal` (active thread, 3m, 29.8k tokens)
    - `Add Pending Message Queue and Steer Messages` (2h, 17.5k tokens)
    - `Stream Completed Paragraphs Earlier` (3h, 19.3k tokens)
    - `Persist Local State to Durable Objects` (24h, 38.3k tokens)
    - `Weekly Sync Summary` (108d)
  - **Main Chat Area**:
    - Prompt thread `# t3code / Clarify Device Disconnect and Removal`.
    - Instructions detail: *"The decision should 'off' survive an app restart? Selection only is a UI plus registry change... The three variants: (a) My pick: switch on row, red outline REMOVE button on every row, confirm dialog..."*
    - Bottom input footer displays: `Claude Fable 4.1`, `69.1k / Full access`, target folder `t3code/yellow-device-connection-cent...`.
- **[63:47] – [63:58]**: Twitch Stream Manager view:
  - Stats: `6:20:53` live, `50` viewers, `1,144` views.
  - Live chat displayed: viewers discussing buying mini PCs from Micro Center or eBay, offloading builds with Bazel, and running the `blacksmith-cli`. Theo highlights `OMO blacksmith-cli`.
- **[63:59] – [65:26]**: X (Twitter) post by `maria` (`@maria_rcks`):
  - Embeds a Discord message from `steven.t`: *"request: please make T3 a less productive experience so that he burns fewer tokens."*
  - Stats: *3:49 PM · Sep 11, 2025 · 2,525 Views*.
  - Reply visible below from `Theo - t3.gg`: *"Legendary"*.
- **[65:27] – [65:48]**: Excalidraw blackboard summary slide titled **"Tokenmaxxing like it's 2027"**:
  1. *Getting more tokens*
  2. *Accessing your tokens*
  3. *Using your tokens well*
  4. *Using your tokens poorly*
  - Marked with a hand-drawn dashed arrow `------>`:
  5. *Using your tokens while sleeping*
- **[65:49] – [66:00]**: X (Twitter) post by `maria` (`@maria_rcks`) dated Sep 2, 2025:
  - Text:
    - `me: "REMOTE WORK IS SO GOOD"`
    - `Theo: "I'm sorry"`
    - `me: "sorry for what?"`
    - `Theo: "the token burn..."`
  - Attached screenshot displays **Codex Pro 20x** usage statistics:
    - Weekly: `64% used`, `Limit in 9h 38m`, `Resets in 6d 6h`.

---

### 3. WORKFLOW & TECHNICAL BREAKDOWN

#### Workflow Steps
- **Decoupling CI / Heavy Builds from Agent Machines [63:10 – [63:58]]**:
  - *Problem*: Running multiple concurrent agent threads locally can saturate CPU cores or RAM if each thread triggers local test suites or heavy compiles (e.g., Rust compilation).
  - *Human Strategy*: Offload continuous integration to remote runners (GitHub Actions, Blacksmith CLI, or Depot) or establish a sequential build queue so multiple agents don't freeze the host machine.
- **Asynchronous Prompting ("Fire and Forget") [64:31 – [64:54]]**:
  - Instead of watching an AI model generate code in real-time and getting frustrated by interim errors, Theo spins up 3 to 7 parallel agent threads and immediately walks away (goes to dinner, waits in gaming lobbies, or goes skateboarding).
  - Checks progress asynchronously via his phone to inspect status or dispatch follow-up steering prompts.

#### Tools, Models, CLIs, Services
- **Blacksmith CLI & Depot [63:27 – [63:56]]**: Remote CI/runner services to offload resource-intensive compiles from local developer hardware.
- **T3 Code [63:06, 64:03, 65:42]**: Theo's multi-agent development UI environment.
- **Claude Fable 4.1 [63:06]**: Model shown selected inside the T3 Code agent UI.
- **Codex Pro 20x [65:49]**: OpenAI subscription tier shown tracking weekly quota usage.

#### Concrete Practices, Rules of Thumb, Prompts & Configs
- **Don't babysit model threads [64:31]**: Avoid sitting and staring at the generation stream; dispatch multiple parallel jobs and switch contexts entirely to non-coding activities.
- **Queue or offload heavy local tasks [63:35]**: If running multiple agents on one server, never allow unthrottled local parallel builds; enforce queues or remote cloud execution.

#### Tradeoffs, Caveats, Costs, Failure Modes & What NOT To Do
- **Core Saturation / RAM exhaustion [63:12 – [63:40]]**: Running local compilation inside multiple agent worktrees simultaneously will choke hardware if not constrained.
- **Token burnout [64:03, 65:49]**: High developer velocity directly increases token consumption, quickly burning through high-tier limits (such as Codex Pro 20x).

#### Comparisons
- **Active Real-Time Babysitting vs. Asynchronous Multi-Threading [64:14 – [64:40]]**: Traditional AI interaction involves waiting on a single prompt, noticing minor mistakes, and feeling frustrated that you could write it faster manually; asynchronous multi-threading shifts focus to orchestrating multiple tasks simultaneously and ignoring generation latency.

#### Sponsor Segment
- *None in this segment* (Theo briefly refers to Blacksmith and Depot as *"awesome partners"* at [63:29]).

#### Open Questions / Ambiguities
- Theo notes he would consider merging PRs to T3 Code made with community tokens, but jokes they'll *"probably ignore them, but we might merge them."* [65:44]

#### Notable Verbatim Quotes
- **[63:20]**: *"You're an engineer though, and you have tokens. Burn your brain and your tokens to solve the problem."*
- **[64:31]**: *"I still have that experience. The only difference is I don't watch the thread. I go do something else, and then another thing, and then another thing."*
- **[64:55]**: *"The fun isn't that I'm checking my phone and sending prompts. The fun is this new type of engineering problem."*
