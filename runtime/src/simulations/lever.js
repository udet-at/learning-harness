// Lever / seesaw simulation: two stacks of weights on a beam over a fulcrum. The learner drags a stack
// along the beam or uses the buttons; the beam tilts with an angular acceleration proportional to the
// net torque, so a small imbalance tips slowly and a large one fast. Bars below compare the torques.
//
// params: maxArm (4), armStep (1), armUnit ("m"), maxForce (6), forceStep (1), forceUnit ("N"),
//         left {force, arm}, right {force, arm}, fixed ["leftForce", ...], showTorque (true)
// state:  leftForce, leftArm, rightForce, rightArm (+ view keys: highlight "left"|"right"|"both", showTorque)
// derived: torqueLeft, torqueRight, net (left minus right), balanced, tilt ("left"|"right"|"level")
import { s, attrs, fmt, animate, prefersReducedMotion, svgPoint } from "./svg.js";

const TEXT = {
  de: { left: "Links", right: "Rechts", force: "Gewicht", arm: "Abstand", balanced: "Im Gleichgewicht",
    tiltsLeft: "Kippt nach links", tiltsRight: "Kippt nach rechts", torque: "Drehmoment", fixed: "fest",
    less: "weniger", more: "mehr", nearer: "näher zur Mitte", farther: "weiter nach außen", drag: "Gewichte lassen sich ziehen." },
  en: { left: "Left", right: "Right", force: "Weight", arm: "Distance", balanced: "Balanced",
    tiltsLeft: "Tips to the left", tiltsRight: "Tips to the right", torque: "Torque", fixed: "fixed",
    less: "less", more: "more", nearer: "closer to the middle", farther: "further out", drag: "You can drag the weights." },
};

const W = 400, PIVOT_X = 200, PIVOT_Y = 140, HALF = 172, USABLE = 158, GROUND_Y = 196;
const MAX_TILT = (Math.asin((GROUND_Y - PIVOT_Y - 6) / HALF) * 180) / Math.PI;
const COLORS = { left: ["#f2a65a", "#c8641e"], right: ["#6fa8ee", "#2d64b3"] };

function defaults(params = {}) {
  return {
    maxArm: 4, armStep: 1, armUnit: "m", maxForce: 6, forceStep: 1, forceUnit: "N", fixed: [], showTorque: true,
    ...params,
    left: { force: 2, arm: 2, ...(params.left ?? {}) },
    right: { force: 1, arm: 3, ...(params.right ?? {}) },
  };
}

const round = (x) => Math.round(x * 1e6) / 1e6;

export default {
  id: "lever",

  initialState(params) {
    const p = defaults(params);
    return { leftForce: p.left.force, leftArm: p.left.arm, rightForce: p.right.force, rightArm: p.right.arm };
  },

  variables(params) {
    const p = defaults(params);
    const fixed = new Set(p.fixed);
    const force = (key) => ({ key, min: 0, max: p.maxForce, step: p.forceStep, fixed: fixed.has(key) });
    const arm = (key) => ({ key, min: p.armStep, max: p.maxArm, step: p.armStep, fixed: fixed.has(key) });
    return [force("leftForce"), arm("leftArm"), force("rightForce"), arm("rightArm")];
  },

  derive(state) {
    const torqueLeft = round(state.leftForce * state.leftArm);
    const torqueRight = round(state.rightForce * state.rightArm);
    const net = round(torqueLeft - torqueRight);
    return { ...state, torqueLeft, torqueRight, net, balanced: Math.abs(net) < 1e-9, tilt: net > 1e-9 ? "left" : net < -1e-9 ? "right" : "level" };
  },

  describe(d, lang = "de", params) {
    const p = defaults(params);
    const t = TEXT[lang] ?? TEXT.en;
    const side = (name, f, a, m) => `${name}: ${fmt(f, lang)} ${p.forceUnit} × ${fmt(a, lang)} ${p.armUnit} = ${fmt(m, lang)} ${p.forceUnit}·${p.armUnit}`;
    const status = d.balanced ? t.balanced : d.tilt === "left" ? t.tiltsLeft : t.tiltsRight;
    return `${side(t.left, d.leftForce, d.leftArm, d.torqueLeft)}; ${side(t.right, d.rightForce, d.rightArm, d.torqueRight)}. ${status}.`;
  },

  mount(container, { params, state: initial, lang = "de", interactive = true, onChange }) {
    const p = defaults(params);
    const t = TEXT[lang] ?? TEXT.en;
    const module = this;
    const ppu = USABLE / p.maxArm;
    const maxTorque = p.maxForce * p.maxArm;
    const vars = module.variables(p);
    let state = { ...initial };
    let enabled = interactive;
    let angle = 0, omega = 0;
    const shown = { leftArm: state.leftArm, rightArm: state.rightArm };
    let stop = null;
    const uid = Math.random().toString(36).slice(2, 8);

    // --- static scene ---
    const defs = s("defs", {},
      s("linearGradient", { id: `wood-${uid}`, x1: 0, y1: 0, x2: 0, y2: 1 },
        s("stop", { offset: "0", "stop-color": "#d9a066" }), s("stop", { offset: "1", "stop-color": "#9c6532" })),
      s("linearGradient", { id: `stone-${uid}`, x1: 0, y1: 0, x2: 0, y2: 1 },
        s("stop", { offset: "0", "stop-color": "#9aa3ad" }), s("stop", { offset: "1", "stop-color": "#5d6670" })),
      s("linearGradient", { id: `ground-${uid}`, x1: 0, y1: 0, x2: 0, y2: 1 },
        s("stop", { offset: "0", "stop-color": "#8fbf7a" }), s("stop", { offset: "1", "stop-color": "#5f8f4e" })),
      ...["left", "right"].map((side) =>
        s("linearGradient", { id: `${side}-${uid}`, x1: 0, y1: 0, x2: 0, y2: 1 },
          s("stop", { offset: "0", "stop-color": COLORS[side][0] }), s("stop", { offset: "1", "stop-color": COLORS[side][1] }))),
      s("filter", { id: `glow-${uid}`, x: "-30%", y: "-30%", width: "160%", height: "160%" },
        s("feGaussianBlur", { stdDeviation: 3, result: "b" }), s("feMerge", {}, s("feMergeNode", { in: "b" }), s("feMergeNode", { in: "SourceGraphic" }))),
    );
    const ground = s("g", {},
      s("rect", { x: 0, y: GROUND_Y, width: W, height: 12, fill: `url(#ground-${uid})`, rx: 3 }),
      s("ellipse", { cx: PIVOT_X, cy: GROUND_Y + 1, rx: 46, ry: 4, fill: "rgba(0,0,0,.18)" }));
    const fulcrum = s("path", {
      d: `M${PIVOT_X} ${PIVOT_Y + 4} L${PIVOT_X - 26} ${GROUND_Y} L${PIVOT_X + 26} ${GROUND_Y} Z`,
      fill: `url(#stone-${uid})`, stroke: "#4a525b", "stroke-width": 1.5, "stroke-linejoin": "round",
    });
    const beam = s("g", {});
    const ticks = s("g", { class: "sim-ticks" });
    for (let k = 1; k * p.armStep <= p.maxArm + 1e-9; k++) {
      for (const dir of [-1, 1]) {
        const x = PIVOT_X + dir * k * p.armStep * ppu;
        ticks.append(s("line", { x1: x, x2: x, y1: PIVOT_Y - 6, y2: PIVOT_Y + 1, stroke: "rgba(60,30,10,.55)", "stroke-width": 1.2 }));
        ticks.append(s("text", { x, y: PIVOT_Y + 16, "text-anchor": "middle", "font-size": 9.5, fill: "currentColor", opacity: 0.7 }, fmt(k * p.armStep, lang)));
      }
    }
    beam.append(
      s("rect", { x: PIVOT_X - HALF, y: PIVOT_Y - 6, width: HALF * 2, height: 9, rx: 4, fill: `url(#wood-${uid})`, stroke: "#7a4a22", "stroke-width": 1 }),
      ticks,
      s("circle", { cx: PIVOT_X, cy: PIVOT_Y - 1.5, r: 3.2, fill: "#4a525b" }),
    );
    const stacks = { left: s("g", { class: "sim-stack", "data-side": "left" }), right: s("g", { class: "sim-stack", "data-side": "right" }) };
    beam.append(stacks.left, stacks.right);
    const bars = s("g", {});
    const svg = s("svg", { viewBox: `0 0 ${W} 272`, class: "sim-svg", role: "img", "aria-label": "" }, defs, ground, fulcrum, beam, bars);

    const status = document.createElement("p");
    status.className = "sim-status";
    status.setAttribute("aria-live", "polite");
    const controls = document.createElement("div");
    controls.className = "sim-controls";
    container.append(svg, status, controls);

    // --- drawing ---
    function drawStack(side) {
      const g = stacks[side];
      while (g.firstChild) g.firstChild.remove();
      const force = state[`${side}Force`];
      const count = Math.round(force / p.forceStep);
      const x = PIVOT_X + (side === "left" ? -1 : 1) * shown[`${side}Arm`] * ppu;
      const bh = count > 9 ? 108 / count : 12;
      const glow = state.highlight === side || state.highlight === "both";
      const blocks = s("g", glow ? { filter: `url(#glow-${uid})` } : {});
      for (let i = 0; i < count; i++) {
        blocks.append(s("rect", {
          x: x - 13, y: PIVOT_Y - 6 - (i + 1) * bh, width: 26, height: bh - 1.2, rx: 2.5,
          fill: `url(#${side}-${uid})`, stroke: COLORS[side][1], "stroke-width": 1,
        }));
      }
      const top = PIVOT_Y - 6 - count * bh;
      g.append(
        s("rect", { x: x - 20, y: top - 22, width: 40, height: PIVOT_Y - top + 18, fill: "transparent" }), // touch target
        blocks,
        count ? s("text", { x, y: top - 6, "text-anchor": "middle", "font-size": 11, "font-weight": 600, fill: COLORS[side][1] }, `${fmt(force, lang)} ${p.forceUnit}`) : null,
      );
      g.style.cursor = enabled && !isFixed(`${side}Arm`) && count ? "grab" : "default";
    }

    function drawBars() {
      while (bars.firstChild) bars.firstChild.remove();
      const show = state.showTorque ?? p.showTorque;
      if (!show) return;
      const d = module.derive(state);
      const scale = (HALF - 12) / maxTorque;
      const y = 240;
      const bar = (side, m) => {
        const len = Math.max(m * scale, m > 0 ? 2 : 0);
        const x = side === "left" ? PIVOT_X - 14 - len : PIVOT_X + 14;
        const glow = state.highlight === side || state.highlight === "both";
        return s("rect", { x, y: y - 6, width: len, height: 12, rx: 3, fill: `url(#${side}-${uid})`, filter: glow ? `url(#glow-${uid})` : null, class: `sim-bar sim-bar-${side}` });
      };
      const label = (side, f, a, m) =>
        s("text", { x: side === "left" ? PIVOT_X - 14 : PIVOT_X + 14, y: y + 22, "text-anchor": side === "left" ? "end" : "start", "font-size": 10.5, fill: "currentColor" },
          `${fmt(f, lang)} ${p.forceUnit} × ${fmt(a, lang)} ${p.armUnit} = `, s("tspan", { "font-weight": 700 }, `${fmt(m, lang)} ${p.forceUnit}·${p.armUnit}`));
      const sign = d.balanced ? "=" : d.net > 0 ? ">" : "<";
      bars.append(
        s("text", { x: PIVOT_X, y: 224, "text-anchor": "middle", "font-size": 9.5, fill: "currentColor", opacity: 0.65 }, t.torque),
        bar("left", d.torqueLeft), bar("right", d.torqueRight),
        s("text", { x: PIVOT_X, y: y + 5, "text-anchor": "middle", "font-size": 15, "font-weight": 700, fill: d.balanced ? "#3c7d45" : "currentColor" }, sign),
        label("left", d.leftForce, d.leftArm, d.torqueLeft), label("right", d.rightForce, d.rightArm, d.torqueRight),
      );
    }

    function drawStatus() {
      const d = module.derive(state);
      status.textContent = d.balanced ? `⚖️ ${t.balanced}` : d.tilt === "left" ? `↙ ${t.tiltsLeft}` : `↘ ${t.tiltsRight}`;
      status.classList.toggle("ok", d.balanced);
      svg.setAttribute("aria-label", module.describe(d, lang, p));
      container.dataset.tilt = d.tilt;
      container.dataset.state = JSON.stringify(pick(state));
    }

    function drawControls() {
      while (controls.firstChild) controls.firstChild.remove();
      if (!enabled) return;
      for (const side of ["left", "right"]) {
        const col = document.createElement("div");
        col.className = `sim-col sim-col-${side}`;
        const head = document.createElement("strong");
        head.textContent = side === "left" ? t.left : t.right;
        col.append(head);
        for (const [key, name, unit, minus, plus] of [
          [`${side}Force`, t.force, p.forceUnit, t.less, t.more],
          [`${side}Arm`, t.arm, p.armUnit, t.nearer, t.farther],
        ]) {
          const v = vars.find((x) => x.key === key);
          const row = document.createElement("div");
          row.className = "sim-row";
          const label = document.createElement("span");
          label.textContent = `${name}: ${fmt(state[key], lang)} ${unit}`;
          if (v.fixed) {
            label.textContent += ` (${t.fixed})`;
            row.append(label);
          } else {
            const btn = (dir, text, aria) => {
              const b = document.createElement("button");
              b.type = "button";
              b.className = "sim-ctl";
              b.dataset.key = key;
              b.dataset.dir = String(dir);
              b.textContent = text;
              b.setAttribute("aria-label", `${name} ${side === "left" ? t.left : t.right}: ${aria}`);
              const next = round(state[key] + dir * v.step);
              b.disabled = next < v.min - 1e-9 || next > v.max + 1e-9;
              b.addEventListener("click", () => change({ [key]: next }));
              return b;
            };
            row.append(btn(-1, "−", minus), label, btn(1, "+", plus));
          }
          col.append(row);
        }
        controls.append(col);
      }
    }

    const pick = (st) => ({ leftForce: st.leftForce, leftArm: st.leftArm, rightForce: st.rightForce, rightArm: st.rightArm });
    const isFixed = (key) => vars.find((v) => v.key === key)?.fixed;

    function redraw() {
      drawStack("left");
      drawStack("right");
      drawBars();
      drawStatus();
      drawControls();
    }

    function change(partial) {
      state = { ...state, ...partial };
      redraw();
      run();
      onChange?.(module.derive(state));
    }

    // --- motion ---
    function target() {
      const d = module.derive(state);
      return d.balanced ? 0 : d.net > 0 ? -MAX_TILT : MAX_TILT;
    }

    function run() {
      if (prefersReducedMotion()) {
        angle = target();
        shown.leftArm = state.leftArm;
        shown.rightArm = state.rightArm;
        place();
        redraw();
        return;
      }
      if (stop) return;
      stop = animate((dt) => {
        const d = module.derive(state);
        // weights slide to their positions
        let sliding = false;
        for (const key of ["leftArm", "rightArm"]) {
          const diff = state[key] - shown[key];
          if (Math.abs(diff) > 0.002) {
            shown[key] += diff * Math.min(1, dt * 12);
            sliding = true;
          } else shown[key] = state[key];
        }
        if (sliding) {
          drawStack("left");
          drawStack("right");
        }
        if (d.balanced) {
          omega += (-40 * angle - 9 * omega) * dt;
        } else {
          const inertia = (d.leftForce * d.leftArm ** 2 + d.rightForce * d.rightArm ** 2) / (p.maxForce * p.maxArm ** 2) + 0.25;
          omega += ((-420 * d.net) / maxTorque / inertia - 1.5 * omega) * dt;
        }
        angle += omega * dt;
        if (Math.abs(angle) > MAX_TILT) {
          angle = Math.sign(angle) * MAX_TILT;
          omega = Math.abs(omega) < 8 ? 0 : -omega * 0.25;
        }
        place();
        const resting = d.balanced ? Math.abs(angle) < 0.05 && Math.abs(omega) < 0.05 : Math.abs(angle) === MAX_TILT && omega === 0;
        if (resting && !sliding) {
          if (d.balanced) angle = 0;
          place();
          stop = null;
          return false;
        }
      });
    }

    function place() {
      attrs(beam, { transform: `rotate(${angle.toFixed(2)} ${PIVOT_X} ${PIVOT_Y})` });
    }

    // --- dragging ---
    let drag = null;
    for (const side of ["left", "right"]) {
      const g = stacks[side];
      g.addEventListener("pointerdown", (e) => {
        if (!enabled || isFixed(`${side}Arm`) || !state[`${side}Force`]) return;
        drag = side;
        g.setPointerCapture?.(e.pointerId);
        g.style.cursor = "grabbing";
        e.preventDefault();
      });
      g.addEventListener("pointermove", (e) => {
        if (drag !== side) return;
        const pt = svgPoint(svg, e);
        const rad = (-angle * Math.PI) / 180; // undo the beam rotation
        const dx = (pt.x - PIVOT_X) * Math.cos(rad) - (pt.y - PIVOT_Y) * Math.sin(rad);
        const raw = (side === "left" ? -dx : dx) / ppu;
        const arm = Math.min(p.maxArm, Math.max(p.armStep, Math.round(raw / p.armStep) * p.armStep));
        if (round(arm) !== state[`${side}Arm`]) change({ [`${side}Arm`]: round(arm) });
      });
      const end = () => {
        if (drag === side) drag = null;
        drawStack(side);
      };
      g.addEventListener("pointerup", end);
      g.addEventListener("pointercancel", end);
    }

    angle = target();
    place();
    redraw();

    return {
      getState: () => module.derive(state),
      setState(partial) {
        change(partial);
      },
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
