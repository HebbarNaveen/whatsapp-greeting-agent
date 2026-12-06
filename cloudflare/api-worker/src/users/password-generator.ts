const LOWER = 'abcdefghijkmnopqrstuvwxyz';   // no l
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';    // no I, O
const DIGITS = '23456789';                   // no 0, 1
const SYMBOLS = '!@#$%^&*-_=+?';
const ALL = LOWER + UPPER + DIGITS + SYMBOLS;

function randomIndex(max: number): number {
  // Rejection sampling to avoid modulo bias.
  const limit = Math.floor(0x100000000 / max) * max;
  const buf = new Uint32Array(1);
  do {
    crypto.getRandomValues(buf);
  } while (buf[0] >= limit);
  return buf[0] % max;
}

function pick(set: string): string {
  return set[randomIndex(set.length)];
}

/** Generates a 20-character password with all four character classes. */
export function generatePassword(length = 20): string {
  const chars = [pick(LOWER), pick(UPPER), pick(DIGITS), pick(SYMBOLS)];

  while (chars.length < length) {
    chars.push(pick(ALL));
  }

  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }

  return chars.join('');
}
