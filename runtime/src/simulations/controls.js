// Shared − / + controls for simulation modules. Every editable variable gets a row with two buttons
// (.sim-ctl[data-key][data-dir]) so phones and simulated learners can set up any state without dragging.
//
// renderControls(el, { rows, vars, state, change, fixedLabel, columns })
//   rows: [{ key, name, format(value) -> string, less, more, wrap }]  (less / more: screen reader words;
//         wrap: circular value such as an angle)
//   vars: module.variables(params)
//   change(partial): applies a state change
//   columns: optional [{ title, className, keys: [...] }] to group the rows
const round = (x) => Math.round(x * 1e6) / 1e6;

export function renderControls(el, { rows, vars, state, change, fixedLabel = "fest", columns = null, enabled = true }) {
  while (el.firstChild) el.firstChild.remove();
  if (!enabled) return;
  const groups = columns ?? [{ title: null, className: "", keys: rows.map((r) => r.key) }];
  for (const group of groups) {
    const col = document.createElement("div");
    col.className = `sim-col ${group.className ?? ""}`.trim();
    if (group.title) {
      const head = document.createElement("strong");
      head.textContent = group.title;
      col.append(head);
    }
    for (const key of group.keys) {
      const r = rows.find((x) => x.key === key);
      const v = vars.find((x) => x.key === key);
      if (!r || !v) continue;
      const row = document.createElement("div");
      row.className = "sim-row";
      const label = document.createElement("span");
      label.textContent = `${r.name}: ${r.format ? r.format(state[key]) : state[key]}`;
      if (v.fixed) {
        label.textContent += ` (${fixedLabel})`;
        row.append(label);
      } else {
        const btn = (dir, text, aria) => {
          const b = document.createElement("button");
          b.type = "button";
          b.className = "sim-ctl";
          b.dataset.key = key;
          b.dataset.dir = String(dir);
          b.textContent = text;
          b.setAttribute("aria-label", `${r.name}: ${aria ?? text}`);
          let next = round(state[key] + dir * v.step);
          if (r.wrap) {
            // circular values (angles): stepping past one end comes back at the other
            const span = v.max - v.min + v.step;
            next = round(((((next - v.min) % span) + span) % span) + v.min);
          }
          b.disabled = !r.wrap && (next < v.min - 1e-9 || next > v.max + 1e-9);
          b.addEventListener("click", () => change({ [key]: next }));
          return b;
        };
        row.append(btn(-1, "−", r.less), label, btn(1, "+", r.more));
      }
      col.append(row);
    }
    el.append(col);
  }
}

// Clamps and snaps a value to a variable's grid.
export function snap(value, v) {
  const x = Math.round((value - v.min) / v.step) * v.step + v.min;
  return round(Math.min(v.max, Math.max(v.min, x)));
}

// Eases displayed numbers towards their targets; calls draw() each frame until all arrived.
// Returns a function that starts (or continues) the motion.
export function easer(shown, target, draw, { animate, reduced, speed = 10 }) {
  let stop = null;
  return function run() {
    if (reduced()) {
      Object.assign(shown, target());
      draw();
      return;
    }
    if (stop) return;
    stop = animate((dt) => {
      const goal = target();
      let moving = false;
      for (const k of Object.keys(goal)) {
        const diff = goal[k] - (shown[k] ?? goal[k]);
        if (Math.abs(diff) > 1e-3) {
          shown[k] = (shown[k] ?? goal[k]) + diff * Math.min(1, dt * speed);
          moving = true;
        } else shown[k] = goal[k];
      }
      draw();
      if (!moving) {
        stop = null;
        return false;
      }
    });
  };
}

// UI texts of a module in the course language, with the content package's overrides (params.labels), so a
// module can be reused for a different subject with its own words.
export function labelsFor(TEXT, lang, params) {
  return { ...(TEXT[lang] ?? TEXT.en), ...(params?.labels ?? {}) };
}

// Puts a label in the quotation marks of the language (TEXT.quote, overridable via params.labels).
export const quote = (t, x) => `${t.quote?.[0] ?? "\""}${x}${t.quote?.[1] ?? "\""}`;
