# Build: learning-server

Follow this project's FastAPI harness for structure, tooling, testing and conventions. This prompt defines only the behaviour and the API contract. Field names, paths and event types below are a fixed contract shared with a browser runtime: use them verbatim. The event envelope is defined in `schemas/event.schema.json` of the learning-harness repository.

## Purpose
A small self-hosted backend for interactive learning artifacts (single-file HTML apps). It does three things:
1. Serves the artifacts.
2. Stores each learner's learning log as an append-only event stream.
3. Proxies a tutoring chat and free-text assessment to an OpenAI-compatible LLM, with MCP tool servers attached server-side.

The server never computes learning state (scheduling, progress). The browser derives all state from the event log.

## Courses on disk
- `courses/{course}/artifact.html`: built artifact, served as-is.
- `courses/{course}/content.json`: the course content package, used by the chat's course tools.

## Identity
- Personal bearer tokens, at least 128 bits of randomness, stored only as SHA-256 hashes.
- A token maps to one learner and a list of allowed courses. Tokens can be revoked.
- The token reaches the browser in the URL fragment (`/c/{course}#t=...`), so it never appears in server logs. The browser then sends `Authorization: Bearer <token>`.
- Token management is CLI-only: `token create --learner NAME --courses a,b`, `token revoke`, `token list`. No admin HTTP API.
- No passwords, no user accounts beyond this.

## Event envelope
```json
{
  "v": 1,
  "id": "<ULID>",
  "time": "<ISO 8601 UTC>",
  "course": "<course id>",
  "courseVersion": "<semver>",
  "device": "<random device id>",
  "session": "<session id>",
  "type": "<event type>",
  "data": {}
}
```
Known types: session.started, session.ended, block.opened, chapter.completed, item.answered, explanation.self_assessed, practice.step, practice.completed, concept.reset, log.imported, chat.message, event.voided. Validate the envelope strictly. For known types `data` must carry the fields listed in the schema's `allOf` rules (answer with 422 otherwise); further fields are allowed. Accept unknown types and treat their `data` as opaque JSON.

## Persistence API (bearer token required under /api/v1)
- `GET /c/{course}`: serve artifact.html (no auth; the token lives in the fragment).
- `GET /api/v1/me` -> `{learner, courses}`
- `GET /api/v1/courses/{course}/events?after={cursor}&limit=500` -> `{events, cursor, hasMore}`
- `POST /api/v1/courses/{course}/events`, body `{"events": [...]}` -> `{accepted, duplicates, cursor}`
- `GET /api/v1/courses/{course}/export` -> NDJSON file
- `POST /api/v1/courses/{course}/import`, NDJSON upload -> `{accepted, duplicates}`

Rules:
- Append-only. Events are never updated or deleted.
- Idempotent on (learner, event id): re-sending an event counts as a duplicate, never as an error.
- The cursor is an opaque, monotonic server-side sequence, so paging works no matter in which order devices sync.
- `course` in the event must match the path.
- Errors: 401 unknown or revoked token, 403 course not allowed, 413 body too large (configurable, default 1 MB), 422 invalid envelope.
- Export format: first line `{"format":"learning-log/1","course":...,"exportedAt":...,"count":N}`, then one event per line. Import merges by event id.
- Storage: SQLite to start, behind a repository layer.

## Chat and assessment API
- `GET /api/v1/chat/tools` -> `{tools}`: the external tools the server offers.
- `POST /api/v1/courses/{course}/chat`, body `{instruction, context, history, openItem}` -> Server-Sent Events, each `event: <name>` plus one JSON `data:` line:
  - `text` `{"delta": "..."}`: the next piece of the answer
  - `tool` `{"name": "...", "input": {...}, "summary": "..."}`: a tool call the server ran
  - `done` `{"model": "...", "text": "..."}`: end; `text` (optional) is the complete answer
  - `error` `{"message": "..."}`
  `instruction` is the teaching role and `context` the current section, concepts and learner state, both built by the runtime (runtime/src/chat/prompt.js). Put them into the system message as `instruction + "\n\nContext (JSON):\n" + JSON.stringify(context)`. `history` is a list of `{role, content}`: the conversation of the page the learner is on (each chapter section, item or screen has its own); the context is always complete.
- `POST /api/v1/courses/{course}/assess`, body `{item: <item id>, answer, rubric: [{id, text}]}`; look the item up in content.json for prompt and model answer -> `{criteriaMet, feedback, grade}`: grades a free-text explanation per rubric criterion, judging the mechanism, not the terminology.

Behaviour:
- The browser builds `instruction` (tutor role) and `context` (current section, concepts, learner state). The server forwards them; it does not rewrite them.
- Model: an OpenAI-compatible `/chat/completions` endpoint with tool calling. Endpoint, model and API key come from server config only and are never sent to the client.
- MCP: the server is an MCP client over Streamable HTTP to the remote servers listed in config (name, url, headers), for example Tavily at `https://mcp.tavily.com/mcp/`. Expose their tools to the model as `<server>__<tool>`.
- Built-in course tools, run server-side: `search_content(text)` and `read_section(id)` over content.json, and `read_history(concept)`, which returns earlier `chat.message` and `item.answered` events for that concept from the learner's log.
- Tool loop: at most 5 rounds per answer.
- Rate limit: a daily request quota per token (configurable). Over quota -> 429.
- Log chat requests without message bodies.

## Config
One config file plus environment overrides: LLM endpoint, model and key, MCP servers, quotas, body limits, allowed CORS origins (empty by default; artifacts are same-origin).

## Tests (at least)
- Idempotent append and duplicate counting.
- Cursor paging across interleaved uploads from two devices.
- 401 for revoked tokens, 403 for courses not allowed.
- Import merge with duplicates, export round-trip.
- Chat SSE with a mocked LLM and a mocked MCP server, including a tool call and the 5-round cap.
- Assessment with a mocked LLM.
- The quota returning 429.

## Non-goals
No learning-state computation, no emulation of any vendor's artifact API, no admin web UI.
