// Evaluates an experiment check against a simulation state (the module's derived state).
//   { "balanced": true }                      key equals value
//   { "rightForce": { "ne": "$leftForce" } }  "$key" refers to another state value
//   { "grip": { "min": 0.3, "max": 0.4 } }    comparisons: eq, ne, min, max, lt, gt, in
//   { "all": [...] }, { "any": [...] }, { "not": {...} }
// Several keys in one object must all hold.
const EPS = 1e-9;

export function evaluateCheck(check, state) {
  if (!check || typeof check !== "object") return false;
  return Object.entries(check).every(([key, cond]) => {
    if (key === "all") return cond.every((c) => evaluateCheck(c, state));
    if (key === "any") return cond.some((c) => evaluateCheck(c, state));
    if (key === "not") return !evaluateCheck(cond, state);
    return matches(state[key], cond, state);
  });
}

function resolve(value, state) {
  return typeof value === "string" && value.startsWith("$") ? state[value.slice(1)] : value;
}

function equal(a, b) {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) < EPS + 1e-6 * Math.max(Math.abs(a), Math.abs(b));
  return a === b;
}

function matches(actual, cond, state) {
  if (cond === null || typeof cond !== "object" || Array.isArray(cond)) return equal(actual, resolve(cond, state));
  return Object.entries(cond).every(([op, raw]) => {
    const v = Array.isArray(raw) ? raw.map((x) => resolve(x, state)) : resolve(raw, state);
    switch (op) {
      case "eq": return equal(actual, v);
      case "ne": return !equal(actual, v);
      case "min": return actual >= v - EPS;
      case "max": return actual <= v + EPS;
      case "gt": return actual > v + EPS;
      case "lt": return actual < v - EPS;
      case "in": return v.some((x) => equal(actual, x));
      default: return false;
    }
  });
}

// Every combination of the editable variables (for tests, the validator and simulated learners).
export function* stateSpace(module, params) {
  const vars = module.variables(params).filter((v) => !v.fixed);
  const base = module.initialState(params);
  const values = vars.map((v) => {
    const list = [];
    for (let x = v.min; x <= v.max + EPS; x += v.step) list.push(Math.round(x * 1e6) / 1e6);
    return list;
  });
  const index = vars.map(() => 0);
  while (true) {
    const state = { ...base };
    vars.forEach((v, i) => (state[v.key] = values[i][index[i]]));
    yield module.derive(state, params);
    let i = 0;
    while (i < vars.length && ++index[i] >= values[i].length) index[i++] = 0;
    if (i >= vars.length) return;
  }
}
