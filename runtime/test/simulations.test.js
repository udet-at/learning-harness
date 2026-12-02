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
