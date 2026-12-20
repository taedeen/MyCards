import { describe, expect, it } from 'vitest';
import { cryptoRng, seededRng, shuffle, standardDeck } from '../src';

describe('rng', () => {
  it('shuffles to a permutation', () => {
    const deck = standardDeck();
    const s = shuffle(deck, cryptoRng());
    expect([...s].sort()).toEqual([...deck].sort());
  });

  it('crypto rng is roughly uniform', () => {
    const rng = cryptoRng();
    const counts = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 60_000; i++) counts[rng.int(6)]! += 1;
    for (const c of counts) expect(Math.abs(c - 10_000)).toBeLessThan(600);
  });

  it('seeded rng is deterministic', () => {
    const a = shuffle(standardDeck(), seededRng(123));
    const b = shuffle(standardDeck(), seededRng(123));
    expect(a).toEqual(b);
  });
});
