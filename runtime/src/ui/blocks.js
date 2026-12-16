// Chapter building blocks. Each renderer returns an element and calls onDone when the block may be left.
import { h } from "./dom.js";
import { renderMarkdown } from "./markdown.js";
import { renderItem, isSupported } from "./items.js";
import { renderPractice } from "./practice-view.js";
import { mountSimulation } from "../simulations/index.js";

// An illustration (block.figure): an animated, usually non-interactive simulation next to the text.
function figure(ctx, spec) {
  if (!spec) return null;
  return mountSimulation(ctx, spec, { interactive: spec.interactive ?? false });
}

export function renderBlock(ctx, block, chapter, { onDone }) {
  const el = h("section", { class: `block block-${block.type}` });
  if (block.title) el.append(h("h2", {}, block.title));
  const renderer = RENDERERS[block.type];
  if (!renderer) {
    el.append(h("p", { class: "muted" }, ctx.t.unsupported));
    queueMicrotask(() => onDone());
    return el;
  }
  renderer(ctx, block, chapter, el, onDone);
  annotateBridgeTerms(ctx, el, chapter);
  addCopyButtons(ctx, el);
  return el;
}

// Code blocks in content (commands and scripts to run on one's own machine) get a copy button.
export function addCopyButtons(ctx, el) {
  for (const pre of el.querySelectorAll("pre.code:not([data-copy])")) {
    pre.dataset.copy = "1";
    const btn = h("button", { type: "button", class: "copy-code" }, ctx.t.copy);
    btn.addEventListener("click", async () => {
      const text = pre.querySelector("code")?.textContent ?? "";
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        const range = document.createRange();
        range.selectNodeContents(pre.querySelector("code"));
        getSelection().removeAllRanges();
        getSelection().addRange(range);
        document.execCommand?.("copy");
      }
      btn.textContent = ctx.t.copied;
      setTimeout(() => (btn.textContent = ctx.t.copy), 1500);
    });
    pre.append(btn);
  }
}

const RENDERERS = {
  explanation(ctx, block, chapter, el, onDone) {
    el.append(h("div", { class: "prose", html: renderMarkdown(block.text) }));
    el.append(figure(ctx, block.figure)?.el ?? "");
    queueMicrotask(onDone);
  },

  // A simulation to explore, optionally followed by items (experiments bring their own simulation).
  simulation(ctx, block, chapter, el, onDone) {
    if (block.text) el.append(h("div", { class: "prose", html: renderMarkdown(block.text) }));
    const items = (block.items ?? []).map((id) => ctx.content.items.find((i) => i.id === id)).filter((i) => i && isSupported(i));
    // With experiments to do, their simulations are the ones to play with; a second copy above would confuse.
    if (!items.some((i) => i.simulation)) el.append(mountSimulation(ctx, { module: block.module, params: block.params, caption: block.caption }, { interactive: true }).el);
    let index = 0;
    const next = () => {
      if (index >= items.length) return onDone();
      el.append(renderItem(ctx, items[index++], { mode: "checkpoint", onDone: next }));
    };
    next();
  },

  walkthrough(ctx, block, chapter, el, onDone) {
    const steps = block.steps ?? [];
    const list = h("ol", { class: "walkthrough" });
    // The inner button says "next step", so it is never mistaken for the bottom bar's "next".
    const more = h("button", { class: "step-next", onclick: () => show() }, ctx.t.nextStep);
    const fig = figure(ctx, block.figure);
    let shown = 0;
    const show = () => {
      const s = steps[shown++];
      if (s.state && fig?.instance) fig.instance.setState(s.state);
      list.append(h("li", {}, s.title ? h("strong", {}, s.title) : null, h("div", { class: "prose", html: renderMarkdown(s.text) })));
      annotateBridgeTerms(ctx, list.lastChild, chapter);
      addCopyButtons(ctx, list.lastChild);
      if (shown >= steps.length) {
        more.remove();
        onDone();
      }
    };
    if (block.text) el.append(h("div", { class: "prose", html: renderMarkdown(block.text) })); // the problem being worked
    if (fig) el.append(fig.el);
    el.append(list, more);
    if (steps.length) show();
    else onDone();
  },

  comparison(ctx, block, chapter, el, onDone) {
    if (block.text) el.append(h("div", { class: "prose", html: renderMarkdown(block.text) }));
    const head = h("tr", {}, (block.columns ?? []).map((c) => h("th", {}, c)));
    const rows = (block.rows ?? []).map((r) => h("tr", {}, r.map((cell) => h("td", { html: renderMarkdown(cell) }))));
    el.append(h("div", { class: "table-wrap" }, h("table", {}, h("thead", {}, head), h("tbody", {}, rows))));
    queueMicrotask(onDone);
  },

  // Items of a scenario appear one below the other as each is answered; no inner "next" button.
  scenario(ctx, block, chapter, el, onDone) {
    el.append(h("div", { class: "prose scenario", html: renderMarkdown(block.text) }));
    el.append(figure(ctx, block.figure)?.el ?? "");
    const items = (block.items ?? []).map((id) => ctx.content.items.find((i) => i.id === id)).filter((i) => i && isSupported(i));
    let index = 0;
    const next = () => {
      if (index >= items.length) return onDone();
      el.append(renderItem(ctx, items[index++], { mode: "checkpoint", onDone: next }));
    };
    next();
  },

  practice(ctx, block, chapter, el, onDone) {
    const skill = (ctx.content.skills ?? []).find((s) => s.id === block.skill);
    if (!skill) {
      el.append(h("p", { class: "muted" }, ctx.t.unsupported));
      return queueMicrotask(onDone);
    }
    el.append(renderPractice(ctx, skill, { mode: "learn", onDone }));
  },
};

// Dual mode: the first occurrence of a term shows the bridge-language term next to it, later ones on tap.
export function annotateBridgeTerms(ctx, el, chapter) {
  if (!ctx.settings.dual || !ctx.content.course.bridgeLanguage) return;
  const ids = new Set(chapter?.concepts ?? ctx.content.concepts.map((c) => c.id));
  const terms = ctx.content.concepts.filter((c) => ids.has(c.id)).flatMap((c) => c.bridge?.terms ?? []);
  if (!terms.length) return;
  // Terms the text already gives in the bridge language, as "Gewichte (weights)", need no second label.
  const plain = el.textContent.toLowerCase();
  const inline = new Set(terms.filter((t) => plain.includes(`${t.local} (${t.bridge})`.toLowerCase())).map((t) => t.local));
  for (const local of inline) ctx.seenTerms.add(local);
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) if (!walker.currentNode.parentElement.closest(".term, button, textarea, pre, code")) nodes.push(walker.currentNode);
  for (const node of nodes) {
    for (const term of terms) {
      if (inline.has(term.local)) continue;
      const at = node.nodeValue.toLowerCase().indexOf(term.local.toLowerCase());
      if (at < 0) continue;
      if (/\p{L}/u.test(node.nodeValue[at + term.local.length] ?? "")) continue; // "Tensor" inside "Tensoren"
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + term.local.length);
      const first = !ctx.seenTerms.has(term.local);
      ctx.seenTerms.add(term.local);
      const extra = h("span", { class: "bridge-term", lang: ctx.content.course.bridgeLanguage, hidden: !first }, ` (${term.bridge})`);
      const span = h("span", { class: "term", onclick: () => (extra.hidden = !extra.hidden) });
      range.surroundContents(span);
      span.append(extra);
      break; // one term per text node keeps the walk simple
    }
  }
}

// After a wrong answer: the section that teaches the item's concept, to reread right there (no navigation,
// so a test or review round is not lost). Blocks can name their concepts; otherwise the chapter's
// explaining blocks that mention the concept win.
const READABLE = new Set(["explanation", "walkthrough", "comparison", "simulation"]);

// One best section per concept of the item; the concept of the misconception just shown comes first.
export function findReadings(ctx, item, misconception) {
  const { content } = ctx;
  const owner = content.concepts.find((x) => (x.misconceptions ?? []).some((m) => m.id === misconception))?.id;
  const ids = [...new Set([owner, ...item.concepts].filter((id) => id && item.concepts.includes(id)))];
  const found = [];
  for (const id of ids) {
    const concept = content.concepts.find((x) => x.id === id);
    const words = [concept?.title, ...(concept?.bridge?.terms ?? []).map((t) => t.local)].filter(Boolean).map((w) => w.toLowerCase());
    let best = null;
    for (const chapter of content.chapters) {
      for (const block of chapter.blocks) {
        if (!READABLE.has(block.type)) continue;
        if (!chapter.concepts.includes(id) && !block.concepts?.includes(id)) continue;
        const text = `${block.title ?? ""} ${block.text ?? ""}`.toLowerCase();
        const score = (block.concepts?.includes(id) ? 4 : 0) + (words.some((w) => text.includes(w)) ? 2 : 0) + (block.type === "explanation" ? 1 : 0);
        if (!best || score > best.score) best = { chapter, block, score };
      }
    }
    if (best && !found.some((f) => f.block === best.block)) found.push(best);
  }
  return found.slice(0, 2);
}

export function readingLinks(ctx, item, misconception) {
  const list = findReadings(ctx, item, misconception).map((f) => readingLink(ctx, f));
  return list.length ? h("div", { class: "reading-links" }, list) : null;
}

function readingLink(ctx, { chapter, block }) {
  const body = h("div", { class: "reading" });
  const details = h("details", { class: "reading-link" },
    h("summary", {}, `📖 ${ctx.t.reread}: ${block.title ?? chapter.title}`), body);
  details.addEventListener("toggle", () => {
    if (!details.open || body.firstChild) return;
    if (block.text) body.append(h("div", { class: "prose", html: renderMarkdown(block.text) }));
    if (block.type === "comparison") {
      const head = h("tr", {}, (block.columns ?? []).map((x) => h("th", {}, x)));
      const rows = (block.rows ?? []).map((r) => h("tr", {}, r.map((cell) => h("td", { html: renderMarkdown(cell) }))));
      body.append(h("div", { class: "table-wrap" }, h("table", {}, h("thead", {}, head), h("tbody", {}, rows))));
    }
    if (block.type === "walkthrough") {
      // the figure plays the steps' states one after another
      // one sequence entry per step, so the player's position marks the step it shows
      const steps = block.steps ?? [];
      const list = h("ol", { class: "walkthrough" }, steps.map((s) => h("li", {}, s.title ? h("strong", {}, s.title) : null, h("div", { class: "prose", html: renderMarkdown(s.text) }))));
      const onStep = (pos) => [...list.children].forEach((li, i) => li.classList.toggle("current", i === pos - 1));
      if (block.figure && steps.some((s) => s.state)) body.append(mountSimulation(ctx, { ...block.figure, sequence: steps.map((s) => s.state ?? {}) }, { interactive: false, onStep }).el);
      else if (block.figure) body.append(figure(ctx, block.figure).el);
      body.append(list);
    } else if (block.figure) body.append(figure(ctx, block.figure).el);
    if (block.type === "simulation") body.append(mountSimulation(ctx, { module: block.module, params: block.params }, { interactive: true }).el);
  });
  return details;
}
