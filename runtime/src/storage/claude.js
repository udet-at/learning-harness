// Adapter for the Claude artifact database ("db" capability), in the learner's private area
// data/users/<userId>/ that nobody else can read, not even the artifact owner.
//
// The database holds at most 25,000 documents per artifact and documents up to 256 KiB, so events are
// packed into chunk documents instead of one document per event. Each device writes only its own chunks
// (last-writer-wins would otherwise drop events written in parallel on two devices):
//   data/users/<userId>/log~<course>~<device>~<n>   { course, device, n, events: [...] }
//
// Viewers and Commenters (and, depending on the plan, people from outside the owner's organization)
// may read the artifact but never write its database, not even their own private area. The first
// refused write therefore switches the store, for the rest of the visit, to the fallback (browser
// storage): everything loaded so far is copied there and learning goes on. `readOnly` tells the UI.
import { compareEvents } from "../events.js";
import { ulid } from "../ulid.js";

const CHUNK_EVENTS = 150;
const CHUNK_BYTES = 200 * 1024;

function deviceId(kv) {
  try {
    let id = kv?.getItem("learning-harness:device");
    if (!id) kv?.setItem("learning-harness:device", (id = ulid()));
    return id;
  } catch {
    return ulid(); // no local storage: a fresh chunk series for this visit
  }
}

// Codes after which retrying the same write cannot succeed for this viewer.
const transient = (e) => e?.code === "unavailable";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function createClaudeStore(course, { claude = globalThis.claude, kv = globalThis.localStorage, fallback = null, retryDelay = 500 } = {}) {
  if (!claude?.use) return null;
  const [db, user] = await Promise.all([claude.use("db"), claude.use("user")]);
  if (!db || !user) return null;
  const userId = await user.id();
  if (!userId) return null;
  const device = deviceId(kv);
  const safe = (s) => String(s).replace(/[^A-Za-z0-9_.:@+-]/g, "-");
  const area = db.collection(`data/users/${userId}`);
  const chunkRef = (n) => area.doc(`log~${safe(course)}~${safe(device)}~${n}`);

  // Everything is loaded once; the log of one learner in one course stays small enough for that.
  const snap = await area.where("course", "==", course).get();
  const all = [];
  const ids = new Set();
  let own = { n: 0, events: [] };
  for (const doc of snap.docs) {
    const body = doc.data();
    for (const e of body.events ?? []) if (!ids.has(e.id)) ids.add(e.id) && all.push(e);
    if (body.device === device && body.n >= own.n) own = { n: body.n, events: [...(body.events ?? [])] };
  }
  all.sort(compareEvents);

  let queue = Promise.resolve();
  let local = null; // the fallback store, once the database refused a write

  async function write(n, body) {
    try {
      await chunkRef(n).set(body);
    } catch (e) {
      if (!transient(e)) throw e;
      await wait(retryDelay + Math.random() * retryDelay);
      await chunkRef(n).set(body);
    }
  }

  async function switchToFallback(error) {
    if (!fallback) throw error;
    local = await fallback();
    if (all.length) await local.append(all);
    store.readOnly = true;
    store.reason = error?.code ?? "write_refused";
  }

  const store = {
    get kind() {
      return local ? local.kind : "claude";
    },
    readOnly: false,
    reason: null,
    append(events) {
      // One write at a time per document: appends are serialised.
      const run = queue.then(async () => {
        if (local) return local.append(events);
        let accepted = 0;
        let duplicates = 0;
        const fresh = [];
        for (const e of events) {
          if (ids.has(e.id)) duplicates++;
          else {
            ids.add(e.id);
            fresh.push(e);
            accepted++;
          }
        }
        if (!fresh.length) return { accepted, duplicates };
        let next = [...own.events, ...fresh];
        let n = own.n;
        if (own.events.length && (next.length > CHUNK_EVENTS || JSON.stringify(next).length > CHUNK_BYTES)) {
          n = own.n + 1;
          next = [...fresh];
        }
        try {
          await write(n, { course, device, n, events: next });
        } catch (e) {
          for (const ev of fresh) ids.delete(ev.id);
          await switchToFallback(e);
          return local.append(events);
        }
        own = { n, events: next };
        all.push(...fresh);
        return { accepted, duplicates };
      });
      queue = run.catch(() => {});
      return run;
    },
    // Cursor is a position in the loaded log, in canonical order (or the fallback's own cursor).
    async read({ after = null, limit = 500 } = {}) {
      if (local) return local.read({ after, limit });
      const start = after ?? 0;
      const events = all.slice(start, start + limit);
      return { events, cursor: start + events.length };
    },
  };
  return store;
}
