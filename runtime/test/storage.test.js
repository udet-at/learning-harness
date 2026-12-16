import { test } from "node:test";
import assert from "node:assert/strict";
import { createEvent } from "../src/events.js";
import { createMemoryStore } from "../src/storage/memory.js";
import { createServerStore, createOutbox } from "../src/storage/server.js";
import { exportLog, importLog, readAll } from "../src/storage/store.js";

const DEFAULTS = { "item.answered": { item: "i1", concepts: ["c1"], correct: true, grade: "good" }, "block.opened": { chapter: "k1", block: "b1" } };
const ev = (type, data = {}) => createEvent({ course: "demo", type, data: { ...(DEFAULTS[type] ?? {}), ...data } });

function kv() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
}

test("append is idempotent", async () => {
  const store = createMemoryStore();
  const e = ev("block.opened", { chapter: "k1", block: "b1" });
  assert.deepEqual(await store.append([e]), { accepted: 1, duplicates: 0 });
  assert.deepEqual(await store.append([e]), { accepted: 0, duplicates: 1 });
});

test("read pages with a cursor", async () => {
  const store = createMemoryStore();
  await store.append([ev("a.b"), ev("a.b"), ev("a.b")]);
  const first = await store.read({ limit: 2 });
  assert.equal(first.events.length, 2);
  const second = await store.read({ after: first.cursor, limit: 2 });
  assert.equal(second.events.length, 1);
});

test("export and import round-trip and merge without duplicates", async () => {
  const a = createMemoryStore();
  const b = createMemoryStore();
  const shared = ev("item.answered", { correct: true });
  await a.append([shared, ev("chapter.completed", { chapter: "k1" })]);
  await b.append([shared]);
  const file = await exportLog(a, "demo");
  const result = await importLog(b, file, "demo");
  assert.deepEqual(result, { accepted: 1, duplicates: 1, rejected: [] });
  assert.equal((await readAll(b)).length, 2);
});

test("import rejects a log of another course", async () => {
  const a = createMemoryStore();
  await a.append([ev("a.b")]);
  const file = await exportLog(a, "demo");
  await assert.rejects(importLog(createMemoryStore(), file, "other"), /expected "other"/);
});

test("server adapter keeps events offline and syncs later", async () => {
  const remote = createMemoryStore();
  let online = false;
  const fetchFn = async (url, init) => {
    if (!online) throw new Error("offline");
    assert.equal(init.headers.Authorization, "Bearer secret");
    if (init.method === "POST") {
      const body = JSON.parse(init.body);
      const r = await remote.append(body.events);
      return { ok: true, json: async () => ({ ...r, cursor: "x" }) };
    }
    const after = new URL(url).searchParams.get("after");
    const page = await remote.read({ after });
    return { ok: true, json: async () => ({ events: page.events, cursor: page.cursor, hasMore: false }) };
  };
  const store = createServerStore({
    baseUrl: "https://lernen.example.org/",
    token: "secret",
    course: "demo",
    local: createMemoryStore(),
    outbox: createOutbox(kv(), "demo"),
    fetchFn,
  });
  await store.append([ev("item.answered")]);
  assert.equal((await readAll(remote)).length, 0, "nothing reached the server while offline");
  await remote.append([ev("block.opened")]); // written by another device
  online = true;
  await store.sync();
  assert.equal((await readAll(remote)).length, 2);
  assert.equal((await readAll(store)).length, 2, "events from the other device arrived locally");
});

import { createClaudeStore } from "../src/storage/claude.js";

function fakeClaude({ refuse = null } = {}) {
  const docs = new Map();
  const collection = (path) => ({
    doc: (id) => ({
      async set(body) {
        const err = refuse?.();
        if (err) throw err;
        docs.set(`${path}/${id}`, structuredClone(body));
      },
    }),
    where: (field, op, value) => ({
      async get() {
        const matched = [...docs].filter(([k, v]) => k.startsWith(path + "/") && v[field] === value).map(([, v]) => ({ data: () => v }));
        return { docs: matched };
      },
    }),
  });
  return { docs, claude: { use: async (name) => (name === "db" ? { collection } : name === "user" ? { id: async () => "u1" } : null) } };
}

test("server sync sets an invalid event aside instead of blocking the outbox", async () => {
  const remote = createMemoryStore();
  const fetchFn = async (url, init) => {
    if (init.method === "POST") {
      const body = JSON.parse(init.body);
      if (body.events.some((e) => e.type === "test.broken")) return { ok: false, status: 422, json: async () => ({}) };
      const r = await remote.append(body.events);
      return { ok: true, json: async () => ({ ...r, cursor: "x" }) };
    }
    const page = await remote.read({ after: new URL(url).searchParams.get("after") });
    return { ok: true, json: async () => ({ events: page.events, cursor: page.cursor, hasMore: false }) };
  };
  const outbox = createOutbox(kv(), "demo");
  const store = createServerStore({ baseUrl: "https://x.test", token: "t", course: "demo", local: createMemoryStore(), outbox, fetchFn });
  await outbox.add([ev("item.answered"), ev("test.broken"), ev("block.opened")]);
  await store.sync();
  assert.equal((await readAll(remote)).length, 2, "the good events were delivered");
  assert.equal((await outbox.list()).length, 0, "nothing blocks the outbox");
  assert.equal((await outbox.rejected()).length, 1, "the invalid event is kept aside");
});

test("server sync stops when the server keeps saying hasMore without moving the cursor", async () => {
  let calls = 0;
  const fetchFn = async () => {
    calls++;
    return { ok: true, json: async () => ({ events: [], cursor: "same", hasMore: true }) };
  };
  const store = createServerStore({ baseUrl: "https://x.test", token: "t", course: "demo", local: createMemoryStore(), outbox: createOutbox(kv(), "demo"), fetchFn });
  await store.sync();
  assert.ok(calls <= 2, `stopped after ${calls} calls`);
});

test("the Claude adapter packs events into per-device chunks and reloads them", async () => {
  const { docs, claude } = fakeClaude();
  const kv = new Map();
  const kvApi = { getItem: (k) => kv.get(k) ?? null, setItem: (k, v) => kv.set(k, v) };
  const store = await createClaudeStore("demo", { claude, kv: kvApi });
  const events = Array.from({ length: 160 }, (_, i) => createEvent({ course: "demo", type: "block.opened", data: { chapter: "k1", block: `b${i}` }, now: new Date(1e12 + i) }));
  for (const e of events) await store.append([e]);
  assert.deepEqual(await store.append([events[0]]), { accepted: 0, duplicates: 1 });
  assert.equal(docs.size, 2, "rolled over into a second chunk");
  assert.ok([...docs.keys()].every((k) => k.startsWith("data/users/u1/log~demo~")));
  const again = await createClaudeStore("demo", { claude, kv: kvApi });
  const { events: read } = await again.read();
  assert.equal(read.length, 160);
});

test("a viewer whose writes the Claude database refuses learns on in the fallback store", async () => {
  const { docs, claude } = fakeClaude();
  const kvApi = { getItem: () => "dev1", setItem() {} };
  const owner = await createClaudeStore("demo", { claude, kv: kvApi });
  await owner.append([ev("item.answered")]);
  // Same stored chunk, but this viewer may only read (Viewer or Commenter).
  const readOnly = fakeClaude({ refuse: () => Object.assign(new Error("You can't change this artifact's data."), { code: "invalid_argument" }) });
  for (const [k, v] of docs) readOnly.docs.set(k, v);
  const local = createMemoryStore();
  const store = await createClaudeStore("demo", { claude: readOnly.claude, kv: { getItem: () => "dev2", setItem() {} }, fallback: async () => local });
  assert.equal(store.kind, "claude");
  const r = await store.append([ev("block.opened")]);
  assert.deepEqual(r, { accepted: 1, duplicates: 0 });
  assert.equal(store.readOnly, true);
  assert.equal(store.kind, "memory");
  assert.equal((await readAll(store)).length, 2, "the loaded event was copied over, the new one kept");
  await store.append([ev("block.opened")]);
  assert.equal((await readAll(local)).length, 3);
});

test("a transient Claude database error is retried once before falling back", async () => {
  let calls = 0;
  const { claude } = fakeClaude({ refuse: () => (++calls === 1 ? Object.assign(new Error("busy"), { code: "unavailable" }) : null) });
  // refuse() returning null means: let the write through.
  const store = await createClaudeStore("demo", { claude: { use: claude.use }, kv: { getItem: () => "d", setItem() {} }, fallback: async () => createMemoryStore(), retryDelay: 1 });
  await store.append([ev("item.answered")]);
  assert.equal(store.readOnly, false);
  assert.equal(store.kind, "claude");
});
