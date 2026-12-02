// Minimal MCP client over Streamable HTTP, run in the browser: initialize, list tools, call a tool.
// The server must allow CORS for this origin (also "null" for files opened locally) and expose Mcp-Session-Id.
import { readSse } from "./sse.js";

const PROTOCOL_VERSION = "2025-06-18";

export function createMcpClient({ name, url, headers = {}, fetchFn = globalThis.fetch }) {
  let sessionId = null;
  let nextId = 1;
  let tools = null;

  async function rpc(method, params, { notification = false } = {}) {
    const body = { jsonrpc: "2.0", method, ...(params ? { params } : {}) };
    const id = notification ? undefined : nextId++;
    if (id !== undefined) body.id = id;
    const response = await fetchFn(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        ...(sessionId ? { "Mcp-Session-Id": sessionId, "MCP-Protocol-Version": PROTOCOL_VERSION } : {}),
        ...headers,
      },
      body: JSON.stringify(body),
    });
    sessionId = response.headers.get("Mcp-Session-Id") ?? sessionId;
    if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
    if (notification) return null;
    let message = null;
    if ((response.headers.get("Content-Type") ?? "").includes("text/event-stream")) {
      await readSse(response, ({ data }) => {
        try {
          const m = JSON.parse(data);
          if (m.id === id) message = m;
        } catch {
          /* ignore non-JSON events */
        }
      });
    } else {
      message = await response.json();
    }
    if (!message) throw new Error(`${name}: no answer to ${method}`);
    if (message.error) throw new Error(`${name}: ${message.error.message}`);
    return message.result;
  }

  return {
    name,
    async connect() {
      await rpc("initialize", { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "learning-harness", version: "0.1" } });
      await rpc("notifications/initialized", null, { notification: true });
      return this;
    },
    // Tools appear to the model as <server>__<tool>.
    async listTools() {
      if (!tools) {
        if (!sessionId) await this.connect();
        tools = (await rpc("tools/list", {})).tools ?? [];
      }
      const prefix = name.replace(/[^A-Za-z0-9_-]/g, "_");
      return tools.map((t) => ({
        name: `${prefix}__${t.name}`.slice(0, 64),
        description: t.description ?? "",
        parameters: t.inputSchema ?? { type: "object", properties: {} },
        run: (input) => this.callTool(t.name, input),
      }));
    },
    async callTool(tool, args) {
      if (!sessionId) await this.connect();
      const result = await rpc("tools/call", { name: tool, arguments: args ?? {} });
      const text = (result.content ?? []).filter((c) => c.type === "text").map((c) => c.text).join("\n");
      return result.structuredContent ?? text;
    },
  };
}
