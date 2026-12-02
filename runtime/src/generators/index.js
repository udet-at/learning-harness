// Registry of problem generators. A content package names a generator by id (skills[].generator.module).
// New generators are added here, so every artifact can use them.
import leverBalance from "./lever-balance.js";

export const GENERATORS = new Map([[leverBalance.id, leverBalance]]);

export function getGenerator(id) {
  return GENERATORS.get(id) ?? null;
}
