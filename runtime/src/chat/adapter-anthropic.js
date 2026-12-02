// Browser adapter for the Anthropic Messages API, called directly from the page.
// Anthropic's OpenAI-compatible endpoint refuses browser origins (CORS), the native API allows them with
// the anthropic-dangerous-direct-browser-access header. Same interface as the OpenAI-compatible adapter.
import { readSse } from "./sse.js";
import { createMcpClient } from "./mcp-client.js";
import { systemText, assessInput, parseAssessment } from "./prompt.js";

const MAX_ROUNDS = 5;
const VERSION = "2023-06-01";

export function isAnthropicEndpoint(endpoint) {
  try {
    return new URL(endpoint).hostname === "api.anthropic.com";
  } catch {
    return false;
  }
}

export function createAnthropicAdapter({ endpoint = "https://api.anthropic.com/v1", model, apiKey, mcpServers = [], fetchFn = globalThis.fetch }) {
  const base = endpoint.replace(/\/+$/, "");
  const headers = {
    "Content-Type": "application/json",
    "x-api-key": apiKey,
    "anthropic-version": VERSION,
    "anthropic-dangerous-direct-browser-access": "true",
  };
  const clients = mcpServers.filter((s) => s.url).map((s) => createMcpClient({ name: s.name || new URL(s.url).hostname, url: s.url, headers: s.authorization ? { Authorization: s.authorization } : {}, fetchFn }));

  // One streamed request; returns the assistant content blocks (thinking blocks kept whole for the tool loop).
  async function stream(body, { onText, signal } = {}) {
    const response = await fetchFn(`${base}/messages`, { method: "POST", headers, signal, body: JSON.stringify({ model, max_tokens: 16000, stream: true, ...body }) });
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${(await response.text()).slice(0, 200)}`);
    const blocks = [];
    let text = "";
    let stopReason = null;
    let failure = null;
    await readSse(response, ({ event, data }) => {
      const d = JSON.parse(data);
      if (event === "content_block_start") blocks[d.index] = { ...d.content_block, ...(d.content_block.type === "tool_use" ? { input: undefined, _json: "" } : {}) };
      else if (event === "content_block_delta") {
        const b = blocks[d.index];
        if (d.delta.type === "text_delta") {
          b.text += d.delta.text;
          text += d.delta.text;
          onText?.(text);
        } else if (d.delta.type === "input_json_delta") b._json += d.delta.partial_json;
        else if (d.delta.type === "thinking_delta") b.thinking += d.delta.thinking;
        else if (d.delta.type === "signature_delta") b.signature = (b.signature ?? "") + d.delta.signature;
      } else if (event === "message_delta") stopReason = d.delta?.stop_reason ?? stopReason;
      else if (event === "error") failure = d.error?.message ?? "error";
    });
    if (failure) throw new Error(failure);
    for (const b of blocks.filter(Boolean)) {
      if (b.type === "tool_use") {
        try {
          b.input = JSON.parse(b._json || "{}");
        } catch {
          b.input = {};
        }
        delete b._json;
      }
    }
    return { blocks: blocks.filter(Boolean), text, stopReason };
  }

  return {
    kind: "browser",
    label: `${model} @ Anthropic`,
    async externalTools() {
      const lists = await Promise.all(clients.map((c) => c.listTools().catch(() => [])));
      return lists.flat();
    },
    async send({ instruction, context, history, tools, onText, onTool, signal }) {
      const byName = new Map(tools.map((t) => [t.name, t]));
      const messages = history.map((m) => ({ role: m.role, content: m.content }));
      const toolDefs = tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters }));
      const toolCalls = [];
      let shown = "";
      for (let round = 0; round < MAX_ROUNDS; round++) {
        const prefix = shown ? `${shown}\n\n` : "";
        const { blocks, text, stopReason } = await stream(
          { system: systemText(instruction, context), messages, ...(toolDefs.length ? { tools: toolDefs } : {}) },
          { onText: (t) => onText?.(prefix + t), signal },
        );
        if (stopReason === "refusal") return { text: prefix + (text || "—"), toolCalls, model, refused: true };
        if (stopReason !== "tool_use") return { text: prefix + text, toolCalls, model };
        if (text) shown = prefix + text;
        messages.push({ role: "assistant", content: blocks });
        const results = [];
        for (const call of blocks.filter((b) => b.type === "tool_use")) {
          onTool?.(call.name, call.input);
          toolCalls.push({ name: call.name, input: call.input });
          let output;
          let isError = false;
          try {
            output = (await byName.get(call.name)?.run(call.input)) ?? { error: "unknown tool" };
          } catch (error) {
            output = { error: error.message };
            isError = true;
          }
          results.push({ type: "tool_result", tool_use_id: call.id, content: typeof output === "string" ? output : JSON.stringify(output), ...(isError ? { is_error: true } : {}) });
        }
        messages.push({ role: "user", content: results }); // all results of one turn in one message
      }
      return { text: shown, toolCalls, model, truncated: true };
    },
    async assess(request) {
      const { text } = await stream({ messages: [{ role: "user", content: assessInput(request, request.language) }] });
      return parseAssessment(text, request.rubric);
    },
    async test() {
      const results = [];
      try {
        const response = await fetchFn(`${base}/messages`, { method: "POST", headers, body: JSON.stringify({ model, max_tokens: 16, messages: [{ role: "user", content: "ping" }] }) });
        if (!response.ok) throw new Error(`HTTP ${response.status}: ${(await response.text()).slice(0, 160)}`);
        results.push({ name: base, ok: true, info: model });
      } catch (error) {
        results.push({ name: base, ok: false, error: error.message.includes("Failed to fetch") ? "not reachable" : error.message });
      }
      for (const c of clients) {
        try {
          results.push({ name: c.name, ok: true, info: `${(await c.listTools()).length} tools` });
        } catch (error) {
          results.push({ name: c.name, ok: false, error: error.message.includes("Failed to fetch") ? "not reachable, CORS or Mcp-Session-Id header not allowed" : error.message });
        }
      }
      return results;
    },
  };
}

// Picks the browser adapter that fits the endpoint.
export function createBrowserAdapter(settings, createOpenAI) {
  return isAnthropicEndpoint(settings.endpoint) ? createAnthropicAdapter(settings) : createOpenAI(settings);
}
