// FSRS-5 scheduler core (Free Spaced Repetition Scheduler, open-spaced-repetition).
// Own compact implementation instead of the ts-fsrs bundle (196 KB) to keep single-file artifacts small.
// Formulas: https://github.com/open-spaced-repetition/fsrs4anki/wiki/The-Algorithm (FSRS-5).
export const DEFAULT_WEIGHTS = [
  0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192, 1.01925, 1.9395, 0.11, 0.29605,
  2.2698, 0.2315, 2.9898, 0.51655, 0.6621,
];
const DECAY = -0.5;
const FACTOR = 19 / 81;
const DAY = 86400000;

export const GRADES = { again: 1, hard: 2, good: 3, easy: 4 };

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

export function retrievability(elapsedDays, stability) {
  return Math.pow(1 + (FACTOR * elapsedDays) / stability, DECAY);
}

export function intervalDays(stability, desiredRetention = 0.9, maximumDays = 36500) {
  const days = (stability / FACTOR) * (Math.pow(desiredRetention, 1 / DECAY) - 1);
  return clamp(Math.round(days), 1, maximumDays);
}

function initialDifficulty(w, g) {
  return clamp(w[4] - Math.exp(w[5] * (g - 1)) + 1, 1, 10);
}

function nextDifficulty(w, d, g) {
  const delta = -w[6] * (g - 3);
  const damped = d + (delta * (10 - d)) / 9;
  return clamp(w[7] * initialDifficulty(w, 4) + (1 - w[7]) * damped, 1, 10);
}

function recallStability(w, d, s, r, g) {
  const hardPenalty = g === 2 ? w[15] : 1;
  const easyBonus = g === 4 ? w[16] : 1;
  return s * (Math.exp(w[8]) * (11 - d) * Math.pow(s, -w[9]) * (Math.exp(w[10] * (1 - r)) - 1) * hardPenalty * easyBonus + 1);
}

function forgetStability(w, d, s, r) {
  const sf = w[11] * Math.pow(d, -w[12]) * (Math.pow(s + 1, w[13]) - 1) * Math.exp(w[14] * (1 - r));
  return Math.min(sf, s);
}

function shortTermStability(w, s, g) {
  return s * Math.exp(w[17] * (g - 3 + w[18]));
}

// Same calendar day in the learner's local time (a lesson at 23:00 and a review at 01:00 are two days).
export function sameDay(a, b) {
  const x = new Date(a);
  const y = new Date(b);
  return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
}

// A card is { stability, difficulty, lastReview (ms), due (ms), reps, lapses } or null before the first review.
export function review(card, grade, now, { weights = DEFAULT_WEIGHTS, desiredRetention = 0.9 } = {}) {
  const g = typeof grade === "number" ? grade : GRADES[grade];
  if (!g) throw new Error(`unknown grade ${grade}`);
  const w = weights;
  let stability;
  let difficulty;
  if (!card) {
    stability = w[g - 1];
    difficulty = initialDifficulty(w, g);
  } else {
    const elapsed = (now - card.lastReview) / DAY;
    if (sameDay(card.lastReview, now)) {
      // Same day: a lesson asks several items on one concept in a row. Those answers may lower stability
      // (a failure right after learning is real information) but never raise it: growth needs spacing.
      stability = Math.min(card.stability, shortTermStability(w, card.stability, g));
    } else {
      const r = retrievability(elapsed, card.stability);
      stability = g === 1 ? forgetStability(w, card.difficulty, card.stability, r) : recallStability(w, card.difficulty, card.stability, r, g);
    }
    difficulty = nextDifficulty(w, card.difficulty, g);
  }
  // A failed answer comes back the next day, whatever the formula says.
  const days = g === 1 ? 1 : intervalDays(stability, desiredRetention);
  return {
    stability,
    difficulty,
    lastReview: now,
    due: now + days * DAY,
    reps: (card?.reps ?? 0) + 1,
    lapses: (card?.lapses ?? 0) + (g === 1 ? 1 : 0),
  };
}
