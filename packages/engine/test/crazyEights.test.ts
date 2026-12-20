import { describe, expect, it } from 'vitest';
import { type CrazyEightsState, IllegalMoveError, cardPoints, crazyEights, rankOf, seededRng } from '../src';

function playBotGame(players: number, seed: number, drawUntilPlay = false) {
  const rng = seededRng(seed);
  let s = crazyEights.setup(players, { ...crazyEights.defaultRules, drawUntilPlay }, rng);
  let moves = 0;
  while (crazyEights.status(s) !== 'gameOver') {
    if (crazyEights.status(s) === 'handOver') {
      s = crazyEights.nextHand(s, rng);
      continue;
    }
    const seat = crazyEights.toAct(s)!;
    s = crazyEights.applyMove(s, seat, crazyEights.botMove(s, seat, rng), rng);
    const total = s.hands.flat().length + s.stock.length + s.discard.length;
    expect(total).toBe(52);
    if (++moves > 100_000) throw new Error('game did not finish');
  }
  return s;
}

describe('crazy eights', () => {
  it('deals 7 cards for two players and 5 for more, with a non-eight starter', () => {
    const two = crazyEights.setup(2, crazyEights.defaultRules, seededRng(1));
    expect(two.hands.map((h) => h.length)).toEqual([7, 7]);
    const five = crazyEights.setup(5, crazyEights.defaultRules, seededRng(2));
    expect(five.hands.map((h) => h.length)).toEqual([5, 5, 5, 5, 5]);
    for (let seed = 0; seed < 50; seed++) {
      const s = crazyEights.setup(3, crazyEights.defaultRules, seededRng(seed));
      expect(rankOf(s.discard[0]!)).not.toBe('8');
    }
  });

  it('plays complete bot games for 2 to 7 players, both draw rules', () => {
    for (let players = 2; players <= 7; players++) {
      for (const drawUntilPlay of [false, true]) {
        const s = playBotGame(players, players * 13 + (drawUntilPlay ? 1 : 0), drawUntilPlay);
        expect(s.phase).toBe('gameOver');
        expect(s.scores[s.winner!]).toBeGreaterThanOrEqual(100);
      }
    }
  });

  it('offers each suit when playing an eight and sets the active suit', () => {
    const base = crazyEights.setup(2, crazyEights.defaultRules, seededRng(3));
    const s: CrazyEightsState = { ...base, turn: 0, hands: [['8C', '2D'], ['3D']], discard: ['5H'], activeSuit: 'H' };
    const eights = crazyEights.legalMoves(s, 0).filter((m) => m.type === 'play');
    expect(eights).toHaveLength(4);
    const r = crazyEights.applyMove(s, 0, { type: 'play', card: '8C', suit: 'D' }, seededRng(1));
    expect(r.activeSuit).toBe('D');
    expect(r.turn).toBe(1);
  });

  it('draws once then allows passing (standard rule)', () => {
    const rng = seededRng(4);
    const base = crazyEights.setup(2, crazyEights.defaultRules, rng);
    const s: CrazyEightsState = { ...base, turn: 0, hands: [['2D'], ['3D']], discard: ['5H'], activeSuit: 'H' };
    expect(crazyEights.legalMoves(s, 0)).toEqual([{ type: 'draw' }]);
    const drawn = crazyEights.applyMove(s, 0, { type: 'draw' }, rng);
    expect(drawn.hands[0]).toHaveLength(2);
    expect(crazyEights.legalMoves(drawn, 0)).toContainEqual({ type: 'pass' });
    expect(crazyEights.legalMoves(drawn, 0)).not.toContainEqual({ type: 'draw' });
    expect(() => crazyEights.applyMove(drawn, 1, { type: 'pass' }, rng)).toThrow(IllegalMoveError);
  });

  it('scores the cards left in other hands when someone goes out', () => {
    const base = crazyEights.setup(3, crazyEights.defaultRules, seededRng(5));
    const s: CrazyEightsState = {
      ...base,
      turn: 0,
      hands: [['4H'], ['8S', 'KD'], ['AC', '7C']],
      discard: ['5H'],
      activeSuit: 'H',
      scores: [0, 0, 0],
    };
    const r = crazyEights.applyMove(s, 0, { type: 'play', card: '4H' }, seededRng(1));
    expect(r.scores[0]).toBe(50 + 10 + 1 + 7);
    expect(r.phase).toBe('handOver');
    expect(cardPoints('TD')).toBe(10);
  });

  it('ends a blocked hand when the stock is gone and everyone passes', () => {
    const base = crazyEights.setup(2, crazyEights.defaultRules, seededRng(6));
    const s: CrazyEightsState = {
      ...base,
      turn: 0,
      hasDrawn: false,
      hands: [['2D'], ['KC', 'QC']],
      stock: [],
      discard: ['5H'],
      activeSuit: 'H',
      scores: [0, 0],
      passes: 0,
    };
    const rng = seededRng(1);
    const a = crazyEights.applyMove(s, 0, { type: 'pass' }, rng);
    const b = crazyEights.applyMove(a, 1, { type: 'pass' }, rng);
    expect(b.phase).toBe('handOver');
    expect(b.history.at(-1)).toEqual({ winner: 0, points: 20, blocked: true });
  });

  it('hides other hands and the stock order from views', () => {
    const s = crazyEights.setup(3, crazyEights.defaultRules, seededRng(7));
    const v = crazyEights.viewFor(s, 1);
    expect(v.hand).toEqual(s.hands[1]);
    expect(v).not.toHaveProperty('stock');
    expect(v.stockCount).toBe(s.stock.length);
    for (const c of s.hands[0]!) expect(v.hand).not.toContain(c);
  });
});
