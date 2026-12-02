import { test } from "node:test";
import assert from "node:assert/strict";
import { createEvent } from "../src/events.js";
import { createMemoryStore } from "../src/storage/memory.js";
import { createServerStore, createOutbox } from "../src/storage/server.js";
import { exportLog, importLog, readAll } from "../src/storage/store.js";

const ev = (type, data = {}) => createEvent({ course: "demo", type, data });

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
