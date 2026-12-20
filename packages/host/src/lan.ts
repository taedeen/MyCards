import type { Hub } from './hub';
import { openSession } from './session';
import { CLOSED, CONNECTING, OPEN, type WebSocketFactory, type WebSocketLike } from '@mycards/protocol';

/**
 * Local-network play with no central server: one phone hosts a Hub and others connect to it over
 * plain TCP on the same Wi-Fi or the host's hotspot. Messages are newline-delimited JSON.
 *
 * Written against the subset of Node's `net` API that react-native-tcp-socket also provides, so the
 * same code runs on Android and in Node tests.
 */

export const LAN_PORT = 8642;
const MAX_LINE = 16 * 1024;

export interface NetSocketLike {
  write(data: string): unknown;
  destroy(): unknown;
  setEncoding?(encoding: 'utf8'): unknown;
  setNoDelay?(noDelay: boolean): unknown;
  on(event: 'data', cb: (data: unknown) => void): unknown;
  on(event: 'connect' | 'close', cb: () => void): unknown;
  on(event: 'error', cb: (err: unknown) => void): unknown;
}

export interface NetServerLike {
  listen(options: { port: number; host?: string }, cb?: () => void): unknown;
  close(cb?: () => void): unknown;
  address?(): unknown;
  on(event: 'error', cb: (err: unknown) => void): unknown;
}

export interface NetLike {
  createServer(listener: (socket: NetSocketLike) => void): NetServerLike;
  createConnection(options: { host: string; port: number }, cb?: () => void): NetSocketLike;
}

/** Splits a byte stream into lines; returns false (and stops) if a line grows past the limit. */
function lineReader(onLine: (line: string) => void): (chunk: unknown) => boolean {
  let buf = '';
  return (chunk) => {
    buf += typeof chunk === 'string' ? chunk : String((chunk as { toString(e: string): string }).toString('utf8'));
    let i: number;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      if (line.trim()) onLine(line);
    }
    return buf.length <= MAX_LINE;
  };
}

export interface LanHost {
  port: number;
  close(): Promise<void>;
}

/** Starts accepting nearby players on the given port and feeds them into the hub. */
export function startLanHost(hub: Hub, net: NetLike, port = LAN_PORT, host = '0.0.0.0'): Promise<LanHost> {
  const sockets = new Set<NetSocketLike>();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.setEncoding?.('utf8');
    // Small, latency-sensitive messages: send each at once instead of waiting to batch them.
    socket.setNoDelay?.(true);
    let ended = false;
    const end = () => {
      if (ended) return;
      ended = true;
      sockets.delete(socket);
      session.closed();
      socket.destroy();
    };
    const session = openSession(hub, { send: (d) => socket.write(`${d}\n`), close: end });
    const read = lineReader((line) => session.receive(line));
    socket.on('data', (chunk) => {
      if (!read(chunk)) end();
    });
    socket.on('close', end);
    socket.on('error', end);
  });
  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen({ port, host }, () =>
      resolve({
        port: (server.address?.() as { port?: number } | null)?.port ?? port,
        close: () =>
          new Promise<void>((done) => {
            for (const s of sockets) s.destroy();
            server.close(() => done());
          }),
      }),
    );
  });
}

/** Parses "tcp://host:port", "host:port" or just "host" (default port). */
export function parseLanAddress(input: string): { host: string; port: number } | null {
  const s = input.trim().replace(/^tcp:\/\//, '');
  const m = /^([A-Za-z0-9.\-]+|\[[0-9a-fA-F:]+\])(?::(\d{1,5}))?$/.exec(s);
  if (!m) return null;
  const port = m[2] ? Number(m[2]) : LAN_PORT;
  if (port < 1 || port > 65535) return null;
  return { host: m[1]!.replace(/^\[|\]$/g, ''), port };
}

/** A WebSocket stand-in that connects to a nearby phone's LAN host. URL form: tcp://host:port. */
export function lanWebSocket(net: NetLike): WebSocketFactory {
  return class LanSocket implements WebSocketLike {
    readyState = CONNECTING;
    onopen: WebSocketLike['onopen'] = null;
    onmessage: WebSocketLike['onmessage'] = null;
    onclose: WebSocketLike['onclose'] = null;
    onerror: WebSocketLike['onerror'] = null;
    private socket: NetSocketLike | null = null;

    constructor(url: string) {
      const addr = parseLanAddress(url);
      if (!addr) {
        setTimeout(() => this.fail(new Error('Bad address')), 0);
        return;
      }
      const socket = net.createConnection(addr, () => {
        if (this.readyState !== CONNECTING) return;
        this.readyState = OPEN;
        this.onopen?.({});
      });
      this.socket = socket;
      socket.setEncoding?.('utf8');
      socket.setNoDelay?.(true);
      const read = lineReader((line) => this.readyState === OPEN && this.onmessage?.({ data: line }));
      socket.on('data', (chunk) => {
        if (!read(chunk)) this.close();
      });
      socket.on('error', (err) => this.fail(err));
      socket.on('close', () => this.fail(null));
    }

    send(data: string): void {
      if (this.readyState === OPEN) this.socket?.write(`${data}\n`);
    }

    close(): void {
      this.fail(null);
    }

    private fail(err: unknown): void {
      if (this.readyState === CLOSED) return;
      this.readyState = CLOSED;
      this.socket?.destroy();
      if (err) this.onerror?.(err);
      this.onclose?.({});
    }
  };
}
