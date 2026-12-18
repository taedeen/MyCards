export * from './cards';
export * from './rng';
export * from './game';
export * from './games/spades';
export * from './games/crazyEights';

import type { GameDefinition } from './game';
import { crazyEights } from './games/crazyEights';
import { spades } from './games/spades';

/** Every game the platform can host, keyed by id. */
export const GAMES: Record<string, GameDefinition<any, any, any, any>> = {
  [spades.id]: spades,
  [crazyEights.id]: crazyEights,
};

export type GameId = 'spades' | 'crazyEights';
