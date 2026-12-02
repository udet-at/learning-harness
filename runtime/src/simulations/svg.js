// SVG helpers for simulation modules. s("rect", { x: 1 }, child) creates an element in the SVG namespace.
const NS = "http://www.w3.org/2000/svg";

export function s(tag, attrs = {}, ...children) {
  const el = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attrs ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key.startsWith("on") && typeof value === "function") el.addEventListener(key.slice(2), value);
    else el.setAttribute(key, value === true ? "" : String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

export function attrs(el, values) {
  for (const [key, value] of Object.entries(values)) el.setAttribute(key, String(value));
  return el;
}

// Formats a number the way the course language writes it (decimal comma in German).
export function fmt(value, lang, digits = 2) {
  const rounded = Math.round(value * 10 ** digits) / 10 ** digits;
  return rounded.toLocaleString(lang === "de" ? "de-DE" : "en-US", { maximumFractionDigits: digits });
}

export function prefersReducedMotion() {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// Runs step(dtSeconds) every animation frame until it returns false. Returns a stop function.
export function animate(step) {
  if (typeof requestAnimationFrame !== "function") {
    for (let i = 0; i < 600 && step(1 / 60) !== false; i++);
    return () => {};
  }
  let last = null;
  let id = 0;
  let stopped = false;
  const frame = (now) => {
    if (stopped) return;
    const dt = last === null ? 1 / 60 : Math.min(0.05, (now - last) / 1000);
    last = now;
    if (step(dt) === false) return;
    id = requestAnimationFrame(frame);
  };
  id = requestAnimationFrame(frame);
  return () => {
    stopped = true;
    cancelAnimationFrame(id);
  };
}

// Pointer position in SVG user units.
export function svgPoint(svg, event) {
  const rect = svg.getBoundingClientRect();
  const box = svg.viewBox.baseVal;
  return {
    x: box.x + ((event.clientX - rect.left) / rect.width) * box.width,
    y: box.y + ((event.clientY - rect.top) / rect.height) * box.height,
  };
}
