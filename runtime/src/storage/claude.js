// Adapter for the Claude artifact database ("db" capability), one private area per person.
// Path: data/users/<userId>/log-<course>/<eventId>. Only that person can read it, not even the artifact owner.
//
// NOTE: written against the documented capability surface (collection/doc, get/set, where/orderBy/limit).
// To be verified in the first published prototype before it is relied on.
export async function createClaudeStore(course, { claude = globalThis.claude } = {}) {
  if (!claude?.use) return null;
  const [db, user] = await Promise.all([claude.use("db"), claude.use("user")]);
  if (!db || !user) return null;
  const userId = await user.id();
  const collection = () => db.collection(`data/users/${userId}/log-${course}`);

  return {
    kind: "claude",
    async append(events) {
      let accepted = 0;
      let duplicates = 0;
      for (const event of events) {
        const doc = collection().doc(event.id);
        if (await doc.get()) {
          duplicates++;
          continue;
        }
        await doc.set(event); // one write at a time, as the capability requires
        accepted++;
      }
      return { accepted, duplicates };
    },
    // Cursor is the last ULID seen. ULIDs sort by creation time, so this pages in creation order.
    async read({ after = null, limit = 500 } = {}) {
      let query = collection().orderBy("id").limit(limit);
      if (after) query = query.where("id", ">", after);
      const events = await query.get();
      return { events, cursor: events.length ? events[events.length - 1].id : after };
    },
  };
}
