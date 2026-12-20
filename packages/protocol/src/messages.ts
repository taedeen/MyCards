import type { BaseView, GameId } from '@mycards/engine';

/** Bumped on any incompatible message change; the server refuses other versions. */
export const PROTOCOL_VERSION = 1;

export type ClientMessage =
  | { t: 'hello'; v: number; name: string; token?: string }
  | { t: 'setName'; name: string }
  | { t: 'createTable'; game: GameId; seats?: number; rules?: Record<string, unknown> }
  | { t: 'joinTable'; code: string }
  | { t: 'addBot'; seat: number }
  | { t: 'clearSeat'; seat: number }
  | { t: 'start' }
  | { t: 'move'; move: unknown; version: number }
  | { t: 'rematch' }
  | { t: 'leave' }
  | { t: 'chat'; text: string }
  | { t: 'ping' };

export type ErrorCode =
  | 'bad_message'
  | 'version_mismatch'
  | 'not_hello'
  | 'no_table'
  | 'table_full'
  | 'already_started'
  | 'not_host'
  | 'not_ready'
  | 'illegal_move'
  | 'stale'
  | 'bad_rules';

export interface SeatInfo {
  seat: number;
  occupied: boolean;
  name: string;
  bot: boolean;
  /** A bot is playing for a disconnected or departed person. */
  botStandIn: boolean;
  connected: boolean;
  isHost: boolean;
  isYou: boolean;
}

export type TableStatus = 'lobby' | 'playing' | 'handOver' | 'gameOver';

export interface TableSnapshot {
  code: string;
  game: GameId;
  gameName: string;
  rules: Record<string, unknown>;
  status: TableStatus;
  seats: SeatInfo[];
  mySeat: number;
  amHost: boolean;
  /** Increments on every change; moves must carry the version they were chosen against. */
  version: number;
  /** The game as this seat may see it; null in the lobby. */
  view: BaseView | null;
}

export interface ChatLine {
  from: string;
  seat: number;
  text: string;
  at: number;
}

export type ServerMessage =
  | { t: 'welcome'; playerId: string; token: string; name: string; resumed: boolean }
  | { t: 'table'; table: TableSnapshot }
  | { t: 'left' }
  | { t: 'chat'; line: ChatLine }
  | { t: 'error'; code: ErrorCode; message: string }
  | { t: 'pong' };

/** Table codes: 6 characters from 31 letters and digits with no look-alikes (no 0/O, 1/I/L). */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 6;

export function normalizeCode(input: string): string {
  return input.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** Pulls a table code out of a pasted link (mycards://t/K7Q2XM, https://…/t/K7Q2XM) or a bare code. */
export function parseTableCode(input: string): string | null {
  const m = /\/t\/([A-Za-z0-9-]+)/.exec(input);
  const code = normalizeCode(m ? m[1]! : input);
  if (code.length !== CODE_LENGTH) return null;
  for (const ch of code) if (!CODE_ALPHABET.includes(ch)) return null;
  return code;
}

export function inviteLink(code: string): string {
  return `mycards://t/${code}`;
}
