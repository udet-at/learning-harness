// Practice of a skill (spec, section "Übung"): worked example, example-problem pair, fading, own solving,
// step checking with error rules, hint ladder, mastery after three clean solves in a row.
import { parseNumber, numbersMatch } from "./grading.js";
import { randomSeed, seededRandom } from "./random.js";

export const MASTERY_STREAK = 3;
export const MEANING_EVERY = 5; // at most one meaning question per five problems
const WEAK_STABILITY_DAYS = 7;

// Plans the phase of the next problem. Learners who already know the skill go straight to solving.
export function nextPhase(run) {
  if (run.mastered || run.skipExamples) return { phase: "solve", given: 0 };
  const plan = run.plan;
  const index = run.done;
  if (index < plan.length) return plan[index];
  return { phase: "solve", given: 0 };
}

export function createPracticeRun({ skill, generator, lang, mastered = false, seed = randomSeed }) {
  const probe = generator.generate(skill.generator.params ?? {}, seededRandom(1), lang);
  const n = probe.steps.length;
  // worked example, then a pair (solve), then fading: the last steps disappear one by one.
  const plan = [{ phase: "worked", given: n }, { phase: "solve", given: 0 }];
  for (let given = n - 1; given >= 1; given--) plan.push({ phase: "faded", given });
  return { skill, generator, lang, mastered, skipExamples: false, plan, done: 0, streak: 0, seed, solved: 0, lastMeaningAt: -Infinity };
}

export function newTask(run) {
  const seed = typeof run.seed === "function" ? run.seed() : run.seed;
  const problem = run.generator.generate(run.skill.generator.params ?? {}, seededRandom(seed), run.lang);
  const { phase, given } = nextPhase(run);
  return {
    seed, problem, phase, given,
    step: phase === "worked" ? problem.steps.length : given,
    hintLevel: 0, hintsUsed: 0, wrongSteps: 0, started: Date.now(),
  };
}

// Checks one step. Returns { correct, errorRule } and advances the task when correct.
export function checkStep(run, task, input) {
  const step = task.problem.steps[task.step];
  const value = parseNumber(input);
  const correct = numbersMatch(value, step.answer, step.tolerance ?? 1e-6);
  let errorRule = null;
  if (correct) {
    task.step++;
    task.hintLevel = 0;
  } else {
    task.wrongSteps++;
    errorRule = run.generator.diagnose?.(task.problem, task.step, value, run.skill.generator.params ?? {}) ?? null;
  }
  return { correct, errorRule, value };
}

// Hint ladder: strategy, then the next step set up, then the solved step.
export function nextHint(task) {
  const step = task.problem.steps[task.step];
  const ladder = [...(step.hints ?? []), step.solution];
  task.hintLevel = Math.min(task.hintLevel + 1, ladder.length);
  task.hintsUsed++;
  return { level: task.hintLevel, text: ladder[task.hintLevel - 1], last: task.hintLevel === ladder.length };
}

export function isFinished(task) {
  return task.step >= task.problem.steps.length;
}

// Records the end of a problem; returns { clean, masteredNow }.
export function finishTask(run, task) {
  run.done++;
  if (task.phase === "worked") return { clean: false, masteredNow: false };
  run.solved++;
  const clean = task.phase === "solve" && task.hintsUsed === 0 && task.wrongSteps === 0;
  run.streak = clean ? run.streak + 1 : 0;
  const masteredNow = !run.mastered && run.streak >= MASTERY_STREAK;
  if (masteredNow) run.mastered = true;
  return { clean, masteredNow };
}

// Decides whether to ask what the result means, driven by the linked concepts, never by chance.
// Returns the concept to ask about, or null.
export function meaningQuestionFor(run, { content, state, errorRules = [], now = Date.now() }) {
  if (run.solved - run.lastMeaningAt < MEANING_EVERY) return null;
  const linked = run.skill.concepts ?? [];
  if (linked.length === 0) return null;
  const misconceptionOf = (rule) => (run.skill.errorRules ?? []).find((r) => r.id === rule)?.misconception;
  const triggered = new Set(errorRules.map(misconceptionOf).filter(Boolean));
  const pick = (test) => linked.find((id) => test(id, state.units.get(id)));
  const conceptOf = (id) => (content.concepts ?? []).find((c) => c.id === id);
  const choice =
    pick((id) => (conceptOf(id)?.misconceptions ?? []).some((m) => triggered.has(m.id))) ?? // error points at it
    pick((id, u) => u?.introduced && u.due <= now) ?? // due for review: counts as its review
    pick((id, u) => u?.introduced && (u.card?.stability ?? 0) < WEAK_STABILITY_DAYS); // still weak
  if (choice) run.lastMeaningAt = run.solved;
  return choice ?? null;
}
