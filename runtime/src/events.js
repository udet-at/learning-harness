// Event envelope: creation, validation and ordering. Field names follow schemas/event.schema.json.
import { ulid, ULID_PATTERN } from "./ulid.js";

export const KNOWN_TYPES = new Set([
  "session.started",
  "session.ended",
  "block.opened",
  "chapter.completed",
  "item.answered",
  "explanation.self_assessed",
  "practice.step",
  "practice.completed",
  "concept.reset",
  "log.imported",
  "chat.message",
  "event.voided", // data: { target: <event id>, reason? } — corrections without rewriting the log
]);

// What deriving the learning state relies on, per known type. Other fields are allowed (forward compatible).
// Mirrors the allOf rules in schemas/event.schema.json.
const GRADES = ["again", "hard", "good", "easy"];
const CONFIDENCE = ["sure", "unsure", "guessed"];
const str = (v) => typeof v === "string" && v.length > 0;
const DATA_RULES = {
  "block.opened": { chapter: str, block: str },
  "chapter.completed": { chapter: str },
  "item.answered": { item: str, concepts: (v) => Array.isArray(v) && v.length > 0 && v.every(str), correct: (v) => typeof v === "boolean" },
  "explanation.self_assessed": { item: str, concepts: (v) => Array.isArray(v) && v.length > 0 && v.every(str) },
  "practice.step": { skill: str, correct: (v) => typeof v === "boolean" },
  "practice.completed": { skill: str },
  "concept.reset": { concept: str },
  "chat.message": { role: (v) => v === "user" || v === "assistant", text: (v) => typeof v === "string" },
  "event.voided": { target: (v) => typeof v === "string" && ULID_PATTERN.test(v) },
};
const OPTIONAL_RULES = {
  grade: (v) => GRADES.includes(v),
  confidence: (v) => CONFIDENCE.includes(v),
  pretest: (v) => typeof v === "boolean",
  mastered: (v) => typeof v === "boolean",
};
const GRADED = new Set(["item.answered", "explanation.self_assessed"]);

const TYPE_PATTERN = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;
const ENVELOPE_KEYS = new Set(["v", "id", "time", "course", "courseVersion", "device", "session", "type", "data"]);

export function createEvent({ course, courseVersion, device, session, type, data = {}, now = new Date() }) {
  const event = { v: 1, id: ulid(now.getTime()), time: now.toISOString(), course, type, data };
  if (courseVersion) event.courseVersion = courseVersion;
  if (device) event.device = device;
  if (session) event.session = session;
  const problems = validateEvent(event);
  if (problems.length) throw new Error(`Invalid event: ${problems.join("; ")}`);
  return event;
}

// Returns a list of problems; an empty list means the envelope is valid.
export function validateEvent(event) {
  const problems = [];
  if (event === null || typeof event !== "object" || Array.isArray(event)) return ["event must be an object"];
  for (const key of Object.keys(event)) if (!ENVELOPE_KEYS.has(key)) problems.push(`unknown field "${key}"`);
  if (event.v !== 1) problems.push("v must be 1");
  if (typeof event.id !== "string" || !ULID_PATTERN.test(event.id)) problems.push("id must be a ULID");
  if (typeof event.time !== "string" || Number.isNaN(Date.parse(event.time))) problems.push("time must be an ISO 8601 date-time");
  if (typeof event.course !== "string" || event.course.length === 0 || event.course.length > 128) problems.push("course must be a non-empty string");
  if (typeof event.type !== "string" || !TYPE_PATTERN.test(event.type)) problems.push("type must look like 'area.action'");
  if (event.data === null || typeof event.data !== "object" || Array.isArray(event.data)) problems.push("data must be an object");
  for (const key of ["courseVersion", "device", "session"]) {
    if (key in event && typeof event[key] !== "string") problems.push(`${key} must be a string`);
  }
  if (!problems.length) problems.push(...validateData(event.type, event.data));
  return problems;
}

// Known types must carry the fields the learning state is derived from; unknown types are opaque.
export function validateData(type, data) {
  const rules = DATA_RULES[type];
  if (!rules) return [];
  const problems = [];
  for (const [key, ok] of Object.entries(rules)) if (!ok(data[key])) problems.push(`${type}: data.${key} missing or invalid`);
  for (const [key, ok] of Object.entries(OPTIONAL_RULES)) if (key in data && data[key] !== undefined && !ok(data[key])) problems.push(`${type}: data.${key} invalid`);
  if (GRADED.has(type) && !data.pretest && !GRADES.includes(data.grade)) problems.push(`${type}: data.grade required unless pretest`);
  return problems;
}

// Canonical order: by time, then by id.
export function compareEvents(a, b) {
  if (a.time < b.time) return -1;
  if (a.time > b.time) return 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}
