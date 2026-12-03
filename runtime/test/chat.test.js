import { test } from "node:test";
import assert from "node:assert/strict";
import { createOpenAIAdapter } from "../src/chat/adapter-openai.js";
import { createServerChatAdapter } from "../src/chat/adapter-server.js";
import { createMcpClient } from "../src/chat/mcp-client.js";
import { searchContent, readHistory } from "../src/chat/course-tools.js";
import { parseAssessment } from "../src/chat/prompt.js";

const sse = (chunks, headers = {}) =>
  new Response(chunks.map((c) => (typeof c === "string" ? c : `data: ${JSON.stringify(c)}\n\n`)).join(""), { headers: { "Content-Type": "text/event-stream", ...headers } });

test("the browser adapter runs the tool loop and streams the answer", async () => {
  const bodies = [];
  const fetchFn = async (url, init) => {
    const body = JSON.parse(init.body);
    bodies.push(body);
    if (bodies.length === 1) {
      return sse([
        { choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", function: { name: "search_content", arguments: '{"te' } }] } }] },
        { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: 'xt":"Hebel"}' } }] } }] },
        "data: [DONE]\n\n",
      ]);
    }
    return sse([{ choices: [{ delta: { content: "Kraft " } }] }, { choices: [{ delta: { content: "mal Abstand." } }] }, "data: [DONE]\n\n"]);
  };
  const adapter = createOpenAIAdapter({ endpoint: "https://llm.test/v1/", model: "m", apiKey: "k", fetchFn });
  const seen = [];
  const tool = { name: "search_content", description: "", parameters: {}, run: (input) => (seen.push(input), [{ id: "k1/x" }]) };
  const streamed = [];
  const result = await adapter.send({ instruction: "i", context: {}, history: [{ role: "user", content: "?" }], tools: [tool], onText: (t) => streamed.push(t) });
  assert.equal(result.text, "Kraft mal Abstand.");
  assert.deepEqual(seen, [{ text: "Hebel" }]);
  assert.equal(bodies[1].messages.at(-1).role, "tool");
  assert.equal(streamed.at(-1), "Kraft mal Abstand.");
});

test("the server adapter reads text, tool and done events", async () => {
  const fetchFn = async () =>
    new Response('event: tool\ndata: {"name":"read_section","input":{"id":"k1/a"}}\n\nevent: text\ndata: {"delta":"Hallo"}\n\nevent: done\ndata: {"model":"x"}\n\n', { headers: { "Content-Type": "text/event-stream" } });
  const adapter = createServerChatAdapter({ baseUrl: "https://s.test", token: "t", course: "c", fetchFn });
  const r = await adapter.send({ instruction: "", context: { openItem: null }, history: [] });
  assert.equal(r.text, "Hallo");
  assert.equal(r.model, "x");
  assert.equal(r.toolCalls[0].name, "read_section");
});

test("the MCP client keeps the session id and lists tools with a server prefix", async () => {
  const sent = [];
  const fetchFn = async (url, init) => {
    const body = JSON.parse(init.body);
    sent.push({ body, session: init.headers["Mcp-Session-Id"] });
    if (body.method === "initialize") return new Response(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: {} }), { headers: { "Content-Type": "application/json", "Mcp-Session-Id": "s1" } });
    if (body.method === "notifications/initialized") return new Response(null, { status: 202 });
    if (body.method === "tools/list") return sse([{ jsonrpc: "2.0", id: body.id, result: { tools: [{ name: "search", inputSchema: { type: "object" } }] } }]);
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: { content: [{ type: "text", text: "found" }] } }), { headers: { "Content-Type": "application/json" } });
  };
  const client = createMcpClient({ name: "tavily", url: "https://mcp.test/mcp", fetchFn });
  const tools = await client.listTools();
  assert.equal(tools[0].name, "tavily__search");
  assert.equal(await tools[0].run({ q: "x" }), "found");
  assert.equal(sent.at(-1).session, "s1");
});

test("course tools search the content and trace earlier misunderstandings", () => {
  const content = {
    concepts: [{ id: "c1", title: "Drehmoment", core: "Kraft mal Abstand", misconceptions: [] }],
    chapters: [{ id: "k1", title: "Hebel", concepts: ["c1"], blocks: [{ id: "a", type: "explanation", text: "Der Abstand zur Achse zählt." }] }],
    items: [{ id: "i1", prompt: "Was dreht?", options: [{ text: "Nur die Kraft" }, { text: "Kraft mal Abstand" }] }],
  };
  assert.equal(searchContent(content, "Abstand Achse")[0].id, "k1/a");
  const events = [
    { time: "t1", type: "item.answered", data: { item: "i1", concepts: ["c1"], correct: false, answer: [0], confidence: "sure" } },
    { time: "t2", type: "chat.message", data: { role: "user", text: "Warum?", concepts: ["c1"] } },
  ];
  const history = readHistory(content, events, "c1");
  assert.deepEqual(history[0].chosen, ["Nur die Kraft"]);
  assert.equal(history[1].text, "Warum?");
});

test("AI assessments only keep known criteria", () => {
  const r = parseAssessment('Sure: {"criteriaMet": ["a", "zz"], "feedback": "gut"}', [{ id: "a" }, { id: "b" }]);
  assert.deepEqual(r.criteriaMet, ["a"]);
});

test("each page has its own conversation, rebuilt from the log; the context stays complete", async () => {
  const { createChat } = await import("../src/chat/chat.js");
  const content = { course: { id: "c", language: "de" }, concepts: [], chapters: [{ id: "k1", title: "K1", concepts: [], blocks: [{ id: "b1", type: "explanation", text: "x" }] }], items: [], contexts: [] };
  const logged = [];
  const ctx = {
    content, settings: {}, state: { units: new Map(), due: [], completedChapters: new Set() }, openItem: null,
    events: [{ type: "chat.message", data: { page: "k1/b1", role: "user", text: "alt" } }, { type: "chat.message", data: { page: "k1/b1", role: "assistant", text: "antwort" } }],
    log: async (type, data) => logged.push({ type, data }),
  };
  const sent = [];
  const adapter = { runsCourseTools: true, externalTools: async () => [], send: async (req) => (sent.push(req), { text: `re: ${req.history.at(-1).content}` }) };
  const chat = createChat(ctx, adapter);
  assert.equal(chat.historyFor("k1/b1").length, 2, "history comes back from the log");
  ctx.page = "item:x";
  ctx.currentSection = { chapter: "k1", block: "b1" };
  await chat.send("frage zur aufgabe");
  assert.deepEqual(sent[0].history.map((m) => m.content), ["frage zur aufgabe"], "no other page's history");
  assert.ok(sent[0].context.section, "the context still has the section");
  ctx.page = "k1/b1";
  await chat.send("neu");
  assert.deepEqual(sent[1].history.map((m) => m.content), ["alt", "antwort", "neu"]);
  assert.ok(logged.every((e) => e.data.page), "every message is logged with its page");
});

test("a session-only key is kept out of localStorage", async () => {
  const { saveLlmSettings, loadLlmSettings } = await import("../src/chat/chat.js");
  const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k), m }; };
  const local = mem(), session = mem();
  saveLlmSettings({ endpoint: "e", model: "m", apiKey: "secret", sessionOnly: true }, local, session);
  assert.ok(![...local.m.values()].some((v) => v.includes("secret")), "not in localStorage");
  assert.equal(loadLlmSettings(local, session).apiKey, "secret");
  assert.equal(loadLlmSettings(local, mem()).apiKey, "", "a new session has no key");
  saveLlmSettings({ endpoint: "e", model: "m", apiKey: "k2" }, local, session);
  assert.equal(loadLlmSettings(local, session).apiKey, "k2");
});
