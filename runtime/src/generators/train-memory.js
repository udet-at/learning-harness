// Memory for running and for fully fine-tuning a model: bytes per parameter.
// Running in bf16: 2 bytes per parameter. Full fine-tuning with AdamW in mixed precision: about 16 bytes
// per parameter (fp32 weights 4, gradients 4, two Adam moments 4 + 4), activations not counted.
const TEXT = {
  de: {
    prompt: (p) => `Ein Modell hat ${String(p).replace(".", ",")} Milliarden Parameter. Dein DGX Spark hat 128 GB gemeinsamen Speicher (*unified memory*). Rechne mit 1 GB = 1 Milliarde Byte.`,
    infer: "Wie viele GB brauchen die Gewichte, um das Modell in bf16 laufen zu lassen (inference)?",
    train: "Wie viele GB braucht volles Fine-Tuning (full fine-tuning) mit AdamW in gemischter Präzision, ohne Aktivierungen?",
    inferHints: ["bf16 heißt: 2 Byte pro Zahl.", "Milliarden Parameter × 2 Byte = GB."],
    trainHints: ["Beim Training liegen pro Parameter vier Zahlen im Speicher: das Gewicht in fp32, sein Gradient und zwei Zahlen, die sich AdamW merkt.", "4 + 4 + 4 + 4 = 16 Byte pro Parameter. Milliarden Parameter × 16 = GB."],
  },
  en: {
    prompt: (p) => `A model has ${p} billion parameters. Your DGX Spark has 128 GB unified memory. Use 1 GB = 1 billion bytes.`,
    infer: "How many GB do the weights need to run the model in bf16?",
    train: "How many GB does full fine-tuning with AdamW in mixed precision need, without activations?",
    inferHints: ["bf16 means 2 bytes per number.", "Billions of parameters × 2 bytes = GB."],
    trainHints: ["Training keeps four numbers per parameter: the fp32 weight, its gradient and two numbers AdamW remembers.", "4 + 4 + 4 + 4 = 16 bytes per parameter."],
  },
};

export default {
  id: "train-memory",
  generate({ sizes = [0.6, 1.7, 3, 4, 7, 8, 14] } = {}, random, lang = "en") {
    const t = TEXT[lang] ?? TEXT.en;
    const p = random.pick(sizes);
    const de = (x) => (lang === "de" ? String(Math.round(x * 100) / 100).replace(".", ",") : String(Math.round(x * 100) / 100));
    return {
      prompt: t.prompt(p),
      values: { p },
      steps: [
        { prompt: t.infer, answer: p * 2, tolerance: 0.011, unit: "GB", hints: t.inferHints, solution: `${de(p)} × 2 Byte = ${de(p * 2)} GB` },
        { prompt: t.train, answer: p * 16, tolerance: 0.011, unit: "GB", hints: t.trainHints, solution: `${de(p)} × 16 Byte = ${de(p * 16)} GB${p * 16 >= 128 ? " – das füllt die 128 GB schon ohne Aktivierungen: passt nicht" : " – passt in 128 GB, der Rest bleibt für Aktivierungen"}` },
      ],
    };
  },
  diagnose({ values: { p } }, step, value) {
    const near = (x) => Math.abs(value - x) < 0.011;
    if (step === 0 && near(p)) return "forgot-bytes";
    if (step === 0 && near(p * 4)) return "fp32-weights";
    if (step === 1 && near(p * 2)) return "only-weights";
    if (step === 1 && (near(p * 4) || near(p * 8))) return "forgot-optimizer";
    return null;
  },
};
