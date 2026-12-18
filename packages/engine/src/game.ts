import type { Rng } from './rng';

export type GameStatus = 'playing' | 'handOver' | 'gameOver';

export class IllegalMoveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IllegalMoveError';
  }
}

/** Fields every game's player view carries, so clients can render any game generically. */
export interface BaseView {
  game: string;
  status: GameStatus;
  /** The seat the view is for, or null for a spectator. */
  mySeat: number | null;
  /** Seat whose turn it is, or null between hands. */
  toAct: number | null;
  /** Legal moves for mySeat; empty unless it is that seat's turn. */
  legal: unknown[];
  /** Winning seats once status is "gameOver". */
  winners: number[];
}

/**
 * A game plugin. All functions are pure: they never mutate their input state, so a log of moves
 * replays identically for reconnects, replays and dispute checks.
 */
export interface GameDefinition<State = unknown, Move = unknown, View extends BaseView = BaseView, Rules = unknown> {
  id: string;
  name: string;
  minPlayers: number;
  maxPlayers: number;
  defaultRules: Rules;
  /** Merges and validates client-supplied rules over the defaults. Throws on invalid values. */
  parseRules(input: unknown): Rules;
  setup(players: number, rules: Rules, rng: Rng): State;
  status(state: State): GameStatus;
  toAct(state: State): number | null;
  legalMoves(state: State, seat: number): Move[];
  /** Applies a move. Throws IllegalMoveError if it is not legal for that seat now. */
  applyMove(state: State, seat: number, move: Move, rng: Rng): State;
  /** Starts the next hand after status is "handOver". */
  nextHand(state: State, rng: Rng): State;
  /** What one seat may see: never another seat's hidden cards. */
  viewFor(state: State, seat: number | null): View;
  botMove(state: State, seat: number, rng: Rng): Move;
}

/** Canonical key for comparing moves structurally (sorted object keys). */
export function moveKey(move: unknown): string {
  return JSON.stringify(move, (_k, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
      : v,
  );
}

export function findLegal<M>(legal: readonly M[], move: unknown): M | undefined {
  const key = moveKey(move);
  return legal.find((m) => moveKey(m) === key);
}

/** Deep copy of plain JSON game state (works on every JS engine, including Hermes). */
export function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
