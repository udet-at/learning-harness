// Chapter building blocks. Each renderer returns an element and calls onDone when the block may be left.
import { h } from "./dom.js";
import { renderMarkdown } from "./markdown.js";
import { renderItem, isSupported } from "./items.js";
import { renderPractice } from "./practice-view.js";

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
  return el;
}

const RENDERERS = {
  explanation(ctx, block, chapter, el, onDone) {
    el.append(h("div", { class: "prose", html: renderMarkdown(block.text) }));
    queueMicrotask(onDone);
  },

  walkthrough(ctx, block, chapter, el, onDone) {
    const steps = block.steps ?? [];
    const list = h("ol", { class: "walkthrough" });
    const more = h("button", { onclick: () => show() }, ctx.t.next);
    let shown = 0;
    const show = () => {
      const s = steps[shown++];
      list.append(h("li", {}, s.title ? h("strong", {}, s.title) : null, h("div", { class: "prose", html: renderMarkdown(s.text) })));
      annotateBridgeTerms(ctx, list.lastChild, chapter);
      if (shown >= steps.length) {
        more.remove();
        onDone();
      }
    };
    el.append(list, more);
    if (steps.length) show();
    else onDone();
  },

  comparison(ctx, block, chapter, el, onDone) {
    const head = h("tr", {}, (block.columns ?? []).map((c) => h("th", {}, c)));
    const rows = (block.rows ?? []).map((r) => h("tr", {}, r.map((cell) => h("td", { html: renderMarkdown(cell) }))));
    el.append(h("div", { class: "table-wrap" }, h("table", {}, h("thead", {}, head), h("tbody", {}, rows))));
    if (block.text) el.append(h("div", { class: "prose", html: renderMarkdown(block.text) }));
    queueMicrotask(onDone);
  },

  // Items of a scenario appear one below the other as each is answered; no inner "next" button.
  scenario(ctx, block, chapter, el, onDone) {
    el.append(h("div", { class: "prose scenario", html: renderMarkdown(block.text) }));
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
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) if (!walker.currentNode.parentElement.closest(".term, button, textarea")) nodes.push(walker.currentNode);
  for (const node of nodes) {
    for (const term of terms) {
      const at = node.nodeValue.toLowerCase().indexOf(term.local.toLowerCase());
      if (at < 0) continue;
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
