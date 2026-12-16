# learning-harness

A harness for interactive learning artifacts: self-contained HTML files that build understanding, test it and consolidate it through spaced repetition. They run as a Claude artifact, as a file opened offline in a browser, or served by your own server.

Status: prototype, used with a first real course. The original design document lives outside this repository (Claude Docs); for the implementation, this repository, its schemas and `skill/SKILL.md` are the reference.

## Contents

| Path | What | Status |
| --- | --- | --- |
| `schemas/event.schema.json` | Learning log event format (shared contract with the server); known types have required `data` fields | done |
| `schemas/content.schema.json` | Content package: course, concepts, skills, contexts, chapters, items | done |
| `runtime/src/events.js`, `ulid.js` | Create, validate and order events | done, tested |
| `runtime/src/log-file.js` | Export and import as a log file (`learning-log/1`, NDJSON) | done, tested |
| `runtime/src/storage/` | Storage interface and adapters: memory, browser (IndexedDB), own server, Claude database | memory, server (offline outbox, invalid events set aside) and browser (IndexedDB in Chromium) tested; Claude store tested with a fake, to verify in a published artifact |
| `runtime/src/fsrs.js` | FSRS-5 scheduler core | done, tested |
| `runtime/src/state.js` | Derives bookmark, concept and skill state, due list from the log | done, tested |
| `runtime/src/select-item.js` | Chooses the next item for a due concept | done, tested |
| `runtime/src/grading.js`, `practice.js`, `generators/` | Grade table, practice flow (worked example, fading, step checks, hint ladder, mastery), problem generators | done, tested |
| `runtime/src/ui/` | Mobile-first UI in a fixed frame (bottom bar with overview), chapters with pretest and checkpoint, read-again links after wrong answers, review rounds, practice, learning state, settings, Safari warning, export/import, dual mode, inline or docked chat with one conversation per page | no unit tests; driven end to end by the simulated learners in a phone browser |
| `scripts/validate.py` | Checks a content package: schema, references, quality rules of the spec | done |
| `scripts/build.py` | Bundles runtime, styles and content into one offline HTML file | done |
| `examples/harness-test/` | Tiny package (2 chapters, 4 concepts, 1 skill) that exercises the harness, not a real course. Real courses are not kept in this repository: they live as artifacts and as packages outside it | done |
| `docs/server-prompt.md` | Prompt for building the server in a FastAPI project | done |
| `runtime/src/chat/` | Learning chat: teaching instruction and context, course tools, adapters for Claude (sample, mcp), a browser endpoint (OpenAI-compatible or the native Anthropic API) with remote MCP servers, and the own server; AI grading of explanations | done; browser mode tested against a real model, the Claude adapter is still to verify in a published artifact |
| `runtime/src/simulations/` | Animated SVG simulations (lever/seesaw, wrench) as blocks, figures, animated walkthroughs and experiment items with checks and diagnoses | done, tested, checked on a phone |
| `runtime/tools/check-experiments.mjs` | Evaluates experiment items against the real modules (called by the validator) | done |
| `runtime/test-sim/` | Simulated learners (novice, misconception, expert, forgetful) over 30 days in a phone browser | done |
| `skill/SKILL.md` | Claude skill for authoring content packages: audience first, visualise everything that can be pictured, learner review | done |
| Concept-map block, code sandbox, LLM-simulated learners for item quality | | next |

## Simulations

Anything that can be pictured gets an animated SVG: a `simulation` block to explore, a `figure` on explanation, walkthrough or scenario blocks (with a `sequence` played as animation), walkthrough steps that change the figure's `state`, and `experiment` items whose `check` runs on the module's derived state. Modules are registered in `runtime/src/simulations/index.js`; the interface is described there and in `skill/SKILL.md`. The validator warns about chapters without any simulation or figure.

## Principles

- Understanding over terminology. Items test whether you can explain, predict and transfer.
- Only an append-only log of events is stored. Bookmark, learning state and schedule are always derived from it.
- No runtime dependencies, no build step needed during development.

## Using it

Clone the repository, or download it as a ZIP from GitHub (Code → Download ZIP). The Claude skill for creating artifacts is in `skill/` and can be uploaded from that ZIP.

## Building an artifact

Courses do not belong in this repository, only the harness does. Keep a course's `content.json` outside it and build there: `python3 scripts/build.py ~/courses/<id>/content.json --out ~/courses/<id>/`. Harness changes a course needed (simulations, generators, fixes) go in as their own pull request.

```
python3 scripts/validate.py examples/harness-test/content.json   # needs: pip install jsonschema, and Node.js 18+
python3 scripts/build.py examples/harness-test/content.json      # -> dist/harness-test-<version>.html
```

The result is a single HTML file without external requests.

As a Claude artifact, declare these capabilities (plus `mcp` with the connectors the chat may use) so progress is stored in the Claude database and the learning chat asks Claude:

```json
{
  "db": { "rules": [
    { "path": "", "read": "view", "write": "admin" },
    { "path": "data/users/{self}", "write": "interact" }
  ] },
  "user": {},
  "sample": {}
}
```

The page writes only into each learner's private area (`data/users/<id>/`, unreadable even for the owner). The rules keep everything else read-only for anyone below Editor.

Sharing a course with other learners: give them the **Contributor** role. They learn with their own progress in their own Claude account, use the chat, and cannot change the course (only Editors and the owner publish versions). Viewers and Commenters may not write the artifact's database at all, not even their own private area; the platform also gives people from outside the owner's organization only that level unless they are Editors. For them the page switches to browser storage on the first refused write and says so in a banner; progress then stays in that browser (export works as usual).

Open it directly, send it via a messenger, publish it as a Claude artifact or serve it from your own server.

## Development

```
python3 -m http.server            # from the repository root
# open http://localhost:8000/runtime/dev.html?content=/examples/harness-test/content.json
```

The runtime is plain ES modules without dependencies; `dev.html` loads them directly, no build needed.

## Tests

```
cd runtime && npm test
```

The tests above need nothing but Node.

The IndexedDB store is tested in a real browser (Playwright with Chromium):

```
node runtime/test-browser/storage.mjs
```

Simulated learners work through a built artifact in a headless phone browser (needs Playwright with Chromium), with the clock moved forward day by day. Four personas: a novice who learns with every encounter, a learner with a firm misconception, an expert who skips examples, a learner who forgets within days. The run fails on page errors, dead ends, unfinished chapters, review rounds over 15 items, or implausible scheduling (an expert must review less than a novice, the misconception must be detected and challenged again):

```
python3 scripts/build.py examples/harness-test/content.json
node runtime/test-sim/simulate.mjs --days 30 [--persona expert]
```

No language model involved. The learning chat and AI grading also have tests against a real language model; they need an LLM API (any OpenAI-compatible endpoint) and are skipped without one:

```
cd runtime
LLM_ENDPOINT=https://api.anthropic.com/v1 LLM_MODEL=<model> LLM_API_KEY=<key> npm run test:llm
```

A second check drives the learning chat in a headless phone browser (needs Playwright with Chromium and a build in `dist/`):

```
LLM_ENDPOINT=... LLM_MODEL=... LLM_API_KEY=... node test-llm/browser-chat.mjs
```

Use a key with a spending limit and never commit it. In browser mode the key is stored unencrypted in the browser (or, with "this session only", in sessionStorage) and sent from the browser straight to the provider; for learners without their own key, the own server keeps it server-side.

In the browser, Anthropic's OpenAI-compatible endpoint is refused by CORS; with `https://api.anthropic.com/v1` as endpoint the runtime therefore talks to the native Messages API, which allows direct browser access.

## Contributing

Everything in this repository is English: code, comments, schemas, docs, commit messages and pull request texts (course prose lives outside the repository, in the course's own language). Only harness changes are accepted; courses are not kept here.

## License

MIT, see `LICENSE`.
