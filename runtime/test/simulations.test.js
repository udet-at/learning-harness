import { test } from "node:test";
import assert from "node:assert/strict";
import { getSimulation, SIMULATIONS } from "../src/simulations/index.js";
import { evaluateCheck, stateSpace } from "../src/simulations/check.js";

test("checks: equality, comparisons, references, combinators", () => {
  const s = { a: 2, b: 3, ok: true, name: "x" };
  assert.ok(evaluateCheck({ a: 2, ok: true }, s));
  assert.ok(!evaluateCheck({ a: 3 }, s));
  assert.ok(evaluateCheck({ a: { lt: "$b", min: 2 } }, s));
  assert.ok(evaluateCheck({ b: { in: [1, 3] } }, s));
  assert.ok(evaluateCheck({ any: [{ a: 9 }, { name: "x" }] }, s));
  assert.ok(evaluateCheck({ not: { a: { gt: 2 } } }, s));
  assert.ok(evaluateCheck({ all: [{ a: 2 }, { b: { ne: "$a" } }] }, s));
  assert.ok(!evaluateCheck({ a: { unknownOp: 1 } }, s));
  assert.ok(evaluateCheck({ x: 0.3 }, { x: 0.1 + 0.2 }), "float tolerance");
});

test("every module has the shared shape", () => {
  for (const m of SIMULATIONS.values()) {
    for (const key of ["initialState", "variables", "derive", "describe", "mount"]) assert.equal(typeof m[key], "function", `${m.id}.${key}`);
    const st = m.derive(m.initialState({}), {});
    assert.equal(typeof m.describe(st, "de", {}), "string");
  }
});

test("lever: torques, balance and tilt direction", () => {
  const lever = getSimulation("lever");
  const d = lever.derive({ leftForce: 3, leftArm: 2, rightForce: 2, rightArm: 3 });
  assert.equal(d.torqueLeft, 6);
  assert.equal(d.balanced, true);
  assert.equal(d.tilt, "level");
  assert.equal(lever.derive({ leftForce: 3, leftArm: 2, rightForce: 1, rightArm: 1 }).tilt, "left");
  assert.equal(lever.derive({ leftForce: 1, leftArm: 1, rightForce: 1, rightArm: 2 }).tilt, "right");
});

test("lever: fixed variables are left out of the state space", () => {
  const lever = getSimulation("lever");
  const params = { maxArm: 4, maxForce: 6, fixed: ["leftForce", "leftArm"], left: { force: 3, arm: 2 } };
  const all = [...stateSpace(lever, params)];
  assert.equal(all.length, 7 * 4);
  assert.ok(all.every((s) => s.leftForce === 3 && s.leftArm === 2));
  const solutions = all.filter((s) => evaluateCheck({ balanced: true, rightForce: { lt: "$leftForce" } }, s));
  assert.deepEqual(solutions.map((s) => [s.rightForce, s.rightArm]), [[2, 3]]);
});

test("wrench: torque, needed force and the golden rule", () => {
  const wrench = getSimulation("wrench");
  const short = wrench.derive({ force: 120, grip: 0.1, turned: true }, { required: 12 });
  const long = wrench.derive({ force: 30, grip: 0.4, turned: true }, { required: 12 });
  assert.ok(short.loosens && long.loosens);
  assert.equal(long.neededForce, 30);
  assert.ok(Math.abs(long.handPath / short.handPath - 4) < 1e-4, "four times the path");
  assert.ok(Math.abs(long.work - short.work) < 1e-4, "same force times path");
  assert.equal(wrench.derive({ force: 40, grip: 0.25, turned: false }, { required: 12 }).loosens, false);
});

test("matrix2d: columns are the images of the basis, det is the area factor", () => {
  const m = getSimulation("matrix2d");
  const d = m.derive({ a: 1, b: 1, c: 1, d: -1 }, { probe: [1, 1] });
  assert.equal(d.probeX, 2);
  assert.equal(d.probeY, 0);
  assert.equal(d.det, -2);
  assert.ok(d.flipped && !d.collapsed);
  assert.ok(m.derive({ a: 1, b: 2, c: 0.5, d: 1 }, {}).collapsed);
  assert.ok(m.derive(m.initialState({}), {}).identity);
});

test("vector-space: cosine ignores length, nearest word by angle", () => {
  const m = getSimulation("vector-space");
  const params = { words: [{ id: "a", x: 1, y: 0 }, { id: "b", x: 0, y: 1 }] };
  const short = m.derive({ x: 0.5, y: 0.25 }, params), long = m.derive({ x: 2, y: 1 }, params);
  assert.equal(short.cos_a, long.cos_a);
  assert.equal(short.nearest, "a");
  assert.equal(m.derive({ x: 0, y: 0 }, params).nearest, "none");
});

test("softmax: temperature reshapes but never reorders; a bonus can reorder", () => {
  const m = getSimulation("softmax");
  const params = { tokens: [{ id: "x", logit: 4 }, { id: "y", logit: 2 }], boostToken: "y" };
  for (const temperature of [0.2, 1, 3]) assert.equal(m.derive({ temperature, boost: 0 }, params).top, "x");
  assert.ok(m.derive({ temperature: 0.2, boost: 0 }, params).p_x > m.derive({ temperature: 3, boost: 0 }, params).p_x);
  assert.equal(m.derive({ temperature: 1, boost: 2.5 }, params).top, "y");
});

test("residual-stream: layers add up, ablation removes one contribution", () => {
  const m = getSimulation("residual-stream");
  const params = { start: { x: 1, y: 0 }, layers: [{ x: 0, y: 1 }, { x: -2, y: 0 }], words: [{ id: "r", x: 1, y: 0 }, { id: "l", x: -1, y: 0 }] };
  assert.deepEqual([m.derive({ layers: 2, ablate: 0 }, params).x, m.derive({ layers: 2, ablate: 0 }, params).y], [-1, 1]);
  assert.equal(m.derive({ layers: 2, ablate: 0 }, params).pred, "l");
  assert.equal(m.derive({ layers: 2, ablate: 2 }, params).pred, "r");
});

test("attention: weights sum to one, the causal mask hides later tokens", () => {
  const m = getSimulation("attention");
  const params = { tokens: [{ label: "a", key: [1, 0] }, { label: "b", key: [0, 1] }, { label: "c", key: [-1, 0] }] };
  const d = m.derive({ pos: 2, angle: 0, sharp: 2, mask: 1 }, params);
  assert.ok(Math.abs(d.w_1 + d.w_2 + d.w_3 - 1) < 0.02);
  assert.equal(d.w_3, 0);
  assert.equal(d.focus, "a");
  assert.ok(m.derive({ pos: 1, angle: 180, sharp: 2, mask: 0 }, params).futureWeight > 0.5);
});

test("gradient-descent: small steps converge, large ones oscillate or diverge, start picks the valley", () => {
  const m = getSimulation("gradient-descent");
  assert.ok(m.derive({ lr: 0.3, start: 2.5, steps: 5 }, {}).converged);
  assert.ok(m.derive({ lr: 1.5, start: 2.5, steps: 30 }, {}).diverged);
  assert.equal(m.derive({ lr: 0.1, start: -1.5, steps: 10 }, {}).valley, "left");
  assert.equal(m.derive({ lr: 0.1, start: 2.5, steps: 30 }, {}).valley, "right");
  assert.ok(m.derive({ lr: 0.3, start: 2.5, steps: 8 }, { oldTask: true, oldWidth: 0.4 }).oldLoss > 0.1);
});

test("gradient-descent takes its loss curve from params", async () => {
  const { default: gd, lossAt, slopeAt } = await import("../src/simulations/gradient-descent.js");
  assert.ok(Math.abs(lossAt(1.3) - (0.1 * (1.3 ** 2 - 4) ** 2 + 0.35 * 1.3 + 0.75)) < 1e-12);
  assert.ok(Math.abs(slopeAt(1.3) - (0.4 * 1.3 * (1.3 ** 2 - 4) + 0.35)) < 1e-12);
  // a simple bowl (w - 1)² = 1 - 2w + w²: every small enough learning rate ends at w = 1
  const params = { curve: [1, -2, 1], domain: [-2, 3], start: -1.5, lr: 0.3, steps: 30 };
  const dv = gd.derive(gd.initialState(params), params);
  assert.ok(dv.converged && Math.abs(dv.w - 1) < 0.01 && dv.valley === "right");
  const wild = gd.derive({ ...gd.initialState(params), lr: 1.2 }, params);
  assert.ok(wild.diverged);
});

test("labels override built-in texts", async () => {
  const { default: sm } = await import("../src/simulations/softmax.js");
  const params = { tokens: [{ id: "a", label: "A", logit: 1 }, { id: "b", label: "B", logit: 0 }], labels: { temperature: "Hitze" } };
  assert.match(sm.describe(sm.derive(sm.initialState(params), params), "de", params), /Hitze/);
});
