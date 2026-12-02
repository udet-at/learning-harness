// Chat panel: opens over the current screen, so the section being read stays the chat's context.
import { h, clear } from "./dom.js";
import { renderMarkdown } from "./markdown.js";

export function openChatPanel(ctx) {
  const { t } = ctx;
  const chat = ctx.llm;
  const list = h("div", { class: "chat-messages" });
  const input = h("textarea", { rows: 2, placeholder: t.chatPlaceholder, "aria-label": t.chatPlaceholder });
  const sendBtn = h("button", { class: "primary" }, t.send);
  const status = h("p", { class: "muted small" });
  const close = () => {
    controller?.abort();
    panel.remove();
    document.body.classList.remove("chat-open");
  };
  const panel = h("div", { class: "chat-panel", role: "dialog", "aria-label": t.chat },
    h("div", { class: "chat-head" }, h("strong", {}, t.chat), h("span", { class: "muted small" }, chat.adapter.label), h("button", { class: "icon", "aria-label": t.close, onclick: close }, "✕")),
    ctx.openItem ? h("p", { class: "banner small" }, t.chatExamMode) : null,
    list, status, h("div", { class: "row chat-input" }, input, sendBtn));
  let controller = null;

  const bubble = (role, text) => h("div", { class: `bubble ${role}`, html: renderMarkdown(text) });
  for (const m of chat.history) list.append(bubble(m.role, m.content));
  if (!chat.history.length) list.append(h("p", { class: "muted" }, t.chatIntro));

  const send = async () => {
    const text = input.value.trim();
    if (!text || controller) return;
    input.value = "";
    list.append(bubble("user", text));
    const answer = bubble("assistant", "…");
    list.append(answer);
    list.scrollTop = list.scrollHeight;
    sendBtn.disabled = true;
    controller = new AbortController();
    try {
      const result = await chat.send(text, {
        signal: controller.signal,
        onText: (full) => {
          answer.innerHTML = renderMarkdown(full);
          list.scrollTop = list.scrollHeight;
        },
        onTool: (name) => (status.textContent = `${t.chatTool}: ${name}`),
      });
      answer.innerHTML = renderMarkdown(result.text || "…");
      status.textContent = result.model ? `${t.chatModel}: ${result.model}` : "";
    } catch (error) {
      answer.remove();
      status.textContent = error.message === "rate_limited" ? t.chatRateLimited : `${t.chatError}: ${error.message}`;
      input.value = text;
    } finally {
      controller = null;
      sendBtn.disabled = false;
    }
  };
  sendBtn.addEventListener("click", send);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  });
  document.body.classList.add("chat-open");
  document.body.append(panel);
  input.focus({ preventScroll: true });
}

// Settings form for the browser adapter: endpoint, model, key and remote MCP servers.
export function llmSettingsForm(ctx, { settings, onSave, onSkip, test }) {
  const { t } = ctx;
  const s = settings ?? { endpoint: "", model: "", apiKey: "", mcpServers: [] };
  const field = (label, value, type = "text", placeholder = "") => {
    const input = h("input", { type, value: value ?? "", placeholder, autocomplete: "off" });
    return { input, el: h("label", { class: "field" }, h("span", {}, label), input) };
  };
  const endpoint = field(t.llmEndpoint, s.endpoint, "url", "https://…/v1");
  const model = field(t.llmModel, s.model);
  const key = field(t.llmKey, s.apiKey, "password");
  const servers = h("div");
  const addServer = (srv = {}) => {
    const name = h("input", { type: "text", value: srv.name ?? "", placeholder: "Name" });
    const url = h("input", { type: "url", value: srv.url ?? "", placeholder: "https://…/mcp" });
    const auth = h("input", { type: "password", value: srv.authorization ?? "", placeholder: "Authorization (optional)" });
    const row = h("div", { class: "mcp-row" }, name, url, auth, h("button", { onclick: () => row.remove() }, "✕"));
    row.read = () => ({ name: name.value.trim(), url: url.value.trim(), authorization: auth.value.trim() || undefined });
    servers.append(row);
  };
  (s.mcpServers ?? []).forEach(addServer);
  const results = h("ul", { class: "small" });
  const read = () => ({
    endpoint: endpoint.input.value.trim(), model: model.input.value.trim(), apiKey: key.input.value.trim(),
    mcpServers: [...servers.children].map((r) => r.read()).filter((x) => x.url),
  });
  return h("div", { class: "llm-form" },
    endpoint.el, model.el, key.el,
    h("p", { class: "muted small" }, t.llmKeyNote),
    h("h3", {}, t.mcpServers), servers,
    h("button", { class: "link", onclick: () => addServer() }, t.addServer),
    h("p", { class: "muted small" }, t.corsNote),
    results,
    h("div", { class: "row" },
      h("button", { onclick: async () => {
        clear(results).append(h("li", {}, "…"));
        const out = await test(read());
        clear(results).append(...out.map((r) => h("li", { class: r.ok ? "" : "warn-text" }, `${r.ok ? "✓" : "✗"} ${r.name}${r.info ? `: ${r.info}` : ""}${r.error ? `: ${r.error}` : ""}`)));
      } }, t.test),
      h("button", { class: "primary", onclick: () => onSave(read()) }, t.save),
      onSkip ? h("button", { onclick: onSkip }, t.withoutChat) : null));
}
