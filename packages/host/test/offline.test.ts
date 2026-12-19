import net from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { seededRng } from '@mycards/engine';
import { GameClient, type TableSnapshot } from '@mycards/protocol';
import { Hub, type NetLike, lanWebSocket, loopbackWebSocket, parseLanAddress, startLanHost } from '../src';

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

function hub() {
  // Bots and autoplay move at machine speed here, far faster than people, so lift the abuse limit.
  const h = new Hub({ botDelayMs: 0, handPauseMs: 0, reconnectGraceMs: 100, maxMessagesPerSecond: 10_000, rng: seededRng(7) });
  cleanups.push(() => h.shutdown());
  return h;
}

function track(c: GameClient) {
  cleanups.push(() => c.close());
  c.connect();
  return c;
}

const waitFor = (c: GameClient, pred: (t: TableSnapshot) => boolean, ms = 15000) =>
  new Promise<TableSnapshot>((resolve, reject) => {
    if (c.table && pred(c.table)) return resolve(c.table);
    const timer = setTimeout(() => reject(new Error(`timed out: toAct=${c.table?.view?.toAct} me=${c.table?.mySeat} status=${c.table?.status} conn=${c.state} seats=${JSON.stringify(c.table?.seats.map((s) => [s.name, s.connected, s.botStandIn]))}`)), ms);
    const off = c.on('table', (t) => {
      if (pred(t)) {
        clearTimeout(timer);
        off();
        resolve(t);
      }
    });
  });

/** Plays the first legal move when it is this client's turn: once per table version, as a person would. */
function autoplay(c: GameClient) {
  let last = -1;
  c.on('table', (t) => {
    const v = t.view;
    if (t.status === 'playing' && v && v.toAct === t.mySeat && v.legal.length > 0 && t.version !== last) {
      last = t.version;
      // Bid 3 in Spades (the first legal bid is nil); otherwise the first legal move.
      c.move(v.legal.find((m) => (m as { bid?: number }).bid === 3) ?? v.legal[0]);
    }
  });
}

describe('offline: game hosted inside the app (loopback)', () => {
  it('plays a whole game against bots with no network at all', async () => {
    const h = hub();
    const me = track(new GameClient({ url: 'local://', name: 'Me', WebSocketImpl: loopbackWebSocket(h) }));
    me.createTable('crazyEights', { seats: 3 });
    await waitFor(me, (t) => t.status === 'lobby');
    me.addBot(1);
    me.addBot(2);
    autoplay(me);
    me.start();
    const end = await waitFor(me, (t) => t.status === 'gameOver');
    expect(Math.max(...(end.view as unknown as { scores: number[] }).scores)).toBeGreaterThanOrEqual(100);
  });
});

describe('nearby: one phone hosts over the local network', () => {
  it('guests join by address and code, and everyone plays to the end', async () => {
    const h = hub();
    const lan = await startLanHost(h, net as unknown as NetLike, 0, '127.0.0.1');
    cleanups.push(() => lan.close());

    const host = track(new GameClient({ url: 'local://', name: 'Host', WebSocketImpl: loopbackWebSocket(h) }));
    host.createTable('spades', { rules: { targetScore: 100 } });
    const t = await waitFor(host, (x) => x.status === 'lobby');

    const LanWS = lanWebSocket(net as unknown as NetLike);
    const g1 = track(new GameClient({ url: `tcp://127.0.0.1:${lan.port}`, name: 'Guest 1', WebSocketImpl: LanWS }));
    const g2 = track(new GameClient({ url: `127.0.0.1:${lan.port}`, name: 'Guest 2', WebSocketImpl: LanWS }));
    g1.joinTable(t.code);
    g2.joinTable(t.code);
    await waitFor(host, (x) => x.seats.filter((s) => s.occupied).length === 3);
    host.addBot(3);
    for (const c of [host, g1, g2]) autoplay(c);
    await waitFor(host, (x) => x.seats.every((s) => s.occupied));
    host.start();
    const ends = await Promise.all([host, g1, g2].map((c) => waitFor(c, (x) => x.status === 'gameOver', 30000)));
    expect(new Set(ends.map((e) => e.code)).size).toBe(1);
    expect(ends.map((e) => e.mySeat).sort()).toEqual([0, 1, 2]);
  });

  it('a guest that cannot reach the host is told so, without endless retries', async () => {
    const LanWS = lanWebSocket(net as unknown as NetLike);
    const probe = await startLanHost(hub(), net as unknown as NetLike, 0, '127.0.0.1');
    const port = probe.port;
    await probe.close();
    const g = track(new GameClient({ url: `tcp://127.0.0.1:${port}`, name: 'G', WebSocketImpl: LanWS }));
    await new Promise<void>((r) => g.on('state', (s) => s === 'unreachable' && r()));
    expect(g.lastError).toBe('Could not connect');
  });

  it('reassembles messages split across network packets', async () => {
    const h = hub();
    const lan = await startLanHost(h, net as unknown as NetLike, 0, '127.0.0.1');
    cleanups.push(() => lan.close());
    const reply = await new Promise<string>((resolve) => {
      const s = net.createConnection({ host: '127.0.0.1', port: lan.port }, () => {
        const hello = JSON.stringify({ t: 'hello', v: 1, name: 'Split' });
        s.write(hello.slice(0, 10));
        setTimeout(() => s.write(`${hello.slice(10)}\n`), 50);
      });
      s.setEncoding('utf8');
      s.on('data', (d) => {
        resolve(String(d));
        s.destroy();
      });
    });
    expect(JSON.parse(reply.trim())).toMatchObject({ t: 'welcome', name: 'Split' });
  });

  it('parses host addresses', () => {
    expect(parseLanAddress('192.168.43.1')).toEqual({ host: '192.168.43.1', port: 8642 });
    expect(parseLanAddress('tcp://10.0.0.5:9000')).toEqual({ host: '10.0.0.5', port: 9000 });
    expect(parseLanAddress(' phone.local ')).toEqual({ host: 'phone.local', port: 8642 });
    expect(parseLanAddress('bad address')).toBeNull();
    expect(parseLanAddress('1.2.3.4:99999')).toBeNull();
  });
});

describe('abuse guard', () => {
  it('drops a connection that floods the host, and the client reconnects', async () => {
    const h = new Hub({ maxMessagesPerSecond: 5, rng: seededRng(1) });
    cleanups.push(() => h.shutdown());
    const c = track(new GameClient({ url: 'local://', name: 'Flood', WebSocketImpl: loopbackWebSocket(h), maxBackoffMs: 50 }));
    await new Promise<void>((r) => c.on('state', (s) => s === 'open' && r()));
    const states: string[] = [];
    c.on('state', (s) => states.push(s));
    for (let i = 0; i < 20; i++) c.chat('spam');
    await new Promise<void>((r) => c.on('state', (s) => s === 'open' && r()));
    expect(states).toEqual(['reconnecting', 'open']);
  });
});
