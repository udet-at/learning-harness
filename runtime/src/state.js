// Derives learning state from the event log. Nothing here is stored; it is recomputed at every start.
import { compareEvents } from "./events.js";
import { review } from "./fsrs.js";

const DAY = 86400000;
const CHAT_SIGNAL_MESSAGES = 3; // learner messages about a concept since its last review
const RECHECK_DAYS = [1, 7]; // after a confident error (hypercorrection: those errors tend to return)

// Maps old concept ids to their successors (content.concepts[].replaces).
function successorMap(content) {
  const map = new Map();
  for (const c of content.concepts ?? []) for (const old of c.replaces ?? []) map.set(old, c.id);
  for (const s of content.skills ?? []) for (const old of s.replaces ?? []) map.set(old, s.id);
  return map;
}

function emptyUnit() {
  return { card: null, history: [], misconceptions: {}, rechecks: [], chatSinceReview: 0, lastChat: null, introduced: false };
}

export function deriveState(events, content, now = Date.now()) {
  const known = new Set([...(content.concepts ?? []).map((c) => c.id), ...(content.skills ?? []).map((s) => s.id)]);
  const successors = successorMap(content);
  const resolve = (id) => {
    let current = id;
    for (let i = 0; i < 10 && successors.has(current); i++) current = successors.get(current);
    return known.has(current) ? current : null; // removed units are ignored, their events stay in the log
  };

  const units = new Map();
  const unit = (id) => {
    if (!units.has(id)) units.set(id, emptyUnit());
    return units.get(id);
  };
  const state = { bookmark: null, completedChapters: new Set(), units };

  const grade = (ids, data, time) => {
    for (const raw of ids) {
      const id = resolve(raw);
      if (!id) continue;
      const u = unit(id);
      u.card = review(u.card, data.grade, time);
      u.introduced = true;
      u.chatSinceReview = 0;
      u.history.push({ time, item: data.item, context: data.context, taskType: data.taskType, grade: data.grade });
      if (data.misconception) u.misconceptions[data.misconception] = (u.misconceptions[data.misconception] ?? 0) + 1;
      if (data.correct === false && data.confidence === "sure") {
        u.rechecks = RECHECK_DAYS.map((d) => time + d * DAY);
      } else {
        u.rechecks = u.rechecks.filter((t) => t > time);
      }
    }
  };

  for (const e of [...events].sort(compareEvents)) {
    const time = Date.parse(e.time);
    const d = e.data ?? {};
    switch (e.type) {
      case "block.opened":
        state.bookmark = { chapter: d.chapter, block: d.block };
        break;
      case "chapter.completed":
        state.completedChapters.add(d.chapter);
        break;
      case "item.answered":
      case "explanation.self_assessed":
        if (!d.pretest && d.grade) grade(d.concepts ?? [], d, time);
        break;
      case "practice.completed":
        if (d.grade) grade([d.skill], d, time);
        break;
      case "concept.reset": {
        const id = resolve(d.concept);
        if (id) units.set(id, emptyUnit());
        break;
      }
      case "chat.message":
        if (d.role === "user") {
          for (const raw of d.concepts ?? []) {
            const id = resolve(raw);
            if (!id) continue;
            const u = unit(id);
            u.chatSinceReview++;
            u.lastChat = time;
          }
        }
        break;
      default:
        break; // unknown types are skipped so older runtimes can read newer logs
    }
  }

  // Effective due date: FSRS due, pulled forward by rechecks and by the chat signal.
  for (const u of units.values()) {
    if (!u.card) continue;
    let due = u.card.due;
    const recheck = u.rechecks.find((t) => t > u.card.lastReview);
    if (recheck) due = Math.min(due, recheck);
    if (u.chatSinceReview >= CHAT_SIGNAL_MESSAGES && u.lastChat) due = Math.min(due, u.lastChat + DAY);
    u.due = due;
  }
  state.due = [...units.entries()]
    .filter(([, u]) => u.introduced && u.due <= now)
    .sort((a, b) => a[1].due - b[1].due)
    .map(([id]) => id);
  return state;
}
