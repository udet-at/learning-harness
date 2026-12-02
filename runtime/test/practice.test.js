import { test } from "node:test";
import assert from "node:assert/strict";
import { getGenerator } from "../src/generators/index.js";
import { seededRandom } from "../src/random.js";
import { createPracticeRun, newTask, checkStep, nextHint, isFinished, finishTask, meaningQuestionFor } from "../src/practice.js";
import { gradeAnswer, gradeRubric, parseNumber } from "../src/grading.js";

const gen = getGenerator("lever-balance");
const skill = { id: "lever", title: "Lever", concepts: ["torque"], generator: { module: "lever-balance" }, errorRules: [{ id: "inverse-ratio", text: "…", misconception: "more-arm-more-force" }] };

test("the same seed gives the same problem", () => {
  assert.deepEqual(gen.generate({}, seededRandom(42), "de"), gen.generate({}, seededRandom(42), "de"));
});

test("generated problems are consistent and balanced", () => {
  for (let s = 1; s < 200; s++) {
    const { values: v } = gen.generate({}, seededRandom(s), "en");
    assert.equal(v.f1 * v.a1, v.f2 * v.a2);
    assert.notEqual(v.a1, v.a2);
  }
});

test("typical mistakes are recognised", () => {
  const p = gen.generate({}, seededRandom(7), "en");
  const { f1, a1, a2, m } = p.values;
  assert.equal(gen.diagnose(p, 1, m * a2), "multiplied-instead");
  assert.equal(gen.diagnose(p, 1, (f1 * a2) / a1), "inverse-ratio");
});

function solve(run, { hint = false } = {}) {
  const task = newTask(run);
  if (task.phase !== "worked") {
    if (hint) nextHint(task);
    while (!isFinished(task)) checkStep(run, task, String(task.problem.steps[task.step].answer).replace(".", ","));
  }
  return { task, ...finishTask(run, task) };
}

test("a learner goes worked example, pair, fading, then mastery after three clean solves", () => {
  let n = 0;
  const run = createPracticeRun({ skill, generator: gen, lang: "de", seed: () => ++n });
  assert.deepEqual(run.plan.map((p) => p.phase), ["worked", "solve", "faded"]);
  assert.equal(solve(run).task.phase, "worked");
  assert.equal(solve(run, { hint: true }).clean, false);
  assert.equal(solve(run).task.phase, "faded");
  assert.equal(solve(run).masteredNow, false);
  assert.equal(solve(run).masteredNow, false);
  assert.equal(solve(run).masteredNow, true);
});

test("the hint ladder ends with the solved step", () => {
  const run = createPracticeRun({ skill, generator: gen, lang: "en", mastered: true, seed: 3 });
  const task = newTask(run);
  assert.equal(task.phase, "solve");
  nextHint(task);
  nextHint(task);
  const last = nextHint(task);
  assert.ok(last.last);
  assert.match(last.text, /^\d+ N · \d+ m = /);
});

test("a meaning question follows a linked misconception, at most once per five problems", () => {
  const run = createPracticeRun({ skill, generator: gen, lang: "en", mastered: true, seed: 1 });
  const content = { concepts: [{ id: "torque", core: "", misconceptions: [{ id: "more-arm-more-force", text: "" }] }] };
  const state = { units: new Map() };
  run.solved = 5;
  assert.equal(meaningQuestionFor(run, { content, state, errorRules: ["inverse-ratio"] }), "torque");
  run.solved = 7;
  assert.equal(meaningQuestionFor(run, { content, state, errorRules: ["inverse-ratio"] }), null);
});

test("grades follow the table of the spec", () => {
  assert.equal(gradeAnswer({ correct: false, confidence: "sure" }), "again");
  assert.equal(gradeAnswer({ correct: true, confidence: "unsure" }), "hard");
  assert.equal(gradeAnswer({ correct: true, confidence: "sure", attempts: 2 }), "hard");
  assert.equal(gradeAnswer({ correct: true, confidence: "sure", taskType: "prediction", durationMs: 5000 }), "good");
  assert.equal(gradeAnswer({ correct: true, confidence: "sure", taskType: "transfer", durationMs: 5000 }), "easy");
  assert.equal(gradeRubric(2, 4), "hard");
  assert.equal(parseNumber(" 2,5 "), 2.5);
  assert.ok(Number.isNaN(parseNumber("2x")));
});
