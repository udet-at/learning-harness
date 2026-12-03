// Learning chat, inline below the screen's content: no overlay, no bubbles, only as tall as its content.
// One element per app, moved below whatever screen is shown, so a running answer survives navigation.
import { h, clear } from "./dom.js";
import { renderMarkdown } from "./markdown.js";

export function chatSection(ctx) {
  if (ctx.chatEl) return ctx.chatEl;
  const { t } = ctx;
  const chat = ctx.llm;
  const log = h("div", { class: "chat-log" });
  const input = h("textarea", { rows: 1, enterkeyhint: "enter", placeholder: t.chatPlaceholder, "aria-label": t.chatPlaceholder });
  const sendBtn = h("button", { class: "primary" }, t.send);
  const status = h("p", { class: "muted small chat-status" });
  const exam = h("p", { class: "muted small chat-exam", hidden: true }, t.chatExamMode);
  // On wide screens the chat can be docked as a sidebar; the choice is remembered on this device.
  const DOCK_KEY = "learning-harness:chat-docked";
  const dockBtn = h("button", { class: "link chat-dock" });
  const setDocked = (on) => {
    document.body.classList.toggle("chat-docked", on);
    dockBtn.textContent = on ? t.chatUndock : t.chatDock;
    try { localStorage.setItem(DOCK_KEY, on ? "1" : ""); } catch {}
    ctx.placeChat?.();
  };
  dockBtn.addEventListener("click", () => setDocked(!document.body.classList.contains("chat-docked")));
  let docked = false;
  try { docked = localStorage.getItem(DOCK_KEY) === "1"; } catch {}
  document.body.classList.toggle("chat-docked", docked);
  dockBtn.textContent = docked ? t.chatUndock : t.chatDock;
  const el = h("section", { class: "chat-inline", "aria-label": t.chat },
    h("div", { class: "chat-title" }, h("strong", {}, `💬 ${t.chat}`), " ", h("span", { class: "muted small" }, chat.adapter.label), dockBtn),
    log, exam, h("div", { class: "chat-input" }, input, sendBtn), status);
  let controller = null;
  let el_refresh = null;

  const entry = (role, text) =>
    role === "user"
      ? h("p", { class: "chat-q" }, h("span", { class: "muted" }, `${t.you}: `), text)
      : h("div", { class: "chat-a prose", html: renderMarkdown(text) });
  // Shows the conversation of the page that is open now.
  el_refresh = () => {
    clear(log);
    for (const m of chat.historyFor(ctx.page)) log.append(entry(m.role, m.content));
    status.textContent = "";
  };

  // grows with the text, never taller than needed
  const fit = () => {
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight + 2, 200)}px`;
  };
  input.addEventListener("input", fit);
  input.addEventListener("focus", () => (exam.hidden = !ctx.openItem));

  const send = async () => {
    const text = input.value.trim();
    if (!text || controller) return;
    input.value = "";
    fit();
    exam.hidden = !ctx.openItem;
    log.append(entry("user", text));
    const answer = entry("assistant", "…");
    log.append(answer);
    sendBtn.disabled = true;
    controller = new AbortController();
    try {
      const result = await chat.send(text, {
        signal: controller.signal,
        onText: (full) => (answer.innerHTML = renderMarkdown(full)),
        onTool: (name) => (status.textContent = `${t.chatTool}: ${name}`),
      });
      answer.innerHTML = renderMarkdown(result.text || "…");
      status.textContent = "";
    } catch (error) {
      answer.remove();
      status.textContent = error.message === "rate_limited" ? t.chatRateLimited : `${t.chatError}: ${error.message}`;
      input.value = text;
      fit();
    } finally {
      controller = null;
      sendBtn.disabled = false;
    }
  };
  sendBtn.addEventListener("click", send);
  input.addEventListener("keydown", (e) => {
    // On phones and tablets Enter makes a new line and the button sends; with a keyboard Enter sends, Shift+Enter breaks.
    const touch = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
    if (e.key === "Enter" && !e.shiftKey && !touch && !e.isComposing) {
      e.preventDefault();
      send();
    }
  });
  el.focusInput = () => {
    el.scrollIntoView({ behavior: "smooth", block: "nearest" });
    input.focus({ preventScroll: true });
  };
  el.refresh = () => el_refresh();
  el.refresh();
  ctx.chatEl = el;
  return el;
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
  const sessionOnly = h("input", { type: "checkbox", checked: Boolean(s.sessionOnly) });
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
    endpoint: endpoint.input.value.trim(), model: model.input.value.trim(), apiKey: key.input.value.trim(), sessionOnly: sessionOnly.checked,
    mcpServers: [...servers.children].map((r) => r.read()).filter((x) => x.url),
  });
  return h("div", { class: "llm-form" },
    endpoint.el, model.el, key.el,
    h("label", { class: "check small" }, sessionOnly, " ", t.llmSessionOnly),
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
