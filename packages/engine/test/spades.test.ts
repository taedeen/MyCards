import { describe, expect, it } from 'vitest';
import {
  type Card,
  type SpadesState,
  IllegalMoveError,
  estimateTricks,
  seededRng,
  spades,
  suitOf,
  trickWinner,
} from '../src';

function playBotGame(seed: number) {
  const rng = seededRng(seed);
  let s = spades.setup(4, spades.defaultRules, rng);
  let moves = 0;
  while (spades.status(s) !== 'gameOver') {
    if (spades.status(s) === 'handOver') {
      s = spades.nextHand(s, rng);
      continue;
    }
    const seat = spades.toAct(s)!;
    s = spades.applyMove(s, seat, spades.botMove(s, seat, rng), rng);
    if (++moves > 50_000) throw new Error('game did not finish');
  }
  return s;
}

describe('spades', () => {
  it('deals 13 distinct cards to each of 4 seats', () => {
    const s = spades.setup(4, spades.defaultRules, seededRng(1));
    const all = s.hands.flat();
    expect(s.hands.map((h) => h.length)).toEqual([13, 13, 13, 13]);
    expect(new Set(all).size).toBe(52);
    expect(s.phase).toBe('bidding');
    expect(s.turn).toBe((s.dealer + 1) % 4);
  });

  it('plays complete bot games to a winner, conserving the deck every trick', () => {
    for (const seed of [1, 2, 3, 42, 99]) {
      const s = playBotGame(seed);
      expect(s.phase).toBe('gameOver');
      expect(s.winnerTeam).not.toBeNull();
      const [a, b] = s.scores;
      expect(Math.max(a, b)).toBeGreaterThanOrEqual(500);
      expect(s.scores[s.winnerTeam!]).toBe(Math.max(a, b));
      for (const h of s.history) expect(h.tricks.reduce((x, y) => x + y, 0)).toBe(13);
    }
  });

  it('rejects moves out of turn and illegal bids', () => {
    const rng = seededRng(5);
    const s = spades.setup(4, spades.defaultRules, rng);
    const other = (s.turn + 1) % 4;
    expect(() => spades.applyMove(s, other, { type: 'bid', bid: 3 }, rng)).toThrow(IllegalMoveError);
    expect(() => spades.applyMove(s, s.turn, { type: 'bid', bid: 14 }, rng)).toThrow(IllegalMoveError);
    expect(() => spades.applyMove(s, s.turn, { type: 'play', card: s.hands[s.turn]![0]! }, rng)).toThrow(IllegalMoveError);
  });

  it('does not mutate the input state', () => {
    const rng = seededRng(6);
    const s = spades.setup(4, spades.defaultRules, rng);
    const before = JSON.stringify(s);
    spades.applyMove(s, s.turn, { type: 'bid', bid: 4 }, rng);
    expect(JSON.stringify(s)).toBe(before);
  });

  it('forbids leading spades until broken, unless only spades remain', () => {
    const base = spades.setup(4, spades.defaultRules, seededRng(7));
    const s: SpadesState = {
      ...base,
      phase: 'playing',
      bids: [3, 3, 3, 3],
      turn: 0,
      trick: [],
      hands: [['2S', 'AS', '3H'], ['4H', '5H', '6H'], ['7H', '8H', '9H'], ['TH', 'JH', 'QH']],
      spadesBroken: false,
    };
    expect(spades.legalMoves(s, 0)).toEqual([{ type: 'play', card: '3H' }]);
    const onlySpades = { ...s, hands: [['2S', 'AS'] as Card[], ...s.hands.slice(1)] };
    expect(spades.legalMoves(onlySpades, 0)).toHaveLength(2);
    expect(spades.legalMoves({ ...s, spadesBroken: true }, 0)).toHaveLength(3);
  });

  it('requires following suit when able', () => {
    const base = spades.setup(4, spades.defaultRules, seededRng(8));
    const s: SpadesState = {
      ...base,
      phase: 'playing',
      turn: 1,
      trick: [{ seat: 0, card: '9D' }],
      hands: [[], ['2D', 'KD', 'AS', '3C'], [], []],
    };
    expect(spades.legalMoves(s, 1).map((m) => (m as { card: Card }).card)).toEqual(['2D', 'KD']);
  });

  it('picks trick winners: trump beats the suit led, off-suit never wins', () => {
    expect(trickWinner([{ seat: 0, card: '9D' }, { seat: 1, card: 'AD' }, { seat: 2, card: '2S' }, { seat: 3, card: 'AH' }])).toBe(2);
    expect(trickWinner([{ seat: 0, card: '9D' }, { seat: 1, card: 'AC' }, { seat: 2, card: 'TD' }, { seat: 3, card: 'AH' }])).toBe(2);
    expect(trickWinner([{ seat: 0, card: '3S' }, { seat: 1, card: 'KS' }, { seat: 2, card: 'AS' }, { seat: 3, card: 'QS' }])).toBe(2);
  });

  it('scores contracts, bags, nil and the bag penalty', () => {
    const base = spades.setup(4, spades.defaultRules, seededRng(9));
    // Last trick about to complete: seats 0..2 have played, seat 3 plays the final card.
    const s: SpadesState = {
      ...base,
      phase: 'playing',
      bids: [4, 0, 3, 5],
      tricksWon: [5, 0, 3, 4], // after this trick seat 0 wins one more → 6
      bags: [8, 0],
      scores: [100, 50],
      turn: 3,
      trick: [{ seat: 0, card: 'AS' }, { seat: 1, card: '2H' }, { seat: 2, card: '3H' }],
      hands: [[], [], [], ['4H']],
    };
    const r = spades.applyMove(s, 3, { type: 'play', card: '4H' }, seededRng(1));
    // Team 0: contract 7, took 9 → 70 + 2 bags = 72; bags 8+2 = 10 → −100 penalty, bags back to 0.
    // Team 1: nil made (+100), seat 3 bid 5 took 4 → −50.
    expect(r.history.at(-1)!.points).toEqual([-28, 50]);
    expect(r.scores).toEqual([72, 100]);
    expect(r.bags).toEqual([0, 0]);
    expect(r.phase).toBe('handOver');
  });

  it('only shows a seat its own hand', () => {
    const s = spades.setup(4, spades.defaultRules, seededRng(10));
    const v = spades.viewFor(s, 2);
    expect(v.hand).toEqual(s.hands[2]);
    expect(JSON.stringify(v)).not.toContain(JSON.stringify(s.hands[0]));
    expect(v.handCounts).toEqual([13, 13, 13, 13]);
    expect(v.legal.length > 0).toBe(s.turn === 2);
  });

  it('bot bids are within 1..13 and reflect strength', () => {
    expect(estimateTricks(['AS', 'KS', 'QS', 'JS', 'TS', '9S', 'AH', 'AD', 'AC', 'KH', '2H', '2D', '2C'])).toBeGreaterThanOrEqual(9);
    expect(estimateTricks(['2H', '3H', '4H', '5D', '6D', '7D', '2C', '3C', '4C', '5C', '6C', '7C', '9H'])).toBe(1);
    const s = spades.setup(4, spades.defaultRules, seededRng(11));
    expect(new Set(s.hands.flat().map(suitOf)).size).toBe(4);
  });

  it('validates rules', () => {
    expect(spades.parseRules({ targetScore: 300 })).toEqual({ targetScore: 300, nil: true, bagPenalty: true });
    expect(() => spades.parseRules({ targetScore: 5 })).toThrow();
    expect(() => spades.parseRules({ nil: 'yes' })).toThrow();
  });
});

describe('spades game end', () => {
  it('ends the game when a team sinks to minus the target score', () => {
    const base = spades.setup(4, { ...spades.defaultRules, targetScore: 100 }, seededRng(12));
    const s: SpadesState = {
      ...base,
      phase: 'playing',
      bids: [0, 2, 0, 2],
      tricksWon: [1, 6, 5, 0],
      scores: [-20, 10],
      bags: [0, 0],
      turn: 3,
      trick: [{ seat: 0, card: '2H' }, { seat: 1, card: '3H' }, { seat: 2, card: '4H' }],
      hands: [[], [], [], ['5H']],
    };
    // Both nils fail for team 0 (−200) → −220; team 1 makes 4 of 4 bid... plus overtricks.
    const r = spades.applyMove(s, 3, { type: 'play', card: '5H' }, seededRng(1));
    expect(r.scores[0]).toBeLessThanOrEqual(-100);
    expect(r.phase).toBe('gameOver');
    expect(r.winnerTeam).toBe(1);
  });
});
