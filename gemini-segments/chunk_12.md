# Chunk 12 (36:00 - 39:00) [model: gemini-3.8-flash-tiered]

Here is the detailed technical report and analysis for chunk #12 ([36:00]–[39:00]).

---

### 1. TRANSCRIPT

**[36:00]** "making money. Like, I know this shit's expensive, but devs make a lot of money, and the companies hiring devs also make a lot of money. Burn the money when you have it, burn somebody else's when you don't. So the core thing I'm trying to say here is that at each of these stages, from"

**[36:14]** "problem, to knowing what you want to do, to the code being written and merged, too many of y'all live, not even this whole range, but like between a small set here, where you are just letting the agent operate between knowing what you want and PR filed."

**[36:29]** "I want you to do this: go all the way from where you first hear about the problem to when you hit merge, and maybe even let the agent merge itself once you build more confidence. And now your job is talking to users, and of course SRE for when things do inevitably fail."

**[36:48]** "The time thinking about this changes you in important ways. So again, Dan, I respect you heavily. You were fantastic to work with, but I will push back on this specifically. Because I again, I even gave myself this quote earlier to make sure I have my get out of jail free card. I'm not saying think less."

**[37:06]** "And I personally believe it is a better use of our time to think about problems agents can't solve than the ones agents can. You will learn more and better yourself more thinking about the problems that your agents can't solve or reading through the solutions that they can solve than you would get thinking about a problem for days that an agent can solve in minutes."

**[37:28]** "I'm not saying that you should replace your thinking with the agent, I'm saying that you should optimize for thinking about things that matter more. 'Don't outsource thinking, scale it.' Yes, exactly! Pull in the model to figure out if you need to think about the thing, and if you do, that's where your brain energy goes."

**[37:42]** "And we're going to get to this tip in a bit, but part of the skill here isn't to give it the task, let it go do the thing while you go and play a video game. Since the agent's doing the task, it's time for you to do the next task, and then the next one, and then the next one, and then you see the first one done, so you go back and check it."

**[37:58]** "And that's where this starts to get really cool. If you let the agent run for this whole path, this can take hours. It is possible that from when you show it the problem to when the PR is ready to go, the agent has to run for a couple hours. Maybe it runs for 30 minutes and it tests the thing quick, it gets up a pull request, it waits 15 minutes for getting, I don't know, like a review from any of our awesome AI code review sponsors,"

**[38:22]** "and then it spends 10 minutes fixing the changes, puts it up again, waits another 15 for a follow-up review, addresses those, and now it's good to go. That's an hour plus that you could be spending sending more prompts to other threads to do more things."

**[38:36]** "Here's where that ends, because I'm going to be so fucking real: I have been very kind and polite to the alternatives to T3 Code, but they fucking suck when you have more than three threads going. And here is where we need to talk about a very good question we just got from Strawman Twitch: 'How do you keep them all straight in your head?' I'm going to be so real with you: if you're not using T3 Code, I do not know how you do it. I hate that—"

---

### 2. ON-SCREEN VISUALS

- **[36:00]–[36:47]**: Excalidraw canvas (titled *"Tokenmaxxing time"*, zoom at 63%).
  - Initial nodes: `Knowing what you want` connected via arrow to `Merge` (dashed border boxes).
  - At **[36:08]–[36:11]**, Theo adds an incoming arrow pointing to `Knowing what you want`.
  - At **[36:12]–[36:16]**, he duplicates the box, moves it left, and renames it `Problem`.
  - At **[36:19]–[36:25]**, he draws two vertical dashed lines enclosing the narrow section between `Knowing what you want` and `Merge` to represent where most developers narrowly confine agent autonomy.
  - At **[36:29]–[36:37]**, he relocates the first dashed vertical line far left before `Problem`, and adds another dashed boundary past `Merge`, illustrating the expanded pipeline from initial bug/feature intake to post-merge deployment.
  - At **[36:41]–[36:46]**, he draws vertical downward arrows into the outer boundaries, labeling them verbally as *talking to users* and *SRE*.
  - In top-right corner of Excalidraw, small handwritten notes are visible:
    - `"dan thinks this"`
    - `"- is paid off -"`
    - `"now Anthropic has paid you off"`
- **[36:48]–[37:57]**: Switch to Twitch stream chat screen (`Stream Manager`).
  - Highlights user comments in chat, notably responding to Dan: *"I think I fundamentally disagree with the premise, but not necessarily the conclusion. Time spent thinking about stuff that you later find a shortcut isn't necessarily wasted; the thinking changes you in important ways."*
  - Theo reads chat comment from `ryanfbales`: *"DON'T outsource thinking, SCALE it"*.
  - Chat contains conversations about running multiple Claude accounts via cliproxy, sub costs, ban risks, and task division.
- **[37:58]–[38:48]**: Returns to Excalidraw canvas (zoom at 43%).
  - Theo draws a long overarching top arrow starting from `Problem` bypassing the intermediate boxes and pointing straight into `Merge`, indicating an autonomous agent executing the full end-to-end task cycle over hours.
  - At **[38:08]–[38:11]**, he adds a vertical pointer indicating human checkpoints/interventions during long runs.
- **[38:49]–[39:00]**: Switches back to Twitch `Stream Manager` chat view.
  - Highlights chat question from `oliviawoolfe`: *"How do you keep them all straight in your head"*, which Theo refers to as *Strawman Twitch*.

---

### 3. WORKFLOW & TECHNICAL BREAKDOWN

#### Workflow Steps
1. **Expanding Agent Scope ([36:08]–[36:40])**:
   - *Conventional/Restricted Agent Use*: User figures out what they want, writes a prompt, agent writes code, files PR (`Knowing what you want` $\rightarrow$ `Merge`).
   - *Full Autonomous Range*: Feed raw user/problem description directly into the agent (`Problem`), let agent reason about requirements, write code, run tests, self-review, create PR, and potentially merge once validated.
2. **Shift in Developer Role ([36:40]–[36:47])**:
   - Human developer shifts upstream to customer research/talking to users and downstream to Site Reliability Engineering (SRE) / failure monitoring.
3. **Pipelining / Asynchronous Multi-Threading ([37:45]–[38:35])**:
   - Developers should avoid sitting idle watching an agent execute a single task.
   - While Agent 1 runs a multi-step task (e.g., 30m test execution, 15m automated code review wait, 10m fixes, 15m re-review = ~1+ hour total), the developer dispatches tasks to Thread 2, Thread 3, Thread 4, cycling back only when an agent finishes or requests input.

#### Tools, Models, CLIs, Services
- **T3 Code** ([38:40]–[39:00]): Theo's custom multi-thread agent orchestration tool, built specifically to manage multiple concurrent agent branches/threads cleanly without mental overhead.
- **AI Code Review Tools** ([38:18]–[38:22]): Automated PR reviewer agents integrated into CI/PR workflows.
- **Excalidraw** ([36:00]–[36:47], [37:58]–[38:47]): Used to diagram software delivery and agent integration stages.
- **Twitch Stream Chat** ([36:48]–[37:57], [38:49]–[39:00]): Stream chat interactions with viewers (`ryanfbales`, `oliviawoolfe`, Dan).

#### Concrete Practices, Rules of Thumb, Prompts & Configs
- **"Don't outsource thinking, scale it" ([37:34]–[37:41])**: Use the model as a triage layer to determine whether a problem requires deep human cognition; only spend human brainpower on the unsolvable or high-leverage problems.
- **Multi-tasking across parallel agent threads ([37:52]–[38:35])**: Always have the next prompt/task queued up while waiting on long autonomous agent workflows.

#### Tradeoffs, Caveats, Costs, Failure Modes & What NOT To Do
- **Idle Waiting ("Gaming trap") ([37:45]–[37:51])**: Do *not* trigger an agent task and go play video games; treat agent processing time as pipeline capacity for concurrent engineering tasks.
- **Tool breakdown at scale ([38:43]–[38:47])**: Existing alternatives to T3 Code collapse usability-wise once running more than 3 parallel agent threads.

#### Comparisons
- **Standard agent usage vs. End-to-end autonomous lifecycle ([36:19]–[36:40])**: Standard usage restricts agent to writing code between clear spec and PR; high-leverage usage hands the agent the problem from bug discovery to merge.
- **T3 Code vs. Alternative agent harnesses ([38:40]–[39:00])**: Alternatives fail to maintain context and usability when managing 3+ concurrent threads.

#### Sponsor Segment
- At **[38:18]–[38:21]**, Theo jokingly/casually mentions *"any of our awesome AI code review sponsors"* when walking through autonomous PR review wait cycles, though no specific dedicated ad read is triggered.

#### Open Questions / Ambiguities
- Theo cuts off mid-sentence at **[39:00]** right as he is about to explain specifically why competing multi-agent tools fail at handling more than three threads and how T3 Code solves keeping them straight.

#### Notable Verbatim Quotes
- **[36:05]–[36:08]**: *"Burn the money when you have it, burn somebody else's when you don't."*
- **[37:06]–[37:13]**: *"I personally believe it is a better use of our time to think about problems agents can't solve than the ones agents can."*
- **[37:34]–[37:36]**: *"Don't outsource thinking, scale it. Yes, exactly."*
- **[38:43]–[38:47]**: *"I have been very kind and polite to the alternatives to T3 Code, but they fucking suck when you have more than three threads going."*
