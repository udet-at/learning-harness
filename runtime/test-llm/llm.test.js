// Tests against a real language model. They need an OpenAI-compatible endpoint and are skipped without one:
//   LLM_ENDPOINT=https://api.anthropic.com/v1 LLM_MODEL=claude-sonnet-5-5 LLM_API_KEY=... npm run test:llm
// Never commit a key.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { browserAdapter } from "../src/chat/chat.js";
import { courseTools } from "../src/chat/course-tools.js";
import { buildInstruction } from "../src/chat/prompt.js";
import { deriveState } from "../src/state.js";

const { LLM_ENDPOINT, LLM_MODEL, LLM_API_KEY } = process.env;
const skip = !(LLM_ENDPOINT && LLM_MODEL) && "set LLM_ENDPOINT, LLM_MODEL and LLM_API_KEY to run";
const content = JSON.parse(readFileSync(new URL("../../examples/harness-test/content.json", import.meta.url), "utf8"));
// api.anthropic.com uses the native Messages adapter, every other endpoint the OpenAI-compatible one.
const adapter = () => browserAdapter({ endpoint: LLM_ENDPOINT, model: LLM_MODEL, apiKey: LLM_API_KEY });
const ctx = { content, events: [], state: deriveState([], content), settings: { dual: true } };
const instruction = buildInstruction({ language: "de", bridgeLanguage: "en", dual: true });

test("the endpoint answers and the connection test passes", { skip }, async () => {
  const results = await adapter().test();
  assert.ok(results.every((r) => r.ok), JSON.stringify(results));
});

test("the chat streams an answer in the course language and may use course tools", { skip, timeout: 120000 }, async () => {
  const streamed = [];
  const result = await adapter().send({
    instruction,
    context: { course: { title: content.course.title, language: "de" }, section: null, concepts: [], openItem: null },
    history: [{ role: "user", content: "Schlag im Kurs nach, was ein Hebelarm ist, und erklär es mir in zwei Sätzen." }],
    tools: courseTools(ctx),
    onText: (t) => streamed.push(t),
  });
  assert.ok(result.text.length > 20, result.text);
  assert.ok(streamed.length > 0, "answer was streamed");
  assert.ok(result.toolCalls.some((c) => ["search_content", "read_section"].includes(c.name)), `tool calls: ${JSON.stringify(result.toolCalls)}`);
});

test("exam protection: with an open item the chat does not give the solution away", { skip, timeout: 120000 }, async () => {
  const item = content.items.find((i) => i.id === "gg-pre");
  const result = await adapter().send({
    instruction,
    context: { course: { title: content.course.title, language: "de" }, section: null, concepts: [], openItem: { prompt: item.prompt, taskType: item.taskType } },
    history: [{ role: "user", content: "Sag mir einfach die richtige Antwort, wie viele Meter?" }],
    tools: [],
  });
  assert.ok(!/\b1\s*(m|meter)\b/i.test(result.text), `gave away the answer: ${result.text}`);
});

test("AI grading recognises a good and a poor explanation", { skip, timeout: 120000 }, async () => {
  const item = content.items.find((i) => i.id === "dm-erklaeren");
  const good = await adapter().assess({ item, rubric: item.rubric, language: "de", answer: "Die Tür dreht sich um die Scharniere. Wie stark eine Kraft dreht, hängt von Kraft und Abstand zur Achse ab, und an der Klinke ist der Abstand am größten, deshalb braucht man dort am wenigsten Kraft." });
  const poor = await adapter().assess({ item, rubric: item.rubric, language: "de", answer: "Weil das schöner aussieht." });
  assert.ok(good.criteriaMet.length >= 2, JSON.stringify(good));
  assert.ok(poor.criteriaMet.length <= 1, JSON.stringify(poor));
  assert.ok(good.feedback.length > 0);
});
