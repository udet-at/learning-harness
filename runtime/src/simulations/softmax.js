// From scores to probabilities: a handful of candidate next tokens with their logits (scores) on the left
// and the resulting probabilities on the right. The learner changes the temperature and, optionally, adds
// a bonus to one token's score (a logit bias, the simplest way to steer the output). Bars ease to their new
// length, so it is visible that temperature reshapes the distribution but never changes the order.
//
// params: tokens [{ id, label, logit }], minT (0.1), maxT (3), stepT (0.1), temperature (1),
//         boostToken (id, optional), minBoost (-4), maxBoost (4), stepBoost (0.5), boost (0), fixed ["temperature" | "boost"],
//         context (text shown above, e.g. "Der Himmel ist …")
//         labels ({ key: text } overrides any text in TEXT, for wording that fits the course)
// state:  temperature, boost
// derived: p_<id> (rounded to 0.01), logit_<id> (with boost), top, topProb, entropy (bits), effective (1 / sum p²)
import { s, attrs, fmt, animate, prefersReducedMotion } from "./svg.js";
import { labelsFor, quote, renderControls, easer } from "./controls.js";

const TEXT = {
  de: { quote: ["„", "“"], fixed: "fest", temperature: "Temperatur", boost: "Bonus für", score: "Punktzahl (Logit)", prob: "Wahrscheinlichkeit",
    colder: "kälter", warmer: "wärmer", less: "weniger", more: "mehr", top: "Am wahrscheinlichsten", spread: "verteilt auf etwa", tokens: "Kandidaten" },
  en: { quote: ["“", "”"], fixed: "fixed", temperature: "Temperature", boost: "Bonus for", score: "Score (logit)", prob: "Probability",
    colder: "colder", warmer: "warmer", less: "less", more: "more", top: "Most likely", spread: "spread over about", tokens: "candidates" },
};

const W = 420, ROW = 34, TOP = 40, LABEL_W = 92, SCORE_W = 120, PROB_X = 236, PROB_W = 150;
const COL = { score: "#7b8794", prob: "#2d6fc0", top: "#d9772b", boost: "#2f8a4b" };
const round = (x) => Math.round(x * 1e6) / 1e6;

function defaults(params = {}) {
  return { tokens: [], minT: 0.1, maxT: 3, stepT: 0.1, temperature: 1, boostToken: null, minBoost: -4, maxBoost: 4, stepBoost: 0.5, boost: 0, fixed: [], context: null, ...params };
}

export function softmaxProbs(logits, T) {
  const z = logits.map((l) => l / Math.max(T, 1e-6));
  const m = Math.max(...z);
  const e = z.map((v) => Math.exp(v - m));
  const sum = e.reduce((a, b) => a + b, 0);
  return e.map((v) => v / sum);
}

export default {
  id: "softmax",

  initialState(params) {
    const p = defaults(params);
    return { temperature: p.temperature, boost: p.boost };
  },

  variables(params) {
    const p = defaults(params);
    const fixed = new Set(p.fixed);
    return [
      { key: "temperature", min: p.minT, max: p.maxT, step: p.stepT, fixed: fixed.has("temperature") },
      { key: "boost", min: p.minBoost, max: p.maxBoost, step: p.stepBoost, fixed: !p.boostToken || fixed.has("boost") },
    ];
  },

  derive(state, params) {
    const p = defaults(params);
    const logits = p.tokens.map((tk) => tk.logit + (tk.id === p.boostToken ? state.boost : 0));
    const probs = softmaxProbs(logits, state.temperature);
    const out = { ...state };
    let top = null, topProb = -1, entropy = 0, sq = 0;
    p.tokens.forEach((tk, i) => {
      out[`p_${tk.id}`] = Math.round(probs[i] * 100) / 100;
      out[`logit_${tk.id}`] = round(logits[i]);
      if (probs[i] > topProb + 1e-12) { topProb = probs[i]; top = tk.id; }
      if (probs[i] > 0) entropy -= probs[i] * Math.log2(probs[i]);
      sq += probs[i] ** 2;
    });
    return { ...out, top, topProb: Math.round(topProb * 100) / 100, entropy: Math.round(entropy * 100) / 100, effective: Math.round((1 / sq) * 10) / 10 };
  },

  describe(dv, lang = "de", params) {
    const t = labelsFor(TEXT, lang, params);
    const p = defaults(params);
    const list = p.tokens.map((tk) => `${tk.label} ${Math.round(dv[`p_${tk.id}`] * 100)} %`).join(", ");
    return `${t.temperature} ${fmt(dv.temperature, lang)}. ${list}.`;
  },

  mount(container, { params, state: initial, lang = "de", interactive = true, onChange }) {
    const p = defaults(params);
    const t = labelsFor(TEXT, lang, params);
    const module = this;
    const vars = module.variables(p);
    let state = { ...module.initialState(p), ...initial };
    let enabled = interactive;
    const H = TOP + p.tokens.length * ROW + 10;
    const target = () => {
      const dv = module.derive(state, p);
      return Object.fromEntries(p.tokens.flatMap((tk) => [[`p_${tk.id}`, dv[`p_${tk.id}`]], [`l_${tk.id}`, dv[`logit_${tk.id}`]]]));
    };
    const shown = target();
    const maxAbs = Math.max(1, ...p.tokens.map((tk) => Math.abs(tk.logit))) + (p.boostToken ? p.maxBoost : 0);
    const zeroX = LABEL_W + (SCORE_W * (p.tokens.some((tk) => tk.logit < 0) || p.boostToken ? 0.4 : 0));
    const scale = (SCORE_W - (zeroX - LABEL_W) - 8) / maxAbs;

    const rows = s("g", {});
    const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, class: "sim-svg", role: "img", "aria-label": "" },
      s("text", { x: LABEL_W, y: 22, "font-size": 10.5, fill: "currentColor", opacity: 0.75 }, t.score),
      s("text", { x: PROB_X, y: 22, "font-size": 10.5, fill: "currentColor", opacity: 0.75 }, t.prob),
      rows);
    const ctx = document.createElement("p");
    ctx.className = "sim-status";
    ctx.style.fontWeight = "400";
    if (p.context) ctx.textContent = p.context;
    const status = document.createElement("p");
    status.className = "sim-status";
    status.setAttribute("aria-live", "polite");
    const controls = document.createElement("div");
    controls.className = "sim-controls";
    if (p.context) container.append(ctx);
    container.append(svg, status, controls);

    function drawScene() {
      while (rows.firstChild) rows.firstChild.remove();
      const dv = module.derive(state, p);
      p.tokens.forEach((tk, i) => {
        const y = TOP + i * ROW;
        const l = shown[`l_${tk.id}`], pr = shown[`p_${tk.id}`];
        const isTop = tk.id === dv.top, boosted = tk.id === p.boostToken && state.boost !== 0;
        const w = Math.abs(l) * scale;
        rows.append(
          s("text", { x: LABEL_W - 8, y: y + 15, "text-anchor": "end", "font-size": 13, "font-weight": isTop ? 700 : 500, fill: isTop ? COL.top : "currentColor" }, tk.label),
          s("line", { x1: zeroX, x2: zeroX, y1: y, y2: y + 22, style: "stroke:var(--muted)", "stroke-width": 1 }),
          s("rect", { x: l >= 0 ? zeroX : zeroX - w, y: y + 4, width: Math.max(w, 0.5), height: 14, rx: 3, fill: boosted ? COL.boost : COL.score }),
          s("text", { x: LABEL_W + SCORE_W + 2, y: y + 15, "text-anchor": "end", "font-size": 10.5, fill: "currentColor", opacity: 0.8 }, fmt(l, lang, 1)),
          s("rect", { x: PROB_X, y: y + 4, width: PROB_W, height: 14, rx: 3, style: "fill:var(--line)", opacity: 0.5 }),
          s("rect", { x: PROB_X, y: y + 4, width: Math.max(pr * PROB_W, 0.5), height: 14, rx: 3, fill: isTop ? COL.top : COL.prob }),
          s("text", { x: PROB_X + PROB_W + 4, y: y + 15, "font-size": 11, "font-weight": isTop ? 700 : 400, fill: "currentColor" }, `${Math.round(pr * 100)} %`),
        );
      });
    }

    function drawStatus() {
      const dv = module.derive(state, p);
      const top = p.tokens.find((tk) => tk.id === dv.top);
      status.textContent = `${t.top}: ${quote(t, top?.label)} (${Math.round(dv.topProb * 100)} %) · ${t.spread} ${fmt(dv.effective, lang, 1)} ${t.tokens}`;
      svg.setAttribute("aria-label", module.describe(dv, lang, p));
      container.dataset.state = JSON.stringify({ temperature: state.temperature, boost: state.boost });
    }

    function drawControls() {
      const boostLabel = p.tokens.find((tk) => tk.id === p.boostToken)?.label;
      const rowsDef = [{ key: "temperature", name: t.temperature, format: (v) => fmt(v, lang, 1), less: t.colder, more: t.warmer }];
      if (p.boostToken) rowsDef.push({ key: "boost", name: `${t.boost} ${quote(t, boostLabel)}`, format: (v) => (v > 0 ? "+" : "") + fmt(v, lang, 1), less: t.less, more: t.more });
      renderControls(controls, { rows: rowsDef, vars, state, change, fixedLabel: t.fixed, enabled });
    }

    const run = easer(shown, target, drawScene, { animate, reduced: prefersReducedMotion, speed: 8 });

    function change(partial) {
      state = { ...state, ...partial };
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
