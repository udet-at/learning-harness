// Wrench simulation: a stuck nut needs a certain torque. The learner chooses where to grip the handle
// and how hard to push, then tries to turn. If force × grip reaches the required torque the wrench
// swings an eighth of a turn and the hand leaves a trail; the previous trail stays faded next to it,
// so a longer grip visibly trades less force for a longer path (force × path stays the same).
//
// params: required (12 N·m), minForce (10), maxForce (120), forceStep (10), minGrip (0.1), maxGrip (0.4),
//         gripStep (0.05), force (40), grip (0.15), pull (0, degrees away from "across the handle"),
//         adjustPull (false: the learner may change the direction), showLeverArm, fixed ["force" | "grip"]
// state:  force, grip, pull, turned (true after a turn attempt that succeeded)
// derived: leverArm (grip × cos pull), torque, loosens, neededForce, handPath (twelfth of a turn), work
import { s, attrs, fmt, animate, prefersReducedMotion, svgPoint } from "./svg.js";

const TEXT = {
  de: { force: "Kraft", grip: "Griff", turn: "Drehen", again: "Zurückdrehen", nearer: "näher zur Mutter", farther: "weiter außen",
    less: "weniger", more: "mehr", fixed: "fest", needed: "nötig", torque: "Drehmoment", loose: "Die Mutter dreht sich!",
    stuck: (m, r) => `Zu wenig: ${m} von ${r} N·m. Die Mutter sitzt fest.`, path: "Weg der Hand", work: "Kraft × Weg",
    ready: "Wähle Griff und Kraft, dann tippe auf Drehen.", direction: "Richtung", across: "quer zum Griff", slanted: (d) => `${d}° schräg`, leverArm: "Hebelarm", moreSlanted: "schräger", lessSlanted: "gerader" },
  en: { force: "Force", grip: "Grip", turn: "Turn", again: "Turn back", nearer: "closer to the nut", farther: "further out",
    less: "less", more: "more", fixed: "fixed", needed: "needed", torque: "Torque", loose: "The nut turns!",
    stuck: (m, r) => `Not enough: ${m} of ${r} N·m. The nut is stuck.`, path: "Path of the hand", work: "Force × path",
    ready: "Pick grip and force, then tap Turn.", direction: "Direction", across: "across the handle", slanted: (d) => `${d}° slanted`, leverArm: "Lever arm", moreSlanted: "more slanted", lessSlanted: "straighter" },
};

const BOLT = { x: 64, y: 168 }, HANDLE = 236, TURN = 30, ARROW_MAX = 52;

function defaults(params = {}) {
  return { required: 12, minForce: 10, maxForce: 120, forceStep: 10, minGrip: 0.1, maxGrip: 0.4, gripStep: 0.05, force: 40, grip: 0.15, pull: 0, pullStep: 15, adjustPull: false, showLeverArm: false, fixed: [], ...params };
}
const round = (x) => Math.round(x * 1e6) / 1e6;

export default {
  id: "wrench",

  initialState(params) {
    const p = defaults(params);
    return { force: p.force, grip: p.grip, pull: p.pull, turned: false };
  },

  variables(params) {
    const p = defaults(params);
    const fixed = new Set(p.fixed);
    return [
      { key: "force", min: p.minForce, max: p.maxForce, step: p.forceStep, fixed: fixed.has("force") },
      { key: "grip", min: p.minGrip, max: p.maxGrip, step: p.gripStep, fixed: fixed.has("grip") },
      { key: "pull", min: 0, max: 90, step: p.pullStep, fixed: !p.adjustPull || fixed.has("pull") },
    ];
  },

  derive(state, params) {
    const p = defaults(params);
    const pull = state.pull ?? 0;
    const leverArm = round(state.grip * Math.cos((pull * Math.PI) / 180));
    const torque = round(state.force * leverArm);
    const handPath = round((Math.PI / 6) * state.grip);
    return { ...state, pull, leverArm, torque, required: p.required, loosens: torque >= p.required - 1e-9,
      neededForce: leverArm > 0 ? round(p.required / leverArm) : null, handPath, work: round(state.force * handPath) };
  },

  describe(d, lang = "de") {
    const t = TEXT[lang] ?? TEXT.en;
    return `${t.force} ${fmt(d.force, lang)} N, ${t.grip} ${fmt(d.grip, lang)} m, ${t.leverArm} ${fmt(d.leverArm, lang)} m: ${t.torque} ${fmt(d.torque, lang)} N·m, ${t.needed} ${fmt(d.required, lang)} N·m.`;
  },

  mount(container, { params, state: initial, lang = "de", interactive = true, onChange }) {
    const p = defaults(params);
    const t = TEXT[lang] ?? TEXT.en;
    const module = this;
    const vars = module.variables(p);
    const ppm = (HANDLE - 18) / p.maxGrip;
    const uid = Math.random().toString(36).slice(2, 8);
    let state = { ...initial };
    let enabled = interactive;
    let angle = state.turned && module.derive(state, p).loosens ? -TURN : 0;
    let shownGrip = state.grip;
    let stop = null;
    let jiggle = 0;
    let lastTrail = null; // { grip, force } of the previous successful turn

    const defs = s("defs", {},
      s("linearGradient", { id: `steel-${uid}`, x1: 0, y1: 0, x2: 0, y2: 1 },
        s("stop", { offset: "0", "stop-color": "#e3e7ec" }), s("stop", { offset: ".5", "stop-color": "#a9b2bc" }), s("stop", { offset: "1", "stop-color": "#7b8590" })),
      s("linearGradient", { id: `plate-${uid}`, x1: 0, y1: 0, x2: 1, y2: 1 },
        s("stop", { offset: "0", "stop-color": "#8a6a4a" }), s("stop", { offset: "1", "stop-color": "#5a422c" })),
      s("marker", { id: `arrow-${uid}`, viewBox: "0 0 10 10", refX: 8, refY: 5, markerWidth: 5, markerHeight: 5, orient: "auto-start-reverse" },
        s("path", { d: "M0 0 L10 5 L0 10 z", fill: "#d1453b" })),
    );
    const hex = (r) => Array.from({ length: 6 }, (_, i) => {
      const a = (Math.PI / 3) * i + Math.PI / 6;
      return `${(BOLT.x + r * Math.cos(a)).toFixed(1)},${(BOLT.y + r * Math.sin(a)).toFixed(1)}`;
    }).join(" ");
    const plate = s("rect", { x: 8, y: BOLT.y - 34, width: 112, height: 68, rx: 6, fill: `url(#plate-${uid})` });
    const nut = s("polygon", { points: hex(15), fill: `url(#steel-${uid})`, stroke: "#59616a", "stroke-width": 1.5 });
    const trails = s("g", {});
    const ticks = s("g", {});
    for (let g = p.minGrip; g <= p.maxGrip + 1e-9; g += p.gripStep) {
      const x = BOLT.x + g * ppm;
      const major = Math.abs(Math.round(g * 10) - g * 10) < 1e-6;
      ticks.append(s("line", { x1: x, x2: x, y1: BOLT.y - 5, y2: BOLT.y - (major ? 1 : 3), stroke: "#4b525a", "stroke-width": 1 }));
      if (major) ticks.append(s("text", { x, y: BOLT.y + 17, "text-anchor": "middle", "font-size": 9, fill: "currentColor", opacity: 0.7 }, `${fmt(g, lang)} m`));
    }
    const hand = s("g", { class: "sim-hand" });
    const wrench = s("g", {},
      s("path", { d: `M${BOLT.x} ${BOLT.y - 21} a21 21 0 1 0 0.1 0 M${BOLT.x - 9} ${BOLT.y - 13} l18 0 l0 26 l-18 0 z`, fill: `url(#steel-${uid})`, "fill-rule": "evenodd", stroke: "#59616a", "stroke-width": 1.2 }),
      s("rect", { x: BOLT.x + 14, y: BOLT.y - 6, width: HANDLE - 14, height: 12, rx: 6, fill: `url(#steel-${uid})`, stroke: "#59616a", "stroke-width": 1.2 }),
      ticks, hand,
    );
    const gauge = s("g", {});
    const svg = s("svg", { viewBox: "0 0 400 248", class: "sim-svg", role: "img" }, defs, plate, trails, nut, wrench, gauge);
    const status = document.createElement("p");
    status.className = "sim-status";
    status.setAttribute("aria-live", "polite");
    const controls = document.createElement("div");
    controls.className = "sim-controls";
    container.append(svg, status, controls);

    function drawHand() {
      while (hand.firstChild) hand.firstChild.remove();
      const x = BOLT.x + shownGrip * ppm;
      const len = 14 + (state.force / p.maxForce) * ARROW_MAX;
      hand.append(
        s("rect", { x: x - 30, y: BOLT.y - 30, width: 60, height: 60, fill: "transparent" }),
        s("rect", { x: x - 11, y: BOLT.y - 9, width: 22, height: 18, rx: 7, fill: "#f0c9a0", stroke: "#b88a5e", "stroke-width": 1.2 }),
        ...forceArrow(x, len),
      );
      hand.style.cursor = enabled && !isFixed("grip") ? "grab" : "default";
    }

    // The pull arrow, its line of action and (when slanted) the lever arm: the perpendicular from the nut.
    function forceArrow(x, len) {
      const a = ((state.pull ?? 0) * Math.PI) / 180;
      const d = { x: -Math.sin(a), y: -Math.cos(a) }; // upwards, tilted towards the nut
      const P = { x, y: BOLT.y };
      const at = (k) => ({ x: P.x + d.x * k, y: P.y + d.y * k });
      const s0 = at(11), s1 = at(11 + len), mid = at(16 + len / 2);
      const out = [];
      if (state.pull || p.showLeverArm) {
        const far = at(-50), near = at(150);
        out.push(s("line", { x1: far.x, y1: far.y, x2: near.x, y2: near.y, stroke: "#d1453b", "stroke-width": 1, "stroke-dasharray": "3 4", opacity: 0.6 }));
        const g = x - BOLT.x;
        const foot = { x: x - g * Math.sin(a) * Math.sin(a), y: BOLT.y - g * Math.sin(a) * Math.cos(a) };
        const arm = module.derive(state, p).leverArm;
        out.push(
          s("line", { x1: BOLT.x, y1: BOLT.y, x2: foot.x, y2: foot.y, stroke: "#2d64b3", "stroke-width": 3, "stroke-linecap": "round" }),
          s("text", { x: (BOLT.x + foot.x) / 2 - 6, y: (BOLT.y + foot.y) / 2 - 8, "font-size": 10.5, "font-weight": 700, fill: "#2d64b3", "text-anchor": "middle" }, `${t.leverArm} ${fmt(arm, lang)} m`),
        );
      }
      out.push(
        s("line", { x1: s0.x, y1: s0.y, x2: s1.x, y2: s1.y, stroke: "#d1453b", "stroke-width": 4, "marker-end": `url(#arrow-${uid})`, "stroke-linecap": "round" }),
        s("text", { x: mid.x + 8, y: mid.y, "font-size": 11, "font-weight": 700, fill: "#d1453b" }, `${fmt(state.force, lang)} N`),
      );
      return out;
    }

    function arcPath(grip) {
      const r = grip * ppm;
      const a = (-TURN * Math.PI) / 180;
      return `M${BOLT.x + r} ${BOLT.y} A${r} ${r} 0 0 0 ${(BOLT.x + r * Math.cos(a)).toFixed(1)} ${(BOLT.y + r * Math.sin(a)).toFixed(1)}`;
    }

    function drawTrails(progress = state.turned ? 1 : 0) {
      while (trails.firstChild) trails.firstChild.remove();
      const d = module.derive(state, p);
      if (lastTrail && !(state.turned && lastTrail.grip === state.grip)) {
        trails.append(s("path", { d: arcPath(lastTrail.grip), fill: "none", stroke: "currentColor", opacity: 0.3, "stroke-width": 3, "stroke-dasharray": "4 4" }));
      }
      if (progress > 0 && d.loosens) {
        const path = s("path", { d: arcPath(state.grip), fill: "none", stroke: "#2f8a5b", "stroke-width": 3.5, "stroke-linecap": "round", pathLength: 1, "stroke-dasharray": `${progress} 1` });
        trails.append(path);
        if (progress >= 1) {
          const r = state.grip * ppm + 10;
          const a = (-TURN / 2) * (Math.PI / 180);
          trails.append(s("text", { x: BOLT.x + r * Math.cos(a) + 4, y: BOLT.y + r * Math.sin(a), "font-size": 10.5, fill: "#2f8a5b", "font-weight": 700 }, `${fmt(d.handPath, lang)} m`));
        }
      }
    }

    function drawGauge() {
      while (gauge.firstChild) gauge.firstChild.remove();
      const d = module.derive(state, p);
      const x0 = 150, w = 230, y = 214;
      const max = Math.max(p.required * 2, (p.maxForce * p.maxGrip));
      const fill = Math.min(1, d.torque / max) * w;
      const need = (p.required / max) * w;
      gauge.append(
        s("text", { x: x0, y: y - 8, "font-size": 10.5, fill: "currentColor" },
          `${t.torque}: ${fmt(d.force, lang)} N × ${fmt(d.leverArm, lang)} m = `, s("tspan", { "font-weight": 700 }, `${fmt(d.torque, lang)} N·m`)),
        s("rect", { x: x0, y, width: w, height: 12, rx: 6, fill: "currentColor", opacity: 0.12 }),
        s("rect", { x: x0, y, width: fill, height: 12, rx: 6, fill: d.loosens ? "#2f8a5b" : "#d98a2b", class: "sim-bar" }),
        s("line", { x1: x0 + need, x2: x0 + need, y1: y - 3, y2: y + 15, stroke: "currentColor", "stroke-width": 2 }),
        s("text", { x: x0 + need, y: y + 27, "text-anchor": "middle", "font-size": 9.5, fill: "currentColor", opacity: 0.8 }, `${t.needed}: ${fmt(p.required, lang)} N·m`),
      );
    }

    function drawStatus() {
      const d = module.derive(state, p);
      status.textContent = !state.turned ? (enabled ? t.ready : "") : d.loosens ? `✅ ${t.loose} ${t.path}: ${fmt(d.handPath, lang)} m, ${t.work} ≈ ${fmt(d.work, lang, 1)} J` : `✋ ${t.stuck(fmt(d.torque, lang), fmt(p.required, lang))}`;
      status.classList.toggle("ok", state.turned && d.loosens);
      svg.setAttribute("aria-label", module.describe(d, lang));
      container.dataset.state = JSON.stringify({ force: state.force, grip: state.grip, pull: state.pull ?? 0, turned: state.turned });
      container.dataset.loosens = String(d.loosens);
    }

    function drawControls() {
      while (controls.firstChild) controls.firstChild.remove();
      if (!enabled) return;
      const col = document.createElement("div");
      col.className = "sim-col";
      for (const [key, name, unit, minus, plus] of [["force", t.force, "N", t.less, t.more], ["grip", t.grip, "m", t.nearer, t.farther], ["pull", t.direction, "", t.lessSlanted, t.moreSlanted]]) {
        const v = vars.find((x) => x.key === key);
        const row = document.createElement("div");
        row.className = "sim-row";
        const label = document.createElement("span");
        const value = key === "pull" ? (state.pull ? t.slanted(state.pull) : t.across) : `${fmt(state[key], lang)} ${unit}`;
        label.textContent = `${name}: ${value}${v.fixed ? ` (${t.fixed})` : ""}`;
        if (key === "pull" && v.fixed && !state.pull) continue; // direction only shown when it matters
        if (v.fixed) row.append(label);
        else {
          const btn = (dir, text, aria) => {
            const b = document.createElement("button");
            b.type = "button";
            b.className = "sim-ctl";
            b.dataset.key = key;
            b.dataset.dir = String(dir);
            b.textContent = text;
            b.setAttribute("aria-label", `${name}: ${aria}`);
            const next = round(state[key] + dir * v.step);
            b.disabled = next < v.min - 1e-9 || next > v.max + 1e-9;
            b.addEventListener("click", () => change({ [key]: next, turned: false }));
            return b;
          };
          row.append(btn(-1, "−", minus), label, btn(1, "+", plus));
        }
        col.append(row);
      }
      const action = document.createElement("button");
      action.type = "button";
      action.className = "sim-action primary";
      action.textContent = state.turned ? t.again : t.turn;
      action.addEventListener("click", () => change({ turned: !state.turned }));
      col.append(action);
      controls.append(col);
    }

    const isFixed = (key) => vars.find((v) => v.key === key)?.fixed;

    function redraw() {
      drawHand();
      drawTrails();
      drawGauge();
      drawStatus();
      drawControls();
    }

    function change(partial) {
      const before = module.derive(state, p);
      if (partial.turned === false && state.turned && before.loosens) lastTrail = { grip: state.grip, force: state.force };
      state = { ...state, ...partial };
      redraw();
      run(partial.turned === true && !module.derive(state, p).loosens);
      onChange?.(module.derive(state, p));
    }

    function run(strain) {
      const d = module.derive(state, p);
      const target = state.turned && d.loosens ? -TURN : 0;
      if (strain) jiggle = 1;
      if (prefersReducedMotion()) {
        angle = target;
        shownGrip = state.grip;
        jiggle = 0;
        place();
        drawHand();
        drawTrails();
        return;
      }
      if (stop) return;
      let t0 = 0;
      stop = animate((dt) => {
        t0 += dt;
        const goal = state.turned && module.derive(state, p).loosens ? -TURN : 0;
        const diff = goal - angle;
        angle += Math.sign(diff) * Math.min(Math.abs(diff), dt * 70); // steady swing, about 0.65 s
        const gd = state.grip - shownGrip;
        shownGrip = Math.abs(gd) < 0.0005 ? state.grip : shownGrip + gd * Math.min(1, dt * 12);
        if (jiggle > 0) jiggle = Math.max(0, jiggle - dt * 1.4);
        place();
        drawHand();
        if (goal !== 0) drawTrails(Math.min(1, Math.abs(angle) / TURN));
        else drawTrails(0);
        if (angle === goal && shownGrip === state.grip && jiggle === 0) {
          stop = null;
          drawTrails();
          return false;
        }
      });
    }

    function place() {
      const wobble = jiggle > 0 ? Math.sin(jiggle * 40) * 2.2 * jiggle : 0;
      attrs(wrench, { transform: `rotate(${(angle + wobble).toFixed(2)} ${BOLT.x} ${BOLT.y})` });
      attrs(nut, { transform: `rotate(${(angle * 1).toFixed(2)} ${BOLT.x} ${BOLT.y})`, stroke: jiggle > 0 ? "#d1453b" : "#59616a" });
    }

    // dragging the hand along the handle
    let dragging = false;
    hand.addEventListener("pointerdown", (e) => {
      if (!enabled || isFixed("grip")) return;
      dragging = true;
      hand.setPointerCapture?.(e.pointerId);
      e.preventDefault();
    });
    hand.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const pt = svgPoint(svg, e);
      const rad = (-angle * Math.PI) / 180;
      const dx = (pt.x - BOLT.x) * Math.cos(rad) - (pt.y - BOLT.y) * Math.sin(rad);
      const grip = round(Math.min(p.maxGrip, Math.max(p.minGrip, Math.round(dx / ppm / p.gripStep) * p.gripStep)));
      if (grip !== state.grip) change({ grip, turned: false });
    });
    const end = () => (dragging = false);
    hand.addEventListener("pointerup", end);
    hand.addEventListener("pointercancel", end);

    place();
    redraw();

    return {
      getState: () => module.derive(state, p),
      setState: (partial) => change(partial),
      setInteractive(on) {
        enabled = on;
        redraw();
      },
      destroy() {
        stop?.();
      },
    };
  },
};
