import type { ClientMessage } from '@mycards/protocol';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => Number.isInteger(v);
const isStr = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;

/** Parses and shape-checks one client message; returns null if it is malformed. */
export function parseClientMessage(raw: string): ClientMessage | null {
  let m: unknown;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObj(m) || typeof m.t !== 'string') return null;
  switch (m.t) {
    case 'hello':
      return isInt(m.v) && isStr(m.name, 200) && (m.token === undefined || isStr(m.token, 128))
        ? { t: 'hello', v: m.v, name: m.name, token: m.token as string | undefined }
        : null;
    case 'setName':
      return isStr(m.name, 200) ? { t: 'setName', name: m.name } : null;
    case 'createTable':
      if (m.game !== 'spades' && m.game !== 'crazyEights') return null;
      if (m.seats !== undefined && !isInt(m.seats)) return null;
      if (m.rules !== undefined && !isObj(m.rules)) return null;
      return { t: 'createTable', game: m.game, seats: m.seats as number | undefined, rules: m.rules as Record<string, unknown> | undefined };
    case 'joinTable':
      return isStr(m.code, 200) ? { t: 'joinTable', code: m.code } : null;
    case 'addBot':
    case 'clearSeat':
      return isInt(m.seat) ? { t: m.t, seat: m.seat } : null;
    case 'move':
      return isInt(m.version) && 'move' in m ? { t: 'move', move: m.move, version: m.version } : null;
    case 'chat':
      return isStr(m.text, 1000) ? { t: 'chat', text: m.text } : null;
    case 'start':
    case 'rematch':
    case 'leave':
    case 'ping':
      return { t: m.t };
    default:
      return null;
  }
}

/** Display names: trimmed, control characters removed, 1–24 characters. */
export function cleanName(input: string): string {
  const name = input.replace(/[\p{C}]/gu, '').trim().slice(0, 24);
  return name.length > 0 ? name : 'Player';
}
