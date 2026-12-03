// Registry of problem generators. A content package names a generator by id (skills[].generator.module).
// New generators are added here, so every artifact can use them.
import leverBalance from "./lever-balance.js";
import formula from "./formula.js";

export const GENERATORS = new Map([leverBalance, formula].map((g) => [g.id, g]));

export function getGenerator(id) {
  return GENERATORS.get(id) ?? null;
}
