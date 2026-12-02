// Learning log file: NDJSON with one header line, then one event per line ("learning-log/1").
import { validateEvent, compareEvents } from "./events.js";

export const LOG_FORMAT = "learning-log/1";

export function serializeLog(course, events, now = new Date()) {
  const sorted = [...events].sort(compareEvents);
  const header = { format: LOG_FORMAT, course, exportedAt: now.toISOString(), count: sorted.length };
  return [header, ...sorted].map((line) => JSON.stringify(line)).join("\n") + "\n";
}

// Parses a log file. Invalid event lines are reported, not silently dropped.
export function parseLog(text, expectedCourse) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== "");
  if (lines.length === 0) throw new Error("empty log file");
  const header = JSON.parse(lines[0]);
  if (header.format !== LOG_FORMAT) throw new Error(`unsupported format "${header.format}"`);
  if (expectedCourse && header.course !== expectedCourse) {
    throw new Error(`log is for course "${header.course}", expected "${expectedCourse}"`);
  }
  const events = [];
  const rejected = [];
  lines.slice(1).forEach((line, i) => {
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      rejected.push({ line: i + 2, problems: ["not valid JSON"] });
      return;
    }
    const problems = validateEvent(event);
    if (problems.length || event.course !== header.course) {
      rejected.push({ line: i + 2, problems: problems.length ? problems : ["course mismatch"] });
    } else {
      events.push(event);
    }
  });
  return { header, events, rejected };
}
