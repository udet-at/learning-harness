// Chooses the storage adapter at start-up: Claude database, then own server (token in link), then browser.
import { createClaudeStore } from "./claude.js";
import { createServerStore, createOutbox } from "./server.js";
import { createBrowserStore } from "./browser.js";
import { createMemoryStore } from "./memory.js";

// Reads the personal token from the URL fragment (#t=...), keeps it locally and removes it from the address bar.
export function takeTokenFromLocation({ location = globalThis.location, history = globalThis.history, kv = globalThis.localStorage } = {}) {
  const match = location?.hash?.match(/(?:^#|&)t=([^&]+)/);
  if (match) {
    const token = decodeURIComponent(match[1]);
    kv?.setItem("learning-harness:token", token);
    history?.replaceState(null, "", location.pathname + location.search);
    return token;
  }
  return kv?.getItem("learning-harness:token") ?? null;
}

export async function selectStore({ course, serverUrl = globalThis.location?.origin }) {
  const openLocal = () => createBrowserStore(course).catch(() => createMemoryStore());
  // A viewer without write access to the Claude database learns on in browser storage.
  const claudeStore = await createClaudeStore(course, { fallback: openLocal }).catch(() => null);
  if (claudeStore) return claudeStore;

  const local = await openLocal();

  const token = takeTokenFromLocation();
  if (token && serverUrl) {
    return createServerStore({ baseUrl: serverUrl, token, course, local, outbox: createOutbox(globalThis.localStorage, course) });
  }
  return local;
}
