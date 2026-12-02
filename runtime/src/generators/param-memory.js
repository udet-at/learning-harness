// Parameters and memory of one weight matrix: d_in × d_out numbers, times bytes per number.
// params: { dims: [...], dtypes: [{ name, bytes }] }
const DTYPES = [{ name: "fp32", bytes: 4 }, { name: "bf16", bytes: 2 }, { name: "int8", bytes: 1 }, { name: "4-Bit", bytes: 0.5 }];
const TEXT = {
  de: {
    prompt: (i, o, d) => `Eine Gewichtsmatrix (*weight matrix*) macht aus einem Vektor mit ${i.toLocaleString("de-DE")} Zahlen einen Vektor mit ${o.toLocaleString("de-DE")} Zahlen. Sie ist in ${d.name} gespeichert, also ${String(d.bytes).replace(".", ",")} Byte pro Zahl. (Die Maße sind zum Rechnen gerundet.)`,
    params: "Wie viele Parameter hat die Matrix? (in Millionen)",
    memory: "Wie viel Speicher braucht sie? (in MB, 1 MB = 1 Million Byte)",
    paramHints: ["Jede Ausgabezahl braucht ein eigenes Gewicht für jede Eingabezahl.", "Parameter = Eingabebreite × Ausgabebreite. Teile durch 1 Million."],
    memoryHints: ["Jeder Parameter belegt so viele Byte, wie das Zahlenformat vorgibt.", "Speicher in MB = Parameter in Millionen × Byte pro Zahl."],
  },
  en: {
    prompt: (i, o, d) => `A weight matrix turns a vector of ${i} numbers into a vector of ${o} numbers. It is stored in ${d.name}, ${d.bytes} bytes per number.`,
    params: "How many parameters does it have? (millions)",
    memory: "How much memory does it need? (MB, 1 MB = 1 million bytes)",
    paramHints: ["Every output number needs its own weight for every input number.", "Parameters = input width × output width, divided by one million."],
    memoryHints: ["Every parameter takes as many bytes as its number format.", "Memory in MB = parameters in millions × bytes per number."],
  },
};

export default {
  id: "param-memory",
  generate({ dims = [1000, 2000, 3000, 4000, 5000, 8000], dtypes = DTYPES } = {}, random, lang = "en") {
    const t = TEXT[lang] ?? TEXT.en;
    const din = random.pick(dims);
    let dout = random.pick(dims);
    if (dout === din) dout = dims[(dims.indexOf(din) + 1) % dims.length];
    const d = random.pick(dtypes);
    const m = (din * dout) / 1e6;
    const mb = m * d.bytes;
    const de = (x) => (lang === "de" ? String(x).replace(".", ",") : String(x));
    return {
      prompt: t.prompt(din, dout, d),
      values: { din, dout, bytes: d.bytes, m, mb },
      steps: [
        { prompt: t.params, answer: m, unit: "Mio.", hints: t.paramHints, solution: `${din.toLocaleString(lang)} × ${dout.toLocaleString(lang)} = ${(din * dout).toLocaleString(lang)} = ${de(m)} Mio.` },
        { prompt: t.memory, answer: mb, unit: "MB", hints: t.memoryHints, solution: `${de(m)} Mio. × ${de(d.bytes)} Byte = ${de(mb)} MB` },
      ],
    };
  },
  diagnose({ values: { din, dout, bytes, m } }, step, value) {
    const near = (x) => Math.abs(value - x) < 1e-6 * Math.max(1, Math.abs(x));
    if (step === 0 && near((din + dout) / 1e6)) return "added-dims";
    if (step === 0 && near(din + dout)) return "added-dims";
    if (step === 1 && bytes !== 1 && near(m)) return "forgot-bytes";
    if (step === 1 && near(m * bytes * 8)) return "bits-not-bytes";
    return null;
  },
};
