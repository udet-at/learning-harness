// Chooses the next item for a due concept (rules from the harness spec, section "Prüfungslogik").
const EARLY_TYPES = ["prediction", "causal_chain", "experiment"];
const LATE_TYPES = ["transfer", "diagnosis", "explanation", "integration"];
const STABLE_AFTER_DAYS = 7;

// track "bridge" selects items of the dual mode track (taskType bridge), "concept" everything else.
// eligible(item) lets the caller exclude items, e.g. integration items whose concepts are not all introduced.
export function selectItem(conceptId, unitState, content, { random = Math.random, track = "concept", eligible = () => true } = {}) {
  const candidates = (content.items ?? []).filter(
    (i) => (i.concepts ?? []).includes(conceptId) && !i.pretest && (i.taskType === "bridge") === (track === "bridge") && eligible(i),
  );
  if (candidates.length === 0) return null;
  const history = unitState?.history ?? [];
  const recentContexts = new Set(history.slice(-2).map((h) => h.context));
  const lastType = history.at(-1)?.taskType;
  const lastItem = history.at(-1)?.item;
  const stability = unitState?.card?.stability ?? 0;
  const preferred = stability >= STABLE_AFTER_DAYS ? LATE_TYPES : EARLY_TYPES;
  const strongMisconception = Object.entries(unitState?.misconceptions ?? {}).filter(([, n]) => n >= 2).map(([id]) => id);

  const score = (item) => {
    let s = 0;
    if (!recentContexts.has(item.context)) s += 8; // rule 1: new context
    if (item.taskType !== lastType) s += 4; // rule 2: rotate task type
    if (preferred.includes(item.taskType)) s += 2; // rule 3: difficulty by stability
    if (strongMisconception.length && (item.options ?? []).some((o) => strongMisconception.includes(o.misconception))) s += 3; // rule 4
    if (item.id === lastItem) s -= 20;
    return s + random(); // tie-break
  };
  const scored = candidates.map((item) => ({ item, s: score(item) }));
  return scored.reduce((best, x) => (x.s > best.s ? x : best)).item;
}
