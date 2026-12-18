import { type Card, type Suit, SUITS, rankOf, sortHand, standardDeck, suitOf } from '../cards';
import { type BaseView, type GameDefinition, IllegalMoveError, clone, findLegal } from '../game';
import { type Rng, shuffle } from '../rng';

export interface CrazyEightsRules {
  /** First player to reach this many points wins. */
  targetScore: number;
  /** Keep drawing until you can play, instead of drawing one card and passing. */
  drawUntilPlay: boolean;
}

export type CrazyEightsMove =
  | { type: 'play'; card: Card; suit?: Suit }
  | { type: 'draw' }
  | { type: 'pass' };

export interface CrazyEightsHandResult {
  winner: number;
  points: number;
  /** True when nobody could go out and the lowest hand won. */
  blocked: boolean;
}

export interface CrazyEightsState {
  rules: CrazyEightsRules;
  players: number;
  phase: 'playing' | 'handOver' | 'gameOver';
  handNumber: number;
  dealer: number;
  turn: number;
  hands: Card[][];
  stock: Card[];
  discard: Card[];
  /** Suit to follow: the top card's suit, or the suit named with an eight. */
  activeSuit: Suit;
  /** Whether the player to act has already drawn this turn. */
  hasDrawn: boolean;
  /** Consecutive passes; a full round of passes with no stock blocks the hand. */
  passes: number;
  scores: number[];
  history: CrazyEightsHandResult[];
  winner: number | null;
}

export interface CrazyEightsView extends BaseView {
  game: 'crazyEights';
  phase: CrazyEightsState['phase'];
  legal: CrazyEightsMove[];
  hand: Card[];
  handCounts: number[];
  topCard: Card;
  activeSuit: Suit;
  stockCount: number;
  dealer: number;
  hasDrawn: boolean;
  scores: number[];
  history: CrazyEightsHandResult[];
  handNumber: number;
  rules: CrazyEightsRules;
}

/** Penalty value of a card left in hand: eights 50, faces 10, aces 1, others face value. */
export function cardPoints(card: Card): number {
  const r = rankOf(card);
  if (r === '8') return 50;
  if (r === 'A') return 1;
  if (r === 'T' || r === 'J' || r === 'Q' || r === 'K') return 10;
  return Number(r);
}

const topOf = (s: CrazyEightsState) => s.discard[s.discard.length - 1]!;

function canPlay(s: CrazyEightsState, card: Card): boolean {
  return rankOf(card) === '8' || suitOf(card) === s.activeSuit || rankOf(card) === rankOf(topOf(s));
}

function canDrawFromStock(s: CrazyEightsState): boolean {
  return s.stock.length > 0 || s.discard.length > 1;
}

function deal(s: CrazyEightsState, rng: Rng): void {
  const deck = shuffle(standardDeck(), rng);
  const size = s.players === 2 ? 7 : 5;
  s.hands = Array.from({ length: s.players }, (_, p) => sortHand(deck.slice(p * size, p * size + size)));
  const rest = deck.slice(s.players * size);
  // Flip the first non-eight as the starter; any eights flipped go to the bottom of the stock
  // (the stock is drawn from its end).
  const firstIdx = rest.findIndex((c) => rankOf(c) !== '8');
  const starter = rest[firstIdx]!;
  const skipped = rest.slice(0, firstIdx);
  s.stock = [...skipped, ...rest.slice(firstIdx + 1)];
  s.discard = [starter];
  s.activeSuit = suitOf(starter);
  s.hasDrawn = false;
  s.passes = 0;
  s.phase = 'playing';
  s.turn = (s.dealer + 1) % s.players;
}

function draw(s: CrazyEightsState, seat: number, rng: Rng): void {
  if (s.stock.length === 0) {
    const top = s.discard.pop()!;
    s.stock = shuffle(s.discard, rng);
    s.discard = [top];
  }
  const card = s.stock.pop()!;
  s.hands[seat] = sortHand([...s.hands[seat]!, card]);
}

/** Scores a finished hand: the winner takes the points left in every other hand. */
function endHand(s: CrazyEightsState, winner: number, blocked: boolean): void {
  const points = s.hands.reduce((sum, h, seat) => (seat === winner ? sum : sum + h.reduce((a, c) => a + cardPoints(c), 0)), 0);
  s.scores[winner]! += points;
  s.history.push({ winner, points, blocked });
  if (s.scores[winner]! >= s.rules.targetScore) {
    s.phase = 'gameOver';
    s.winner = winner;
  } else {
    s.phase = 'handOver';
  }
}

function advance(s: CrazyEightsState): void {
  s.turn = (s.turn + 1) % s.players;
  s.hasDrawn = false;
}

export const crazyEights: GameDefinition<CrazyEightsState, CrazyEightsMove, CrazyEightsView, CrazyEightsRules> = {
  id: 'crazyEights',
  name: 'Crazy Eights',
  minPlayers: 2,
  maxPlayers: 7,
  defaultRules: { targetScore: 100, drawUntilPlay: false },

  parseRules(input) {
    const r = { ...this.defaultRules, ...((input ?? {}) as Partial<CrazyEightsRules>) };
    if (!Number.isInteger(r.targetScore) || r.targetScore < 25 || r.targetScore > 1000) {
      throw new Error('targetScore must be an integer from 25 to 1000');
    }
    if (typeof r.drawUntilPlay !== 'boolean') throw new Error('drawUntilPlay must be a boolean');
    return { targetScore: r.targetScore, drawUntilPlay: r.drawUntilPlay };
  },

  setup(players, rules, rng) {
    if (players < this.minPlayers || players > this.maxPlayers) throw new Error('Crazy Eights needs 2 to 7 players');
    const s: CrazyEightsState = {
      rules,
      players,
      phase: 'playing',
      handNumber: 1,
      dealer: rng.int(players),
      turn: 0,
      hands: [],
      stock: [],
      discard: [],
      activeSuit: 'S',
      hasDrawn: false,
      passes: 0,
      scores: Array.from({ length: players }, () => 0),
      history: [],
      winner: null,
    };
    deal(s, rng);
    return s;
  },

  status(state) {
    return state.phase;
  },

  toAct(state) {
    return state.phase === 'playing' ? state.turn : null;
  },

  legalMoves(state, seat) {
    if (this.toAct(state) !== seat) return [];
    const moves: CrazyEightsMove[] = [];
    const playable = state.hands[seat]!.filter((c) => canPlay(state, c));
    for (const card of playable) {
      if (rankOf(card) === '8') for (const suit of SUITS) moves.push({ type: 'play', card, suit });
      else moves.push({ type: 'play', card });
    }
    const stockLeft = canDrawFromStock(state);
    if (state.rules.drawUntilPlay) {
      if (playable.length === 0) moves.push(stockLeft ? { type: 'draw' } : { type: 'pass' });
    } else if (!state.hasDrawn && stockLeft) {
      moves.push({ type: 'draw' });
    } else if (state.hasDrawn || playable.length === 0) {
      moves.push({ type: 'pass' });
    }
    return moves;
  },

  applyMove(state, seat, move, rng) {
    const legal = findLegal(this.legalMoves(state, seat), move);
    if (!legal) throw new IllegalMoveError(this.toAct(state) === seat ? 'That move is not allowed' : 'It is not your turn');
    const s = clone(state);
    if (legal.type === 'draw') {
      draw(s, seat, rng);
      s.hasDrawn = true;
      return s;
    }
    if (legal.type === 'pass') {
      s.passes += 1;
      if (s.passes >= s.players && !canDrawFromStock(s)) {
        const totals = s.hands.map((h) => h.reduce((a, c) => a + cardPoints(c), 0));
        const low = Math.min(...totals);
        endHand(s, totals.indexOf(low), true);
        return s;
      }
      advance(s);
      return s;
    }
    s.passes = 0;
    s.hands[seat] = s.hands[seat]!.filter((c) => c !== legal.card);
    s.discard.push(legal.card);
    s.activeSuit = legal.suit ?? suitOf(legal.card);
    if (s.hands[seat]!.length === 0) {
      endHand(s, seat, false);
      return s;
    }
    advance(s);
    return s;
  },

  nextHand(state, rng) {
    if (state.phase !== 'handOver') throw new IllegalMoveError('The hand is not over');
    const s = clone(state);
    s.handNumber += 1;
    s.dealer = (s.dealer + 1) % s.players;
    deal(s, rng);
    return s;
  },

  viewFor(state, seat) {
    return {
      game: 'crazyEights',
      status: state.phase,
      phase: state.phase,
      mySeat: seat,
      toAct: this.toAct(state),
      legal: seat === null ? [] : this.legalMoves(state, seat),
      winners: state.winner === null ? [] : [state.winner],
      hand: seat === null ? [] : [...state.hands[seat]!],
      handCounts: state.hands.map((h) => h.length),
      topCard: topOf(state),
      activeSuit: state.activeSuit,
      stockCount: state.stock.length,
      dealer: state.dealer,
      hasDrawn: state.hasDrawn,
      scores: [...state.scores],
      history: clone(state.history),
      handNumber: state.handNumber,
      rules: { ...state.rules },
    };
  },

  botMove(state, seat) {
    const legal = this.legalMoves(state, seat);
    if (legal.length === 0) throw new Error('Bot has no legal move');
    const plays = legal.filter((m): m is Extract<CrazyEightsMove, { type: 'play' }> => m.type === 'play');
    const nonEight = plays.find((m) => rankOf(m.card) !== '8');
    if (nonEight) return nonEight;
    if (plays.length > 0) {
      const hand = state.hands[seat]!.filter((c) => c !== plays[0]!.card && rankOf(c) !== '8');
      const counts = SUITS.map((suit) => hand.filter((c) => suitOf(c) === suit).length);
      const best = SUITS[counts.indexOf(Math.max(...counts))]!;
      return { type: 'play', card: plays[0]!.card, suit: best };
    }
    return legal.find((m) => m.type === 'draw') ?? legal[0]!;
  },
};
