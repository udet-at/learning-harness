// Renders one item and reports the result. Modes: "pretest" (no confidence, does not count),
// "checkpoint" and "review" (confidence before uncovering, hint and second try, grading).
import { h, clear } from "./dom.js";
import { renderMarkdown } from "./markdown.js";
import { gradeAnswer, gradeRubric } from "../grading.js";
import { shuffle } from "../random.js";
import { getSimulation, mountSimulation } from "../simulations/index.js";
import { evaluateCheck } from "../simulations/check.js";

export function itemKind(item) {
  if (item.check) return getSimulation(item.simulation?.module) ? "experiment" : "unsupported";
  if (item.order?.length) return "order";
  if (item.options?.length) return "choice";
  if (item.rubric?.length || item.modelAnswer) return "explanation";
  return "unsupported";
}

// The correct option's feedback usually starts with praise ("Genau, ..."), which reads oddly when it is
// shown to someone who chose wrong; the reveal drops it.
export function withoutPraise(text) {
  const rest = String(text ?? "").replace(/^(genau|richtig|ja|exactly|right|correct|yes)\b[\s,.:!]*/i, "");
  return rest ? rest[0].toUpperCase() + rest.slice(1) : text;
}

export function isSupported(item) {
  return itemKind(item) !== "unsupported";
}

// onDone(result) is called once the answer is logged. Items never render their own "next" button:
// navigation lives in the screen's bottom bar, so there is exactly one "next" in one place.
export function renderItem(ctx, item, { mode = "review", onDone }) {
  const { t } = ctx;
  const root = h("section", { class: "item" });
  const started = Date.now();
  ctx.openItem = item; // the learning chat gives only hints while this is open
  const header = h("div", { class: "item-prompt", html: renderMarkdown(item.prompt) });
  const body = h("div", { class: "item-body" });
  const footer = h("div", { class: "item-footer" });
  root.append(header, body, footer);

  const base = { item: item.id, concepts: item.concepts, context: item.context, taskType: item.taskType };
  const finish = async (type, data) => {
    const result = { ...base, ...data, durationMs: Date.now() - started };
    if (mode === "pretest") {
      result.pretest = true;
      delete result.grade;
    }
    if (ctx.openItem === item) ctx.openItem = null;
    await ctx.log(type, result);
    if (mode !== "pretest" && result.correct === false) {
      const link = ctx.readingLinks?.(item, result.misconception); // reread the sections that teach it, right here
      if (link) footer.append(link);
    }
    footer.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
    onDone?.(result);
  };

  const askConfidence = (onPick) => {
    if (mode === "pretest") return onPick(undefined);
    clear(footer).append(
      h("p", { class: "muted" }, t.howSure),
      h("div", { class: "row" }, ["sure", "unsure", "guessed"].map((c) => h("button", { onclick: () => onPick(c) }, t[c]))),
    );
  };

  const kind = itemKind(item);
  if (kind === "choice") renderChoice();
  else if (kind === "order") renderOrder();
  else if (kind === "explanation") renderExplanation();
  else if (kind === "experiment") renderExperiment();
  else {
    body.append(h("p", { class: "muted" }, t.unsupported));
    queueMicrotask(() => onDone?.(null));
  }
  return root;

  function feedbackBox(ok, ...content) {
    return h("div", { class: `feedback ${ok ? "ok" : "bad"}` }, h("strong", {}, ok ? t.correct : t.wrong), " ", ...content);
  }

  function renderChoice() {
    const options = shuffle(item.options.map((o, index) => ({ ...o, index })));
    let attempts = 0;
    let confidence;
    let firstMisconception = null;
    const answers = [];
    const buttons = options.map((o) =>
      h("button", { class: "option", onclick: () => pick(o) }, h("span", { html: renderMarkdown(o.text) })),
    );
    body.append(h("div", { class: "options" }, buttons));
    const lock = () => buttons.forEach((b) => (b.disabled = true));

    function pick(option) {
      buttons.forEach((b, i) => b.classList.toggle("selected", options[i] === option));
      const evaluate = (c) => {
        if (attempts === 0) confidence = c;
        attempts++;
        answers.push(option.index);
        const ok = Boolean(option.correct);
        if (!ok && !firstMisconception) firstMisconception = option.misconception ?? null;
        lock();
        const btn = buttons[options.indexOf(option)];
        btn.classList.add(ok ? "right" : "wrong");
        const right = options.find((o) => o.correct);
        // A confident error gets the full explanation right away; others get a hint and a second try.
        const secondTry = !ok && attempts === 1 && mode !== "pretest" && confidence !== "sure" && options.length > 2;
        clear(footer);
        footer.append(feedbackBox(ok, h("span", { html: renderMarkdown(option.feedback) })));
        if (secondTry) {
          if (item.hints?.[0]) footer.append(h("p", { class: "hint" }, `${t.hint}: `, item.hints[0]));
          footer.append(
            h("button", {
              class: "primary",
              onclick: () => {
                buttons.forEach((b, i) => (b.disabled = i === options.indexOf(option)));
                buttons.forEach((b) => b.classList.remove("selected"));
                clear(footer);
              },
            }, t.tryAgain),
          );
          return;
        }
        if (!ok && right) {
          buttons[options.indexOf(right)].classList.add("right");
          footer.append(
            h("div", { class: "feedback reveal" }, h("p", {}, confidence === "sure" ? t.detailed : t.solutionWas),
              h("p", { html: `<strong>${renderMarkdown(right.text).replace(/^<p>|<\/p>$/g, "")}</strong>` }),
              h("div", { html: renderMarkdown(withoutPraise(right.feedback)) })),
          );
        }
        const data = {
          answer: answers, correct: ok, firstTry: attempts === 1 && ok, attempts, hintsUsed: attempts > 1 && item.hints?.[0] ? 1 : 0,
          confidence, misconception: firstMisconception ?? undefined,
        };
        finish("item.answered", { ...data, grade: gradeAnswer({ ...data, durationMs: Date.now() - started, taskType: item.taskType }) });
      };
      if (attempts === 0) askConfidence(evaluate);
      else evaluate(confidence);
    }
  }

  function renderOrder() {
    const pool = shuffle(item.order.map((text, index) => ({ text, index })));
    let chosen = [];
    let attempts = 0;
    let confidence;
    const list = h("ol", { class: "order-chosen" });
    const poolEl = h("div", { class: "options" });
    body.append(h("p", { class: "muted" }, t.orderPrompt), list, poolEl);

    const draw = () => {
      clear(list).append(...chosen.map((s) => h("li", {}, s.text)));
      clear(poolEl).append(
        ...pool.filter((s) => !chosen.includes(s)).map((s) => h("button", { class: "option", onclick: () => { chosen.push(s); draw(); } }, s.text)),
      );
      clear(footer);
      if (chosen.length) footer.append(h("button", { onclick: () => { chosen = []; draw(); } }, t.reset));
      if (chosen.length === pool.length) {
        footer.append(h("button", { class: "primary", onclick: () => (attempts === 0 ? askConfidence(check) : check(confidence)) }, t.check));
      }
    };
    const check = (c) => {
      if (attempts === 0) confidence = c;
      attempts++;
      const ok = chosen.every((s, i) => s.index === i);
      [...list.children].forEach((li, i) => li.classList.add(chosen[i].index === i ? "right" : "wrong"));
      clear(poolEl);
      clear(footer);
      if (!ok && attempts === 1 && mode !== "pretest" && confidence !== "sure") {
        footer.append(feedbackBox(false, item.hints?.[0] ?? ""));
        footer.append(h("button", { class: "primary", onclick: () => { chosen = []; draw(); } }, t.tryAgain));
        return;
      }
      footer.append(feedbackBox(ok));
      if (!ok) footer.append(h("div", { class: "feedback reveal" }, h("p", {}, t.solutionWas), h("ol", {}, item.order.map((s) => h("li", {}, s)))));
      const data = { answer: chosen.map((s) => s.index), correct: ok, firstTry: ok && attempts === 1, attempts, hintsUsed: attempts > 1 ? 1 : 0, confidence };
      finish("item.answered", { ...data, grade: gradeAnswer({ ...data, taskType: item.taskType }) });
    };
    draw();
  }

  function renderExplanation() {
    const area = h("textarea", { rows: 5, placeholder: t.yourAnswer, "aria-label": t.yourAnswer });
    body.append(area);
    const reveal = h("button", { class: "primary", onclick: () => showRubric() }, t.showModel);
    footer.append(reveal);

    async function showRubric() {
      area.readOnly = true;
      clear(footer);
      if (item.modelAnswer) body.append(h("div", { class: "model-answer", html: renderMarkdown(item.modelAnswer) }));
      const rubric = item.rubric ?? [];
      // An LLM (if configured) pre-ticks the criteria; the learner can disagree, their choice counts.
      let suggestion = null;
      if (ctx.llm?.assess && mode !== "pretest" && area.value.trim()) {
        suggestion = await ctx.llm.assess({ item, answer: area.value, rubric }).catch(() => null);
        if (suggestion?.feedback) body.append(h("div", { class: "feedback" }, h("p", { class: "muted small" }, t.aiFeedback), suggestion.feedback));
      }
      const boxes = rubric.map((r) => {
        const box = h("input", { type: "checkbox", checked: suggestion?.criteriaMet?.includes(r.id) ?? false });
        return { r, box, el: h("label", { class: "criterion" }, box, " ", r.text) };
      });
      if (boxes.length) body.append(h("p", { class: "muted" }, t.rubricPrompt), ...boxes.map((b) => b.el));
      footer.append(
        h("button", {
          class: "primary",
          onclick: () => {
            const met = boxes.filter((b) => b.box.checked).map((b) => b.r.id);
            boxes.forEach((b) => (b.box.disabled = true));
            finish("explanation.self_assessed", {
              freeText: area.value, criteriaMet: met, criteriaTotal: rubric.length, aiCriteriaMet: suggestion?.criteriaMet,
              correct: met.length === rubric.length, grade: gradeRubric(met.length, rubric.length),
            });
          },
        }, t.submit),
      );
    }
  }

  // The learner sets up the simulation, then checks. The check runs on the module's derived state;
  // diagnoses map typical wrong set-ups to a misconception and targeted feedback.
  function renderExperiment() {
    const sim = mountSimulation(ctx, item.simulation, { interactive: true });
    body.append(sim.el);
    let attempts = 0;
    let confidence;
    let firstMisconception = null;
    const checkButton = h("button", { class: "primary sim-check", onclick: () => (attempts === 0 ? askConfidence(evaluate) : evaluate(confidence)) }, t.simCheck);
    footer.append(checkButton);

    function evaluate(c) {
      if (attempts === 0) confidence = c;
      attempts++;
      const state = sim.instance.getState();
      const ok = evaluateCheck(item.check, state);
      const diagnosis = ok ? null : (item.diagnoses ?? []).find((d) => evaluateCheck(d.when, state));
      if (!ok && !firstMisconception) firstMisconception = diagnosis?.misconception ?? null;
      clear(footer);
      const retry = !ok && attempts === 1 && mode !== "pretest" && confidence !== "sure";
      // The general "wrong" text explains the solution; it is shown once, with the solution, not twice.
      const text = ok ? item.feedback?.correct : diagnosis?.feedback ?? (retry || !item.solution ? item.feedback?.wrong : null);
      footer.append(feedbackBox(ok, text ? h("span", { html: renderMarkdown(text) }) : ""));
      if (retry) {
        if (item.hints?.[0]) footer.append(h("p", { class: "hint" }, `${t.hint}: `, item.hints[0]));
        footer.append(h("button", { class: "primary", onclick: () => { clear(footer).append(checkButton); } }, t.tryAgain));
        return;
      }
      sim.instance.setInteractive(false);
      if (!ok && item.solution) {
        sim.instance.setState(item.solution);
        footer.append(h("div", { class: "feedback reveal" }, h("p", {}, t.simSolution), item.feedback?.wrong ? h("div", { html: renderMarkdown(item.feedback.wrong) }) : ""));
        // (the box above holds the diagnosis, if any; the explanation of the solution comes only here)
      }
      const answer = Object.fromEntries(sim.module.variables(item.simulation.params).map((v) => [v.key, state[v.key]]));
      const data = { answer, correct: ok, firstTry: ok && attempts === 1, attempts, hintsUsed: attempts > 1 && item.hints?.[0] ? 1 : 0, confidence, misconception: firstMisconception ?? undefined };
      finish("item.answered", { ...data, grade: gradeAnswer({ ...data, durationMs: Date.now() - started, taskType: item.taskType }) });
    }
  }
}
