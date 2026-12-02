// Teaching instruction and context, built the same way for every adapter.
import { blockText } from "./course-tools.js";

const DAY = 86400000;

export function buildInstruction({ language, bridgeLanguage, dual }) {
  return [
    "You are the learning companion inside an interactive course. Your job is understanding, not terminology.",
    `Always answer in the course language (${language}).`,
    "Explain function, cause and effect and how things connect. Ask back to find out what the learner thinks, and use examples from changing contexts.",
    "Technical terms are secondary: never make a term the point of an answer.",
    "Use the learner state in the context: address recurring misconceptions directly, and build on what is already solid.",
    "Speak to the course's audience (context.course.audience): its age, prior knowledge and register decide your words and examples.",
    "Mark clearly when a statement goes beyond the course content. Back web results with their sources.",
    "Use the course tools to look things up beyond the current section, and read_history when a misunderstanding seems to have a history.",
    "If an exam item is open (openItem in the context), give only hints that help thinking. Never give the solution or say which option is right.",
    "Keep answers short enough for a phone screen. Use plain text with simple Markdown (paragraphs, lists, bold).",
    dual && bridgeLanguage ? `Dual mode: put the ${bridgeLanguage} technical terms in brackets after the local ones, and explain ${bridgeLanguage} quotes when they help.` : "",
  ].filter(Boolean).join("\n");
}

export function buildContext(ctx, now = Date.now()) {
  const { content, state } = ctx;
  const where = ctx.currentSection;
  const chapter = content.chapters.find((c) => c.id === where?.chapter);
  const block = chapter?.blocks.find((b) => b.id === where?.block);
  const conceptIds = new Set([...(chapter?.concepts ?? []), ...(ctx.openItem?.concepts ?? [])]);
  const concepts = content.concepts.filter((c) => conceptIds.has(c.id)).map((c) => {
    const u = state.units.get(c.id);
    const recurring = Object.entries(u?.misconceptions ?? {}).filter(([, n]) => n >= 2).map(([id]) => (c.misconceptions ?? []).find((m) => m.id === id)?.text ?? id);
    return {
      id: c.id,
      title: c.title,
      core: c.core,
      misconceptions: (c.misconceptions ?? []).map((m) => m.text),
      learner: u?.card
        ? { introduced: u.introduced, stabilityDays: Math.round(u.card.stability * 10) / 10, dueInDays: Math.round(((u.due - now) / DAY) * 10) / 10, lastGrades: u.history.slice(-3).map((h) => h.grade), recurringMisconceptions: recurring }
        : { introduced: false },
    };
  });
  const earlier = ctx.events
    .filter((e) => e.type === "chat.message" && e.data.role === "user" && e.session !== ctx.session && (e.data.concepts ?? []).some((c) => conceptIds.has(c)))
    .slice(-5)
    .map((e) => `${e.time.slice(0, 10)}: ${e.data.text.slice(0, 160)}`);
  return {
    course: { title: content.course.title, goal: content.course.goal, language: content.course.language, audience: content.course.audience },
    section: block ? { id: `${chapter.id}/${block.id}`, title: [chapter.title, block.title].filter(Boolean).join(": "), text: blockText(block, content) } : null,
    concepts,
    openItem: ctx.openItem ? { prompt: ctx.openItem.prompt, taskType: ctx.openItem.taskType } : null,
    earlierQuestions: earlier,
  };
}

// For adapters without a separate system channel: instruction and context as one leading text.
export function systemText(instruction, context) {
  return `${instruction}\n\nContext (JSON):\n${JSON.stringify(context)}`;
}

export const ASSESS_INSTRUCTION =
  "You grade a learner's own-words explanation against criteria about the mechanism. Terminology does not count, only whether the idea is there. " +
  'Answer with JSON only: {"criteriaMet": [ids of criteria the answer clearly contains], "feedback": "two or three sentences in the course language about the mechanism, what is there and what is missing"}.';

export function assessInput({ item, answer, rubric }, language) {
  return `${ASSESS_INSTRUCTION}\nCourse language: ${language}\nQuestion: ${item.prompt}\nModel answer: ${item.modelAnswer ?? ""}\nCriteria: ${JSON.stringify(rubric)}\nLearner's answer: ${answer}`;
}

export function parseAssessment(text, rubric) {
  const match = String(text).match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    const value = JSON.parse(match[0]);
    const ids = new Set(rubric.map((r) => r.id));
    return { criteriaMet: (value.criteriaMet ?? []).filter((id) => ids.has(id)), feedback: String(value.feedback ?? "") };
  } catch {
    return null;
  }
}
