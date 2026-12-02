// Course tools available to the learning chat in every adapter. They need no network:
// search_content and read_section look into the content package, read_history into the learner's log.

// Plain text of a block, for search and for the chat context.
export function blockText(block, content) {
  const parts = [block.title, block.text];
  for (const s of block.steps ?? []) parts.push(s.title, s.text);
  if (block.columns) parts.push(block.columns.join(" | "));
  for (const r of block.rows ?? []) parts.push(r.join(" | "));
  for (const id of block.items ?? []) parts.push(content.items.find((i) => i.id === id)?.prompt);
  if (block.skill) parts.push(content.skills?.find((s) => s.id === block.skill)?.title);
  return parts.filter(Boolean).join("\n");
}

export function sections(content) {
  return content.chapters.flatMap((c) =>
    c.blocks.map((b) => ({ id: `${c.id}/${b.id}`, chapter: c.id, title: [c.title, b.title].filter(Boolean).join(": "), concepts: c.concepts, text: blockText(b, content) })),
  );
}

const words = (text) => String(text).toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];

export function searchContent(content, query, limit = 5) {
  const terms = [...new Set(words(query))];
  if (!terms.length) return [];
  const docs = [
    ...sections(content),
    ...content.concepts.map((c) => ({ id: `concept/${c.id}`, title: c.title ?? c.id, text: [c.core, ...(c.misconceptions ?? []).map((m) => m.text)].join("\n") })),
  ];
  return docs
    .map((d) => {
      const text = `${d.title}\n${d.text}`.toLowerCase();
      const score = terms.reduce((s, t) => s + (text.split(t).length - 1), 0);
      return { d, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ d }) => ({ id: d.id, title: d.title, snippet: d.text.slice(0, 240) }));
}

export function readSection(content, id) {
  if (id.startsWith("concept/")) {
    const c = content.concepts.find((x) => x.id === id.slice(8));
    return c ? { id, title: c.title ?? c.id, core: c.core, misconceptions: (c.misconceptions ?? []).map((m) => m.text), bridge: c.bridge } : { error: "unknown id" };
  }
  const s = sections(content).find((x) => x.id === id);
  return s ? { id: s.id, title: s.title, text: s.text } : { error: "unknown id" };
}

// Earlier chat messages and wrong answers about one concept, newest last.
export function readHistory(content, events, concept, limit = 20) {
  const out = [];
  for (const e of events) {
    const d = e.data ?? {};
    if (!(d.concepts ?? []).includes(concept) && d.skill !== concept) continue;
    if (e.type === "chat.message") out.push({ time: e.time, kind: "chat", role: d.role, text: d.text });
    if (e.type === "item.answered" && d.correct === false) {
      const item = content.items.find((i) => i.id === d.item);
      const chosen = (d.answer ?? []).map((n) => item?.options?.[n]?.text).filter(Boolean);
      out.push({ time: e.time, kind: "wrong_answer", prompt: item?.prompt, chosen, confidence: d.confidence, misconception: d.misconception });
    }
    if (e.type === "explanation.self_assessed" && d.grade === "again") out.push({ time: e.time, kind: "weak_explanation", text: d.freeText });
  }
  return out.slice(-limit);
}

// Tool definitions in a provider-neutral form: { name, description, parameters (JSON Schema), run(input) }.
export function courseTools(ctx) {
  return [
    {
      name: "search_content",
      description: "Search this course (chapters, sections, concepts) for a text. Returns ids, titles and snippets.",
      parameters: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
      run: ({ text }) => searchContent(ctx.content, text),
    },
    {
      name: "read_section",
      description: "Read one section ('chapter/block') or concept ('concept/<id>') of this course in full.",
      parameters: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
      run: ({ id }) => readSection(ctx.content, id),
    },
    {
      name: "read_history",
      description: "Earlier chat messages and wrong answers of this learner about one concept, to trace misunderstandings.",
      parameters: { type: "object", properties: { concept: { type: "string" } }, required: ["concept"] },
      run: ({ concept }) => readHistory(ctx.content, ctx.events, concept),
    },
  ];
}
