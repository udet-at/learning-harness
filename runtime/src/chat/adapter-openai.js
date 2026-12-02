// Browser adapter: an OpenAI-compatible endpoint (POST {endpoint}/chat/completions with streaming and tools),
// external tools from remote MCP servers. Endpoint, model and key are stored only on this device.
import { readSse } from "./sse.js";
import { createMcpClient } from "./mcp-client.js";
import { systemText, assessInput, parseAssessment } from "./prompt.js";

const MAX_ROUNDS = 5;

export function createOpenAIAdapter({ endpoint, model, apiKey, mcpServers = [], fetchFn = globalThis.fetch }) {
  const base = endpoint.replace(/\/+$/, "");
  const headers = { "Content-Type": "application/json", ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) };
  const clients = mcpServers.filter((s) => s.url).map((s) => createMcpClient({ name: s.name || new URL(s.url).hostname, url: s.url, headers: s.authorization ? { Authorization: s.authorization } : {}, fetchFn }));

  async function complete(body, { onText, signal } = {}) {
    const response = await fetchFn(`${base}/chat/completions`, { method: "POST", headers, body: JSON.stringify({ model, ...body }), signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${(await response.text()).slice(0, 200)}`);
    if (!body.stream) return (await response.json()).choices?.[0]?.message ?? {};
    let text = "";
    const calls = [];
    await readSse(response, ({ data }) => {
      if (data === "[DONE]") return;
      const delta = JSON.parse(data).choices?.[0]?.delta ?? {};
      if (delta.content) {
        text += delta.content;
        onText?.(text);
      }
      for (const c of delta.tool_calls ?? []) {
        const slot = (calls[c.index ?? calls.length] ??= { id: "", type: "function", function: { name: "", arguments: "" } });
        if (c.id) slot.id = c.id;
        if (c.function?.name) slot.function.name += c.function.name;
        if (c.function?.arguments) slot.function.arguments += c.function.arguments;
      }
    });
    return { content: text, tool_calls: calls.filter(Boolean) };
  }

  return {
    kind: "browser",
    label: `${model} @ ${new URL(base).hostname}`,
    async externalTools() {
      const lists = await Promise.all(clients.map((c) => c.listTools().catch(() => [])));
      return lists.flat();
    },
    async send({ instruction, context, history, tools, onText, onTool, signal }) {
      const byName = new Map(tools.map((t) => [t.name, t]));
      const messages = [{ role: "system", content: systemText(instruction, context) }, ...history];
      const toolCalls = [];
      for (let round = 0; round < MAX_ROUNDS; round++) {
        const message = await complete(
          { stream: true, messages, ...(tools.length ? { tools: tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } })) } : {}) },
          { onText, signal },
        );
        if (!message.tool_calls?.length) return { text: message.content ?? "", toolCalls, model };
        messages.push({ role: "assistant", content: message.content || null, tool_calls: message.tool_calls });
        for (const call of message.tool_calls) {
          let input = {};
          try {
            input = JSON.parse(call.function.arguments || "{}");
          } catch {
            /* keep empty input */
          }
          onTool?.(call.function.name, input);
          let output;
          try {
            output = await byName.get(call.function.name)?.run(input) ?? { error: "unknown tool" };
          } catch (error) {
            output = { error: error.message };
          }
          toolCalls.push({ name: call.function.name, input });
          messages.push({ role: "tool", tool_call_id: call.id, content: typeof output === "string" ? output : JSON.stringify(output) });
        }
      }
      return { text: "", toolCalls, model, truncated: true };
    },
    async assess(request) {
      const message = await complete({ messages: [{ role: "user", content: assessInput(request, request.language) }] });
      return parseAssessment(message.content ?? "", request.rubric);
    },
    // Checks endpoint and every MCP server; returns a list of { name, ok, error }.
    async test() {
      const results = [];
      try {
        await complete({ messages: [{ role: "user", content: "ping" }], max_tokens: 1 });
        results.push({ name: base, ok: true });
      } catch (error) {
        results.push({ name: base, ok: false, error: error.message.includes("Failed to fetch") ? "not reachable or CORS not allowed" : error.message });
      }
      for (const c of clients) {
        try {
          const n = (await c.listTools()).length;
          results.push({ name: c.name, ok: true, info: `${n} tools` });
        } catch (error) {
          results.push({ name: c.name, ok: false, error: error.message.includes("Failed to fetch") ? "not reachable, CORS or Mcp-Session-Id header not allowed" : error.message });
        }
      }
      return results;
    },
  };
}
