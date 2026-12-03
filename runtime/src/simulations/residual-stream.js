// The residual stream in two dimensions. A token starts as its embedding arrow; every layer adds its own
// arrow head to tail, so the running sum (bold) is refined step by step instead of being replaced. Dashed
// rays are the output directions of candidate next tokens: the score of each candidate is the dot product of
// the running sum with its direction (a two-dimensional unembedding), turned into probabilities on the right.
// With allowAblate the learner can switch one layer off and see which prediction survives.
//
// params: start { x, y, label }, layers [{ label, x, y }], words [{ id, label, x, y }], layers0 (start count, 0),
//         allowAblate (false), ablate0 (0), fixed ["layers"], temperature (1)
//         labels ({ key: text } overrides any text in TEXT, for wording that fits the course)
// state:  layers (how many layers have added their arrow), ablate (0 = none, k = layer k switched off)
// derived: x, y (running sum), pred (word id), p_<id>, logit_<id>, layers, ablate
import { s, attrs, fmt, animate, prefersReducedMotion } from "./svg.js";
import { labelsFor, quote, renderControls, easer } from "./controls.js";
import { softmaxProbs } from "./softmax.js";

const TEXT = {
  de: { quote: ["„", "“"], fixed: "fest", layers: "Schichten", ablate: "Abgeschaltet", none: "keine", layer: "Schicht", pred: "Vorhersage", prob: "Nächstes Token",
    fewer: "weniger", more: "mehr", prev: "vorige", next: "nächste", start: "Start" },
  en: { quote: ["“", "”"], fixed: "fixed", layers: "Layers", ablate: "Switched off", none: "none", layer: "Layer", pred: "Prediction", prob: "Next token",
    fewer: "fewer", more: "more", prev: "previous", next: "next", start: "Start" },
};

const SIZE = 300, C = SIZE / 2;
const LAYER_COLORS = ["#d9772b", "#2f8a4b", "#9b4fb0", "#b8862b", "#16808a", "#c0392b"];
const WORD_COLORS = ["#2d6fc0", "#c0392b", "#2f8a4b", "#9b4fb0", "#b8862b"];
const round = (x) => Math.round(x * 1e6) / 1e6;

function defaults(params = {}) {
  return { start: { x: 1, y: 0, label: "" }, layers: [], words: [], layers0: 0, allowAblate: false, ablate0: 0, fixed: [], temperature: 1, scale: 40, ...params };
}

function sum(p, n, ablate) {
  let x = p.start.x, y = p.start.y;
  for (let i = 0; i < n; i++) {
    if (ablate === i + 1) continue;
    x += p.layers[i].x;
    y += p.layers[i].y;
  }
  return [round(x), round(y)];
}

export default {
  id: "residual-stream",

  initialState(params) {
    const p = defaults(params);
    return { layers: p.layers0, ablate: p.ablate0 };
  },

  variables(params) {
    const p = defaults(params);
    const fixed = new Set(p.fixed);
    return [
      { key: "layers", min: 0, max: p.layers.length, step: 1, fixed: fixed.has("layers") },
      { key: "ablate", min: 0, max: p.layers.length, step: 1, fixed: !p.allowAblate || fixed.has("ablate") },
    ];
  },

  derive(state, params) {
    const p = defaults(params);
    const [x, y] = sum(p, state.layers, state.ablate);
    const logits = p.words.map((w) => x * w.x + y * w.y);
    const probs = softmaxProbs(logits, p.temperature);
    const out = { ...state, x, y, pred: null };
    let best = -Infinity;
    p.words.forEach((w, i) => {
      out[`logit_${w.id}`] = round(logits[i]);
      out[`p_${w.id}`] = Math.round(probs[i] * 100) / 100;
      if (logits[i] > best + 1e-9) { best = logits[i]; out.pred = w.id; }
    });
    return out;
  },

  describe(dv, lang = "de", params) {
    const t = labelsFor(TEXT, lang, params);
    const p = defaults(params);
    const w = p.words.find((q) => q.id === dv.pred);
    const off = dv.ablate ? `, ${t.ablate}: ${p.layers[dv.ablate - 1]?.label}` : "";
    return `${t.layers}: ${dv.layers}${off}. ${t.pred}: ${w?.label} (${Math.round((dv[`p_${dv.pred}`] ?? 0) * 100)} %).`;
  },

  mount(container, { params, state: initial, lang = "de", interactive = true, onChange }) {
    const p = defaults(params);
    const t = labelsFor(TEXT, lang, params);
    const module = this;
    const vars = module.variables(p);
    let state = { ...module.initialState(p), ...initial };
    let enabled = interactive;
    const U = p.scale;
    const px = (x, y) => [C + x * U, C - y * U];
    const uid = Math.random().toString(36).slice(2, 8);
    // per layer: shown "on" factor 0..1 (eases), so arrows grow into place
    const target = () => Object.fromEntries(p.layers.map((_, i) => [`on${i}`, i < state.layers && state.ablate !== i + 1 ? 1 : 0]));
    const shown = target();

    const marker = (id, color) => s("marker", { id, viewBox: "0 0 10 10", refX: 8, refY: 5, markerWidth: 6, markerHeight: 6, orient: "auto" }, s("path", { d: "M0 0 L10 5 L0 10 z", fill: color }));
    const defs = s("defs", {}, marker(`hs-${uid}`, "#888"), marker(`hsum-${uid}`, "currentColor"), ...LAYER_COLORS.map((c, i) => marker(`hl${i}-${uid}`, c)));
    const base = s("g", { opacity: 0.35 },
      s("line", { x1: C, x2: C, y1: 6, y2: SIZE - 6, style: "stroke:var(--line)", "stroke-width": 1.4 }),
      s("line", { y1: C, y2: C, x1: 6, x2: SIZE - 6, style: "stroke:var(--line)", "stroke-width": 1.4 }));
    const rays = s("g", {});
    p.words.forEach((w, i) => {
      const len = Math.hypot(w.x, w.y) || 1;
      const ex = C + (w.x / len) * (SIZE / 2 - 14), ey = C - (w.y / len) * (SIZE / 2 - 14);
      rays.append(
        s("line", { x1: C, y1: C, x2: ex, y2: ey, stroke: WORD_COLORS[i % 5], "stroke-width": 1.2, "stroke-dasharray": "5 4", opacity: 0.7 }),
        s("text", { x: ex + (w.x >= 0 ? -2 : 2), y: ey + (w.y >= 0 ? -6 : 14), "text-anchor": w.x >= 0 ? "end" : "start", "font-size": 12, "font-weight": 700, fill: WORD_COLORS[i % 5] }, w.label),
      );
    });
    const chain = s("g", {});
    const panel = s("g", {});
    const svg = s("svg", { viewBox: `0 0 ${SIZE + 120} ${SIZE}`, class: "sim-svg", role: "img", "aria-label": "" },
      defs, s("rect", { x: 0, y: 0, width: SIZE, height: SIZE, rx: 8, style: "fill:var(--bg)" }), base, rays, chain, panel);
    const status = document.createElement("p");
    status.className = "sim-status";
    status.setAttribute("aria-live", "polite");
    const controls = document.createElement("div");
    controls.className = "sim-controls";
    container.append(svg, status, controls);

    function arrow(x1, y1, x2, y2, attrsExtra) {
      const [a, b] = px(x1, y1), [c, d] = px(x2, y2);
      return s("line", { x1: a, y1: b, x2: c, y2: d, ...attrsExtra });
    }

    function drawScene() {
      while (chain.firstChild) chain.firstChild.remove();
      let x = p.start.x, y = p.start.y;
      chain.append(arrow(0, 0, x, y, { stroke: "#888", "stroke-width": 3, "marker-end": `url(#hs-${uid})` }));
      const [sx, sy] = px(p.start.x, p.start.y);
      if (p.start.label) chain.append(s("text", { x: sx + 6, y: sy + 16, "font-size": 11.5, fill: "#888", "font-weight": 600 }, p.start.label));
      p.layers.forEach((L, i) => {
        const f = shown[`on${i}`];
        const color = LAYER_COLORS[i % LAYER_COLORS.length];
        const off = state.ablate === i + 1;
        if (f < 0.02) {
          // preview: faint dashed arrow where the layer would add its part
          chain.append(arrow(x, y, x + L.x, y + L.y, { stroke: color, "stroke-width": 1.5, "stroke-dasharray": off ? "2 4" : "4 4", opacity: off ? 0.5 : 0.3 }));
          if (off) {
            const [mx, my] = px(x + L.x / 2, y + L.y / 2);
            chain.append(s("text", { x: mx, y: my + 4, "text-anchor": "middle", "font-size": 13, "font-weight": 700, fill: color }, "✕"));
          }
          return;
        }
        chain.append(arrow(x, y, x + L.x * f, y + L.y * f, { stroke: color, "stroke-width": 3, "marker-end": `url(#hl${i % LAYER_COLORS.length}-${uid})`, opacity: 0.9 }));
        const [mx, my] = px(x + (L.x * f) / 2, y + (L.y * f) / 2);
        chain.append(s("text", { x: mx + 5, y: my - 5, "font-size": 10.5, fill: color, "font-weight": 600 }, L.label ?? `${i + 1}`));
        x += L.x * f;
        y += L.y * f;
      });
      chain.append(arrow(0, 0, x, y, { stroke: "currentColor", "stroke-width": 4, "marker-end": `url(#hsum-${uid})`, opacity: 0.85 }));
    }

    function drawPanel() {
      while (panel.firstChild) panel.firstChild.remove();
      const dv = module.derive(state, p);
      const x0 = SIZE + 10, w = 100;
      panel.append(s("text", { x: x0, y: 22, "font-size": 10.5, fill: "currentColor", opacity: 0.75 }, t.prob));
      p.words.forEach((q, i) => {
        const y = 44 + i * 36, pr = dv[`p_${q.id}`], best = q.id === dv.pred;
        panel.append(
          s("text", { x: x0, y, "font-size": 12, "font-weight": best ? 700 : 400, fill: WORD_COLORS[i % 5] }, q.label),
          s("text", { x: x0 + w, y, "text-anchor": "end", "font-size": 11, fill: "currentColor" }, `${Math.round(pr * 100)} %`),
          s("rect", { x: x0, y: y + 5, width: w, height: 9, rx: 3, style: "fill:var(--line)", opacity: 0.6 }),
          s("rect", { x: x0, y: y + 5, width: Math.max(0.5, pr * w), height: 9, rx: 3, fill: WORD_COLORS[i % 5], opacity: best ? 1 : 0.55 }),
        );
      });
      const lx = SIZE + 10, ly = 60 + p.words.length * 36;
      panel.append(s("text", { x: lx, y: ly, "font-size": 10.5, fill: "currentColor", opacity: 0.75 }, `${t.layers}: ${state.layers} / ${p.layers.length}`));
      if (state.ablate) panel.append(s("text", { x: lx, y: ly + 16, "font-size": 10.5, fill: "#a8442f" }, `✕ ${p.layers[state.ablate - 1]?.label ?? state.ablate}`));
    }

    function drawStatus() {
      const dv = module.derive(state, p);
      const w = p.words.find((q) => q.id === dv.pred);
      status.textContent = `${t.pred}: ${quote(t, w?.label)} (${Math.round((dv[`p_${dv.pred}`] ?? 0) * 100)} %)`;
      svg.setAttribute("aria-label", module.describe(dv, lang, p));
      container.dataset.state = JSON.stringify({ layers: state.layers, ablate: state.ablate });
    }

    function drawControls() {
      renderControls(controls, {
        rows: [
          { key: "layers", name: t.layers, format: (v) => `${v}`, less: t.fewer, more: t.more },
          { key: "ablate", name: t.ablate, format: (v) => (v ? p.layers[v - 1]?.label ?? `${t.layer} ${v}` : t.none), less: t.prev, more: t.next },
        ],
        vars, state, change, fixedLabel: t.fixed, enabled,
      });
      // a fixed ablate row with nothing switched off says nothing: hide it
      if (!p.allowAblate) controls.querySelectorAll(".sim-row")[1]?.remove();
    }

    const run = easer(shown, target, drawScene, { animate, reduced: prefersReducedMotion, speed: 5 });

    function change(partial) {
      state = { ...state, ...partial };
      drawPanel();
      drawStatus();
      drawControls();
      run();
      onChange?.(module.derive(state, p));
    }

    drawScene();
    drawPanel();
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
