// KV cache size: every layer keeps a key and a value vector for every token seen so far.
// numbers per token = 2 (K and V) × layers × kv width; bytes = numbers × tokens × bytes per number.
const TEXT = {
  de: {
    prompt: (L, k, T) => `Ein Modell hat ${L} Schichten (*layers*). Jede Schicht speichert pro Token einen Key und einen Value mit je ${k.toLocaleString("de-DE")} Zahlen. Der Kontext ist ${T.toLocaleString("de-DE")} Tokens lang, gespeichert wird in bf16 (2 Byte pro Zahl).`,
    perToken: "Wie viele Zahlen liegen pro Token im KV-Cache?",
    total: "Wie viele GB belegt der KV-Cache für den ganzen Kontext? (1 GB = 1 Milliarde Byte, auf zwei Nachkommastellen)",
    perTokenHints: ["Pro Schicht gibt es zwei Vektoren: einen Key und einen Value.", "2 × Schichten × Zahlen pro Vektor."],
    totalHints: ["Zahlen pro Token × Tokens × 2 Byte.", "Das Ergebnis in Byte durch 1 Milliarde teilen."],
  },
  en: {
    prompt: (L, k, T) => `A model has ${L} layers. Every layer stores a key and a value of ${k} numbers each per token. The context is ${T} tokens, stored in bf16 (2 bytes per number).`,
    perToken: "How many numbers per token are in the KV cache?",
    total: "How many GB does the KV cache take for the whole context? (1 GB = 1 billion bytes, two decimals)",
    perTokenHints: ["Every layer keeps two vectors: a key and a value.", "2 × layers × numbers per vector."],
    totalHints: ["Numbers per token × tokens × 2 bytes.", "Divide the bytes by one billion."],
  },
};

export default {
  id: "kv-cache",
  generate({ layers = [24, 28, 32, 36], widths = [512, 1024], contexts = [4000, 16000, 32000, 128000] } = {}, random, lang = "en") {
    const t = TEXT[lang] ?? TEXT.en;
    const L = random.pick(layers), k = random.pick(widths), T = random.pick(contexts);
    const per = 2 * L * k;
    const gb = (per * T * 2) / 1e9;
    const de = (x) => (lang === "de" ? x.toLocaleString("de-DE", { maximumFractionDigits: 2 }) : x.toLocaleString("en-US", { maximumFractionDigits: 2 }));
    return {
      prompt: t.prompt(L, k, T),
      values: { L, k, T, per, gb },
      steps: [
        { prompt: t.perToken, answer: per, unit: "", hints: t.perTokenHints, solution: `2 × ${L} × ${k} = ${de(per)}` },
        { prompt: t.total, answer: Math.round(gb * 100) / 100, tolerance: 0.011, unit: "GB", hints: t.totalHints, solution: `${de(per)} × ${de(T)} × 2 Byte = ${de(gb)} GB` },
      ],
    };
  },
  diagnose({ values: { L, k, T, per, gb } }, step, value) {
    const near = (x, tol = 0.011) => Math.abs(value - x) < tol;
    if (step === 0 && near(L * k, 0.5)) return "only-keys";
    if (step === 1 && near(gb / 2)) return "half-total"; // K or V forgotten, or the 2 bytes per number
    if (step === 1 && near(gb * 1000, 5)) return "mb-not-gb";
    return null;
  },
};
