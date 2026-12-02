// In-memory adapter. Used for tests and as a fallback when no browser storage is available.
export function createMemoryStore() {
  const byId = new Map();
  const ordered = [];
  return {
    kind: "memory",
    async append(events) {
      let accepted = 0;
      let duplicates = 0;
      for (const event of events) {
        if (byId.has(event.id)) {
          duplicates++;
          continue;
        }
        byId.set(event.id, event);
        ordered.push(event);
        accepted++;
      }
      return { accepted, duplicates };
    },
    async read({ after = null, limit = 500 } = {}) {
      const start = after === null ? 0 : Number(after);
      const events = ordered.slice(start, start + limit);
      return { events, cursor: start + events.length };
    },
  };
}
