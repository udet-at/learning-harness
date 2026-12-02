// Maps an answer to the four grades (spec, "Prüfungslogik" step 5).
//   wrong                                         -> again
//   right, but guessed/unsure, or hint/second try -> hard
//   right and sure                                -> good
//   right, sure and fast on transfer/explanation  -> easy
const FAST_MS = 20000;
const EASY_TYPES = new Set(["transfer", "explanation", "integration"]);

export function gradeAnswer({ correct, confidence, attempts = 1, hintsUsed = 0, durationMs = Infinity, taskType }) {
  if (!correct) return "again";
  if (attempts > 1 || hintsUsed > 0 || confidence !== "sure") return "hard";
  if (EASY_TYPES.has(taskType) && durationMs < FAST_MS) return "easy";
  return "good";
}

// Explanation items: share of rubric criteria the answer met (self-assessed or by an LLM).
export function gradeRubric(criteriaMet, total) {
  if (total === 0) return "good";
  const share = criteriaMet / total;
  if (share >= 1) return "good";
  if (share >= 0.5) return "hard";
  return "again";
}

// Practice problems: no hint and no wrong step is good, otherwise hard; unsolved is again.
export function gradePractice({ solved, hintsUsed, wrongSteps }) {
  if (!solved) return "again";
  return hintsUsed === 0 && wrongSteps === 0 ? "good" : "hard";
}

// Parses a number as typed on a phone: accepts a decimal comma and surrounding spaces.
export function parseNumber(text) {
  if (typeof text === "number") return text;
  const cleaned = String(text ?? "").trim().replace(/\s+/g, "").replace(",", ".");
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(cleaned)) return NaN;
  return Number(cleaned);
}

export function numbersMatch(value, expected, tolerance = 1e-6) {
  if (!Number.isFinite(value)) return false;
  return Math.abs(value - expected) <= Math.max(tolerance, Math.abs(expected) * 1e-9);
}
