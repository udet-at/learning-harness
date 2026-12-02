// Browser adapter on IndexedDB. Data stays on this device.
// Safari may delete it after seven days without use: the runtime shows a warning and export reminders.
const DB_NAME = "learning-harness";
const DB_VERSION = 1;

function request(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function openDb(indexedDB) {
  const req = indexedDB.open(DB_NAME, DB_VERSION);
  req.onupgradeneeded = () => {
    const db = req.result;
    const events = db.createObjectStore("events", { keyPath: ["course", "id"] });
    events.createIndex("bySeq", ["course", "seq"], { unique: true });
    db.createObjectStore("meta", { keyPath: "key" });
  };
  return request(req);
}

export async function createBrowserStore(course, { indexedDB = globalThis.indexedDB } = {}) {
  if (!indexedDB) throw new Error("IndexedDB is not available");
  const db = await openDb(indexedDB);

  // Ask the browser not to evict our data. Granted by heuristics, so this is best effort.
  globalThis.navigator?.storage?.persist?.().catch(() => {});

  return {
    kind: "browser",
    async append(events) {
      const tx = db.transaction(["events", "meta"], "readwrite");
      const store = tx.objectStore("events");
      const meta = tx.objectStore("meta");
      const seqKey = `seq:${course}`;
      let seq = (await request(meta.get(seqKey)))?.value ?? 0;
      let accepted = 0;
      let duplicates = 0;
      for (const event of events) {
        const existing = await request(store.get([course, event.id]));
        if (existing) {
          duplicates++;
          continue;
        }
        seq++;
        store.put({ course, id: event.id, seq, event });
        accepted++;
      }
      meta.put({ key: seqKey, value: seq });
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
      return { accepted, duplicates };
    },
    async read({ after = null, limit = 500 } = {}) {
      const from = after === null ? 0 : Number(after);
      const tx = db.transaction("events", "readonly");
      const range = IDBKeyRange.bound([course, from + 1], [course, Number.MAX_SAFE_INTEGER]);
      const rows = await request(tx.objectStore("events").index("bySeq").getAll(range, limit));
      const events = rows.map((r) => r.event);
      return { events, cursor: rows.length ? rows[rows.length - 1].seq : from };
    },
  };
}
