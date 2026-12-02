# learning-harness

A harness for interactive learning artifacts: self-contained HTML files that build understanding, test it and consolidate it through spaced repetition. They run as a Claude artifact, as a file opened offline in a browser, or served by your own server.

Status: early prototype. The specification lives in the harness design document; this repository implements it step by step.

## Contents

| Path | What | Status |
| --- | --- | --- |
| `schemas/event.schema.json` | Learning log event format (shared contract with the server) | done |
| `schemas/content.schema.json` | Content package: course, concepts, skills, contexts, chapters, items | done |
| `runtime/src/events.js`, `ulid.js` | Create, validate and order events | done, tested |
| `runtime/src/log-file.js` | Export and import as a log file (`learning-log/1`, NDJSON) | done, tested |
| `runtime/src/storage/` | Storage interface and adapters: memory, browser (IndexedDB), own server, Claude database | memory and server tested; browser and Claude still to verify in their real environment |
| `runtime/src/fsrs.js` | FSRS-5 scheduler core | done, tested |
| `runtime/src/state.js` | Derives bookmark, concept and skill state, due list from the log | done, tested |
| `runtime/src/select-item.js` | Chooses the next item for a due concept | done, tested |
| `runtime/src/grading.js`, `practice.js`, `generators/` | Grade table, practice flow (worked example, fading, step checks, hint ladder, mastery), problem generators | done, tested |
| `runtime/src/ui/` | Mobile-first UI: chapters with pretest and checkpoint, review rounds, practice, learning state, settings, Safari warning, export/import, dual mode | first version, driven end to end in a phone browser |
| `scripts/validate.py` | Checks a content package: schema, references, quality rules of the spec | done |
| `scripts/build.py` | Bundles runtime, styles and content into one offline HTML file | done |
| `examples/harness-test/` | Tiny package (2 chapters, 4 concepts, 1 skill) that exercises the harness, not a real course | done |
| `docs/server-prompt.md` | Prompt for building the server in a FastAPI project | done |
| `runtime/src/chat/` | Learning chat: teaching instruction and context, course tools, adapters for Claude (sample, mcp), a browser endpoint (OpenAI-compatible or the native Anthropic API) with remote MCP servers, and the own server; AI grading of explanations | done; browser mode tested against a real model, the Claude adapter is still to verify in a published artifact |
| Simulation and concept-map blocks, code sandbox, simulated learners, skill | | next |

## Principles

- Understanding over terminology. Items test whether you can explain, predict and transfer.
- Only an append-only log of events is stored. Bookmark, learning state and schedule are always derived from it.
- No runtime dependencies, no build step needed during development.

## Using it

Clone the repository, or download it as a ZIP from GitHub (Code → Download ZIP). The Claude skill for creating artifacts will live in `skill/` and can be uploaded from that ZIP.

## Building an artifact

```
python3 scripts/validate.py examples/harness-test/content.json
python3 scripts/build.py examples/harness-test/content.json      # -> dist/harness-test-0.1.0.html
```

The result is a single HTML file without external requests.

As a Claude artifact, declare the capabilities `{db: {}, user: {}, sample: {}}` (plus `mcp` with the connectors the chat may use) so progress is stored in the Claude database and the learning chat asks Claude. Open it directly, send it via a messenger, publish it as a Claude artifact or serve it from your own server.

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

The tests above need nothing but Node. The learning chat and AI grading also have tests against a real language model; they need an LLM API (any OpenAI-compatible endpoint) and are skipped without one:

```
cd runtime
LLM_ENDPOINT=https://api.anthropic.com/v1 LLM_MODEL=<model> LLM_API_KEY=<key> npm run test:llm
```

A second check drives the learning chat in a headless phone browser (needs Playwright with Chromium and a build in `dist/`):

```
LLM_ENDPOINT=... LLM_MODEL=... LLM_API_KEY=... node test-llm/browser-chat.mjs
```

Use a key with a spending limit and never commit it.

In the browser, Anthropic's OpenAI-compatible endpoint is refused by CORS; with `https://api.anthropic.com/v1` as endpoint the runtime therefore talks to the native Messages API, which allows direct browser access.
