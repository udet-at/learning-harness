// Checks experiment items and simulation specs of a content package with the real simulation modules:
// the start state must not already solve the check, some reachable state must solve it, a given
// solution must solve it, and every key a check names must exist in the derived state.
// Prints one JSON object {errors, warnings}; scripts/validate.py calls this when node is available.
import { readFileSync } from "node:fs";
import { getSimulation } from "../src/simulations/index.js";
import { evaluateCheck, stateSpace } from "../src/simulations/check.js";

const content = JSON.parse(readFileSync(process.argv[2], "utf8"));
const errors = [], warnings = [];

function keysOf(check, out = new Set()) {
  for (const [k, v] of Object.entries(check ?? {})) {
    if (k === "all" || k === "any") v.forEach((c) => keysOf(c, out));
    else if (k === "not") keysOf(v, out);
    else {
      out.add(k);
      for (const x of [v, ...(v && typeof v === "object" ? Object.values(v).flat() : [])])
        if (typeof x === "string" && x.startsWith("$")) out.add(x.slice(1));
    }
  }
  return out;
}

function spec(where, s) {
  const m = getSimulation(s?.module);
  if (!m) errors.push(`${where}: unknown simulation module ${s?.module}`);
  return m;
}

for (const ch of content.chapters ?? []) {
  for (const b of ch.blocks ?? []) {
    const where = `chapter ${ch.id} block ${b.id}`;
    if (b.type === "simulation") spec(where, { module: b.module, params: b.params });
    if (b.figure) spec(`${where} figure`, b.figure);
    if (b.type === "walkthrough" && b.steps?.some((s) => s.state) && !b.figure) warnings.push(`${where}: steps change a state but there is no figure`);
  }
}

for (const it of content.items ?? []) {
  if (!it.check && it.taskType !== "experiment") continue;
  const where = `item ${it.id}`;
  if (!it.check) { errors.push(`${where}: experiment without check`); continue; }
  if (!it.simulation) { errors.push(`${where}: check without simulation`); continue; }
  const m = spec(where, it.simulation);
  if (!m) continue;
  const params = it.simulation.params;
  const start = m.derive({ ...m.initialState(params), ...(it.simulation.state ?? {}) }, params);
  for (const k of keysOf(it.check)) if (!(k in start)) errors.push(`${where}: check names ${k}, which ${m.id} does not have (has ${Object.keys(start).join(", ")})`);
  for (const d of it.diagnoses ?? []) for (const k of keysOf(d.when)) if (!(k in start)) errors.push(`${where}: diagnosis names unknown key ${k}`);
  if (evaluateCheck(it.check, start)) errors.push(`${where}: the start state already solves the check`);
  // "turned"-like flags are actions, not variables: try both values of boolean keys the check names.
  const flags = [...keysOf(it.check)].filter((k) => typeof start[k] === "boolean" && k in m.initialState(params));
  let solvable = false, count = 0;
  for (const st of stateSpace(m, params)) {
    for (const combo of flags.length ? [true, false].map((v) => Object.fromEntries(flags.map((f) => [f, v]))) : [{}]) {
      count++;
      if (evaluateCheck(it.check, m.derive({ ...st, ...combo }, params))) solvable = true;
    }
    if (solvable || count > 200000) break;
  }
  if (!solvable) errors.push(`${where}: no reachable state solves the check`);
  if (it.solution && !evaluateCheck(it.check, m.derive({ ...start, ...it.solution }, params))) errors.push(`${where}: solution does not solve the check`);
  if (!it.solution) warnings.push(`${where}: no solution state to show after a wrong answer`);
  if (!it.feedback?.correct || !it.feedback?.wrong) warnings.push(`${where}: feedback.correct and feedback.wrong explain why`);
}
console.log(JSON.stringify({ errors, warnings }));
