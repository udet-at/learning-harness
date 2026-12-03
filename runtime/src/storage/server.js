// Adapter for the self-hosted learning-server (see docs/server-prompt.md).
// Offline first: events are written to a local store and an outbox, then synced when online.
export function createServerStore({ baseUrl, token, course, local, outbox, fetchFn = globalThis.fetch }) {
  const api = `${baseUrl.replace(/\/$/, "")}/api/v1/courses/${encodeURIComponent(course)}`;
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

  async function call(path, init = {}) {
    const res = await fetchFn(`${api}${path}`, { ...init, headers: { ...headers, ...init.headers } });
    if (!res.ok) {
      const err = new Error(`learning-server answered ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return res.json();
  }

  let running = null;

  return {
    kind: "server",
    async append(events) {
      const result = await local.append(events);
      await outbox.add(events);
      await this.sync().catch(() => {}); // offline: the outbox keeps the events
      return result;
    },
    read(options) {
      return local.read(options);
    },
    // Push pending events, then pull everything the server has that this device has not seen.
    // One sync at a time; pushes go in batches; an invalid event (422) is set aside instead of
    // blocking the outbox; the pull stops when the cursor stops moving or after MAX_PAGES.
    sync() {
      running ??= runSync().finally(() => (running = null));
      return running;
    },
  };

  async function push(batch) {
    try {
      await call("/events", { method: "POST", body: JSON.stringify({ events: batch }) });
      await outbox.remove(batch.map((e) => e.id));
    } catch (error) {
      if (error.status !== 422) throw error; // offline, auth or server trouble: keep everything for later
      if (batch.length === 1) {
        await outbox.reject(batch, `422 ${error.message}`);
        return;
      }
      // find the bad events one by one, deliver the good ones
      for (const event of batch) await push([event]);
    }
  }

  async function runSync() {
    const pending = await outbox.list();
    for (let i = 0; i < pending.length; i += PUSH_BATCH) await push(pending.slice(i, i + PUSH_BATCH));
    let cursor = await outbox.getCursor();
    for (let pages = 0; pages < MAX_PAGES; pages++) {
      const query = cursor ? `?after=${encodeURIComponent(cursor)}&limit=500` : "?limit=500";
      const page = await call(`/events${query}`);
      if (page.events?.length) await local.append(page.events);
      const moved = page.cursor !== undefined && page.cursor !== null && String(page.cursor) !== String(cursor);
      if (moved) {
        cursor = page.cursor;
        await outbox.setCursor(cursor);
      }
      if (!page.hasMore || !moved || !page.events?.length) break;
    }
  }
}

const PUSH_BATCH = 200;
const MAX_PAGES = 1000;

// Outbox and sync cursor kept in a key-value storage such as localStorage.
export function createOutbox(kv, course) {
  const key = `learning-harness:outbox:${course}`;
  const cursorKey = `learning-harness:cursor:${course}`;
  const rejectedKey = `learning-harness:rejected:${course}`;
  const load = () => JSON.parse(kv.getItem(key) ?? "[]");
  return {
    async list() {
      return load();
    },
    async add(events) {
      const current = load();
      const known = new Set(current.map((e) => e.id));
      kv.setItem(key, JSON.stringify([...current, ...events.filter((e) => !known.has(e.id))]));
    },
    async remove(ids) {
      const drop = new Set(ids);
      kv.setItem(key, JSON.stringify(load().filter((e) => !drop.has(e.id))));
    },
    // Events the server refused as invalid: kept aside (not lost, not retried) so they block nothing.
    async reject(events, reason) {
      const drop = new Set(events.map((e) => e.id));
      kv.setItem(key, JSON.stringify(load().filter((e) => !drop.has(e.id))));
      const rejected = JSON.parse(kv.getItem(rejectedKey) ?? "[]");
      kv.setItem(rejectedKey, JSON.stringify([...rejected, ...events.map((event) => ({ event, reason, time: new Date().toISOString() }))]));
    },
    async rejected() {
      return JSON.parse(kv.getItem(rejectedKey) ?? "[]");
    },
    async getCursor() {
      return kv.getItem(cursorKey);
    },
    async setCursor(cursor) {
      kv.setItem(cursorKey, String(cursor));
    },
  };
}
