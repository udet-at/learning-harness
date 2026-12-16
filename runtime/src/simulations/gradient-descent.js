// Gradient descent on a one-dimensional loss curve. A ball (the current value of one weight) starts at
// a point and takes steps downhill: each step moves it by learning rate × slope, against the slope. The
// path is drawn as a zigzag, so a too large learning rate visibly overshoots, oscillates or flies off,
// and a too small one crawls. The default curve has two valleys, so the start decides which one is reached.
// The curve is a polynomial given by its coefficients (curve), so a course can draw any shape it needs.
// With oldTask a dashed second curve shows the loss on what the model could do before (fine-tuning):
// the further the weight moves from its start, the worse the old task gets.
//
// params: minLr (0.05), maxLr (1.5), stepLr (0.05), lr (0.1), minStart (-3), maxStart (3), stepStart (0.5),
//         start (2.5), maxSteps (30), steps (0), oldTask (false), oldWidth (0.15), fixed ["start" | "lr" | "steps"],
//         curve (polynomial coefficients c0, c1, c2, … of loss(w) = c0 + c1·w + c2·w² + …;
//                default [2.35, 0.35, -0.8, 0, 0.1], two valleys), domain ([-4, 4], drawn range of w),
//         lmax (4, top of the loss axis), split (0, w below it counts as the "left" valley),
//         labels ({ key: text } overrides any text in TEXT, e.g. loss, weight, old, left, right)
// state:  lr, start, steps
// derived: w, loss, slope, diverged, converged (slope ≈ 0), valley ("left" | "right" | "none"),
//          oscillating (the last steps jump back and forth), oldLoss, moved (|w − start|)
import { s, attrs, fmt, animate, prefersReducedMotion } from "./svg.js";
import { labelsFor, renderControls, easer } from "./controls.js";

const TEXT = {
  de: { fixed: "fest", lr: "Lernrate", start: "Startwert", steps: "Schritte", less: "kleiner", more: "größer", fewer: "zurück", next: "Schritt",
    loss: "Verlust (Loss)", weight: "Gewicht w", old: "alte Aufgabe", diverged: "Weggeflogen: Die Schritte werden immer größer.",
    converged: "Im Tal angekommen: Die Steigung ist fast null.", oscillating: "Springt hin und her über das Tal.", walking: "Unterwegs bergab.",
    ready: "Tippe auf + bei Schritte, um einen Schritt zu gehen.", left: "linkes Tal", right: "rechtes Tal" },
  en: { fixed: "fixed", lr: "Learning rate", start: "Start value", steps: "Steps", less: "smaller", more: "larger", fewer: "back", next: "step",
    loss: "Loss", weight: "Weight w", old: "old task", diverged: "Flew off: the steps keep growing.",
    converged: "Arrived in a valley: the slope is almost zero.", oscillating: "Jumps back and forth across the valley.", walking: "Walking downhill.",
    ready: "Tap + next to Steps to take a step.", left: "left valley", right: "right valley" },
};

const W = 420, H = 238, X0 = 34, X1 = 410, Y0 = 26, Y1 = 200;
const DEFAULT_CURVE = [2.35, 0.35, -0.8, 0, 0.1];
const round = (x) => Math.round(x * 1e6) / 1e6;

export const lossAt = (w, c = DEFAULT_CURVE) => c.reduceRight((acc, k) => acc * w + k, 0);
export const slopeAt = (w, c = DEFAULT_CURVE) => c.slice(1).reduceRight((acc, k, i) => acc * w + (i + 1) * k, 0);

function defaults(params = {}) {
  return { minLr: 0.05, maxLr: 1.5, stepLr: 0.05, lr: 0.1, minStart: -3, maxStart: 3, stepStart: 0.5, start: 2.5, maxSteps: 30, steps: 0, oldTask: false, oldWidth: 0.15, fixed: [],
    curve: DEFAULT_CURVE, domain: [-4, 4], lmax: 4, split: 0, ...params };
}

export function path(lr, start, steps, curve = DEFAULT_CURVE) {
  const ws = [start];
  let w = start;
  for (let i = 0; i < steps; i++) {
    w = w - lr * slopeAt(w, curve);
    if (!Number.isFinite(w) || Math.abs(w) > 50) { ws.push(Math.sign(w || 1) * 50); break; }
    ws.push(w);
  }
  return ws;
}

export default {
  id: "gradient-descent",

  initialState(params) {
    const p = defaults(params);
    return { lr: p.lr, start: p.start, steps: p.steps };
  },

  variables(params) {
    const p = defaults(params);
    const fixed = new Set(p.fixed);
    return [
      { key: "lr", min: p.minLr, max: p.maxLr, step: p.stepLr, fixed: fixed.has("lr") },
      { key: "start", min: p.minStart, max: p.maxStart, step: p.stepStart, fixed: fixed.has("start") },
      { key: "steps", min: 0, max: p.maxSteps, step: 1, fixed: fixed.has("steps") },
    ];
  },

  derive(state, params) {
    const p = defaults(params);
    const c = p.curve, sl = (x) => slopeAt(x, c);
    const ws = path(state.lr, state.start, state.steps, c);
    const w = ws[ws.length - 1];
    const [dmin, dmax] = p.domain, pad = (dmax - dmin) / 4;
    const diverged = w < dmin - pad || w > dmax + pad;
    const slope = diverged ? NaN : sl(w);
    const converged = !diverged && Math.abs(slope) < 0.05;
    const n = ws.length;
    const oscillating = !diverged && n >= 4 && Math.sign(sl(ws[n - 1])) !== Math.sign(sl(ws[n - 2])) && Math.sign(sl(ws[n - 2])) !== Math.sign(sl(ws[n - 3])) && !converged;
    const valley = diverged ? "none" : converged || state.steps > 0 ? (w < p.split ? "left" : "right") : "none";
    return {
      ...state, w: round(w), loss: diverged ? 99 : Math.round(lossAt(w, c) * 100) / 100, slope: diverged ? 99 : Math.round(slope * 100) / 100,
      diverged, converged, oscillating, valley,
      oldLoss: diverged ? 99 : Math.round(p.oldWidth * (w - state.start) ** 2 * 100) / 100, moved: Math.round(Math.abs(w - state.start) * 100) / 100,
    };
  },

  describe(dv, lang = "de", params) {
    const t = labelsFor(TEXT, lang, params);
    const st = dv.diverged ? t.diverged : dv.converged ? t.converged : dv.oscillating ? t.oscillating : dv.steps ? t.walking : t.ready;
    return `${t.lr} ${fmt(dv.lr, lang)}, ${t.steps} ${dv.steps}: w = ${fmt(dv.w, lang)}, ${t.loss} ${fmt(dv.loss, lang)}. ${st}`;
  },

  mount(container, { params, state: initial, lang = "de", interactive = true, onChange }) {
    const p = defaults(params);
    const t = labelsFor(TEXT, lang, params);
    const module = this;
    const vars = module.variables(p);
    let state = { ...module.initialState(p), ...initial };
    let enabled = interactive;
    const [WMIN, WMAX] = p.domain, LMAX = p.lmax, C = p.curve;
    const L = (w) => lossAt(w, C);
    const X = (w) => X0 + ((w - WMIN) / (WMAX - WMIN)) * (X1 - X0);
    const Y = (l) => Y1 - (Math.min(l, LMAX + 0.6) / LMAX) * (Y1 - Y0);
    const shown = { k: state.steps };
    let lastKey = `${state.lr}|${state.start}`;

    const curve = [];
    for (let w = WMIN; w <= WMAX + 1e-9; w += 0.05) curve.push(`${X(w).toFixed(1)},${Y(L(w)).toFixed(1)}`);
    const axes = s("g", {},
      s("line", { x1: X0, x2: X1, y1: Y1, y2: Y1, style: "stroke:var(--muted)", "stroke-width": 1 }),
      s("line", { x1: X0, x2: X0, y1: Y0, y2: Y1, style: "stroke:var(--muted)", "stroke-width": 1 }),
      s("text", { x: X1, y: Y1 + 32, "text-anchor": "end", "font-size": 10.5, fill: "currentColor", opacity: 0.75 }, t.weight),
      s("text", { x: X0 - 30, y: Y0 - 12, "font-size": 10.5, fill: "currentColor", opacity: 0.75 }, t.loss),
      ...[0, 1, 2, 3, 4].map((i) => WMIN + (i * (WMAX - WMIN)) / 4).map((w) => s("text", { x: X(w), y: Y1 + 14, "text-anchor": "middle", "font-size": 9.5, fill: "currentColor", opacity: 0.6 }, fmt(w, lang))),
      s("polyline", { points: curve.join(" "), fill: "none", stroke: "#2d6fc0", "stroke-width": 2.5 }));
    const old = s("polyline", { fill: "none", stroke: "#9b4fb0", "stroke-width": 1.8, "stroke-dasharray": "6 4", opacity: 0.8 });
    const oldLabel = s("text", { "font-size": 10.5, fill: "#9b4fb0" }, t.old);
    const trail = s("g", {});
    const ball = s("circle", { r: 7, fill: "#d9772b", stroke: "#8a4a17", "stroke-width": 1.5 });
    const startMark = s("line", { stroke: "#8a8a8a", "stroke-width": 1, "stroke-dasharray": "2 3" });
    const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, class: "sim-svg", role: "img", "aria-label": "" }, axes, p.oldTask ? old : null, p.oldTask ? oldLabel : null, startMark, trail, ball);
    const status = document.createElement("p");
    status.className = "sim-status";
    status.setAttribute("aria-live", "polite");
    const controls = document.createElement("div");
    controls.className = "sim-controls";
    container.append(svg, status, controls);

    function drawScene() {
      const ws = path(state.lr, state.start, state.steps, C);
      while (trail.firstChild) trail.firstChild.remove();
      const k = Math.min(shown.k, ws.length - 1);
      const whole = Math.floor(k);
      const pts = ws.slice(0, whole + 1);
      const frac = k - whole;
      let cur = ws[whole];
      if (frac > 0 && whole + 1 < ws.length) cur = ws[whole] + (ws[whole + 1] - ws[whole]) * frac;
      const clampX = (w) => X(Math.max(WMIN - 0.3, Math.min(WMAX + 0.3, w)));
      for (let i = 1; i < pts.length; i++) {
        trail.append(s("line", { x1: clampX(pts[i - 1]), y1: Y(L(pts[i - 1])), x2: clampX(pts[i]), y2: Y(L(pts[i])), stroke: "#d9772b", "stroke-width": 1.5, opacity: 0.7 }));
        trail.append(s("circle", { cx: clampX(pts[i]), cy: Y(L(pts[i])), r: 2.5, fill: "#d9772b", opacity: 0.8 }));
      }
      attrs(ball, { cx: clampX(cur), cy: Y(L(Math.max(WMIN - 1, Math.min(WMAX + 1, cur)))) - 6 });
      attrs(startMark, { x1: X(state.start), x2: X(state.start), y1: Y0, y2: Y1 });
      if (p.oldTask) {
        const op = [];
        for (let w = WMIN; w <= WMAX + 1e-9; w += 0.1) op.push(`${X(w).toFixed(1)},${Y(p.oldWidth * (w - state.start) ** 2).toFixed(1)}`);
        attrs(old, { points: op.join(" ") });
        attrs(oldLabel, { x: X(state.start) + 4, y: Y1 - 6 });
      }
    }

    function drawStatus() {
      const dv = module.derive(state, p);
      status.textContent = dv.diverged ? t.diverged : dv.converged ? `${t.converged} (${dv.valley === "left" ? t.left : t.right})` : dv.oscillating ? t.oscillating : dv.steps ? `${t.walking} ${t.loss}: ${fmt(dv.loss, lang)}` : enabled ? t.ready : "";
      if (p.oldTask && !dv.diverged) status.textContent += ` · ${t.old}: ${fmt(dv.oldLoss, lang)}`;
      status.classList.toggle("ok", dv.converged);
      svg.setAttribute("aria-label", module.describe(dv, lang, p));
      container.dataset.state = JSON.stringify({ lr: state.lr, start: state.start, steps: state.steps });
    }

    function drawControls() {
      renderControls(controls, {
        rows: [
          { key: "lr", name: t.lr, format: (v) => fmt(v, lang), less: t.less, more: t.more },
          { key: "start", name: t.start, format: (v) => fmt(v, lang), less: t.less, more: t.more },
          { key: "steps", name: t.steps, format: (v) => `${v}`, less: t.fewer, more: t.next },
        ],
        vars, state, change, fixedLabel: t.fixed, enabled,
      });
    }

    const run = easer(shown, () => ({ k: state.steps }), drawScene, { animate, reduced: prefersReducedMotion, speed: 4 });

    function change(partial) {
      state = { ...state, ...partial };
      const key = `${state.lr}|${state.start}`;
      if (key !== lastKey) {
        // a new learning rate or start replays the walk from the beginning
        lastKey = key;
        shown.k = 0;
      }
      drawStatus();
      drawControls();
      run();
      onChange?.(module.derive(state, p));
    }

    drawScene();
    drawStatus();
    drawControls();
    return {
      getState: () => module.derive(state, p),
      setState(partial) {
        change(partial);
      },
      setInteractive(on) {
        enabled = on;
        drawControls();
      },
      destroy() {},
    };
  },
};
