// Minimal ULID generator (https://github.com/ulid/spec), monotonic within one millisecond.
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

let lastTime = -1;
let lastRandom = null;

function randomChars(n) {
  const bytes = new Uint8Array(n);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => ALPHABET[b & 31]);
}

function encodeTime(ms) {
  let out = "";
  for (let i = 0; i < 10; i++) {
    out = ALPHABET[ms % 32] + out;
    ms = Math.floor(ms / 32);
  }
  return out;
}

function increment(chars) {
  const next = chars.slice();
  for (let i = next.length - 1; i >= 0; i--) {
    const idx = ALPHABET.indexOf(next[i]);
    if (idx < 31) {
      next[i] = ALPHABET[idx + 1];
      return next;
    }
    next[i] = ALPHABET[0];
  }
  throw new Error("ULID random part overflow within one millisecond");
}

export function ulid(now = Date.now()) {
  if (now === lastTime) {
    lastRandom = increment(lastRandom);
  } else {
    lastTime = now;
    lastRandom = randomChars(16);
  }
  return encodeTime(now) + lastRandom.join("");
}

export const ULID_PATTERN = /^[0-9A-HJKMNP-TV-Z]{26}$/;
