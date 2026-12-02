// 2×2 matrix as a transformation of the plane. The grid, the unit square and the two basis arrows are
// drawn after the transformation; the learner drags the tips of the two arrows (the matrix columns) or uses
// the buttons for a, b, c, d. An optional probe vector shows where one input lands. The matrix eases from
// the old to the new values, so the plane visibly shears, turns, stretches or collapses.
//
// params: min (-2), max (2), step (0.5), a, b, c, d (start values), probe [x, y] (optional),
//         probeLabel, fixed ["a", ...], showSquare (true), showDet (true)
// state:  a, b, c, d
// derived: det, area (|det|), flipped, collapsed, probeX, probeY (image of the probe), identity
import { s, attrs, fmt, animate, prefersReducedMotion, svgPoint } from "./svg.js";
import { renderControls, snap, easer } from "./controls.js";

const TEXT = {
  de: { fixed: "fest", col1: "Bild von (1, 0)", col2: "Bild von (0, 1)", area: "Fläche ×", flipped: "gespiegelt",
    collapsed: "Die Ebene fällt auf eine Linie: Information geht verloren.", drag: "Ziehe die Pfeilspitzen.",
    less: "kleiner", more: "größer", probe: "Eingabe", image: "Ausgabe", identity: "Nichts verändert." },
  en: { fixed: "fixed", col1: "Image of (1, 0)", col2: "Image of (0, 1)", area: "Area ×", flipped: "mirrored",
    collapsed: "The plane collapses onto a line: information is lost.", drag: "Drag the arrow tips.",
    less: "smaller", more: "larger", probe: "Input", image: "Output", identity: "Nothing changed." },
};

const SIZE = 300, C = SIZE / 2, U = 38; // centre and pixels per unit
const COL = { e1: "#d9772b", e2: "#2d6fc0", probe: "#2f8a4b" };
const round = (x) => Math.round(x * 1e6) / 1e6;

function defaults(params = {}) {
  return { min: -2, max: 2, step: 0.5, a: 1, b: 0, c: 0, d: 1, probe: null, probeLabel: null, fixed: [], showSquare: true, showDet: true, ...params };
}

const px = (x, y) => [C + x * U, C - y * U];

export default {
  id: "matrix2d",

  initialState(params) {
    const p = defaults(params);
    return { a: p.a, b: p.b, c: p.c, d: p.d };
  },

  variables(params) {
    const p = defaults(params);
    const fixed = new Set(p.fixed);
    return ["a", "b", "c", "d"].map((key) => ({ key, min: p.min, max: p.max, step: p.step, fixed: fixed.has(key) }));
  },

  derive(state, params) {
    const p = defaults(params);
    const { a, b, c, d } = state;
    const det = round(a * d - b * c);
    const [x, y] = p.probe ?? [0, 0];
    return {
      ...state, det, area: Math.abs(det), flipped: det < -1e-9, collapsed: Math.abs(det) < 1e-9,
      probeX: round(a * x + b * y), probeY: round(c * x + d * y),
      identity: a === 1 && b === 0 && c === 0 && d === 1,
    };
  },

  describe(dv, lang = "de", params) {
    const t = TEXT[lang] ?? TEXT.en;
    const p = defaults(params);
    const f = (v) => fmt(v, lang);
    let out = `${t.col1} → (${f(dv.a)}, ${f(dv.c)}); ${t.col2} → (${f(dv.b)}, ${f(dv.d)}); ${t.area} ${f(dv.det)}.`;
    if (p.probe) out += ` ${t.probe} (${f(p.probe[0])}, ${f(p.probe[1])}) → ${t.image} (${f(dv.probeX)}, ${f(dv.probeY)}).`;
    if (dv.collapsed) out += ` ${t.collapsed}`;
    return out;
  },

  mount(container, { params, state: initial, lang = "de", interactive = true, onChange }) {
    const p = defaults(params);
    const t = TEXT[lang] ?? TEXT.en;
    const module = this;
    const vars = module.variables(p);
    let state = { ...module.initialState(p), ...initial };
    let enabled = interactive;
    const shown = { a: state.a, b: state.b, c: state.c, d: state.d };
    const uid = Math.random().toString(36).slice(2, 8);

    const arrowHead = (id, color) => s("marker", { id, viewBox: "0 0 10 10", refX: 8, refY: 5, markerWidth: 7, markerHeight: 7, orient: "auto-start-reverse" },
      s("path", { d: "M0 0 L10 5 L0 10 z", fill: color }));
    const defs = s("defs", {}, arrowHead(`h1-${uid}`, COL.e1), arrowHead(`h2-${uid}`, COL.e2), arrowHead(`hp-${uid}`, COL.probe), arrowHead(`hq-${uid}`, "#8a8a8a"));
    const base = s("g", { opacity: 0.35 });
    for (let i = -4; i <= 4; i++) {
      base.append(s("line", { x1: C + i * U, x2: C + i * U, y1: 0, y2: SIZE, style: "stroke:var(--line)", "stroke-width": i === 0 ? 1.6 : 0.8 }));
      base.append(s("line", { y1: C + i * U, y2: C + i * U, x1: 0, x2: SIZE, style: "stroke:var(--line)", "stroke-width": i === 0 ? 1.6 : 0.8 }));
    }
    const grid = s("g", {});
    const square = s("path", { fill: "rgba(217,119,43,.16)", stroke: "rgba(217,119,43,.55)", "stroke-width": 1 });
    const probeIn = s("line", { stroke: "#8a8a8a", "stroke-width": 2, "stroke-dasharray": "4 3", "marker-end": `url(#hq-${uid})` });
    const probeOut = s("line", { stroke: COL.probe, "stroke-width": 3, "marker-end": `url(#hp-${uid})` });
    const e1 = s("line", { stroke: COL.e1, "stroke-width": 3.5, "marker-end": `url(#h1-${uid})` });
    const e2 = s("line", { stroke: COL.e2, "stroke-width": 3.5, "marker-end": `url(#h2-${uid})` });
    const knob1 = s("circle", { r: 15, fill: "transparent", class: "sim-hand", "data-col": "1" });
    const knob2 = s("circle", { r: 15, fill: "transparent", class: "sim-hand", "data-col": "2" });
    const panel = s("g", {});
    const svg = s("svg", { viewBox: `0 0 ${SIZE + 110} ${SIZE}`, class: "sim-svg", role: "img", "aria-label": "" },
      defs, s("rect", { x: 0, y: 0, width: SIZE, height: SIZE, rx: 8, style: "fill:var(--bg)" }), base, grid, square,
      p.probe ? probeIn : null, p.probe ? probeOut : null, e1, e2, knob1, knob2, panel);
    const status = document.createElement("p");
    status.className = "sim-status";
    status.setAttribute("aria-live", "polite");
    const controls = document.createElement("div");
    controls.className = "sim-controls";
    container.append(svg, status, controls);

    function line(el, x1, y1, x2, y2) {
      const [a1, b1] = px(x1, y1), [a2, b2] = px(x2, y2);
      attrs(el, { x1: a1, y1: b1, x2: a2, y2: b2 });
    }

    function drawScene() {
      const { a, b, c, d } = shown;
      const T = (x, y) => [a * x + b * y, c * x + d * y];
      while (grid.firstChild) grid.firstChild.remove();
      for (let i = -4; i <= 4; i++) {
        for (const [p1, p2] of [[T(i, -4), T(i, 4)], [T(-4, i), T(4, i)]]) {
          const [x1, y1] = px(...p1), [x2, y2] = px(...p2);
          grid.append(s("line", { x1, y1, x2, y2, stroke: i === 0 ? "rgba(120,120,120,.75)" : "rgba(120,120,120,.35)", "stroke-width": i === 0 ? 1.4 : 0.8 }));
        }
      }
      const pts = [T(0, 0), T(1, 0), T(1, 1), T(0, 1)].map((q) => px(...q).map((v) => v.toFixed(1)).join(" "));
      attrs(square, { d: `M${pts.join(" L")} Z`, opacity: p.showSquare ? 1 : 0 });
      line(e1, 0, 0, a, c);
      line(e2, 0, 0, b, d);
      const [k1x, k1y] = px(a, c), [k2x, k2y] = px(b, d);
      attrs(knob1, { cx: k1x, cy: k1y });
      attrs(knob2, { cx: k2x, cy: k2y });
      if (p.probe) {
        const [x, y] = p.probe;
        line(probeIn, 0, 0, x, y);
        line(probeOut, 0, 0, ...T(x, y));
      }
    }

    function drawPanel() {
      while (panel.firstChild) panel.firstChild.remove();
      const dv = module.derive(state, p);
      const x0 = SIZE + 12, f = (v) => fmt(v, lang);
      const cell = (x, y, v, color) => s("text", { x, y, "text-anchor": "middle", "font-size": 17, "font-weight": 700, fill: color }, f(v));
      panel.append(
        s("path", { d: `M${x0 + 6} 40 h-6 v58 h6 M${x0 + 86} 40 h6 v58 h-6`, fill: "none", stroke: "currentColor", "stroke-width": 1.5 }),
        cell(x0 + 24, 64, dv.a, COL.e1), cell(x0 + 66, 64, dv.b, COL.e2),
        cell(x0 + 24, 90, dv.c, COL.e1), cell(x0 + 66, 90, dv.d, COL.e2),
        s("text", { x: x0 + 24, y: 30, "text-anchor": "middle", "font-size": 10, fill: COL.e1 }, "a  c"),
        s("text", { x: x0 + 66, y: 30, "text-anchor": "middle", "font-size": 10, fill: COL.e2 }, "b  d"),
      );
      if (p.showDet) {
        panel.append(
          s("text", { x: x0 + 46, y: 128, "text-anchor": "middle", "font-size": 11, fill: "currentColor", opacity: 0.75 }, t.area),
          s("text", { x: x0 + 46, y: 150, "text-anchor": "middle", "font-size": 18, "font-weight": 700, fill: dv.collapsed ? "#a8442f" : "currentColor" }, f(dv.det)),
        );
      }
      if (p.probe) {
        panel.append(
          s("text", { x: x0 + 46, y: 190, "text-anchor": "middle", "font-size": 11, fill: "#8a8a8a" }, `${p.probeLabel ?? t.probe}`),
          s("text", { x: x0 + 46, y: 206, "text-anchor": "middle", "font-size": 13, fill: "#8a8a8a" }, `(${f(p.probe[0])}, ${f(p.probe[1])})`),
          s("text", { x: x0 + 46, y: 228, "text-anchor": "middle", "font-size": 11, fill: COL.probe }, t.image),
          s("text", { x: x0 + 46, y: 244, "text-anchor": "middle", "font-size": 13, "font-weight": 700, fill: COL.probe }, `(${f(dv.probeX)}, ${f(dv.probeY)})`),
        );
      }
    }

    function drawStatus() {
      const dv = module.derive(state, p);
      status.textContent = dv.collapsed ? t.collapsed : dv.identity ? t.identity : `${t.area} ${fmt(dv.det, lang)}${dv.flipped ? ` (${t.flipped})` : ""}`;
      status.classList.toggle("ok", false);
      svg.setAttribute("aria-label", module.describe(dv, lang, p));
      container.dataset.state = JSON.stringify({ a: state.a, b: state.b, c: state.c, d: state.d });
    }

    function drawControls() {
      const f = (v) => fmt(v, lang);
      renderControls(controls, {
        rows: ["a", "b", "c", "d"].map((key) => ({ key, name: key, format: f, less: t.less, more: t.more })),
        vars, state, change, fixedLabel: t.fixed, enabled,
        columns: [
          { title: t.col1, className: "sim-col-left", keys: ["a", "c"] },
          { title: t.col2, className: "sim-col-right", keys: ["b", "d"] },
        ],
      });
      for (const k of [knob1, knob2]) {
        const keys = k === knob1 ? ["a", "c"] : ["b", "d"];
        const movable = enabled && keys.some((key) => !vars.find((v) => v.key === key).fixed);
        k.style.cursor = movable ? "grab" : "default";
      }
    }

    const run = easer(shown, () => ({ a: state.a, b: state.b, c: state.c, d: state.d }), drawScene, { animate, reduced: prefersReducedMotion, speed: 7 });

    function change(partial) {
      state = { ...state, ...partial };
      drawPanel();
      drawStatus();
      drawControls();
      run();
      onChange?.(module.derive(state, p));
    }

    // dragging the arrow tips
    for (const knob of [knob1, knob2]) {
      const [kx, ky] = knob === knob1 ? ["a", "c"] : ["b", "d"];
      let dragging = false;
      knob.addEventListener("pointerdown", (e) => {
        const vx = vars.find((v) => v.key === kx), vy = vars.find((v) => v.key === ky);
        if (!enabled || (vx.fixed && vy.fixed)) return;
        dragging = true;
        knob.setPointerCapture?.(e.pointerId);
        e.preventDefault();
      });
      knob.addEventListener("pointermove", (e) => {
        if (!dragging) return;
        const pt = svgPoint(svg, e);
        const vx = vars.find((v) => v.key === kx), vy = vars.find((v) => v.key === ky);
        const next = {};
        if (!vx.fixed) next[kx] = snap((pt.x - C) / U, vx);
        if (!vy.fixed) next[ky] = snap((C - pt.y) / U, vy);
        if (Object.entries(next).some(([k, v]) => v !== state[k])) change(next);
      });
      const end = () => (dragging = false);
      knob.addEventListener("pointerup", end);
      knob.addEventListener("pointercancel", end);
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
