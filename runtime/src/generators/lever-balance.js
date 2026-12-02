// Lever in balance: F1 · a1 = F2 · a2, find F2. Used by the harness test package.
// params: { maxArm: number (m), maxFactor: number }
const TEXT = {
  de: {
    prompt: (f1, a1, a2) => `Am linken Hebelarm (${a1} m) zieht eine Kraft von ${f1} N. Welche Kraft braucht es am rechten Arm (${a2} m), damit der Hebel im Gleichgewicht ist?`,
    torque: "Drehmoment links (N·m)",
    force: "Kraft rechts (N)",
    torqueHints: ["Was dreht den Hebel? Die Kraft allein reicht nicht, der Abstand zur Achse zählt mit.", "Drehmoment = Kraft · Hebelarm, links also F1 · a1."],
    forceHints: ["Im Gleichgewicht ist das Drehmoment rechts genauso groß wie links.", "F2 · a2 = M, also F2 = M / a2."],
  },
  en: {
    prompt: (f1, a1, a2) => `A force of ${f1} N pulls on the left lever arm (${a1} m). Which force is needed on the right arm (${a2} m) to balance the lever?`,
    torque: "Torque on the left (N·m)",
    force: "Force on the right (N)",
    torqueHints: ["What turns the lever? Not the force alone, the distance to the pivot counts too.", "Torque = force · lever arm, so on the left F1 · a1."],
    forceHints: ["In balance the torque on the right equals the torque on the left.", "F2 · a2 = M, so F2 = M / a2."],
  },
};

export default {
  id: "lever-balance",
  generate({ maxArm = 6, maxFactor = 12 } = {}, random, lang = "en") {
    const t = TEXT[lang] ?? TEXT.en;
    const a1 = random.int(2, maxArm); // an arm of 1 m would make several error rules give the same number
    let a2 = random.int(1, maxArm - 1);
    if (a2 >= a1) a2++; // equal arms would hide the difference between the arms
    const k = random.int(2, maxFactor);
    const f1 = k * a2;
    const f2 = k * a1;
    const m = f1 * a1;
    return {
      prompt: t.prompt(f1, a1, a2),
      values: { f1, a1, a2, m, f2 },
      steps: [
        { prompt: t.torque, answer: m, unit: "N·m", hints: t.torqueHints, solution: `M = ${f1} N · ${a1} m = ${m} N·m` },
        { prompt: t.force, answer: f2, unit: "N", hints: t.forceHints, solution: `F2 = ${m} N·m / ${a2} m = ${f2} N` },
      ],
    };
  },
  // Maps a wrong value to an error rule id (texts live in the content package).
  diagnose({ values: { f1, a1, a2, m } }, step, value) {
    const near = (x) => Math.abs(value - x) < 1e-6;
    if (step === 0 && near(f1 + a1)) return "added-instead";
    if (step === 0 && near(f1)) return "force-only";
    if (step === 1 && near(m * a2)) return "multiplied-instead";
    if (step === 1 && near((f1 * a2) / a1)) return "inverse-ratio";
    if (step === 1 && near(f1)) return "force-only";
    return null;
  },
};
