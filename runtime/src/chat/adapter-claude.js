// Claude adapter: inside a Claude artifact the page asks Claude through the viewer's account ("sample"),
// with the tools as page functions; the viewer's connectors are reached through "mcp" with their credentials.
import { systemText, assessInput, parseAssessment } from "./prompt.js";

export const PREFERRED_MODEL = "claude-opus-5-5";

export async function createClaudeChatAdapter({ claude = globalThis.claude } = {}) {
  if (!claude?.use) return null;
  const sample = await claude.use("sample");
  if (!sample) return null;
  const mcp = await claude.use("mcp").catch(() => null);
  const opts = { model: PREFERRED_MODEL, modelTier: "complex", cache: false };

  return {
    kind: "claude",
    label: "Claude",
    async externalTools() {
      if (!mcp) return [];
      try {
        const { servers } = await mcp.listTools();
        const tools = [];
        for (const s of servers.filter((x) => x.kind !== "artifact" && x.authStatus !== "needs_reauth")) {
          for (const t of s.tools) {
            const schema = await mcp.describeTool(s.server, t.name).then((d) => d.inputSchema).catch(() => ({ type: "object" }));
            tools.push({
              name: `${s.server.replace(/[^A-Za-z0-9_-]/g, "_")}__${t.name}`.slice(0, 64),
              description: t.description,
              parameters: schema,
              run: async (input) => (await mcp.callTool(s.server, t.name, input, { cache: false })).payload,
            });
          }
        }
        return tools;
      } catch {
        return [];
      }
    },
    async send({ instruction, context, history, tools, onText, onTool, signal }) {
      const toolCalls = [];
      const messages = history.map((m, i) => (i === 0 && m.role === "user" ? { ...m, content: `${systemText(instruction, context)}\n\n---\n\n${m.content}` } : m));
      if (messages[0]?.role !== "user") messages.unshift({ role: "user", content: systemText(instruction, context) });
      const result = await sample(messages, {
        ...opts,
        signal,
        onText: ({ text }) => onText?.(text),
        tools: tools.map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: t.parameters,
          execute: async (input) => {
            onTool?.(t.name, input);
            toolCalls.push({ name: t.name, input });
            return t.run(input);
          },
        })),
      });
      return { text: result.text, toolCalls, model: result.modelApplied ?? PREFERRED_MODEL, truncated: result.truncated };
    },
    async assess(request) {
      const result = await sample(assessInput(request, request.language), { ...opts });
      return parseAssessment(result.text, request.rubric);
    },
  };
}
