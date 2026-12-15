// Registry of simulation modules. A content package names a module by id (block.module, block.figure.module,
// item.simulation.module). Every module has the same shape:
//
//   id                       name used in content packages
//   initialState(params)     editable state from the package's params
//   variables(params)        [{ key, min, max, step, fixed }] the learner can change
//   derive(state, params)    state plus computed values; experiment checks are evaluated on this
//   describe(derived, lang)  one sentence for screen readers and the learning chat
//   mount(container, { params, state, lang, interactive, onChange })
//                            draws an animated SVG and returns { getState, setState, setInteractive, destroy }
//
// Pure parts (initialState, variables, derive) never touch the DOM, so tests, the validator and simulated
// learners can evaluate checks without a browser.
//
// Modules stay generic: everything specific to a course (tokens, words, curves, start values and wording)
// comes from params in the content package. Every module accepts params.labels, an object that overrides
// any of its built-in texts by key (see the TEXT table at the top of each module).
import lever from "./lever.js";
import wrench from "./wrench.js";
import matrix2d from "./matrix2d.js";
import vectorSpace from "./vector-space.js";
import softmax from "./softmax.js";
import residualStream from "./residual-stream.js";
import attention from "./attention.js";
import gradientDescent from "./gradient-descent.js";

export const SIMULATIONS = new Map([lever, wrench, matrix2d, vectorSpace, softmax, residualStream, attention, gradientDescent].map((m) => [m.id, m]));

export function getSimulation(id) {
  return SIMULATIONS.get(id) ?? null;
}

// Mounts a simulation into a figure element. spec: { module, params, sequence?, caption? }.
// A sequence is a list of state changes played one after another (an animated illustration).
// A player below the figure plays, pauses and steps through it; onStep(position) reports every change
// (0 = start state, k = after the k-th entry of the sequence). An entry may carry a "caption": the text
// below the figure then follows the steps (spec.caption belongs to the start state), so every picture
// has its own description instead of one text for the whole animation.
export function mountSimulation(ctx, spec, { interactive = true, onChange, onStep, labels = {} } = {}) {
  const module = getSimulation(spec?.module);
  const figure = document.createElement("figure");
  figure.className = `sim sim-${spec?.module ?? "unknown"}${interactive ? " interactive" : ""}`;
  if (!module) {
    figure.textContent = ctx.t.unsupported;
    return { el: figure, instance: null };
  }
  const stage = document.createElement("div");
  stage.className = "sim-stage";
  figure.append(stage);
  const lang = ctx.content.course.language;
  const initial = { ...module.initialState(spec.params), ...(spec.state ?? {}) };
  const instance = module.mount(stage, { params: spec.params, state: initial, lang, interactive, onChange });
  figure.simulation = instance; // handle for tests and simulated learners
  const stepCaptions = spec.sequence?.some((s) => s?.caption != null);
  if (spec.caption || stepCaptions) {
    const cap = document.createElement("figcaption");
    cap.textContent = spec.caption ?? "";
    if (stepCaptions) cap.setAttribute("aria-live", "polite");
    figure.append(cap);
  }
  if (spec.sequence?.length) figure.player = mountPlayer(ctx, figure, instance, module, spec, labels, onStep);
  return { el: figure, instance, module };
}

// Player for a sequence: play / pause, one step back, one step forward and a position counter.
// Position 0 is the start state, position k the state after the first k entries of the sequence, so
// stepping back rebuilds the state from the start instead of undoing a change.
function mountPlayer(ctx, figure, instance, module, spec, labels, onStep) {
  const t = { ...ctx.t, ...labels };
  // the caption is text for the reader, not part of the module's state
  const seq = spec.sequence.map(({ caption, ...state }) => state);
  const captions = spec.sequence.map((s) => s?.caption);
  const cap = figure.querySelector("figcaption");
  const start = () => ({ ...module.initialState(spec.params), ...(spec.state ?? {}) });
  let pos = 0;
  let timer = null;

  const bar = document.createElement("div");
  bar.className = "sim-player";
  const button = (cls, text, aria, onClick) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `sim-player-btn ${cls}`;
    b.textContent = text;
    b.setAttribute("aria-label", aria);
    b.title = aria;
    b.addEventListener("click", onClick);
    return b;
  };
  const back = button("sim-back", "⏮", t.stepBack, () => { pause(); go(pos - 1); });
  const toggle = button("sim-play", "▶", t.play, () => (timer ? pause() : play()));
  const fwd = button("sim-fwd", "⏭", t.stepForward, () => { pause(); go(pos + 1); });
  const count = document.createElement("span");
  count.className = "sim-pos";
  count.setAttribute("aria-live", "polite");
  bar.append(back, toggle, fwd, count);
  figure.append(bar);

  const render = () => {
    back.disabled = pos <= 0;
    fwd.disabled = pos >= seq.length;
    const playing = Boolean(timer);
    toggle.textContent = playing ? "⏸" : "▶";
    toggle.setAttribute("aria-label", playing ? t.pause : t.play);
    toggle.title = playing ? t.pause : t.play;
    toggle.setAttribute("aria-pressed", String(playing));
    count.textContent = `${pos} / ${seq.length}`;
    // a step without its own caption keeps the last one before it
    if (cap) cap.textContent = [spec.caption, ...captions].slice(0, pos + 1).reduce((a, c) => c ?? a, "") ?? "";
  };
  const go = (n) => {
    n = Math.max(0, Math.min(seq.length, n));
    if (n === pos + 1) instance.setState(seq[pos]);
    else if (n !== pos) instance.setState(Object.assign(start(), ...seq.slice(0, n)));
    pos = n;
    render();
    onStep?.(pos);
  };
  const tick = () => {
    if (!figure.isConnected) return pause();
    if (pos >= seq.length) return pause();
    go(pos + 1);
    timer = pos < seq.length ? setTimeout(tick, spec.interval ?? 1600) : null;
    render();
  };
  function play() {
    clearTimeout(timer);
    // playing at the end starts again from the beginning
    if (pos >= seq.length) go(0);
    timer = setTimeout(tick, pos === 0 ? 700 : 300);
    render();
  }
  function pause() {
    clearTimeout(timer);
    timer = null;
    render();
  }

  instance.setState(start());
  render();
  play();
  return { play, pause, go, get position() { return pos; }, get playing() { return Boolean(timer); } };
}
