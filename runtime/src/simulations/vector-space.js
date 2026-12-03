// Vectors in a plane, as a two-dimensional stand-in for embedding space. Fixed words are points (their
// vectors); the learner moves one arrow (drag the tip or use the buttons). Bars on the right show how well
// the arrow's direction matches each word (cosine similarity), the closest match is highlighted, and the
// angle to it is drawn. Length and direction are separate on purpose: the bars only react to direction.
//
// params: words [{ id, label, x, y }], min (-2), max (2), step (0.25), x, y (start), arrowLabel,
//         fixed ["x" | "y"], showDot (false: also show the dot product)
//         labels ({ key: text } overrides any text in TEXT, for wording that fits the course)
// state:  x, y
// derived: length, nearest (word id or "none"), nearestCos, cos_<id>, dot_<id> for every word
import { s, attrs, fmt, animate, prefersReducedMotion, svgPoint } from "./svg.js";
import { labelsFor, quote, renderControls, snap, easer } from "./controls.js";

const TEXT = {
  de: { quote: ["„", "“"], fixed: "fest", match: "Richtung passt zu", none: "Ein Pfeil der Länge null zeigt nirgendwohin.", sim: "Ähnlichkeit (Winkel)",
    left: "nach links", right: "nach rechts", down: "nach unten", up: "nach oben", horizontal: "waagrecht", vertical: "senkrecht", arrow: "Pfeil", length: "Länge" },
  en: { quote: ["“", "”"], fixed: "fixed", match: "Direction matches", none: "An arrow of length zero points nowhere.", sim: "Similarity (angle)",
    left: "left", right: "right", down: "down", up: "up", horizontal: "horizontal", vertical: "vertical", arrow: "Arrow", length: "Length" },
};

const SIZE = 300, C = SIZE / 2, U = 56;
const WORD_COLORS = ["#2d6fc0", "#d9772b", "#2f8a4b", "#9b4fb0", "#b8862b", "#c0392b", "#16808a"];
const round = (x) => Math.round(x * 1e6) / 1e6;

function defaults(params = {}) {
  return { words: [], min: -2, max: 2, step: 0.25, x: 1, y: 0, arrowLabel: null, fixed: [], showDot: false, ...params };
}
const px = (x, y) => [C + x * U, C - y * U];

export default {
  id: "vector-space",

  initialState(params) {
    const p = defaults(params);
    return { x: p.x, y: p.y };
  },

  variables(params) {
    const p = defaults(params);
    const fixed = new Set(p.fixed);
    return ["x", "y"].map((key) => ({ key, min: p.min, max: p.max, step: p.step, fixed: fixed.has(key) }));
  },

  derive(state, params) {
    const p = defaults(params);
    const length = round(Math.hypot(state.x, state.y));
    const out = { ...state, length, nearest: "none", nearestCos: 0 };
    let best = -Infinity;
    for (const w of p.words) {
      const wl = Math.hypot(w.x, w.y);
      const dot = state.x * w.x + state.y * w.y;
      const cos = length > 1e-9 && wl > 1e-9 ? round(dot / (length * wl)) : 0;
      out[`cos_${w.id}`] = Math.round(cos * 100) / 100;
      out[`dot_${w.id}`] = round(dot);
      if (length > 1e-9 && cos > best + 1e-9) {
        best = cos;
        out.nearest = w.id;
        out.nearestCos = Math.round(cos * 100) / 100;
      }
    }
    return out;
  },

  describe(dv, lang = "de", params) {
    const t = labelsFor(TEXT, lang, params);
    const p = defaults(params);
    if (dv.nearest === "none") return t.none;
    const w = p.words.find((x) => x.id === dv.nearest);
    const list = p.words.map((x) => `${x.label} ${fmt(dv[`cos_${x.id}`], lang)}`).join(", ");
    return `${t.arrow} (${fmt(dv.x, lang)}, ${fmt(dv.y, lang)}). ${t.match} ${w.label}. ${t.sim}: ${list}.`;
  },

  mount(container, { params, state: initial, lang = "de", interactive = true, onChange }) {
    const p = defaults(params);
    const t = labelsFor(TEXT, lang, params);
    const module = this;
    const vars = module.variables(p);
    let state = { ...module.initialState(p), ...initial };
    let enabled = interactive;
    const shown = { x: state.x, y: state.y };
    const uid = Math.random().toString(36).slice(2, 8);
    const colorOf = (i) => WORD_COLORS[i % WORD_COLORS.length];

    const defs = s("defs", {}, s("marker", { id: `ha-${uid}`, viewBox: "0 0 10 10", refX: 8, refY: 5, markerWidth: 6, markerHeight: 6, orient: "auto" },
      s("path", { d: "M0 0 L10 5 L0 10 z", style: "fill:var(--fg)" })));
    const base = s("g", { opacity: 0.4 });
    for (let i = -2; i <= 2; i++) {
      base.append(s("line", { x1: C + i * U, x2: C + i * U, y1: 6, y2: SIZE - 6, style: "stroke:var(--line)", "stroke-width": i === 0 ? 1.6 : 0.8 }));
      base.append(s("line", { y1: C + i * U, y2: C + i * U, x1: 6, x2: SIZE - 6, style: "stroke:var(--line)", "stroke-width": i === 0 ? 1.6 : 0.8 }));
    }
    const words = s("g", {});
    p.words.forEach((w, i) => {
      const [x, y] = px(w.x, w.y);
      const dx = w.x >= 0 ? 8 : -8;
      words.append(
        s("line", { x1: C, y1: C, x2: x, y2: y, stroke: colorOf(i), "stroke-width": 1, "stroke-dasharray": "3 3", opacity: 0.6 }),
        s("circle", { cx: x, cy: y, r: 5, fill: colorOf(i), "data-word": w.id }),
        s("text", { x: x + dx, y: y - 7, "text-anchor": w.x >= 0 ? "start" : "end", "font-size": 12.5, "font-weight": 600, fill: colorOf(i) }, w.label),
      );
    });
    const arc = s("path", { fill: "none", stroke: "#888", "stroke-width": 1.5 });
    const arrow = s("line", { style: "stroke:var(--fg)", "stroke-width": 3.5, "marker-end": `url(#ha-${uid})` });
    const arrowText = s("text", { "font-size": 12, "font-weight": 700, style: "fill:var(--fg)" });
    const knob = s("circle", { r: 16, fill: "transparent", class: "sim-hand" });
    const panel = s("g", {});
    const svg = s("svg", { viewBox: `0 0 ${SIZE + 120} ${SIZE}`, class: "sim-svg", role: "img", "aria-label": "" },
      defs, s("rect", { x: 0, y: 0, width: SIZE, height: SIZE, rx: 8, style: "fill:var(--bg)" }), base, words, arc, arrow, arrowText, knob, panel);
    const status = document.createElement("p");
    status.className = "sim-status";
    status.setAttribute("aria-live", "polite");
    const controls = document.createElement("div");
    controls.className = "sim-controls";
    container.append(svg, status, controls);

    function drawScene() {
      const [x2, y2] = px(shown.x, shown.y);
      attrs(arrow, { x1: C, y1: C, x2, y2, opacity: Math.hypot(shown.x, shown.y) < 0.05 ? 0 : 1 });
      attrs(knob, { cx: x2, cy: y2 });
      attrs(arrowText, { x: x2 + (shown.x >= 0 ? 8 : -8), y: y2 + 16, "text-anchor": shown.x >= 0 ? "start" : "end" });
      arrowText.textContent = p.arrowLabel ?? "";
      const dv = module.derive(state, p);
      const w = p.words.find((q) => q.id === dv.nearest);
      if (w && Math.hypot(shown.x, shown.y) > 0.05) {
        const a1 = Math.atan2(shown.y, shown.x), a2 = Math.atan2(w.y, w.x);
        let diff = a2 - a1;
        while (diff > Math.PI) diff -= 2 * Math.PI;
        while (diff < -Math.PI) diff += 2 * Math.PI;
        const r = 30;
        const [sx, sy] = [C + r * Math.cos(a1), C - r * Math.sin(a1)];
        const [ex, ey] = [C + r * Math.cos(a1 + diff), C - r * Math.sin(a1 + diff)];
        attrs(arc, { d: `M${sx.toFixed(1)} ${sy.toFixed(1)} A${r} ${r} 0 0 ${diff > 0 ? 0 : 1} ${ex.toFixed(1)} ${ey.toFixed(1)}`, opacity: 1 });
      } else attrs(arc, { d: "M0 0", opacity: 0 });
    }

    function drawPanel() {
      while (panel.firstChild) panel.firstChild.remove();
      const dv = module.derive(state, p);
      const x0 = SIZE + 10, w = 100;
      panel.append(s("text", { x: x0, y: 22, "font-size": 10.5, fill: "currentColor", opacity: 0.75 }, t.sim));
      const sorted = p.words.map((q, i) => ({ ...q, i })).sort((u, v) => dv[`cos_${v.id}`] - dv[`cos_${u.id}`]);
      sorted.forEach((q, k) => {
        const cos = dv[`cos_${q.id}`];
        const y = 44 + k * 38;
        const len = (Math.abs(cos) * w) / 2;
        const best = q.id === dv.nearest;
        panel.append(
          s("text", { x: x0, y, "font-size": 12, "font-weight": best ? 700 : 400, fill: colorOf(q.i) }, q.label),
          s("rect", { x: x0, y: y + 5, width: w, height: 9, rx: 3, style: "fill:var(--line)", opacity: 0.6 }),
          s("line", { x1: x0 + w / 2, x2: x0 + w / 2, y1: y + 3, y2: y + 16, style: "stroke:var(--muted)" }),
          s("rect", { x: cos >= 0 ? x0 + w / 2 : x0 + w / 2 - len, y: y + 5, width: len, height: 9, rx: 3, fill: colorOf(q.i), opacity: best ? 1 : 0.55 }),
          s("text", { x: x0 + w, y, "text-anchor": "end", "font-size": 11, fill: "currentColor" }, fmt(cos, lang)),
        );
        if (p.showDot) panel.append(s("text", { x: x0 + w, y: y + 27, "text-anchor": "end", "font-size": 9.5, fill: "currentColor", opacity: 0.7 }, `· ${fmt(dv[`dot_${q.id}`], lang)}`));
      });
    }

    function drawStatus() {
      const dv = module.derive(state, p);
      const w = p.words.find((q) => q.id === dv.nearest);
      status.textContent = w ? `${t.match} ${quote(t, w.label)} (${fmt(dv.nearestCos, lang)}) · ${t.length} ${fmt(dv.length, lang)}` : t.none;
      svg.setAttribute("aria-label", module.describe(dv, lang, p));
      container.dataset.state = JSON.stringify({ x: state.x, y: state.y });
    }

    function drawControls() {
      const f = (v) => fmt(v, lang);
      renderControls(controls, {
        rows: [
          { key: "x", name: t.horizontal, format: f, less: t.left, more: t.right },
          { key: "y", name: t.vertical, format: f, less: t.down, more: t.up },
        ],
        vars, state, change, fixedLabel: t.fixed, enabled,
      });
      knob.style.cursor = enabled ? "grab" : "default";
    }

    const run = easer(shown, () => ({ x: state.x, y: state.y }), drawScene, { animate, reduced: prefersReducedMotion, speed: 9 });

    function change(partial) {
      state = { ...state, ...partial };
      drawPanel();
      drawStatus();
      drawControls();
      run();
      onChange?.(module.derive(state, p));
    }

    let dragging = false;
    knob.addEventListener("pointerdown", (e) => {
      if (!enabled) return;
      dragging = true;
      knob.setPointerCapture?.(e.pointerId);
      e.preventDefault();
    });
    knob.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const pt = svgPoint(svg, e);
      const [vx, vy] = vars;
      const next = {};
      if (!vx.fixed) next.x = snap((pt.x - C) / U, vx);
      if (!vy.fixed) next.y = snap((C - pt.y) / U, vy);
      if (Object.entries(next).some(([k, v]) => v !== state[k])) change(next);
    });
    knob.addEventListener("pointerup", () => (dragging = false));
    knob.addEventListener("pointercancel", () => (dragging = false));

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
