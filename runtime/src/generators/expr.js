// Small, safe arithmetic expressions for content-defined generators (no eval, works under a strict CSP).
//   numbers 2, 0.5, 1e6 · variables din, dtype.bytes · + - * / ^ % · comparisons < <= > >= == != · && || !
//   functions: round(x, digits), floor, ceil, abs, min, max, sqrt, ln, log10, exp
// compile(text) returns a function (scope) => value; errors name the position.
const FUNCS = {
  round: (x, d = 0) => Math.round(x * 10 ** d) / 10 ** d,
  floor: Math.floor, ceil: Math.ceil, abs: Math.abs, min: Math.min, max: Math.max,
  sqrt: Math.sqrt, ln: Math.log, log10: Math.log10, exp: Math.exp,
};

function tokenize(src) {
  const out = [];
  const re = /\s*(?:(\d+(?:\.\d+)?(?:e[-+]?\d+)?)|([A-Za-z_][\w.]*)|(<=|>=|==|!=|&&|\|\||[-+*/^%(),<>!]))/iy;
  let m;
  re.lastIndex = 0;
  while (re.lastIndex < src.length) {
    const at = re.lastIndex;
    if (!(m = re.exec(src))) {
      if (/^\s*$/.test(src.slice(at))) break;
      throw new Error(`expression "${src}": unexpected character at ${at}`);
    }
    if (m[1] !== undefined) out.push({ t: "num", v: Number(m[1]) });
    else if (m[2] !== undefined) out.push({ t: "id", v: m[2] });
    else out.push({ t: "op", v: m[3] });
  }
  return out;
}

// Precedence climbing parser producing closures.
export function compile(src) {
  const tokens = tokenize(String(src));
  let i = 0;
  const peek = () => tokens[i];
  const take = (v) => (peek()?.v === v ? (i++, true) : false);
  const BIN = [["||"], ["&&"], ["==", "!="], ["<", "<=", ">", ">="], ["+", "-"], ["*", "/", "%"]];
  const apply = {
    "||": (a, b) => (a || b ? 1 : 0), "&&": (a, b) => (a && b ? 1 : 0), "==": (a, b) => (Math.abs(a - b) < 1e-9 ? 1 : 0), "!=": (a, b) => (Math.abs(a - b) < 1e-9 ? 0 : 1),
    "<": (a, b) => (a < b ? 1 : 0), "<=": (a, b) => (a <= b ? 1 : 0), ">": (a, b) => (a > b ? 1 : 0), ">=": (a, b) => (a >= b ? 1 : 0),
    "+": (a, b) => a + b, "-": (a, b) => a - b, "*": (a, b) => a * b, "/": (a, b) => a / b, "%": (a, b) => a % b,
  };
  function level(n) {
    if (n === BIN.length) return unary();
    let left = level(n + 1);
    while (peek()?.t === "op" && BIN[n].includes(peek().v)) {
      const op = tokens[i++].v, right = level(n + 1), l = left, f = apply[op];
      left = (s) => f(l(s), right(s));
    }
    return left;
  }
  // ^ binds tighter than a sign (-2^2 = -4) and is right-associative; its exponent may carry a sign (2^-1)
  function power() {
    const base = primary();
    if (take("^")) {
      const exp = unary();
      return (s) => base(s) ** exp(s);
    }
    return base;
  }
  function unary() {
    if (take("-")) { const a = unary(); return (s) => -a(s); }
    if (take("+")) return unary();
    if (take("!")) { const a = unary(); return (s) => (a(s) ? 0 : 1); }
    return power();
  }
  function primary() {
    const tok = tokens[i++];
    if (!tok) throw new Error(`expression "${src}": unexpected end`);
    if (tok.t === "num") return () => tok.v;
    if (tok.v === "(") {
      const e = level(0);
      if (!take(")")) throw new Error(`expression "${src}": missing )`);
      return e;
    }
    if (tok.t === "id") {
      if (take("(")) {
        const f = FUNCS[tok.v];
        if (!f) throw new Error(`expression "${src}": unknown function ${tok.v}`);
        const args = [];
        if (!take(")")) {
          do args.push(level(0)); while (take(","));
          if (!take(")")) throw new Error(`expression "${src}": missing )`);
        }
        return (s) => f(...args.map((a) => a(s)));
      }
      const path = tok.v.split(".");
      return (s) => {
        let v = s;
        for (const k of path) v = v?.[k];
        if (typeof v !== "number") throw new Error(`expression "${src}": ${tok.v} is not a number`);
        return v;
      };
    }
    throw new Error(`expression "${src}": unexpected ${tok.v}`);
  }
  const fn = level(0);
  if (i < tokens.length) throw new Error(`expression "${src}": unexpected ${tokens[i].v}`);
  return fn;
}

const cache = new Map();
export function evaluate(src, scope) {
  if (typeof src === "number") return src;
  if (!cache.has(src)) cache.set(src, compile(src));
  return cache.get(src)(scope);
}

// Fills {expr} and {expr:digits} in a text; a plain variable holding text (e.g. {dtype.name}) is inserted as is.
export function fill(text, scope, lang = "en") {
  return String(text ?? "").replace(/\{([^{}:]+)(?::(\d+))?\}/g, (_, expr, digits) => {
    const path = expr.trim().split(".");
    let v = scope;
    for (const k of path) v = v?.[k];
    if (typeof v === "string") return v;
    const x = evaluate(expr.trim(), scope);
    return x.toLocaleString(lang === "de" ? "de-DE" : lang, { maximumFractionDigits: digits === undefined ? 4 : Number(digits) });
  });
}
