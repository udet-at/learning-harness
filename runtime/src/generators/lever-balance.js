// Lever in balance: F1 · a1 = F2 · a2, find F2. Used by the harness test package.
// params: { maxArm: number (m), maxFactor: number }
const TEXT = {
  de: {
    prompt: (f1, a1, a2) => `Links zieht eine Kraft von ${f1} N, ${a1} m vom Drehpunkt entfernt. Rechts ziehst du ${a2} m vom Drehpunkt entfernt. Wie viel Kraft brauchst du rechts, damit der Hebel ruht?`,
    torque: "Drehmoment links (N·m)",
    force: "Kraft rechts (N)",
    torqueHints: ["Die Kraft allein reicht nicht, der Abstand zum Drehpunkt zählt mit.", "Drehmoment = Kraft · Abstand, links also Kraft links · Abstand links."],
    forceHints: ["Damit nichts kippt, muss rechts genauso viel Drehmoment wirken wie links.", "Kraft rechts · Abstand rechts = Drehmoment, also Kraft rechts = Drehmoment : Abstand rechts."],
  },
  en: {
    prompt: (f1, a1, a2) => `On the left a force of ${f1} N pulls ${a1} m from the pivot. On the right you pull ${a2} m from the pivot. How much force do you need on the right to keep the lever still?`,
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
        { prompt: t.torque, answer: m, unit: "N·m", hints: t.torqueHints, solution: `${f1} N · ${a1} m = ${m} N·m` },
        { prompt: t.force, answer: f2, unit: "N", hints: t.forceHints, solution: `${m} N·m : ${a2} m = ${f2} N` },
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
