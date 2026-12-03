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
  // (Older browsers have navigator.storage but no persist(); calling .catch on undefined would throw.)
  try {
    Promise.resolve(globalThis.navigator?.storage?.persist?.()).catch(() => {});
  } catch {}

  return {
    kind: "browser",
    // One readwrite transaction, driven only by request callbacks: no await inside it, so the transaction
    // cannot auto-commit between steps. Overlapping readwrite transactions are serialised by IndexedDB.
    append(events) {
      return new Promise((resolve, reject) => {
        const tx = db.transaction(["events", "meta"], "readwrite");
        const store = tx.objectStore("events");
        const meta = tx.objectStore("meta");
        const seqKey = `seq:${course}`;
        let accepted = 0;
        let duplicates = 0;
        tx.oncomplete = () => resolve({ accepted, duplicates });
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error ?? new Error("transaction aborted"));
        const seqReq = meta.get(seqKey);
        seqReq.onsuccess = () => {
          let seq = seqReq.result?.value ?? 0;
          const next = (i) => {
            if (i >= events.length) {
              meta.put({ key: seqKey, value: seq });
              return;
            }
            const event = events[i];
            const getReq = store.get([course, event.id]);
            getReq.onsuccess = () => {
              if (getReq.result) duplicates++;
              else {
                seq++;
                store.put({ course, id: event.id, seq, event });
                accepted++;
              }
              next(i + 1);
            };
          };
          next(0);
        };
      });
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
