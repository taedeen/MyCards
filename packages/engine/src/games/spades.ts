import { type Card, rankValue, sortHand, standardDeck, suitOf } from '../cards';
import { type BaseView, type GameDefinition, IllegalMoveError, clone, findLegal } from '../game';
import { type Rng, shuffle } from '../rng';

export interface SpadesRules {
  /** First team to reach this score (and lead) wins; a team at minus this score loses. */
  targetScore: number;
  /** Allow a bid of 0 ("nil"): +100 if the bidder takes no tricks, −100 otherwise. */
  nil: boolean;
  /** Every 10 accumulated overtricks ("bags") costs the team 100 points. */
  bagPenalty: boolean;
}

export type SpadesMove = { type: 'bid'; bid: number } | { type: 'play'; card: Card };

export interface TrickCard {
  seat: number;
  card: Card;
}

export interface SpadesHandResult {
  bids: number[];
  tricks: number[];
  /** Points each team scored this hand (team 0 = seats 0 and 2, team 1 = seats 1 and 3). */
  points: [number, number];
  bagPenalty: [boolean, boolean];
}

export interface SpadesState {
  rules: SpadesRules;
  phase: 'bidding' | 'playing' | 'handOver' | 'gameOver';
  handNumber: number;
  dealer: number;
  turn: number;
  hands: Card[][];
  bids: (number | null)[];
  trick: TrickCard[];
  lastTrick: TrickCard[] | null;
  lastTrickWinner: number | null;
  tricksWon: number[];
  spadesBroken: boolean;
  scores: [number, number];
  bags: [number, number];
  history: SpadesHandResult[];
  winnerTeam: 0 | 1 | null;
}

export interface SpadesView extends BaseView {
  game: 'spades';
  phase: SpadesState['phase'];
  legal: SpadesMove[];
  hand: Card[];
  handCounts: number[];
  dealer: number;
  bids: (number | null)[];
  trick: TrickCard[];
  lastTrick: TrickCard[] | null;
  lastTrickWinner: number | null;
  tricksWon: number[];
  spadesBroken: boolean;
  scores: [number, number];
  bags: [number, number];
  history: SpadesHandResult[];
  handNumber: number;
  rules: SpadesRules;
  winnerTeam: 0 | 1 | null;
}

const PLAYERS = 4;
export const teamOf = (seat: number): 0 | 1 => (seat % 2) as 0 | 1;
const next = (seat: number) => (seat + 1) % PLAYERS;

function deal(state: SpadesState, rng: Rng): void {
  const deck = shuffle(standardDeck(), rng);
  state.hands = [0, 1, 2, 3].map((p) => sortHand(deck.slice(p * 13, p * 13 + 13)));
  state.bids = [null, null, null, null];
  state.trick = [];
  state.lastTrick = null;
  state.lastTrickWinner = null;
  state.tricksWon = [0, 0, 0, 0];
  state.spadesBroken = false;
  state.phase = 'bidding';
  state.turn = next(state.dealer);
}

/** Seat that wins a complete trick: highest spade, else highest card of the suit led. */
export function trickWinner(trick: readonly TrickCard[]): number {
  let best = trick[0]!;
  for (const t of trick.slice(1)) {
    const bs = suitOf(best.card);
    const ts = suitOf(t.card);
    if ((ts === bs && rankValue(t.card) > rankValue(best.card)) || (ts === 'S' && bs !== 'S')) best = t;
  }
  return best.seat;
}

function legalPlays(state: SpadesState, seat: number): Card[] {
  const hand = state.hands[seat]!;
  if (state.trick.length === 0) {
    if (state.spadesBroken) return hand;
    const nonSpades = hand.filter((c) => suitOf(c) !== 'S');
    return nonSpades.length > 0 ? nonSpades : hand;
  }
  const led = suitOf(state.trick[0]!.card);
  const following = hand.filter((c) => suitOf(c) === led);
  return following.length > 0 ? following : hand;
}

function scoreHand(state: SpadesState): void {
  const result: SpadesHandResult = {
    bids: state.bids.map((b) => b ?? 0),
    tricks: [...state.tricksWon],
    points: [0, 0],
    bagPenalty: [false, false],
  };
  for (const team of [0, 1] as const) {
    const seats = [team, team + 2];
    let points = 0;
    let contract = 0;
    let taken = 0;
    let bags = 0;
    for (const s of seats) {
      const bid = state.bids[s]!;
      const tricks = state.tricksWon[s]!;
      if (bid === 0 && state.rules.nil) {
        points += tricks === 0 ? 100 : -100;
        bags += tricks; // a failed nil's tricks still count as overtricks
      } else {
        contract += bid;
        taken += tricks;
      }
    }
    if (contract > 0) {
      if (taken >= contract) {
        points += contract * 10 + (taken - contract);
        bags += taken - contract;
      } else {
        points -= contract * 10;
      }
    } else {
      bags += taken;
      points += taken;
    }
    state.bags[team] += bags;
    if (state.rules.bagPenalty && state.bags[team] >= 10) {
      state.bags[team] -= 10;
      points -= 100;
      result.bagPenalty[team] = true;
    }
    state.scores[team] += points;
    result.points[team] = points;
  }
  state.history.push(result);
  const [a, b] = state.scores;
  const target = state.rules.targetScore;
  if ((a >= target || b >= target) && a !== b) {
    state.phase = 'gameOver';
    state.winnerTeam = a > b ? 0 : 1;
  } else if ((a <= -target || b <= -target) && a !== b) {
    // A team sunk to minus the target loses, so a game cannot run forever.
    state.phase = 'gameOver';
    state.winnerTeam = a > b ? 0 : 1;
  } else {
    state.phase = 'handOver';
  }
}

export const spades: GameDefinition<SpadesState, SpadesMove, SpadesView, SpadesRules> = {
  id: 'spades',
  name: 'Spades',
  minPlayers: 4,
  maxPlayers: 4,
  defaultRules: { targetScore: 500, nil: true, bagPenalty: true },

  parseRules(input) {
    const r = { ...this.defaultRules, ...((input ?? {}) as Partial<SpadesRules>) };
    if (!Number.isInteger(r.targetScore) || r.targetScore < 50 || r.targetScore > 1000) {
      throw new Error('targetScore must be an integer from 50 to 1000');
    }
    if (typeof r.nil !== 'boolean' || typeof r.bagPenalty !== 'boolean') throw new Error('nil and bagPenalty must be booleans');
    return { targetScore: r.targetScore, nil: r.nil, bagPenalty: r.bagPenalty };
  },

  setup(players, rules, rng) {
    if (players !== PLAYERS) throw new Error('Spades needs exactly 4 players');
    const state: SpadesState = {
      rules,
      phase: 'bidding',
      handNumber: 1,
      dealer: rng.int(PLAYERS),
      turn: 0,
      hands: [],
      bids: [],
      trick: [],
      lastTrick: null,
      lastTrickWinner: null,
      tricksWon: [],
      spadesBroken: false,
      scores: [0, 0],
      bags: [0, 0],
      history: [],
      winnerTeam: null,
    };
    deal(state, rng);
    return state;
  },

  status(state) {
    return state.phase === 'handOver' ? 'handOver' : state.phase === 'gameOver' ? 'gameOver' : 'playing';
  },

  toAct(state) {
    return state.phase === 'bidding' || state.phase === 'playing' ? state.turn : null;
  },

  legalMoves(state, seat) {
    if (this.toAct(state) !== seat) return [];
    if (state.phase === 'bidding') {
      const min = state.rules.nil ? 0 : 1;
      const moves: SpadesMove[] = [];
      for (let bid = min; bid <= 13; bid++) moves.push({ type: 'bid', bid });
      return moves;
    }
    return legalPlays(state, seat).map((card) => ({ type: 'play', card }));
  },

  applyMove(state, seat, move) {
    const legal = findLegal(this.legalMoves(state, seat), move);
    if (!legal) throw new IllegalMoveError(this.toAct(state) === seat ? 'That move is not allowed' : 'It is not your turn');
    const s = clone(state);
    if (legal.type === 'bid') {
      s.bids[seat] = legal.bid;
      s.turn = next(seat);
      if (s.bids.every((b) => b !== null)) {
        s.phase = 'playing';
        s.turn = next(s.dealer);
      }
      return s;
    }
    s.hands[seat] = s.hands[seat]!.filter((c) => c !== legal.card);
    s.trick.push({ seat, card: legal.card });
    if (suitOf(legal.card) === 'S') s.spadesBroken = true;
    if (s.trick.length < PLAYERS) {
      s.turn = next(seat);
      return s;
    }
    const winner = trickWinner(s.trick);
    s.tricksWon[winner]! += 1;
    s.lastTrick = s.trick;
    s.lastTrickWinner = winner;
    s.trick = [];
    s.turn = winner;
    if (s.hands.every((h) => h.length === 0)) scoreHand(s);
    return s;
  },

  nextHand(state, rng) {
    if (state.phase !== 'handOver') throw new IllegalMoveError('The hand is not over');
    const s = clone(state);
    s.handNumber += 1;
    s.dealer = next(s.dealer);
    deal(s, rng);
    return s;
  },

  viewFor(state, seat) {
    const status = this.status(state);
    return {
      game: 'spades',
      status,
      phase: state.phase,
      mySeat: seat,
      toAct: this.toAct(state),
      legal: seat === null ? [] : this.legalMoves(state, seat),
      winners: state.winnerTeam === null ? [] : [state.winnerTeam, state.winnerTeam + 2],
      hand: seat === null ? [] : [...state.hands[seat]!],
      handCounts: state.hands.map((h) => h.length),
      dealer: state.dealer,
      bids: [...state.bids],
      trick: clone(state.trick),
      lastTrick: clone(state.lastTrick),
      lastTrickWinner: state.lastTrickWinner,
      tricksWon: [...state.tricksWon],
      spadesBroken: state.spadesBroken,
      scores: [...state.scores],
      bags: [...state.bags],
      history: clone(state.history),
      handNumber: state.handNumber,
      rules: { ...state.rules },
      winnerTeam: state.winnerTeam,
    };
  },

  botMove(state, seat) {
    const legal = this.legalMoves(state, seat);
    if (legal.length === 0) throw new Error('Bot has no legal move');
    if (state.phase === 'bidding') return { type: 'bid', bid: estimateTricks(state.hands[seat]!) };
    const cards = legal.map((m) => (m as { card: Card }).card);
    return { type: 'play', card: chooseBotCard(state, seat, cards) };
  },
};

/** Simple trick estimate: aces, guarded kings, top spades and long spades. */
export function estimateTricks(hand: readonly Card[]): number {
  let tricks = 0;
  const bySuit = (s: string) => hand.filter((c) => suitOf(c) === s);
  for (const suit of ['H', 'D', 'C']) {
    const cards = bySuit(suit);
    if (cards.some((c) => c[0] === 'A')) tricks += 1;
    if (cards.some((c) => c[0] === 'K') && cards.length >= 2 && cards.length <= 5) tricks += 1;
  }
  const spadeCards = bySuit('S');
  for (const r of ['A', 'K', 'Q']) if (spadeCards.some((c) => c[0] === r)) tricks += 1;
  tricks += Math.max(0, spadeCards.length - 3);
  return Math.min(13, Math.max(1, tricks));
}

const lowest = (cards: readonly Card[]) =>
  [...cards].sort((a, b) => (suitOf(a) === 'S' ? 1 : 0) - (suitOf(b) === 'S' ? 1 : 0) || rankValue(a) - rankValue(b))[0]!;

function chooseBotCard(state: SpadesState, seat: number, legal: Card[]): Card {
  if (state.trick.length === 0) {
    const aces = legal.filter((c) => c[0] === 'A' && suitOf(c) !== 'S');
    return aces[0] ?? lowest(legal);
  }
  const winning = trickWinner(state.trick);
  if (teamOf(winning) === teamOf(seat)) return lowest(legal);
  const beaters = legal.filter((c) => trickWinner([...state.trick, { seat, card: c }]) === seat);
  if (beaters.length > 0) {
    return [...beaters].sort((a, b) => (suitOf(a) === 'S' ? 1 : 0) - (suitOf(b) === 'S' ? 1 : 0) || rankValue(a) - rankValue(b))[0]!;
  }
  return lowest(legal);
}
