import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type SpadesView, seededRng } from '@mycards/engine';
import { GameClient, type TableSnapshot } from '@mycards/protocol';
import { type GameServer, startGameServer } from '../src';

let server: GameServer;
const clients: GameClient[] = [];

beforeEach(async () => {
  server = await startGameServer({
    port: 0,
    host: '127.0.0.1',
    botDelayMs: 0,
    handPauseMs: 0,
    reconnectGraceMs: 100,
    rng: seededRng(1234),
  });
});

afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  await server.close();
});

function client(name: string, token?: string): GameClient {
  const c = new GameClient({ url: `ws://127.0.0.1:${server.port}/ws`, name, token, maxBackoffMs: 100 });
  clients.push(c);
  c.connect();
  return c;
}

/** Resolves with the first table snapshot that satisfies the predicate. */
function waitForTable(c: GameClient, pred: (t: TableSnapshot) => boolean, timeoutMs = 10_000): Promise<TableSnapshot> {
  return new Promise((resolve, reject) => {
    if (c.table && pred(c.table)) return resolve(c.table);
    const timer = setTimeout(() => {
      off();
      reject(new Error(`timed out; last table: ${JSON.stringify(c.table)?.slice(0, 300)}`));
    }, timeoutMs);
    const off = c.on('table', (t) => {
      if (pred(t)) {
        clearTimeout(timer);
        off();
        resolve(t);
      }
    });
  });
}

function waitForError(c: GameClient): Promise<{ code: string; message: string }> {
  return new Promise((resolve) => {
    const off = c.on('error', (e) => {
      off();
      resolve(e);
    });
  });
}

describe('game server', () => {
  it('reports health', async () => {
    const res = await fetch(`http://127.0.0.1:${server.port}/health`);
    expect(await res.json()).toMatchObject({ ok: true });
  });

  it('creates a table, joins by code and link, and fills seats with bots', async () => {
    const host = client('Ana');
    host.createTable('spades');
    const t = await waitForTable(host, (t) => t.status === 'lobby');
    expect(t.code).toMatch(/^[A-Z2-9]{6}$/);
    expect(t.amHost).toBe(true);
    expect(t.seats).toHaveLength(4);

    const guest = client('Ben');
    guest.joinTable(`mycards://t/${t.code.toLowerCase()}`);
    const g = await waitForTable(guest, (x) => x.code === t.code);
    expect(g.mySeat).toBe(1);
    expect(g.amHost).toBe(false);

    const err = waitForError(guest);
    guest.addBot(2);
    expect((await err).code).toBe('not_host');

    host.addBot(2);
    host.addBot(3);
    const full = await waitForTable(host, (x) => x.seats.every((s) => s.occupied));
    expect(full.seats.map((s) => s.name)).toEqual(['Ana', 'Ben', 'Bot 3', 'Bot 4']);
  });

  it('refuses unknown codes, full tables and starting with empty seats', async () => {
    const a = client('A');
    let err = waitForError(a);
    a.joinTable('ZZZZZZ');
    expect((await err).code).toBe('no_table');

    a.createTable('crazyEights', { seats: 2 });
    const t = await waitForTable(a, (x) => x.status === 'lobby');
    err = waitForError(a);
    a.start();
    expect((await err).code).toBe('not_ready');

    const b = client('B');
    b.joinTable(t.code);
    await waitForTable(b, (x) => x.code === t.code);
    const c = client('C');
    err = waitForError(c);
    c.joinTable(t.code);
    expect((await err).code).toBe('table_full');
  });

  it('plays a full Spades game: one person and three bots', async () => {
    const me = client('Solo');
    me.createTable('spades', { rules: { targetScore: 100 } });
    await waitForTable(me, (t) => t.status === 'lobby');
    for (const seat of [1, 2, 3]) me.addBot(seat);
    await waitForTable(me, (t) => t.seats.every((s) => s.occupied));

    // Play whenever it's our turn, using the first legal move.
    me.on('table', (t) => {
      const v = t.view;
      if (t.status === 'playing' && v && v.toAct === t.mySeat && v.legal.length > 0) me.move(v.legal[0]);
    });
    me.start();
    const end = await waitForTable(me, (t) => t.status === 'gameOver', 30_000);
    const v = end.view as SpadesView;
    expect(Math.max(...v.scores)).toBeGreaterThanOrEqual(100);
    expect(v.winners).toHaveLength(2);
    // Never shown anyone else's cards.
    expect(v.hand.length).toBe(0);
  });

  it('rejects out-of-turn and stale moves', async () => {
    const a = client('A');
    a.createTable('crazyEights', { seats: 2 });
    const t = await waitForTable(a, (x) => x.status === 'lobby');
    const b = client('B');
    b.joinTable(t.code);
    await waitForTable(b, (x) => x.code === t.code);
    a.start();
    const playing = await waitForTable(a, (x) => x.status === 'playing');
    const toAct = playing.view!.toAct;
    const idle = toAct === 0 ? b : a;
    let err = waitForError(idle);
    idle.move({ type: 'draw' });
    expect((await err).code).toBe('illegal_move');

    const active = toAct === 0 ? a : b;
    await waitForTable(active, (x) => x.view?.toAct === x.mySeat);
    err = waitForError(active);
    active.send({ t: 'move', move: { type: 'draw' }, version: 1 });
    expect((await err).code).toBe('stale');
  });

  it('a dropped player resumes their seat with the token; a bot covers them meanwhile', async () => {
    const a = client('A');
    a.createTable('crazyEights', { seats: 2, rules: { targetScore: 1000 } });
    const t = await waitForTable(a, (x) => x.status === 'lobby');
    const b = client('B');
    b.joinTable(t.code);
    await waitForTable(b, (x) => x.code === t.code);
    a.start();
    await waitForTable(a, (x) => x.status === 'playing');

    const token = b.token!;
    b.close();
    // Grace period is 100 ms in tests; then a bot stands in and keeps the game moving.
    await waitForTable(a, (x) => x.seats[1]!.botStandIn);
    a.on('table', (x) => {
      const v = x.view;
      if (x.status === 'playing' && v && v.toAct === x.mySeat && v.legal.length > 0) a.move(v.legal[0]);
    });
    if (a.table?.view?.toAct === 0) a.move(a.table.view.legal[0]);
    const before = a.table!.version;
    await waitForTable(a, (x) => x.version > before + 4);

    const back = client('B again', token);
    const resumed = await waitForTable(back, (x) => x.code === t.code);
    expect(resumed.mySeat).toBe(1);
    expect(resumed.seats[1]!.name).toBe('B');
    await waitForTable(a, (x) => !x.seats[1]!.botStandIn && x.seats[1]!.connected);
  });

  it('a network drop reconnects automatically and keeps the seat', async () => {
    const a = client('A');
    a.createTable('spades');
    const t = await waitForTable(a, (x) => x.status === 'lobby');
    const id = a.playerId;
    a.dropConnection();
    await new Promise((r) => setTimeout(r, 300));
    const again = await waitForTable(a, (x) => x.code === t.code && x.seats[0]!.connected);
    expect(a.playerId).toBe(id);
    expect(again.amHost).toBe(true);
  });

  it('leaving mid-game hands the seat to a bot and passes host on', async () => {
    const a = client('A');
    a.createTable('crazyEights', { seats: 2 });
    const t = await waitForTable(a, (x) => x.status === 'lobby');
    const b = client('B');
    b.joinTable(t.code);
    await waitForTable(b, (x) => x.code === t.code);
    a.start();
    await waitForTable(b, (x) => x.status === 'playing');
    a.leave();
    const after = await waitForTable(b, (x) => x.seats[0]!.bot);
    expect(after.seats[0]!.name).toBe('A (bot)');
    expect(after.amHost).toBe(true);
  });

  it('broadcasts chat to the table', async () => {
    const a = client('A');
    a.createTable('spades');
    const t = await waitForTable(a, (x) => x.status === 'lobby');
    const b = client('B');
    b.joinTable(t.code);
    await waitForTable(b, (x) => x.code === t.code);
    const got = new Promise<string>((resolve) => b.on('chat', (l) => resolve(`${l.from}: ${l.text}`)));
    a.chat('  good luck \u0007 ');
    expect(await got).toBe('A: good luck');
  });

  it('rejects malformed messages and wrong protocol versions', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
    const msgs: string[] = [];
    ws.onmessage = (e) => msgs.push(String(e.data));
    await new Promise((r) => (ws.onopen = r));
    ws.send('not json');
    ws.send(JSON.stringify({ t: 'hello', v: 999, name: 'x' }));
    ws.send(JSON.stringify({ t: 'start' }));
    await new Promise((r) => setTimeout(r, 200));
    ws.close();
    expect(msgs.map((m) => JSON.parse(m).code)).toEqual(['bad_message', 'version_mismatch', 'not_hello']);
  });
});
