# Chunk 14 (42:00 - 45:00) [model: gemini-3.8-flash-tiered]

Here is the detailed breakdown of the video segment from **[42:00] to [45:00]**.

---

## 1. TRANSCRIPT

**[42:00]** That is the computer I'm currently using. This computer is going to have to be closed when I go downstairs later. I don't know if this thread will be done by then. So I am not going to run this on this computer because I don't run anything on this computer other than my fleet management, cuz I'm doing that in the loop.

**[42:16]** So we're going to click here. This could be any repo, and as long as the origin for Git is the same on the different machines, they will all be bunched under here. So I can pick any of my servers and pick where I want this to run.

**[42:27]** Usually I pick one of these three cuz they're my Linux boxes, but if I really want this to work on mobile or do computer use, which right now is better in macOS, I can pick my two Macs at the bottom here to do it. I don't care for this one, so I'm just going to throw it on a random cloud server.

**[42:40]** Cool. Now it's going. And I just realized I missed the second tip, so I will give that after showing another thing that I want to fix. If I hop in here to Connections...

**[42:50]** ...and scroll down, you'll see all the devices that currently have connected. I hate the UI here because you have update or disconnect and no remove for my T3 Connect machines, and disconnect doesn't seem like it is or isn't permanent, so it's not very clear.

**[43:04]** So here's what I'm going to do: going to grab a screenshot of the whole UI here. Screenshot grabbed. Going to go back.

**[43:11]** `Command+Shift+O`, enter, new thread, cool. Paste. I really want to rethink the UI for the devices connected in T3 Connect in Settings on the desktop app. There's a couple issues I have. First, I feel like disconnect doesn't seem as temporary as it is; it would be nice if that was a toggle instead.

**[43:29]** I also don't like that when update is an option, remove isn't. I should always be able to remove, and it should be very clear that it's a permanent destructive action. If you think this is simple enough to do directly, go do it and send me a screenshot. If you feel like you aren't quite sure, make me a few mocks using my HTML skill, and we can decide between them. Cool.

**[43:49]** There's a couple things I did here that might be useful. First, I gave it the exact issue I have with not a prescribed solution, but the problem, and then some ideas of solutions. I then told it that it can go do it directly if it has a solution it's happy with, and I also told it that if it doesn't, to give me mocks using a skill I built so that we can make a better decision together.

**[44:11]** And now if it does make one solution I don't like it, I can tell it again like, "Go make the mocks," and it knows what I mean. And here is where one of my favorite T3 Code pro tips comes in. I'm not going to press enter; I'm going to press `Command+Enter`, which sends off the thread in the background and leaves me exactly where I am.

**[44:26]** So I can now send off another prompt without having to do anything. It's very nice. And this helps you get into the mindset of, "Oh, that's a problem, I will go fire it off and I will look when I am done." I do not check my threads until they say done or input in the corner.

**[44:42]** And if you're too lazy to even pick which server to run, Maria has built an awesome feature for you in Settings here: Load balancing. You can now set up auto load balancing across all of the servers that you have connected in T3 Code, so it will fire off the threads across your different machines. And once you work...

---

## 2. ON-SCREEN VISUALS

- **[42:00] - [42:16]**: In the T3 Code app window, the prompt box for repo `pingdotgg/t3code` contains the prompt text: *"I would really like a simple and minimal queuing system where I can send a message and it will show as pending. It will go up when the next tool call is completed or I can click "Steer" and immediately send it..."*. Theo hovers over the machine target selector pill showing `🖥️ Theo's MacBook Pro` next to `🔀 New worktree` and `origin/main`.
- **[42:17] - [42:38]**: Theo clicks on `Theo's MacBook Pro`, revealing the **"Run on"** dropdown list of remote execution target machines:
  - `Theo's MacBook Pro` (current local machine)
  - `alvin`
  - `bb-1`
  - `cup2`
  - `leftbook`
  - `ProMini`
- **[42:39] - [42:45]**: Theo clicks `alvin`. The machine badge updates to `🖥️ alvin`. The thread begins execution (`Setting up worktree...`). The sidebar updates with thread title `Add Pending Message Queue and Steer`.
- **[42:46] - [43:03]**: Theo clicks the gear icon / Settings navigation bar on the left sidebar and navigates to **Settings / Connections**:
  - Top environment settings: Environment icon, reachable IPs (`192.168.31.87:3773`), Tailscale HTTPS, T3 Connect toggles.
  - Authorized clients: `T3 Code Desktop (this device)`, `T3 Connect connect`, `macOS - Chrome`.
  - Remote environments: list of machines (`alvin`, `bb-1`, `cup2`, `leftbook`, `ProMini`, `TheoRoom`, `framework-pro`), showing their status badges (`Automatic (Cloud VM)`, `Automatic (Laptop)`, `Automatic (Mini PC)`), along with action buttons (`Update`, `Disconnect`, `Remove`, `Connecting...`, `Connect`).
- **[43:04] - [43:09]**: Theo activates macOS region screen-capture overlay, dragging a bounding box over the Remote environments list section in the Settings / Connections panel.
- **[43:10] - [43:48]**: Theo navigates back to the main T3 Code interface, hits `Cmd+Shift+O` to open a new thread modal, pastes the screenshot into the prompt box, and uses macOS voice dictation (microphone waveform active at bottom of prompt bar) to dictate the issue description and instructions for rethinking the UI.
- **[43:49] - [44:20]**: Theo reviews the prompt text on-screen. Config pills under the prompt: Model `Claude Fable 0.1`, context `High - 1M`, permissions `Full access`, machine selector `🖥️ alvin`, worktree `🔀 New worktree`.
- **[44:21] - [44:30]**: Theo presses `Command+Enter`. A toast notification pops up in the top right corner: `Started in background`. The input field clears instantly, leaving Theo ready to write the next prompt immediately. On the left sidebar, a new background thread appears titled `Clarify Device Disconnect and Removal`.
- **[44:31] - [44:41]**: Theo points to the camera while discussing background task dispatching and the mindset of waiting for thread status indicators to show `Done` or `Input`.
- **[44:42] - [45:00]**: Theo re-enters **Settings / Connections**, scrolls down past the remote environments list to reveal the **Load balancing** section:
  - Header: `Load balancing`
  - Subheader: `Automatically balance load` with description: *"Choose a machine automatically for new threads in shared projects."*
  - List of connected machines with load status tags: `leftbook (Normal)`, `bb-1 (Normal)`, `ProMini (Normal)`, `cup2 (Normal)`, `alvin (Normal)`, `zbook (Normal)`, `TheoRoom (Normal)`, `Theo's MacBook Pro (Normal)`.

---

## 3. WORKFLOW & TECHNICAL BREAKDOWN

### Workflow Steps
1. **Target Machine Selection & Git Worktree Offloading ([42:00] - [42:40])**:
   - Rather than executing intensive tasks locally on his active laptop (which will sleep when closed), Theo selects a dedicated remote runner (`alvin`) from the machine selector dropdown.
   - As long as the Git origin URL matches across machines, T3 Code automatically provisions a new worktree on the selected remote instance.
2. **Visual Bug / Feature Reporting via Screenshot & Dictation ([42:45] - [43:48])**:
   - Theo spots suboptimal UX in Settings > Connections.
   - Captures a quick screenshot of the UI.
   - Opens a new thread (`Cmd+Shift+O`), pastes the image, and dictates the core problem, user intent, and suggested solutions without prescribing a brittle implementation.
3. **Branching Model Output: Direct Implementation vs. Mockups ([43:37] - [44:16])**:
   - Theo instructs the model: if the fix is trivial/obvious, implement it directly and attach a screenshot.
   - If ambiguous, use his custom HTML skill to create several interactive mocks for human comparison and decision-making.
4. **Background Thread Dispatch (`Cmd+Enter`) ([44:17] - [44:41])**:
   - Submits prompts with `Cmd+Enter` instead of `Enter`, launching the job asynchronously in the background.
   - Keeps the composer clear and ready for the next task without blocking the developer's attention.
5. **Automated Load Balancing across Server Fleet ([44:42] - [45:00])**:
   - Enables "Automatically balance load" in settings, allowing T3 Code to assign incoming threads to the least-utilized connected machine automatically.

### Tools, Models, CLIs, Services
- **T3 Code**: Core AI development desktop environment and fleet coordinator.
- **T3 Connect**: Remote machine connection protocol/agent linking desktop, laptops, cloud VMs, and mini PCs.
- **Git Worktrees**: Underlying mechanism enabling isolated parallel branches across disparate machines sharing the same remote repo origin.
- **Claude Fable 0.1 / GPT-5 Astra**: AI models shown configured in the dropdowns.
- **Custom HTML Mock Skill**: Custom internal agent skill used to generate interactive HTML/CSS mockups when design choices need human review.
- **Tailscale HTTPS**: Integrated networking option visible in Settings.
- **macOS Dictation**: Used to rapidly dictate structured prompts into the input box.

### Concrete Practices, Rules of Thumb, Prompts & Configs
- **Don't Run Builds on the Host Laptop ([42:00] - [42:15])**: Reserve the main laptop exclusively for UI/fleet orchestration; execute builds and agents on headless Linux boxes or cloud VMs so laptop closure or sleep mode doesn't terminate runs.
- **Platform-Specific Targeting ([42:27] - [42:36])**:
  - Target Linux servers for standard headless code tasks.
  - Target macOS nodes when automated testing requires macOS-specific computer use or mobile simulators.
- **Two-Tier Model Delegation Prompt Pattern ([43:37] - [44:16])**:
  - *"If you think this is simple enough to do directly, go do it and send me a screenshot. If you feel like you aren't quite sure, make me a few mocks using my HTML skill and we can decide between them."*
- **Async Dispatch via `Command+Enter` ([44:17] - [44:30])**: Submit tasks to run in the background to maintain an uninterrupted stream of issue dispatching.
- **Asynchronous Attention Rule ([44:36] - [44:42])**: Never watch an agent think; ignore dispatched threads until their status badge explicitly turns to `Done` or requests user `Input`.

### Tradeoffs, Caveats, Costs, Failure Modes & What NOT To Do
- **Do NOT babysit agent threads**: Staring at active tool calls destroys developer throughput. Dispatch asynchronously and check only upon completion.
- **Ambiguous Destructive Actions**: Disconnecting vs. removing a remote runner should never be conflated; destructive machine unregistration should always be explicit and accessible.
- **Local Execution Vulnerability**: Running long AI tasks locally on a laptop causes job death if the lid closes or Wi-Fi drops.

### Comparisons
- **Linux Boxes vs. macOS Runners ([42:27] - [42:36])**: Linux boxes are favored for headless compute; macOS runners are selected specifically when OS-level GUI / computer use or mobile workflows are required.
- **Direct Code Modification vs. HTML Mocks ([43:37] - [44:16])**: Directly committing changes works for simple UI tweaks, whereas generating HTML mocks is preferred for multi-option visual redesigns.

### Sponsor Segment
- None in this clip.

### Open Questions / Ambiguities
- Theo mentions at [42:41] that he "missed the second tip" from his list of tips, postponing it to address the Settings UI fix first.

### Notable Verbatim Quotes
- **[44:18]**: *"I'm not going to press enter, I'm going to press command enter, which sends off the thread in the background and leaves me exactly where I am."*
- **[44:32]**: *"And this helps you get into the mindset of, 'Oh, that's a problem, I will go fire it off and I will look when I am done.' I do not check my threads until they say done or input in the corner."*
