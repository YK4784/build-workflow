# Chunk 13 (39:00 - 42:00) [model: gemini-3.8-flash-tiered]

Here is the detailed analysis of chunk #13 ([39:00] - [42:00]):

---

## 1. TRANSCRIPT

**[39:00]** "do it. I—I hate that this is the case because the competitors have been trying to copy us, and they are not succeeding. And it is really genuinely frustrating."

**[39:11]** "I want the Codex activity thing to be good. I've offered to go there for free and write the code for them because I want to use these things well more than I want us to win with our open-source project that makes no money."

**[39:24]** "So what the hell am I talking about this arrogantly? I'm not actually arrogant about this; I'm pissed off about this because the solution was really simple. It was admittedly one that I thought about for far too long, cuz I was trying to figure out, how do I deal with the fact that I have, let's be real, far too many threads at any given time?"

**[39:41]** "I realized that I'm not treating threads properly. Threads are not histories that you actively go back to all the time. Threads are tasks. They're to-dos. And when they are not working, they should not matter."

**[39:54]** "I have a bunch of stuff here cuz I've been streaming, so all of these things are done. Also, I was at Demo Day yesterday. But normally, at any given time, I got 10-plus things running and 5-plus in the 'Done' state. And this is where things get really, really cool with T3 Code specifically."

**[40:10]** "When you are done with a thread, you check 'Settle'... and now it is gone. I know, I know. 'Theo thinks he's so cool for giving a new word to archive.' This is not that. Settle is different."

**[40:24]** "The goal here is to turn your sidebar into inbox zero. You should try to end your day with all your threads gone or running, so when you go to bed and wake up the next day, you have some cool things to look at. But that doesn't mean we have cured the context switching costs—we haven't. We have just made it easy to see which context needs your attention."

**[40:46]** "And it's really to start rewiring a bit. This is where, if you have ADHD, you have a solid advantage. Because once you get in the mindset of 'thread is up, not my problem now', you're not going to get out of it."

**[40:57]** "What's something I want to add to T3 Code? I'm going to be so real: T3 Code has progressed so much and added so many of the things I wanted, I don't really think about it that much anymore. Like I I don't—I'm running out of things to add, which is great. It means we're doing very well. Once Orchestrator v2 is in, that will change."

**[41:12]** "But let's say I want some things, and I do. I have a couple in mind. Here's the first one: I would really like a simple and minimal queuing system where I can send a message and it will show as pending, and it will go up when the next tool call is completed, or I can click 'Steer' and immediately send it. The attached screenshot shows an example of what I'm thinking of here from another app."

**[41:33]** "Since I don't have a good way to get the screenshot cuz my Codex don't reset for another 3 hours or so, you should be able to find a good example of this in Codex. Look for screenshots online if necessary."

**[41:44]** "I have two tips I'm about to give you that are important. They're going to be rapid fire, so pay attention right now. Tip one: look at the computer I have selected on the bottom left. This is one of the things I think T3 Code does exceptionally. Right now, it's Theo's MacBook Pro."

---

## 2. ON-SCREEN VISUALS

- **[39:00] - [39:35]**: Full screen view of Theo’s Twitch Stream Manager showing:
  - Top stats: Stream Manager (5:46:59), CPU 42%, Dropped 0.0%, 1,143 Viewers, 1080p 60fps.
  - Chat window: Live chat messages discussing the "settle" solution, whether threads are histories, etc. Chat message highlighted: `@theo do you keep them all straight in your head?`.
  - Activity Feed on the right: Subscriptions (Prime subs, renewals).
  - Bottom macOS dock showing applications: Notion, Terminal, T3 Code icon, Discord, Visual Studio Code.
  - Camera inset of Theo speaking with microphone in upper right corner.

- **[39:36] - [40:15]**: Theo brings up the **T3 Code** macOS desktop application window over the stream background.
  - **Sidebar (Left)**: Shows active workspace `pingdotgg/t3code` and list of active threads:
    - `Stream-Completed Paragraphs Earlier` (#11082) - status checkmark `Done`.
    - `Build Many-to-Many Durable Objects` (#10843) - status checkmark `Done`.
    - `Thread Linking and Reasoning Traces` - status `Settle`.
    - `Explore Thread Popout Windows`.
    - `Audit and Improve SwiftUI App`.
    - `Local PR Review and CI Tooling`.
    - `Prioritize Abandoned Side Projects`.
  - **Main Thread View**:
    - Thread title: `fleet / Compare Prompt Response Times`.
    - Elapsed runtime: `Worked for 8m 37s`.
    - User prompt & Assistant response regarding response times from late Jan/Feb vs now.
    - Model pill: `Claude Opus 4.5`, `High · 1M`, `Full access`, `Theo's MacBook Pro`, `Local checkout`.

- **[40:11] - [40:16]**: Theo hovers over the thread `Local PR Review and CI Tooling`, clicking the checkmark icon labeled **"Settle"**. The thread immediately disappears/settles from the active sidebar view.

- **[41:13] - [41:16]**: Theo opens the quick project switcher / command palette in T3 Code:
  - Lists projects: `pingdotgg/t3code` (planes/t3code-3), `t3dotgg/fleet`, `melee`, `melee-mac`, `sandbox`, `pingdotgg/lukebed`.

- **[41:16] - [41:43]**: Opens a **New Thread** view:
  - Title placeholder: `What should we build in pingdotgg/t3code...`
  - Selected Model: `Claude Fable 5.1`, `High · 1M`, `Full access`, `Theo's MacBook Pro`, `New worktree`.
  - Prompt text field where Theo pastes/types:
    > *"I would really like a simple and minimal queuing system where I can send a message and it will show as pending, and it will go up when the next tool call is completed or I can click 'Steer' and immediately send it. The attached screenshot shows an example of what I'm thinking of here from another app. Since I don't have a good way to get the screenshot cuz my codex don't reset for another 3 hours or so, you should be able to find a good example of this in Codex. Look for screenshots online if necessary."*

- **[41:44] - [42:00]**: Theo gestures towards the bottom left pill underneath the prompt input field:
  - Pill showing: `Theo's MacBook Pro` (machine selector / execution target) alongside `New worktree`.

---

## 3. WORKFLOW & TECHNICAL BREAKDOWN

### Workflow Steps
1. **Mental Model Shift: Threads as Tasks, Not Histories** ([39:41] - [39:53]):
   - Threads shouldn't be treated as permanent chat logs or long-term searchable archives.
   - They represent transient actionable tasks ("to-dos"). When finished or settled, they should be cleared from view.
2. **Inbox Zero via "Settle"** ([40:10] - [40:35]):
   - Once a task/thread completes its objective, the developer clicks "Settle" to archive/dismiss it from the primary workspace sidebar.
   - Objective: Clear the sidebar so only running or active tasks remain before stepping away.
3. **Queueing & Mid-Execution Steering Prompting** ([41:16] - [41:43]):
   - Authoring a feature request to an agent (`Claude Fable 5.1`) to build a message queuing system within T3 Code.
   - Instructing the model to reference external UI paradigms (like OpenAI Codex/Canvas activity queues) where messages can either queue until a tool call completes or trigger an immediate "Steer" interrupt.

### Tools, Models, CLIs, Services
- **T3 Code**: Open-source multi-agent developer workbench UI developed by Theo's team.
- **Codex / Codex Activity**: OpenAI's Codex environment/activity view mentioned as inspiration and a competitor UI ([39:11], [41:35]).
- **Claude Opus 4.5 / Claude Fable 5.1**: Models configured in T3 Code's model selector dropdowns ([39:37], [41:16]).
- **Twitch Stream Manager**: Live streaming dashboard displayed at start ([39:00] - [39:35]).

### Concrete Practices, Rules of Thumb, Prompts & Configs
- **Inbox Zero Sidebar Habit** ([40:25] - [40:35]): End each working day with all threads either running asynchronously or "Settled", so morning check-in starts clean with completed outputs.
- **Detached Task Management ("Thread is up, not my problem now")** ([40:50] - [40:57]): Kick off the agent thread, detach emotionally and cognitively from watching it execute, and switch context or relax.

### Tradeoffs, Caveats, Costs, Failure Modes & What NOT To Do
- **Context Switching Overhead** ([40:36] - [40:45]): Settling threads and organizing UI doesn't eliminate human context switching mental costs—it merely highlights which task currently requires developer intervention.
- **Codex Rate Limiting** ([41:34] - [41:37]): Theo notes his Codex access is rate-limited and won't reset for 3 hours, preventing him from capturing a fresh UI screenshot.

### Comparisons
- **"Settle" vs Traditional "Archive"** ([40:16] - [40:25]): Theo explains Settle is distinct because it enforces an active to-do / task lifecycle rather than just dumping logs into cold storage.
- **T3 Code vs Competitor UIs (Codex Activity)** ([39:03] - [39:23]): Theo argues competitors have failed to capture the right asynchronous agent UX/queueing model.

### Sponsor Segment
- None in this segment.

### Open Questions / Ambiguities
- "Orchestrator v2" is teased ([41:09] - [41:12]) as the next major upgrade that will drastically change what features T3 Code will need, but specific architectural details are not given here.

### Notable Verbatim Quotes
- **[39:44]**: *"Threads are not histories that you actively go back to all the time. Threads are tasks. They're to-dos. And when they are not working, they should not matter."*
- **[40:25]**: *"The goal here is to turn your sidebar into inbox zero. You should try to end your day with all your threads gone or running..."*
- **[40:51]**: *"Because once you get in the mindset of 'thread is up, not my problem now', you're not going to get out of it."*
