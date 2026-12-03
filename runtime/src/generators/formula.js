// Generic problem generator defined entirely in the content package: random values, a prompt, solution
// steps with an answer formula each, and typical wrong values mapped to the skill's error rules.
//
// skills[].generator = { module: "formula", params: {
//   vars:   { din: [1000, 2000, 4000],                       pick one of the values
//             dtype: [{ name: "bf16", bytes: 2 }, ...],      pick one object (use dtype.name, dtype.bytes)
//             k: { min: 2, max: 12, step: 1 } },             a number from a range
//   where:  "din != dout",                                   optional condition, values are drawn again until it holds
//   prompt: "A matrix maps {din} numbers to {dout} …",       {expr} or {expr:digits} are filled in
//   steps:  [{ prompt, answer: "din * dout / 1e6", unit, tolerance, hints: [...], solution: "{din} × {dout} = {din * dout}" }],
//   errors: [{ step: 0, value: "(din + dout) / 1e6", rule: "added-dims" }]   (rule = an errorRules id of the skill)
// } }
// Texts may also be objects by language ({ de: "...", en: "..." }). Expressions: see expr.js.
import { evaluate, fill } from "./expr.js";

const text = (t, lang) => (t && typeof t === "object" ? t[lang] ?? t.en ?? Object.values(t)[0] : t);

function draw(spec, random) {
  if (Array.isArray(spec)) return random.pick(spec);
  if (spec && typeof spec === "object" && "min" in spec) {
    const step = spec.step ?? 1;
    const n = Math.floor((spec.max - spec.min) / step + 1e-9);
    return Math.round((spec.min + random.int(0, n) * step) * 1e9) / 1e9;
  }
  return spec;
}

export default {
  id: "formula",
  generate(params = {}, random, lang = "en") {
    const { vars = {}, where, prompt, steps = [] } = params;
    let scope = {};
    for (let tries = 0; tries < 100; tries++) {
      scope = Object.fromEntries(Object.entries(vars).map(([k, spec]) => [k, draw(spec, random)]));
      // derived values may use the drawn ones: { "let": { m: "din * dout / 1e6" } }
      for (const [k, e] of Object.entries(params.let ?? {})) scope[k] = evaluate(e, scope);
      if (!where || evaluate(where, scope)) break;
    }
    return {
      prompt: fill(text(prompt, lang), scope, lang),
      values: scope,
      steps: steps.map((s) => ({
        prompt: fill(text(s.prompt, lang), scope, lang),
        answer: evaluate(s.answer, scope),
        unit: text(s.unit, lang) ?? "",
        tolerance: s.tolerance,
        hints: (s.hints ?? []).map((h) => fill(text(h, lang), scope, lang)),
        solution: fill(text(s.solution, lang), scope, lang),
      })),
    };
  },
  diagnose(problem, step, value, params = {}) {
    for (const e of params.errors ?? []) {
      if (e.step !== undefined && e.step !== step) continue;
      let expected;
      try {
        expected = evaluate(e.value, problem.values);
      } catch {
        continue;
      }
      const tol = e.tolerance ?? Math.max(1e-6, Math.abs(expected) * 1e-9);
      if (Math.abs(value - expected) <= tol && Math.abs(expected - problem.steps[step].answer) > tol) return e.rule;
    }
    return null;
  },
};
