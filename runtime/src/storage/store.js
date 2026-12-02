// Storage interface shared by all adapters.
//
// An adapter implements two primitives and knows nothing about learning logic:
//   append(events)        -> Promise<{ accepted: number, duplicates: number }>
//                            Idempotent: an event whose id is already stored counts as a duplicate.
//   read({ after } = {})  -> Promise<{ events: Event[], cursor: string|number|null }>
//                            Returns events stored after the given cursor, in storage order.
//
// export/import are built on top of these two, so every adapter gets them for free.
// Deriving state (bookmark, concept state, schedule) happens in the runtime core, never here.
import { serializeLog, parseLog } from "../log-file.js";
import { compareEvents } from "../events.js";

export async function readAll(store) {
  const all = [];
  let cursor = null;
  for (;;) {
    const { events, cursor: next } = await store.read({ after: cursor });
    all.push(...events);
    if (events.length === 0 || next === cursor) break;
    cursor = next;
  }
  return all.sort(compareEvents);
}

export async function exportLog(store, course) {
  return serializeLog(course, await readAll(store));
}

export async function importLog(store, text, course) {
  const { events, rejected } = parseLog(text, course);
  const { accepted, duplicates } = await store.append(events);
  return { accepted, duplicates, rejected };
}
