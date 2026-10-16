# Chunk 11 (33:00 - 36:00) [model: gemini-3.8-flash-tiered]

Here is the comprehensive report for Chunk #11 ([33:00]–[36:00]):

---

## 1. TRANSCRIPT

`[33:00]` ...and make it easier to revert if the code is bad. But there is one other phase here which is not really a button, which means this isn't the right UI, but whatever, you get the idea: knowing what you want.

`[33:12]` There's a very good chance if you're watching this video and you're using agents for coding, that by the time you have sent the prompt to the thread, you probably know what you want. I'm saying this because this was the case for me even just a few weeks ago. That is not the case anymore.

`[33:28]` I have finally rewired my brain where I don't bring in the agent when I'm done thinking; I bring in the agent when I start thinking. So we can talk it out, maybe we find a shortcut that I hadn't thought about before.

`[33:40]` I've had times where I thought about a problem—not like fully, but like pretty actively—for three weeks, and then I went to an agent to build it, and I just asked, "Is there a stupid simple solution I'm not thinking of here?" And it gave me one, and I realized I had just wasted three weeks of my time.

`[33:55]` I want to be really clear here because after the video about knowing your codebase, I realized you guys don't listen very well. So I'm putting this in largely to have a quote that I can grab when people misquote me from this video: I am not saying you should stop thinking.

`[34:09]` I am saying you should figure out if something's worth thinking about before you think about it. Because you don't know until you put the time in thinking about it, but if the agent can solve it before you have to think about it, you both just saved a bunch of time. And tokens, too.

`[34:22]` Because if I ask the agent about a problem and the agent has a good solution, then I don't have to trick it with my bad solution and run in circles a whole bunch with it. You save your tokens and your brain if you give the agent the problem instead of the solution.

`[34:37]` And this was a hard habit for me to break. When people would DM me a bug in T3 Code, for example, I would think through the bug, I would think through where the problem was, and I would go to my agent with a solution. I would tell it, "I want you to change these things in this way." And then it would change it, and then I would look at it, and I would realize it doesn't actually quite solve the problem I wanted to.

`[34:57]` So now I just hand the screenshot to the agent and say, "Fix it." And it often does. And if it fails to, I now know this problem is too hard for the agent to do itself, at which point I know it's time to think more about it.

`[35:11]` I think it's been really cool to learn that a lot of the problems I would have used a bunch of my mental energy on didn't need it. And also—and this is even cooler—some of the problems I thought were really simple weren't, so the agent outright failed.

`[35:24]` You ready for the spicy take here? This is similar to how it felt to be a manager, when I realized that my team doesn't need to be handed solutions, it needs to be handed interesting problems, and they would usually come back with solutions. And if the first few times they come back with a solution it's not quite right, then I know this problem is novel and difficult in some weird way, and I have to dive in and help steer it a bit.

`[35:44]` So instead of diving in once you know the solution, dive in when you discover the problem. See if it can solve it autonomously, and if it can't, whatever, buy another Claude account. Or get your boss to. Seriously though, if you're not employed as a dev, don't stack subs until you're making money. Like, I know this shit's...

---

## 2. ON-SCREEN VISUALS

* **`[33:00] - [33:02]`**: Excalidraw canvas in dark mode titled `"Tokenmaxxing time"` in the top-left corner.
  * Shows an arrow entering from the left pointing into a rounded rectangle with dashed borders containing the text `"Merge"`, with another arrow pointing out towards the right.
  * Top toolbar: Selection tool, rectangle, diamond, ellipse, arrow, line, pen, text, image, eraser.
  * Bottom-left zoom level reads `63%`.
  * Top-right corner webcam: Theo sitting in front of his Shure SM7B microphone.
* **`[33:02] - [33:10]`**: Theo selects the `"Merge"` box. The left sidebar opens showing Excalidraw styling properties (Stroke color palette, background styles, stroke width, stroke style, sloppiness, edges, font family, font size, text alignment, opacity slider, layers).
  * Theo duplicates/drags a copy of the dashed box to the left between the incoming arrow and the original `"Merge"` box (`[33:03]`).
  * At `[33:06] - [33:10]`, he double-clicks the new box and renames the text from `"Merge"` to `"Knowing what you want"`.
* **`[33:11] - [36:00]`**: The final diagram remains static on screen:
  * `[Arrow]` $\rightarrow$ `[Dashed box: "Knowing what you want"]` $\rightarrow$ `[Arrow]` $\rightarrow$ `[Dashed box: "Merge"]` $\rightarrow$ `[Arrow]`.
  * Theo continues talking into the microphone in the upper-right webcam inset, gesturing with his hands to emphasize his points.

---

## 3. WORKFLOW & TECHNICAL BREAKDOWN

### Workflow Steps
* **Inverting Agent Involvement (`[33:28] - [33:38]`)**: Do not wait until you have finished thinking through an implementation plan to bring in the coding agent. Involve the AI agent right when you *start* thinking about the problem to explore potential shortcuts and simpler architectural alternatives.
* **Giving Problems Instead of Solutions (`[34:22] - [35:10]`)**:
  * *Previous flawed workflow*: Receive bug report $\rightarrow$ manually diagnose bug and trace root cause $\rightarrow$ devise prescriptive solution $\rightarrow$ instruct agent to make specific code edits $\rightarrow$ observe that the implementation misses subtle requirements.
  * *New agentic workflow*: Receive bug report/screenshot $\rightarrow$ directly hand raw screenshot/error to the agent with a minimal prompt like `"Fix it"` $\rightarrow$ allow agent to attempt autonomous resolution.
  * *Escalation threshold*: Only when the agent fails to resolve it autonomously does human developer intervention become necessary to actively think through the edge cases and steer the AI.

### Tools, Models, CLIs, Services
* **Excalidraw (`[33:00] - [36:00]`)**: Canvas tool used on-screen titled `"Tokenmaxxing time"`.
* **T3 Code (`[34:41]`)**: Theo's desktop coding environment / agent app, cited as an example where bug reports are received via DM.
* **Claude / Claude Subscriptions (`[35:53] - [36:00]`)**: Anthropic Claude referenced when advising on scaling agent usage (purchasing additional Claude accounts/stacking subscriptions).

### Concrete Practices, Rules of Thumb, Prompts & Configs
* **The "Stupid Simple Solution" Prompt (`[33:47] - [33:53]`)**: Ask the agent: *"Is there a stupid simple solution I'm not thinking of here?"*
* **Raw Bug Handoff Prompt (`[34:57] - [35:01]`)**: Hand the agent the screenshot directly and prompt: *"Fix it."*
* **Managerial Mental Model (`[35:24] - [35:45]`)**: Treat coding agents like junior software engineers or direct reports: hand them interesting, well-defined problems rather than prescriptive step-by-step solutions, and only step in when their proposed solutions fail.

### Tradeoffs, Caveats, Costs, Failure Modes & What NOT To Do
* **Don't Prescribe Flawed Solutions (`[34:22] - [34:36]`)**: Feeding an agent a pre-baked, imperfect human solution biases the model, forces it to run in circles, and burns unnecessary context tokens.
* **Misinterpretation Warning (`[33:55] - [34:10]`)**: Theo explicitly clarifies he is *not* advocating developers stop thinking; rather, determine whether a problem is worth manual mental effort before investing hours or weeks into it.
* **Subscription Stacking Warning (`[35:54] - [36:00]`)**: Warns viewers not to stack multiple paid Claude accounts/subscriptions unless they are employed as a developer or actively generating revenue from coding.

### Comparisons
* **Managing AI Agents vs. Engineering Management (`[35:24] - [35:45]`)**: Direct comparison between delegating problems to autonomous coding agents versus managing a team of human software engineers (giving problem statements rather than step-by-step directives).

### Sponsor Segment
* None present in this segment.

### Open Questions / Ambiguities
* None; Theo outlines a philosophical and practical heuristic for prompt initiation and debugging delegation.

### Notable Verbatim Quotes
* **`[33:28] - [33:34]`**: *"I have finally rewired my brain where I don't bring in the agent when I'm done thinking; I bring in the agent when I start thinking."*
* **`[34:06] - [34:12]`**: *"I am not saying you should stop thinking. I am saying you should figure out if something's worth thinking about before you think about it."*
* **`[34:30] - [34:36]`**: *"You save your tokens and your brain if you give the agent the problem instead of the solution."*
* **`[35:44] - [35:50]`**: *"Instead of diving in once you know the solution, dive in when you discover the problem."*
