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
    async sync() {
      const pending = await outbox.list();
      if (pending.length) {
        await call("/events", { method: "POST", body: JSON.stringify({ events: pending }) });
        await outbox.remove(pending.map((e) => e.id));
      }
      let cursor = await outbox.getCursor();
      for (;;) {
        const query = cursor ? `?after=${encodeURIComponent(cursor)}&limit=500` : "?limit=500";
        const page = await call(`/events${query}`);
        if (page.events.length) await local.append(page.events);
        cursor = page.cursor;
        await outbox.setCursor(cursor);
        if (!page.hasMore) break;
      }
    },
  };
}

// Outbox and sync cursor kept in a key-value storage such as localStorage.
export function createOutbox(kv, course) {
  const key = `learning-harness:outbox:${course}`;
  const cursorKey = `learning-harness:cursor:${course}`;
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
    async getCursor() {
      return kv.getItem(cursorKey);
    },
    async setCursor(cursor) {
      kv.setItem(cursorKey, String(cursor));
    },
  };
}
