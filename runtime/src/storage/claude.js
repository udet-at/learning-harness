// Adapter for the Claude artifact database ("db" capability), in the learner's private area
// data/users/<userId>/ that nobody else can read, not even the artifact owner.
//
// The database holds at most 25,000 documents per artifact and documents up to 256 KiB, so events are
// packed into chunk documents instead of one document per event. Each device writes only its own chunks
// (last-writer-wins would otherwise drop events written in parallel on two devices):
//   data/users/<userId>/log~<course>~<device>~<n>   { course, device, n, events: [...] }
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

export async function createClaudeStore(course, { claude = globalThis.claude, kv = globalThis.localStorage } = {}) {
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
  return {
    kind: "claude",
    append(events) {
      // One write at a time per document: appends are serialised.
      const run = queue.then(async () => {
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
        if (own.events.length && (next.length > CHUNK_EVENTS || JSON.stringify(next).length > CHUNK_BYTES)) {
          own = { n: own.n + 1, events: [] };
          next = [...fresh];
        }
        await chunkRef(own.n).set({ course, device, n: own.n, events: next });
        own.events = next;
        all.push(...fresh);
        return { accepted, duplicates };
      });
      queue = run.catch(() => {});
      return run;
    },
    // Cursor is a position in the loaded log, in canonical order.
    async read({ after = null, limit = 500 } = {}) {
      const start = after ?? 0;
      const events = all.slice(start, start + limit);
      return { events, cursor: start + events.length };
    },
  };
}
