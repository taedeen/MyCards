import { type Server, createServer } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { GameClient } from '@mycards/protocol';
import { startGameServer } from '../src';

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

function client(url: string, connectTimeoutMs = 2000) {
  const c = new GameClient({ url, name: 'A', connectTimeoutMs, maxBackoffMs: 100 });
  const states: string[] = [];
  c.on('state', (s) => states.push(s));
  cleanups.push(() => c.close());
  return { c, states };
}

const until = (pred: () => boolean, ms = 5000) =>
  new Promise<void>((resolve, reject) => {
    const t0 = Date.now();
    const tick = () => (pred() ? resolve() : Date.now() - t0 > ms ? reject(new Error('timed out')) : setTimeout(tick, 10));
    tick();
  });

/** A free port with nothing listening on it. */
async function deadPort(): Promise<number> {
  const s = await startGameServer({ port: 0, host: '127.0.0.1' });
  const port = s.port;
  await s.close();
  return port;
}

describe('connecting when there is no server', () => {
  it('reports "unreachable" once, without retrying, and drops queued requests', async () => {
    const port = await deadPort();
    const { c, states } = client(`ws://127.0.0.1:${port}/ws`);
    c.connect();
    c.createTable('spades'); // tapped while connecting
    await until(() => c.state === 'unreachable');
    expect(c.lastError).toBe('Could not connect');
    await new Promise((r) => setTimeout(r, 1000));
    expect(states).toEqual(['connecting', 'unreachable']);

    // The server comes up later: nothing happens until retry(), and the old tap is not replayed.
    const server = await startGameServer({ port, host: '127.0.0.1' });
    cleanups.push(() => server.close());
    await new Promise((r) => setTimeout(r, 300));
    expect(c.state).toBe('unreachable');
    c.retry();
    await until(() => c.state === 'open');
    await new Promise((r) => setTimeout(r, 300));
    expect(c.table).toBeNull();
    expect(server.hub.stats().tables).toBe(0);
  });

  it('gives up on a host that accepts the connection but never answers', async () => {
    const accepted: import('node:net').Socket[] = [];
    const silent: Server = createServer((s) => accepted.push(s)); // accept and say nothing
    await new Promise<void>((r) => silent.listen(0, '127.0.0.1', r));
    cleanups.push(() => {
      for (const s of accepted) s.destroy();
      return new Promise((r) => silent.close(r));
    });
    const port = (silent.address() as { port: number }).port;
    const { c } = client(`ws://127.0.0.1:${port}/ws`, 300);
    const t0 = Date.now();
    c.connect();
    await until(() => c.state === 'unreachable');
    expect(Date.now() - t0).toBeGreaterThanOrEqual(280);
    expect(c.lastError).toBe('The host did not answer in time');
  });

  it('refuses to send while unreachable, with an error the app can show', async () => {
    const { c } = client(`ws://127.0.0.1:${await deadPort()}/ws`);
    c.connect();
    await until(() => c.state === 'unreachable');
    const err = new Promise<string>((r) => c.on('error', (e) => r(e.code)));
    c.joinTable('ABCDEF');
    expect(await err).toBe('not_connected');
  });

  it('stops on a protocol version mismatch instead of retrying', async () => {
    const server = await startGameServer({ port: 0, host: '127.0.0.1' });
    cleanups.push(() => server.close());
    // A client from a future app version.
    const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
    const msg = await new Promise<string>((resolve) => {
      ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', v: 99, name: 'x' }));
      ws.onmessage = (e) => resolve(String(e.data));
    });
    ws.close();
    expect(JSON.parse(msg).code).toBe('version_mismatch');
  });

  it('after a working session, a drop retries automatically until the server is back', async () => {
    const server = await startGameServer({ port: 0, host: '127.0.0.1' });
    const port = server.port;
    const { c } = client(`ws://127.0.0.1:${port}/ws`);
    c.connect();
    await until(() => c.state === 'open');
    await server.close();
    await until(() => c.state === 'reconnecting');
    const again = await startGameServer({ port, host: '127.0.0.1' });
    cleanups.push(() => again.close());
    await until(() => c.state === 'open', 8000);
  });
});
