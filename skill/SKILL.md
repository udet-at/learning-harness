---
name: learning-artifact
description: Create an interactive learning artifact (offline HTML with checks, spaced repetition, simulations and a learning chat) from a topic or source material, using the learning-harness repository.
---

# Learning artifact

You turn a topic into a **content package** (`content.json`) and build it with the learning-harness runtime into one self-contained HTML file. The runtime does the teaching mechanics (chapters, checks, spaced repetition, practice, simulations, learning chat). Your job is the content: what to understand, how to show it, how to test it.

The course prose is in the learner's language. Field names, ids and module names stay English.

## Where courses live

Courses never go into the learning-harness repository: no commit, no branch, no pull request with course content. A course exists only as its built artifact (the HTML file, a Claude artifact) and as the content package in your working context.

- Work on the package outside the repository, e.g. `~/courses/<id>/content.json` or the project's shared files, and build from there: `python3 scripts/build.py ~/courses/<id>/content.json --out ~/courses/<id>/`.
- Keep `content.json` (and any generator scripts for it) next to the delivered artifact, so the course can be revised later.
- Only harness changes go into the repository, as a pull request of their own, written entirely in English (code, comments, commit messages, PR title and body), whatever the course language: new simulation modules, generators, runtime fixes, schema changes. Strip course text out of such a PR; a module's unit test may use a minimal example.
- `examples/harness-test/` is the harness's own test fixture, not a course; leave it as the only package in the repo.

## Core rules

1. **Understanding over terminology.** Every item tests whether the learner can predict, explain, diagnose or transfer. Never ask for a definition or a term. A learner who understands but forgets the word passes.
2. **Show it, then let them touch it.** Visual, animated and interactive representations are the default, not an extra. See "Visualise everything that can be pictured" below.
3. **Every concept is tested in varying contexts.** At least 6 items, 3 task types, 3 contexts per concept, so review never repeats the same surface.
4. **Every misconception gets a trap.** List the typical wrong mental models per concept and give each one at least one wrong option or experiment diagnosis that catches it, with feedback that explains why.
5. **Feedback explains why**, never just right or wrong.
6. **Write for the learner, not for the expert.** Short sentences, everyday words, one idea per sentence. Every task says plainly what to do and how ("Tap the four sentences in the right order", "Set the weight on the right, then tap Check"). Introduce a unit or a term before using it. A worked problem starts with the problem.
7. **Review everything as a human learner** before delivering. See "Learner review" below. This applies to everything the harness produces: texts, items, options and feedback, hints, simulations and their labels, captions, and the runtime's own screens.

## Visualise everything that can be pictured

If a learner could draw a sketch of it, the artifact must show it as an **animated SVG simulation** or an **illustrated, animated walkthrough**. This is not limited to physics or space. It covers anything with a picture behind it:

- quantities and proportions (fractions, percentages, ratios, scaling, levers, budgets)
- geometry, vectors and **matrices** (a matrix as a transformation of the plane: show the unit square and grid being sheared, rotated, scaled; determinant as area; multiplication as one transformation after another)
- functions and their parameters (slider for a, b, c and the graph moves), derivatives as slope, integrals as area
- probability and statistics (sampling, distributions filling up, regression line)
- processes, cycles and flows (circuits, metabolism, supply chains, economic loops)
- algorithms and data structures (sorting step by step, a tree growing, a pointer moving)
- mechanics, optics, waves, chemistry, biology, anatomy, maps and timelines

Concretely, each chapter needs at least one of:

- a `simulation` block: the learner manipulates the model and watches the effect, ideally followed by `experiment` items on it;
- a `figure` on an `explanation`, `walkthrough` or `scenario` block: an animated illustration (`sequence` of states with a player: play / pause, step back, step forward; give every entry its own `caption`, because one caption for the whole animation fits only one of its pictures and misleads on the others), or `interactive: true`;
- a `walkthrough` with a `figure` whose steps each carry a `state`, so the picture changes as each step is revealed.

The validator warns about every chapter without one. Treat that warning like an error unless the chapter is genuinely abstract (and say so to the user).

**Experiments test understanding through action.** An `experiment` item gives a goal ("balance it with less force than on the left"), the learner sets up the simulation and checks. `check` is a condition on the module's derived state, `diagnoses` map typical wrong set-ups to a misconception and targeted feedback, `solution` is shown (animated) after a final wrong answer. A good experiment cannot be solved by trial and error alone in one step: constrain it (`fixed` variables, an extra condition such as `{"rightForce": {"lt": "$leftForce"}}`).

### When no module fits: write one

Modules live in `runtime/src/simulations/`. If the topic needs a picture the registry does not have (for example a matrix transformation), write a new module and register it in `index.js`. A module is a plain object:

- `id`
- `initialState(params)`, `variables(params)` (`[{key, min, max, step, fixed}]`), `derive(state, params)`: pure, no DOM. Checks and simulated learners run on these.
- `describe(derived, lang)`: one sentence for screen readers and the chat.
- `mount(container, {params, state, lang, interactive, onChange})`: draws SVG, returns `{getState, setState, setInteractive, destroy}`.

Follow `lever.js` and `wrench.js`:

- direct manipulation (drag) **and** `−`/`+` buttons with `.sim-ctl[data-key][data-dir]`, because phones and the simulated learners need buttons
- motion that carries meaning, for example a small imbalance tilting slowly
- numbers next to the picture (the formula with the current values)
- `prefers-reduced-motion` honoured
- light and dark mode readable
- no external requests

Add unit tests for `derive` in `runtime/test/simulations.test.js`.

## Learner review

Rendering correctly is not the same as being understandable. Before delivering, go through the built artifact screen by screen on a phone-sized viewport, as the target learner who has never seen the topic, and look at the screenshots yourself. For every screen ask:

- Do I know **what I am expected to do** right now, and how (tap, drag, type, which button)?
- Is every word and unit known **to this audience** at this point, or explained right here? Would the examples matter to them?
- Is any sentence long, nested or written in expert language? Rewrite it.
- Does the example match everyday reality (a bottle opener lifts a crown cap, it does not pull a cork)?
- Does the picture show what the text says, at the moment the text says it? Is anything cut off, overlapping or unreadable?
- After a wrong answer: does the feedback make sense to someone who chose *that* option? Does the reveal read naturally?
- Is anything repeated (the same item twice in a chapter, the same simulation twice on a screen)?
- Is the way forward obvious (one clear next button, no dead end, nothing important hidden at the bottom)?

Then let simulated learners think aloud: for each item, play a learner who has just read the chapter (and one who has not) and write down, in their words, what they think the task wants and what they would answer. Every hesitation ("what is the Auflage?", "do I tap or drag?", "what does N mean?") is a defect: fix the text, not the learner. Repeat until a full pass finds nothing.

## Workflow

1. **Ask for the target audience first, always**, before writing anything: who learns (age or role, e.g. pupils of 12, apprentices, interested adults, specialists), what they already know, and how to address them (du/Sie, casual/formal). Do not guess it from the topic; if the user gives no answer, propose one and let them confirm. Store it in `course.audience`; it decides sentence length, vocabulary, examples, how much maths, and the chat's tone. Then clarify the goal, the language and whether a bridge language (dual mode) is wanted.
2. **Map the concepts.** Concepts with prerequisites, the misconceptions of each, skills (procedures that need practice, with a generator) and 5 or more everyday contexts.
3. **Plan the pictures.** For every concept decide what the learner should *see* and what they should *try*. Pick or write the simulation modules now, before writing text.
4. **Write the chapters.** Each chapter: short explanation with a figure, a simulation to explore, a walkthrough, comparison or scenario, a practice block for skills. Keep text short, let the picture carry it. Tag each explaining block with the `concepts` it teaches: after a wrong answer the runtime offers exactly those blocks to read again.
5. **Write the items.** Prediction, experiment, causal chain, diagnosis, transfer, explanation (with rubric and model answer), integration; bridge items if dual mode. Pretest items per chapter.
6. **Validate**: `python3 scripts/validate.py content.json` (runs the experiments against the real modules: start state must not solve, a solution must exist). Fix all errors and the visualisation warnings.
7. **Build** from outside the repository: `python3 scripts/build.py ~/courses/<id>/content.json --out ~/courses/<id>/` gives `<id>-<version>.html`. Never commit it or the package to the harness repository.
8. **Simulated learners**: `node runtime/test-sim/simulate.mjs --days 30` (Playwright). Novice, misconception holder, expert and forgetful learner work through the artifact on a phone with the clock moved forward. All checks must pass.
9. **Learner review** (see above): every screen as a phone screenshot, read as the target learner, plus think-aloud learners for every item. Fix and rebuild until a pass finds nothing.
10. **Deliver** the HTML file (opens offline, can be sent via a messenger) and, if wanted, publish it as a Claude artifact with the capabilities from the README.

## Reference

- Schema: `schemas/content.schema.json`; worked example: `examples/harness-test/content.json`
- Runtime and capabilities: `README.md`
- Server contract for an own backend: `docs/server-prompt.md`
