/** Source of uniform random integers. The server uses a cryptographic one; tests use a seeded one. */
export interface Rng {
  /** A uniform integer in [0, maxExclusive). */
  int(maxExclusive: number): number;
}

/** Cryptographically secure RNG (Web Crypto, available in Node 22+ and browsers). */
export function cryptoRng(): Rng {
  const c = (globalThis as { crypto?: { getRandomValues<T extends ArrayBufferView>(a: T): T } }).crypto;
  if (!c?.getRandomValues) throw new Error('Web Crypto getRandomValues is not available');
  const buf = new Uint32Array(1);
  return {
    int(maxExclusive) {
      if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) throw new RangeError('maxExclusive must be a positive integer');
      // Rejection sampling removes modulo bias.
      const limit = 0x1_0000_0000 - (0x1_0000_0000 % maxExclusive);
      for (;;) {
        c.getRandomValues(buf);
        const v = buf[0]!;
        if (v < limit) return v % maxExclusive;
      }
    },
  };
}

/** Deterministic RNG (mulberry32) for tests and replays. Not for dealing real games. */
export function seededRng(seed: number): Rng {
  let s = seed >>> 0;
  return {
    int(maxExclusive) {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      const r = ((t ^ (t >>> 14)) >>> 0) / 0x1_0000_0000;
      return Math.floor(r * maxExclusive);
    },
  };
}

/** Fisher–Yates shuffle; returns a new array. */
export function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
