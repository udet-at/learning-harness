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
| `docs/server-prompt.md` | Prompt for building the server in a FastAPI project | done |
| UI, blocks, practice generators, learning chat, build script, skill | | next |

## Principles

- Understanding over terminology. Items test whether you can explain, predict and transfer.
- Only an append-only log of events is stored. Bookmark, learning state and schedule are always derived from it.
- No runtime dependencies, no build step needed during development.

## Using it

Clone the repository, or download it as a ZIP from GitHub (Code → Download ZIP). The Claude skill for creating artifacts will live in `skill/` and can be uploaded from that ZIP.

## Tests

```
cd runtime && npm test
```
