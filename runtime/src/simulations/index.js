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
// A sequence is a list of state changes played one after another (an animated illustration);
// the replay button starts it again.
export function mountSimulation(ctx, spec, { interactive = true, onChange, labels = {} } = {}) {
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
  if (spec.caption) {
    const cap = document.createElement("figcaption");
    cap.textContent = spec.caption;
    figure.append(cap);
  }
  let timer = null;
  const play = () => {
    clearTimeout(timer);
    instance.setState({ ...module.initialState(spec.params), ...(spec.state ?? {}) });
    let i = 0;
    const step = () => {
      if (i >= spec.sequence.length || !figure.isConnected) return;
      instance.setState(spec.sequence[i++]);
      timer = setTimeout(step, spec.interval ?? 1600);
    };
    timer = setTimeout(step, 700);
  };
  if (spec.sequence?.length) {
    const replay = document.createElement("button");
    replay.type = "button";
    replay.className = "link sim-replay";
    replay.textContent = labels.replay ?? ctx.t.replay;
    replay.addEventListener("click", play);
    figure.append(replay);
    play();
  }
  return { el: figure, instance, module };
}
