// The learning chat: one narrow interface in front of three adapters (Claude, browser endpoint, own server).
// Every message is logged as chat.message so later conversations can trace misunderstandings.
import { ulid } from "../ulid.js";
import { courseTools } from "./course-tools.js";
import { buildInstruction, buildContext } from "./prompt.js";
import { createClaudeChatAdapter } from "./adapter-claude.js";
import { createServerChatAdapter } from "./adapter-server.js";
import { createOpenAIAdapter } from "./adapter-openai.js";
import { createBrowserAdapter } from "./adapter-anthropic.js";

const SETTINGS_KEY = "learning-harness:llm";
const HISTORY_TURNS = 12;

// The API key is stored on this device in plain text (localStorage) unless the learner picks
// "this session only": then it lives in sessionStorage and is gone when the tab closes.
const SESSION_KEY = "learning-harness:llm-key";

export function loadLlmSettings(kv = globalThis.localStorage, session = globalThis.sessionStorage) {
  try {
    const settings = JSON.parse(kv?.getItem(SETTINGS_KEY) ?? "null");
    if (settings?.sessionOnly) settings.apiKey = session?.getItem(SESSION_KEY) ?? "";
    return settings;
  } catch {
    return null;
  }
}

export function saveLlmSettings(settings, kv = globalThis.localStorage, session = globalThis.sessionStorage) {
  try {
    if (!settings) {
      kv?.removeItem(SETTINGS_KEY);
      session?.removeItem(SESSION_KEY);
    } else if (settings.sessionOnly) {
      session?.setItem(SESSION_KEY, settings.apiKey ?? "");
      kv?.setItem(SETTINGS_KEY, JSON.stringify({ ...settings, apiKey: "" }));
    } else {
      session?.removeItem(SESSION_KEY);
      kv?.setItem(SETTINGS_KEY, JSON.stringify(settings));
    }
  } catch {
    /* storage unavailable */
  }
}

// Claude when running inside Claude, else the own server when the link carried a token, else the browser
// endpoint from the settings. null means the reduced mode without a language model.
export async function selectChatAdapter({ course, store, serverUrl, token, settings = loadLlmSettings() }) {
  if (store?.kind === "claude") {
    const claude = await createClaudeChatAdapter().catch(() => null);
    if (claude) return claude;
  }
  if (store?.kind === "server" && token && serverUrl) return createServerChatAdapter({ baseUrl: serverUrl, token, course });
  if (settings?.endpoint && settings?.model) return browserAdapter(settings);
  return null;
}

// One conversation per page (a chapter section, an item, a screen): the learner sees and the model gets only
// that page's history, while the context (course, learning state, current section) is always complete.
// Histories are rebuilt from the log, so a page shows its conversation again after a reload.
export function createChat(ctx, adapter) {
  const chatId = ulid();
  const histories = new Map();
  for (const e of ctx.events ?? []) {
    if (e.type !== "chat.message" || !e.data.page) continue;
    if (!histories.has(e.data.page)) histories.set(e.data.page, []);
    histories.get(e.data.page).push({ role: e.data.role, content: e.data.text });
  }
  const historyFor = (page = ctx.page ?? "home") => {
    if (!histories.has(page)) histories.set(page, []);
    return histories.get(page);
  };
  let external = null;

  const conceptsNow = () => {
    const chapter = ctx.content.chapters.find((c) => c.id === ctx.currentSection?.chapter);
    return [...new Set([...(chapter?.concepts ?? []), ...(ctx.openItem?.concepts ?? [])])];
  };
  const section = () => (ctx.currentSection ? `${ctx.currentSection.chapter}/${ctx.currentSection.block}` : undefined);

  return {
    adapter,
    historyFor,
    async send(text, { onText, onTool, signal } = {}) {
      const concepts = conceptsNow();
      const page = ctx.page ?? "home";
      const history = historyFor(page);
      await ctx.log("chat.message", { chat: chatId, page, role: "user", text, section: section(), concepts, openItem: ctx.openItem?.id });
      history.push({ role: "user", content: text });
      external ??= await adapter.externalTools().catch(() => []);
      const tools = adapter.runsCourseTools ? [] : [...courseTools(ctx), ...external];
      const course = ctx.content.course;
      try {
        const result = await adapter.send({
          instruction: buildInstruction({ language: course.language, bridgeLanguage: course.bridgeLanguage, dual: ctx.settings.dual }),
          context: buildContext(ctx),
          history: history.slice(-HISTORY_TURNS),
          tools,
          onText,
          onTool,
          signal,
        });
        history.push({ role: "assistant", content: result.text });
        await ctx.log("chat.message", { chat: chatId, page, role: "assistant", text: result.text, section: section(), concepts, toolCalls: result.toolCalls, model: result.model });
        return result;
      } catch (error) {
        history.pop();
        throw error;
      }
    },
    // AI grading of explanation items; the learner can disagree, their self-assessment counts.
    async assess({ item, answer, rubric }) {
      return adapter.assess({ item, answer, rubric, language: ctx.content.course.language });
    },
  };
}

// Browser endpoint: Anthropic's native API when the endpoint is api.anthropic.com, otherwise OpenAI-compatible.
export function browserAdapter(settings) {
  return createBrowserAdapter(settings, createOpenAIAdapter);
}
