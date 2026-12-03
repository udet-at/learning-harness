import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate, fill } from "../src/generators/expr.js";
import { getGenerator } from "../src/generators/index.js";
import { seededRandom } from "../src/random.js";

test("expressions follow the usual precedence", () => {
  assert.equal(evaluate("2 + 3 * 4", {}), 14);
  assert.equal(evaluate("(2 + 3) * 4", {}), 20);
  assert.equal(evaluate("2 ^ 3 ^ 2", {}), 512);
  assert.equal(evaluate("-2 ^ 2", {}), -4);
  assert.equal(evaluate("10 % 4 + 1e3 / 1e2", {}), 12);
  assert.equal(evaluate("a.b * c", { a: { b: 3 }, c: 2 }), 6);
  assert.equal(evaluate("x > 1 && !(y == 2) || 0", { x: 2, y: 3 }), 1);
  assert.equal(evaluate("2 ^ -1", {}), 0.5);
  assert.equal(evaluate("round(max(1.4, sqrt(4)) + abs(-0.6))", {}), 3);
});

test("unknown names and functions are reported", () => {
  assert.throws(() => evaluate("nope + 1", {}));
  assert.throws(() => evaluate("evil(1)", {}));
  assert.throws(() => evaluate("1 +", {}));
});

test("fill inserts expressions, digits and strings", () => {
  assert.equal(fill("{a} × {b} = {a * b}", { a: 2, b: 3 }), "2 × 3 = 6");
  assert.equal(fill("{x:2}", { x: 1 / 3 }, "en"), "0.33");
  assert.equal(fill("{t.name}", { t: { name: "bf16" } }), "bf16");
});

const params = {
  vars: { a: [2, 4, 8], dt: [{ name: "bf16", bytes: 2 }, { name: "fp32", bytes: 4 }], k: { min: 1, max: 5 } },
  where: "a != k",
  let: { n: "a * k" },
  prompt: { de: "{a} mal {k} in {dt.name}?", en: "{a} times {k} in {dt.name}?" },
  steps: [
    { prompt: "Count", answer: "n" },
    { prompt: "Bytes", answer: "n * dt.bytes", solution: "{n} × {dt.bytes} = {n * dt.bytes}" },
  ],
  errors: [{ step: 1, value: "n", rule: "forgot-bytes" }, { step: 0, value: "a + k", rule: "added" }],
};
const gen = getGenerator("formula");

test("the formula generator is deterministic and honours where and let", () => {
  assert.deepEqual(gen.generate(params, seededRandom(7), "de"), gen.generate(params, seededRandom(7), "de"));
  for (let s = 1; s < 100; s++) {
    const p = gen.generate(params, seededRandom(s), "en");
    const v = p.values;
    assert.notEqual(v.a, v.k);
    assert.equal(p.steps[0].answer, v.a * v.k);
    assert.equal(p.steps[1].answer, v.a * v.k * v.dt.bytes);
    assert.equal(p.prompt, `${v.a} times ${v.k} in ${v.dt.name}?`);
  }
});

test("typical wrong values map to error rules, the right answer never does", () => {
  for (let s = 1; s < 50; s++) {
    const p = gen.generate(params, seededRandom(s), "en");
    const v = p.values;
    assert.equal(gen.diagnose(p, 0, v.a + v.k, params), v.a + v.k === v.n ? null : "added");
    assert.equal(gen.diagnose(p, 1, v.n, params), v.dt.bytes === 1 ? null : "forgot-bytes");
    assert.equal(gen.diagnose(p, 1, p.steps[1].answer, params), null);
  }
});
