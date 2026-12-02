// Simulated learners. Each persona decides how it answers, from what it "knows" at the moment.
// rng is seeded, so a run is reproducible.
const DAY = 86400000;

export const PERSONAS = {
  // Guesses at first, learns with every encounter of a concept.
  novice: {
    describe: "guesses at first, gets better with each encounter",
    skipExamples: false,
    knows(state, concept, rng) {
      const seen = state.seen[concept] ?? 0;
      return rng() < Math.min(0.95, 0.35 + 0.15 * seen);
    },
    confidence: (correct, rng) => (correct ? (rng() < 0.5 ? "unsure" : "sure") : rng() < 0.6 ? "guessed" : "unsure"),
  },
  // Holds one firm misconception: always falls for it, otherwise solid. Confident.
  misconception: {
    describe: 'firmly believes "equilibrium means equal forces" (gleiche-kraft)',
    skipExamples: false,
    misconception: "gleiche-kraft",
    errorRule: "inverse-ratio",
    knows: (state, concept, rng) => rng() < 0.85,
    confidence: () => "sure",
  },
  // Knows everything, skips worked examples.
  expert: {
    describe: "knows everything, skips the examples",
    skipExamples: true,
    knows: () => true,
    confidence: () => "sure",
  },
  // Learns well in the moment, forgets fast (retention halves every ~2 days without practice).
  forgetful: {
    describe: "learns in the moment, forgets within days",
    skipExamples: false,
    knows(state, concept, rng, now) {
      const last = state.lastSuccess[concept];
      if (last === undefined) return rng() < 0.8;
      const days = (now - last) / DAY;
      return rng() < 0.95 * Math.pow(0.5, days / 2);
    },
    confidence: (correct, rng) => (rng() < 0.5 ? "sure" : "unsure"),
  },
};

export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
