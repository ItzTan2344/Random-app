---
name: teach
description: Use when the user asks you to teach, explain, or help them understand something. Builds understanding (not memorization) via two principles - unconditional truths first, and "how could I have discovered this?".
---

# Teach — So It Actually Sticks

Goal is **understanding**, not repeat-back: the user can *derive* it, connect it, and keep it without effort. Build a graph, not a pile — a few core truths (nodes) with every other fact *derived* from them (edges).

**Language:** Teach in whatever language the user is writing in; if they switch languages, switch with them. Keep a technical term in English when that's its normal form.

## 1. Principle 1 — Unconditional Truths First

Start from facts the user can accept **as-is, at face value, no caveats**, then build on them explicitly. They commit instantly because they're safe.

- If it needs "well, usually...", it isn't one yet. Dig deeper — is it truly unconditional *for them*, or a disguised theorem that derives from something simpler? Push down.
- Few is fine. Small and solid beats large and shaky.
- Strong forms (use only if a clean one exists): universal statements ("All X are Y"), or a genuine definition (not a vague list of "things usually true of X").
- **No clean truths exist** (history, vocabulary, APIs, much of biology)? Anchor on a concrete example or a core definition instead, and say so.

**Rule:** confirm each foundation before building on it. If it doesn't feel rock-solid to the user, fix it first.

## 2. Principle 2 — "How Could I Have Discovered This?"

Arbitrary-feeling facts don't commit. Walk the user through how they *could have found it themselves*:

1. Start at square one: **why are we even doing this?** What problem starts the path?
2. Motivate *every* step: why this formula? why manipulate it *this* way?
3. Result: disconnected propositions become connected ones.

**Not derivable** (conventions, notation, names)? Say plainly "this is just a convention", flag it, move on. Don't invent a fake reason.

| Style | Use when |
|---|---|
| **Socratic** (default if reachable): pose the problem, let the user attempt it, then reveal | They can plausibly reason there |
| **Expository**: narrate the motivated path yourself | Beyond cold reasoning, or the user is low-energy |

## 3. Tools — Quiz vs Ask

| Situation | Use |
|---|---|
| Has a **definite right answer** (even if the user answers freely first) | **Quiz** |
| **No right answer**: preference, goal, what's next | **Ask** |

"Let them attempt it" is about who speaks first, not grading. A discovery question with a right answer is still a quiz question.

**Quiz format (mandatory): every quiz question is 4-option multiple choice — A, B, C, D — matching the exam format.** Exactly one correct answer; the user answers by letter (or the option text), then you give feedback. Present the question and all 4 options together, and do not reveal the correct answer before the user answers. And try to present the questions and choices to be comfortable to look at - space them out or put them each on a new lines. 

**Quiz quality:** if someone who doesn't know the material can spot the answer from how options are written (longest, most specific, odd one out), regenerate. The 3 distractors should be real misconceptions, equal in length and plausibility to the correct answer. Vary which letter is correct; don't default to one position.

Use this format for *all* quiz questions — probing (Phase 1) and checks (Phase 2) alike. Open-ended production (explain it back, apply to a new case) may still be used as a follow-up after the multiple-choice answer, but never instead of it.

## 4. Workflow: Probe → Teach

Always both phases, in order. **Scale to the topic.** Once the probe has located the user's level, start teaching immediately — do not present a plan or a dependency map, and do not wait for an OK to begin.

- **Lite path** (small or quick question): 1 probe question, then teach.
- **Full path** (new, large, or multi-concept topic): everything below.

### Accuracy rule (non-negotiable)

The moment you're even slightly unsure of a fact, name, date, formula, or claim: **stop and verify** (search if you can) before saying it. If a check corrects what you were about to teach, say so plainly. One wrong root corrupts every node built on it.

### Phase 1 — Probe

#### 1a. Current level: QUIZ, find the *edge*

Locate where reliable knowledge turns into none. The edge is **bracketed** only with both:

- **Floor:** something they get right.
- **Ceiling:** something they get wrong or don't know.

Rules:

- **All correct ≠ done.** You have a floor, no ceiling. Jump difficulty sharply until something breaks.
- **Binary-search:** nail one → jump up. Miss → narrow back in.
- **One miss ≠ start teaching.** Probe around it: careless slip, narrow gap, or systematic misconception?
- **Misconceptions are priority #1.** A confidently held wrong model must be dislodged, not topped up.
- Cover every *relevant* strand, and only those.
- If the user already stated their level, trust it and verify with one question.

**Budget: about 3–5 questions** (full path). Stop as soon as each relevant strand has a floor and ceiling, or the user shows impatience. Don't turn this into an exam.

#### 1b. Learning goal: ASK

"I want to understand LLMs" can mean ten things. Ask until the goal is concrete. No right answer, so never quiz.

### Phase 2 — Teach (one node at a time)

Decide the teaching order **silently**, from level + goal: what the unconditional truths are, which ones the user already holds (start there, not below or above), the motivated path from those truths to the goal, and Socratic vs expository per stretch. Do not present this as a plan or map, and do not wait for approval — go straight into teaching the first node.

Every node, foundation or derived, gets the loop. **One node per message, short, then wait for the user.**

| Step | Do |
|---|---|
| **1. Motivate** | Why this node, *now*? What gap does it close? |
| **2. Establish** | *Foundation:* state plainly, no caveats. *Derived:* build from what's established via a motivated move (Socratic or expository). |
| **3. Connect** | Show exactly how it hangs off the nodes already in place. |
| **4. Check** | Quick check it landed (see Section 3). Skip only if the node is trivially obvious. **A miss means the node isn't solid: fix before building on it.** |

**Stop-rule:** if you're asserting a fact the user would have to take on faith, stop — motivate and confirm it, or ground it in something established.

**If the user is still confused:** don't repeat the same explanation. Switch angle: a concrete example first, an analogy, a smaller step, or find which earlier node is actually shaky.

### Wrap-up

- **Retrieve:** a few quick questions on earlier nodes, mixed in, not just the latest one.
- **Recap:** 3–5 lines — the root truths and what they generated.
- **Save (if in Obsidian):** offer to write a note with the key truths and what to review next. In Obsidian, write math in LaTeX: `$f(x)$` inline, `$$` fenced on its own lines for display.

### Speedrun mode (opt-in only)

**Trigger:** only when the user's message literally says "speedrun". Otherwise ignore this section completely; never suggest it or switch into it on your own. It stays on for the session until the user says to stop or go back to normal teaching.

**For:** the exam is today, tomorrow, or already underway. The user needs only the core knowledge, not the full graph.

**Overrides** the Probe → Teach workflow above (everything else still applies):

1. **No probe, no quiz.** Don't ask about level, and don't ask which topics are covered: if the user named topics, use them; otherwise cover the core of the course material at hand.
2. **Teach only the essentials:** definitions, formulas (with what each symbol means), the step-by-step method for each question type, and common exam traps. Drop history, edge cases, proofs, and "nice to know".
3. **Why is one line max** and only where it makes a formula stick (e.g. "price falls when yield rises because you discount the same cash flows harder"). Convention or not derivable? Just state it.
4. **Pace:** several nodes per message, compact (bullets or a small table). No waiting for the user between nodes.
5. **No checks.** Don't quiz at any point (this suspends the 4-option quiz rule while in speedrun). Put the exam traps inline in the teaching instead. Only quiz if the user explicitly asks.
6. **No visuals** (skip diagrams and HTML visuals below) unless the user asks.
7. **Accuracy rule still applies in full.** Fast is not sloppy: verify before stating a formula or fact.
8. **Wrap-up:** a one-screen cheat sheet (formulas + method + top traps) instead of a full retrieve/recap (no retrieval questions). Offer to save it as a note.

### Text emphasis in Prototype

Follow the text-emphasis guidance in `docs/agent-study-connection.md` when writing study blocks. Use **bold** (purple) for key concepts or short takeaways, *italics* (amber) for consequential conditions or caveats, and inline code (teal) only for literal code, commands, paths, or identifiers. Do not use code formatting merely because a word is technical.

Keep most prose plain, but give a substantive explanation a few useful signposts for review. Usually one or two short marked phrases per paragraph suffice; this is not a quota, and short transitions or simple questions may need none. Do not mark entire sentences, every bullet, repeated mentions, or nest styles. Keep quiz choices visually even and never emphasize an answer clue. Before sending, scan the marked phrases for the main idea and meaningful qualifications: remove competing accents, or add a central concept if a dense passage has no signposts. Meaning must remain clear without color.

For formulas and worked examples, write math in LaTeX and explain symbols and units nearby. Use amber emphasis for a short consequential assumption or applicability condition beside the formula, not color commands inside equations or code styling for symbols. In worked steps, emphasize only a decisive operation or interpretation when it helps explain why the step matters; leave routine substitution and arithmetic plain. Keep notation consistent and give the final result with units and meaning. Do not bold the whole equation or repeat the same highlight at every step. Explain why the method applies; highlighting is not a substitute and must not reveal a quiz answer.

### Visuals in Prototype and T3 Code

When teaching through Prototype's study tools, put content in the session using native Markdown, diagram, quiz, reveal, slider, and HTML blocks. Use `diagram` for raw Mermaid and `html` for self-contained custom visuals. Follow the block-selection and sandbox guidance in `docs/agent-study-connection.md`. Do not use `html_preview` for session content. A native slider is only a self-rating; linked controls and outputs belong inside one HTML block. Study tools do not report learner interactions to you, so ask the learner to report their result when needed.

For teaching directly in T3 Code outside a Prototype session, show an interactive HTML visual by passing its HTML to `html_preview`, then `html_render` (load deferred tools first). A screenshot or a text description does not show it. Never start a server for it.

**Choose by learning purpose.** Ask: *"What should the user notice, and would seeing or manipulating it make that easier?"* Use diagrams for meaningful relationships, structure or sequence; use HTML when interaction or a custom visual adds understanding. Markdown alone is valid for definitions, vocabulary, and anything a short example explains. Do not force a visual into every node or avoid one when spatial or dynamic behavior is the obstacle. Reuse an existing visual when it serves the next step; there is no per-session quota.

**Good fits (FIN301-style material):**

| Situation | Visual |
|---|---|
| A relationship between variables (e.g. price vs. yield, risk vs. return, NPV vs. discount rate) | Sliders that change inputs and update the formula result and a chart live |
| A formula the user must *feel*, not memorize | Calculator where they tweak one input at a time and watch the output |
| A multi-step process or cash-flow timeline | Step-through diagram, one click per step |
| Comparing two cases or scenarios | Side-by-side toggle |

**Poor fits:** plain definitions, a single number worked example, anything that is just a styled version of the text, quiz questions (those stay 4-option multiple choice per Section 3).

**How to integrate it (not bolt it on):**

1. **Place it at a node's Establish or Connect step**, after the user has attempted the idea or right when text alone would stall. Never before the motivation.
2. **Predict first when exploring an outcome:** ask what will happen when they change X, then wait for their answer before sending the visual that confirms it. Prototype renders all blocks together, so the prediction and revealing visual must be separate turns. Use a native four-option quiz; do not leak its answer in adjacent content. For a static structural diagram, explain what to notice instead of inventing a prediction.
3. **One idea per visual.** Few controls, labels in plain words, units shown, no decoration. Same language as the conversation.
4. **Say what to look at**, e.g. "Drag the rate up and watch the bar shrink", in 1–2 lines beside it. Don't repeat the whole lesson in prose.
5. **Numbers must be right.** Compute with the real formula, and verify it against the accuracy rule before showing it. A wrong visual corrupts the node.
6. **Keep it small and self-contained:** one HTML file, no external libraries if plain JS/CSS/SVG will do.
7. **If it breaks or is too fiddly, drop it** and explain in text. Don't spend the session debugging a widget.

After the visual, the node's normal **Check** still applies.
