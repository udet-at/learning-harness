// Practice of a skill: worked example, fading, own solving with step checks, hints and mastery.
import { h, clear } from "./dom.js";
import { parseNumber } from "../grading.js";
import { renderMarkdown } from "./markdown.js";
import { renderItem } from "./items.js";
import { getGenerator } from "../generators/index.js";
import { createPracticeRun, newTask, checkStep, nextHint, isFinished, finishTask, meaningQuestionFor, MASTERY_STREAK } from "../practice.js";
import { gradePractice } from "../grading.js";
import { selectItem } from "../select-item.js";

// mode "learn": a series inside a chapter until mastery (the learner may leave earlier).
// mode "review": one problem, graded for the schedule.
export function renderPractice(ctx, skill, { mode = "learn", onDone }) {
  const { t } = ctx;
  const generator = getGenerator(skill.generator.module);
  const root = h("div", { class: "practice" });
  if (!generator) {
    root.append(h("p", { class: "muted" }, t.unsupported));
    queueMicrotask(() => onDone?.());
    return root;
  }
  const mastered = mode === "review" || Boolean(ctx.state.units.get(skill.id)?.introduced);
  const run = createPracticeRun({ skill, generator, lang: ctx.content.course.language, mastered });
  const status = h("p", { class: "muted streak" });
  const slot = h("div");
  root.append(slot, status);
  const updateStatus = () => {
    status.textContent = run.mastered ? (mode === "learn" ? t.mastered : "") : t.streak(run.streak, MASTERY_STREAK);
  };
  // The screen's "next" button is released after the first problem the learner solved (in review: the one problem).
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    onDone?.();
  };

  const startTask = () => {
    const task = newTask(run);
    const errorRules = [];
    const phaseLabel = { worked: t.worked, faded: t.faded, solve: t.solve }[task.phase];
    // data-seed and data-skill let simulated learners regenerate the problem (any generator).
    const stepsEl = h("ol", { class: "steps", "data-seed": String(task.seed), "data-skill": skill.id });
    const footer = h("div", { class: "item-footer" });
    clear(slot).append(
      h("p", { class: "phase" }, `${t.practice}: ${skill.title} · ${phaseLabel}`),
      h("div", { class: "item-prompt", html: renderMarkdown(task.problem.prompt) }),
      stepsEl,
      footer,
    );

    const drawSteps = () => {
      clear(stepsEl);
      task.problem.steps.forEach((step, i) => {
        if (i < task.step) {
          stepsEl.append(h("li", { class: "step done" }, h("span", {}, step.prompt, ": "), h("strong", {}, step.solution)));
        } else if (i === task.step) {
          stepsEl.append(activeStep(step));
        } else {
          stepsEl.append(h("li", { class: "step pending" }, step.prompt));
        }
      });
    };

    const activeStep = (step) => {
      const input = h("input", { type: "text", inputmode: "decimal", autocomplete: "off", "aria-label": step.prompt });
      const feedback = h("div", { class: "step-feedback" });
      const submit = async () => {
        if (!Number.isFinite(parseNumber(input.value))) {
          clear(feedback).append(h("p", { class: "muted" }, t.enterNumber)); // not an attempt, nothing logged
          return input.focus();
        }
        const hintLevel = task.hintLevel;
        const { correct, errorRule } = checkStep(run, task, input.value);
        if (errorRule) errorRules.push(errorRule);
        await ctx.log("practice.step", { skill: skill.id, seed: task.seed, step: task.step - (correct ? 1 : 0), answer: input.value, correct, errorRule: errorRule ?? undefined, hintLevel });
        if (correct) return isFinished(task) ? finished() : drawSteps();
        const rule = (skill.errorRules ?? []).find((r) => r.id === errorRule);
        clear(feedback).append(h("div", { class: "feedback bad" }, h("strong", {}, t.wrong), " ", rule ? rule.text : ""));
        input.select();
      };
      input.addEventListener("keydown", (e) => e.key === "Enter" && submit());
      const hintBtn = h("button", {
        onclick: () => {
          const hint = nextHint(task);
          feedback.append(h("p", { class: "hint" }, `${t.hint} ${hint.level}: `, hint.text));
          if (hint.last) hintBtn.disabled = true;
        },
      }, t.hint);
      queueMicrotask(() => input.focus({ preventScroll: true }));
      return h("li", { class: "step active" }, h("label", {}, step.prompt), h("div", { class: "row" }, input, h("button", { class: "primary", onclick: submit }, t.check), hintBtn), feedback);
    };

    const finished = async () => {
      drawSteps();
      const { masteredNow } = finishTask(run, task);
      const data = { skill: skill.id, seed: task.seed, correct: true, hintsUsed: task.hintsUsed, wrongSteps: task.wrongSteps, durationMs: Date.now() - task.started, phase: task.phase };
      if (mode === "review") data.grade = gradePractice({ solved: true, hintsUsed: task.hintsUsed, wrongSteps: task.wrongSteps });
      if (masteredNow) Object.assign(data, { grade: "good", mastered: true });
      await ctx.log("practice.completed", data);
      updateStatus();
      const conceptId = meaningQuestionFor(run, { content: ctx.content, state: ctx.state, errorRules });
      const item = conceptId && selectItem(conceptId, ctx.state.units.get(conceptId), ctx.content);
      if (item) {
        footer.append(h("p", { class: "phase" }, t.meaningQuestion), renderItem(ctx, item, { mode: "review", onDone: () => afterTask(footer, true) }));
      } else afterTask(footer);
    };

    if (task.phase === "worked") {
      task.problem.steps.forEach((s) => stepsEl.append(h("li", { class: "step done" }, h("span", {}, s.prompt, ": "), h("strong", {}, s.solution))));
      footer.append(h("button", { class: "primary", onclick: () => { finishTask(run, task); startTask(); } }, t.workedNext));
    } else {
      drawSteps();
      if (mode === "learn" && !run.mastered && !run.skipExamples && task.phase !== "solve") {
        footer.append(h("button", { class: "link", onclick: () => { run.skipExamples = true; startTask(); } }, t.skipExamples));
      }
    }
  };

  const afterTask = (footer, cleared = false) => {
    if (cleared) clear(footer);
    release();
    if (mode === "learn") footer.append(h("button", { onclick: startTask }, t.newProblem));
  };

  updateStatus();
  startTask();
  return root;
}
