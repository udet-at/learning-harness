// Own-server adapter: the FastAPI server forwards to a model and runs the tools itself; keys stay on the server.
// POST /api/v1/courses/{course}/chat streams Server-Sent Events: text, tool, done, error.
import { readSse } from "./sse.js";

export function createServerChatAdapter({ baseUrl, token, course, fetchFn = globalThis.fetch }) {
  const api = `${baseUrl.replace(/\/+$/, "")}/api/v1`;
  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
  return {
    kind: "server",
    label: "server",
    runsCourseTools: true,
    async externalTools() {
      return []; // the server lists and runs its own tools
    },
    async send({ instruction, context, history, onText, onTool, signal }) {
      const response = await fetchFn(`${api}/courses/${encodeURIComponent(course)}/chat`, {
        method: "POST", headers, signal, body: JSON.stringify({ instruction, context, history, openItem: context.openItem }),
      });
      if (response.status === 429) throw new Error("rate_limited");
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      let text = "";
      let model;
      const toolCalls = [];
      let failure = null;
      await readSse(response, ({ event, data }) => {
        const d = JSON.parse(data || "{}");
        if (event === "text") {
          text += d.delta ?? "";
          onText?.(text);
        } else if (event === "tool") {
          toolCalls.push({ name: d.name, input: d.input });
          onTool?.(d.name, d.input);
        } else if (event === "done") {
          model = d.model;
          if (typeof d.text === "string") text = d.text;
        } else if (event === "error") failure = d.message ?? "error";
      });
      if (failure) throw new Error(failure);
      return { text, toolCalls, model };
    },
    async assess({ item, answer, rubric }) {
      const response = await fetchFn(`${api}/courses/${encodeURIComponent(course)}/assess`, {
        method: "POST", headers, body: JSON.stringify({ item: item.id, answer, rubric }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    },
  };
}
