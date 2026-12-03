// One attention head, one query. The tokens of a short text stand in a row. The chosen token asks a
// question (its query arrow in the compass below); every token offers a key arrow. How well query and key
// point the same way (dot product, times a sharpness factor) becomes, after softmax, the weight with which
// the token's content flows to the asking token: thick arcs mean high weight. With the causal mask, tokens
// to the right are invisible to the asking token. The learner turns the query (drag or buttons), changes
// the sharpness, or picks another asking token.
//
// params: tokens [{ label, key: [x, y] }], pos (asking token, 1-based, default last), angle (0), sharp (1),
//         minSharp (0.5), maxSharp (4), stepSharp (0.5), angleStep (15), mask (1), allowMask (false),
//         fixed ["pos" | "angle" | "sharp"], labels ({ key: text } overrides any text in TEXT)
// state:  pos, angle (degrees), sharp, mask (1 = causal mask on, 0 = off)
// derived: w_<i> for every token (1-based, rounded to 0.01), focus (label), focusIndex, focusWeight,
//          futureWeight (weight on tokens after pos), visible (number of tokens the asking token can see)
import { s, attrs, fmt, animate, prefersReducedMotion, svgPoint } from "./svg.js";
import { labelsFor, quote, renderControls, easer } from "./controls.js";
import { softmaxProbs } from "./softmax.js";

const TEXT = {
  de: { fixed: "fest", pos: "Fragendes Token", angle: "Richtung der Frage", sharp: "Schärfe", mask: "Maske", on: "an", off: "aus",
    left: "nach links", right: "nach rechts", ccw: "gegen den Uhrzeiger", cw: "im Uhrzeigersinn", less: "weicher", more: "schärfer",
    looks: "schaut vor allem auf", query: "Frage (Query)", keys: "Schlüssel (Keys)", hidden: "unsichtbar (Maske)",
    formula: "Gewicht = softmax(Schärfe · Query · Key)", quote: ["„", "“"] },
  en: { fixed: "fixed", pos: "Asking token", angle: "Direction of the query", sharp: "Sharpness", mask: "Mask", on: "on", off: "off",
    left: "left", right: "right", ccw: "counter-clockwise", cw: "clockwise", less: "softer", more: "sharper",
    looks: "mostly looks at", query: "Query", keys: "Keys", hidden: "invisible (mask)",
    formula: "weight = softmax(sharpness · query · key)", quote: ["“", "”"] },
};

const W = 420, ROW_Y = 44, COMPASS = { x: 92, y: 214, r: 62 };
const COLORS = ["#2d6fc0", "#d9772b", "#2f8a4b", "#9b4fb0", "#b8862b", "#c0392b", "#16808a"];
const round = (x) => Math.round(x * 1e6) / 1e6;

function defaults(params = {}) {
  const n = params.tokens?.length ?? 0;
  return { tokens: [], pos: n, angle: 0, sharp: 1, minSharp: 0.5, maxSharp: 4, stepSharp: 0.5, angleStep: 15, mask: 1, allowMask: false, fixed: [], ...params };
}

function weights(p, st) {
  const a = (st.angle * Math.PI) / 180;
  const q = [Math.cos(a), Math.sin(a)];
  const visible = p.tokens.map((_, i) => !st.mask || i < st.pos);
  const scores = p.tokens.map((tk, i) => (visible[i] ? st.sharp * (q[0] * tk.key[0] + q[1] * tk.key[1]) : -Infinity));
  const finite = scores.filter((x) => x > -Infinity);
  const probs = softmaxProbs(finite, 1);
  let k = 0;
  return scores.map((x) => (x > -Infinity ? probs[k++] : 0));
}

export default {
  id: "attention",

  initialState(params) {
    const p = defaults(params);
    return { pos: p.pos, angle: p.angle, sharp: p.sharp, mask: p.mask };
  },

  variables(params) {
    const p = defaults(params);
    const fixed = new Set(p.fixed);
    return [
      { key: "pos", min: 1, max: p.tokens.length, step: 1, fixed: fixed.has("pos") },
      { key: "angle", min: 0, max: 360 - p.angleStep, step: p.angleStep, fixed: fixed.has("angle") },
      { key: "sharp", min: p.minSharp, max: p.maxSharp, step: p.stepSharp, fixed: fixed.has("sharp") },
      { key: "mask", min: 0, max: 1, step: 1, fixed: !p.allowMask || fixed.has("mask") },
    ];
  },

  derive(state, params) {
    const p = defaults(params);
    const w = weights(p, state);
    const out = { ...state, focus: null, focusIndex: 0, focusWeight: 0, futureWeight: 0, visible: 0 };
    w.forEach((x, i) => {
      out[`w_${i + 1}`] = Math.round(x * 100) / 100;
      if (x > out.focusWeight + 1e-9) { out.focusWeight = x; out.focusIndex = i + 1; out.focus = p.tokens[i].label; }
      if (i >= state.pos) out.futureWeight += x;
      if (!state.mask || i < state.pos) out.visible++;
    });
    out.focusWeight = Math.round(out.focusWeight * 100) / 100;
    out.futureWeight = Math.round(out.futureWeight * 100) / 100;
    return out;
  },

  describe(dv, lang = "de", params) {
    const t = labelsFor(TEXT, lang, params);
    const p = defaults(params);
    const list = p.tokens.map((tk, i) => `${tk.label} ${Math.round(dv[`w_${i + 1}`] * 100)} %`).join(", ");
    return `${quote(t, p.tokens[dv.pos - 1]?.label)} ${t.looks} ${quote(t, dv.focus)}. ${list}.`;
  },

  mount(container, { params, state: initial, lang = "de", interactive = true, onChange }) {
    const p = defaults(params);
    const t = labelsFor(TEXT, lang, params);
    const module = this;
    const vars = module.variables(p);
    let state = { ...module.initialState(p), ...initial };
    let enabled = interactive;
    const n = p.tokens.length;
    const slot = (W - 20) / Math.max(n, 1);
    const cx = (i) => 10 + slot * (i + 0.5);
    const target = () => {
      const w = weights(p, state);
      return { ...Object.fromEntries(w.map((x, i) => [`w${i}`, x])), ax: Math.cos((state.angle * Math.PI) / 180), ay: Math.sin((state.angle * Math.PI) / 180) };
    };
    const shown = target();
    const uid = Math.random().toString(36).slice(2, 8);
    const marker = (id, color) => s("marker", { id, viewBox: "0 0 10 10", refX: 8, refY: 5, markerWidth: 5, markerHeight: 5, orient: "auto" }, s("path", { d: "M0 0 L10 5 L0 10 z", fill: color }));
    const defs = s("defs", {}, marker(`q-${uid}`, "currentColor"), ...COLORS.map((c, i) => marker(`k${i}-${uid}`, c)));
    const arcs = s("g", {});
    const row = s("g", {});
    const compass = s("g", {});
    const qArrow = s("line", { stroke: "currentColor", "stroke-width": 3.5, "marker-end": `url(#q-${uid})` });
    const knob = s("circle", { r: 16, fill: "transparent", class: "sim-hand" });
    const legend = s("g", {});
    const svg = s("svg", { viewBox: `0 0 ${W} 290`, class: "sim-svg", role: "img", "aria-label": "" }, defs, arcs, row, compass, qArrow, knob, legend);
    const status = document.createElement("p");
    status.className = "sim-status";
    status.setAttribute("aria-live", "polite");
    const controls = document.createElement("div");
    controls.className = "sim-controls";
    container.append(svg, status, controls);

    function drawScene() {
      while (arcs.firstChild) arcs.firstChild.remove();
      while (row.firstChild) row.firstChild.remove();
      while (compass.firstChild) compass.firstChild.remove();
      const q = state.pos - 1;
      p.tokens.forEach((tk, i) => {
        const hidden = state.mask && i > q;
        const w = shown[`w${i}`];
        const x = cx(i);
        row.append(
          s("rect", { x: x - slot / 2 + 3, y: ROW_Y - 18, width: slot - 6, height: 28, rx: 6, fill: i === q ? "rgba(217,119,43,.18)" : "transparent",
            stroke: i === q ? "#d9772b" : COLORS[i % COLORS.length], "stroke-width": i === q ? 2 : 1.2, "stroke-dasharray": hidden ? "3 3" : null, opacity: hidden ? 0.45 : 1 }),
          s("text", { x, y: ROW_Y + 1, "text-anchor": "middle", "font-size": 12.5, "font-weight": i === q ? 700 : 500, fill: COLORS[i % COLORS.length], opacity: hidden ? 0.45 : 1 }, tk.label),
          s("text", { x, y: ROW_Y + 26, "text-anchor": "middle", "font-size": 10.5, fill: "currentColor", opacity: hidden ? 0.45 : 0.85 }, hidden ? "–" : `${Math.round(w * 100)} %`),
        );
        if (!hidden && w > 0.005) {
          const x1 = cx(q), x2 = x, h = 22 + Math.abs(x2 - x1) * 0.35;
          const self = i === q;
          const d = self ? `M${x1 - 10} ${ROW_Y + 34} C${x1 - 14} ${ROW_Y + 60} ${x1 + 14} ${ROW_Y + 60} ${x1 + 10} ${ROW_Y + 34}` : `M${x1} ${ROW_Y + 34} Q${(x1 + x2) / 2} ${ROW_Y + 34 + h} ${x2} ${ROW_Y + 34}`;
          arcs.append(s("path", { d, fill: "none", stroke: COLORS[i % COLORS.length], "stroke-width": 1 + w * (self ? 6 : 12), opacity: 0.25 + w * 0.7, "stroke-linecap": "round" }));
        }
      });
      // compass: keys and the query
      compass.append(
        s("circle", { cx: COMPASS.x, cy: COMPASS.y, r: COMPASS.r, fill: "none", style: "stroke:var(--line)", "stroke-width": 1.2 }),
        s("text", { x: COMPASS.x, y: COMPASS.y - COMPASS.r - 8, "text-anchor": "middle", "font-size": 10, fill: "currentColor", opacity: 0.7 }, `${t.query} · ${t.keys}`),
      );
      const maxLen = Math.max(1, ...p.tokens.map((tk) => Math.hypot(...tk.key)));
      p.tokens.forEach((tk, i) => {
        const hidden = state.mask && i > q;
        const f = (COMPASS.r - 6) / maxLen;
        compass.append(s("line", { x1: COMPASS.x, y1: COMPASS.y, x2: COMPASS.x + tk.key[0] * f, y2: COMPASS.y - tk.key[1] * f,
          stroke: COLORS[i % COLORS.length], "stroke-width": 2, opacity: hidden ? 0.25 : 0.85, "stroke-dasharray": hidden ? "3 3" : null, "marker-end": `url(#k${i % COLORS.length}-${uid})` }));
      });
      const qx = COMPASS.x + shown.ax * (COMPASS.r - 2), qy = COMPASS.y - shown.ay * (COMPASS.r - 2);
      attrs(qArrow, { x1: COMPASS.x, y1: COMPASS.y, x2: qx, y2: qy });
      attrs(knob, { cx: qx, cy: qy });
    }

    function drawLegend() {
      while (legend.firstChild) legend.firstChild.remove();
      const x0 = 186, f = (v) => fmt(v, lang, 1);
      const lines = [
        [`${t.pos}: ${quote(t, p.tokens[state.pos - 1]?.label)}`, 700],
        [`${t.sharp}: ${f(state.sharp)}`, 400],
        [`${t.mask}: ${state.mask ? t.on : t.off}`, 400],
        ["", 400],
        [t.formula, 400],
      ];
      lines.forEach(([text, weight], k) => legend.append(s("text", { x: x0, y: 180 + k * 18, "font-size": k === 4 ? 10.5 : 12, "font-weight": weight, fill: "currentColor", opacity: k === 4 ? 0.75 : 1 }, text)));
    }

    function drawStatus() {
      const dv = module.derive(state, p);
      status.textContent = `${quote(t, p.tokens[state.pos - 1]?.label)} ${t.looks} ${quote(t, dv.focus)} (${Math.round(dv.focusWeight * 100)} %)`;
      svg.setAttribute("aria-label", module.describe(dv, lang, p));
      container.dataset.state = JSON.stringify({ pos: state.pos, angle: state.angle, sharp: state.sharp, mask: state.mask });
    }

    function drawControls() {
      renderControls(controls, {
        rows: [
          { key: "pos", name: t.pos, format: (v) => `${quote(t, p.tokens[v - 1]?.label)}`, less: t.left, more: t.right },
          { key: "angle", name: t.angle, format: (v) => `${v}°`, less: t.cw, more: t.ccw, wrap: true },
          { key: "sharp", name: t.sharp, format: (v) => fmt(v, lang, 1), less: t.less, more: t.more },
          { key: "mask", name: t.mask, format: (v) => (v ? t.on : t.off), less: t.off, more: t.on },
        ],
        vars, state, change, fixedLabel: t.fixed, enabled,
      });
      knob.style.cursor = enabled && !vars[1].fixed ? "grab" : "default";
    }

    const run = easer(shown, target, drawScene, { animate, reduced: prefersReducedMotion, speed: 8 });

    function change(partial) {
      state = { ...state, ...partial };
      drawLegend();
      drawStatus();
      drawControls();
      run();
      onChange?.(module.derive(state, p));
    }

    let dragging = false;
    knob.addEventListener("pointerdown", (e) => {
      if (!enabled || vars[1].fixed) return;
      dragging = true;
      knob.setPointerCapture?.(e.pointerId);
      e.preventDefault();
    });
    knob.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const pt = svgPoint(svg, e);
      let deg = (Math.atan2(COMPASS.y - pt.y, pt.x - COMPASS.x) * 180) / Math.PI;
      if (deg < 0) deg += 360;
      const step = p.angleStep;
      const a = (Math.round(deg / step) * step) % 360;
      if (a !== state.angle) change({ angle: a });
    });
    knob.addEventListener("pointerup", () => (dragging = false));
    knob.addEventListener("pointercancel", () => (dragging = false));

    drawScene();
    drawLegend();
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
