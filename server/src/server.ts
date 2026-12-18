import { type IncomingMessage, type ServerResponse, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocketServer } from 'ws';
import { Hub, type HubOptions } from './hub';
import { parseClientMessage } from './validate';

export interface GameServerOptions extends Partial<HubOptions> {
  port?: number;
  host?: string;
  /** How often idle tables are swept, ms. */
  sweepIntervalMs?: number;
  /** Messages a single connection may send per second before it is dropped. */
  maxMessagesPerSecond?: number;
}

export interface GameServer {
  port: number;
  hub: Hub;
  close(): Promise<void>;
}

/** Starts the HTTP + WebSocket server. WebSocket endpoint: /ws. Health check: /health. */
export async function startGameServer(opts: GameServerOptions = {}): Promise<GameServer> {
  const hub = new Hub(opts);
  const maxRate = opts.maxMessagesPerSecond ?? 40;

  const http = createServer((req: IncomingMessage, res: ServerResponse) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, ...hub.stats() }));
      return;
    }
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('MyCards game server. Connect a client to /ws.\n');
  });

  const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: 16 * 1024 });
  wss.on('connection', (ws) => {
    const conn = { send: (d: string) => ws.send(d), close: () => ws.close() };
    hub.connect(conn);
    let windowStart = Date.now();
    let count = 0;
    let alive = true;
    ws.on('pong', () => (alive = true));
    const heartbeat = setInterval(() => {
      if (!alive) return ws.terminate();
      alive = false;
      ws.ping();
    }, 30_000);
    ws.on('message', (data, isBinary) => {
      const now = Date.now();
      if (now - windowStart >= 1000) {
        windowStart = now;
        count = 0;
      }
      if (++count > maxRate) return ws.close(1008, 'Too many messages');
      const msg = isBinary ? null : parseClientMessage(data.toString());
      if (!msg) {
        ws.send(JSON.stringify({ t: 'error', code: 'bad_message', message: 'Malformed message' }));
        return;
      }
      hub.message(conn, msg);
    });
    ws.on('close', () => {
      clearInterval(heartbeat);
      hub.disconnect(conn);
    });
    ws.on('error', () => ws.close());
  });

  const sweeper = setInterval(() => hub.sweep(), opts.sweepIntervalMs ?? 60_000);

  await new Promise<void>((resolve) => http.listen(opts.port ?? 8080, opts.host ?? '0.0.0.0', resolve));
  const port = (http.address() as AddressInfo).port;

  return {
    port,
    hub,
    close: () =>
      new Promise<void>((resolve) => {
        clearInterval(sweeper);
        hub.shutdown();
        for (const c of wss.clients) c.terminate();
        wss.close();
        http.close(() => resolve());
      }),
  };
}
