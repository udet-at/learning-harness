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
  return problems;
}

// Canonical order: by time, then by id.
export function compareEvents(a, b) {
  if (a.time < b.time) return -1;
  if (a.time > b.time) return 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}
