import type { GameId } from '@mycards/engine';
import { type ChatLine, type ClientMessage, PROTOCOL_VERSION, type ServerMessage, type TableSnapshot } from './messages';

export type ConnectionState = 'connecting' | 'open' | 'reconnecting' | 'closed';

export interface GameClientOptions {
  url: string;
  name: string;
  /** Resume token from a previous session, to take your seat back. */
  token?: string;
  /** WebSocket constructor; defaults to the global one (browsers, React Native, Node 22+). */
  WebSocketImpl?: typeof WebSocket;
  /** Max delay between reconnect attempts, ms. */
  maxBackoffMs?: number;
}

type Events = {
  state: ConnectionState;
  welcome: { playerId: string; token: string; name: string; resumed: boolean };
  table: TableSnapshot;
  left: void;
  chat: ChatLine;
  error: { code: string; message: string };
};
type Listener<K extends keyof Events> = (payload: Events[K]) => void;

/**
 * A WebSocket connection to the game server that reconnects with backoff and resumes its seat
 * using the server-issued token. Used by the Android app and by the server's integration tests.
 */
export class GameClient {
  private ws: WebSocket | null = null;
  private listeners = new Map<keyof Events, Set<(payload: never) => void>>();
  private attempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private closedByUser = false;
  private queue: ClientMessage[] = [];
  private ready = false;

  state: ConnectionState = 'closed';
  token: string | undefined;
  playerId: string | undefined;
  name: string;
  table: TableSnapshot | null = null;

  constructor(private readonly opts: GameClientOptions) {
    this.token = opts.token;
    this.name = opts.name;
  }

  on<K extends keyof Events>(event: K, fn: Listener<K>): () => void {
    let set = this.listeners.get(event);
    if (!set) this.listeners.set(event, (set = new Set()));
    const s = set as Set<Listener<K>>;
    s.add(fn);
    return () => {
      s.delete(fn);
    };
  }

  private emit<K extends keyof Events>(event: K, payload: Events[K]): void {
    (this.listeners.get(event) as Set<Listener<K>> | undefined)?.forEach((fn) => fn(payload));
  }

  private setState(s: ConnectionState): void {
    this.state = s;
    this.emit('state', s);
  }

  connect(): void {
    this.closedByUser = false;
    this.open();
  }

  private open(): void {
    const WS = this.opts.WebSocketImpl ?? globalThis.WebSocket;
    this.setState(this.attempts === 0 ? 'connecting' : 'reconnecting');
    this.ready = false;
    const ws = new WS(this.opts.url);
    this.ws = ws;
    ws.onopen = () => {
      this.attempts = 0;
      ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, name: this.name, token: this.token } satisfies ClientMessage));
      this.pingTimer = setInterval(() => this.sendNow({ t: 'ping' }), 20_000);
    };
    ws.onmessage = (ev) => this.handle(String(ev.data));
    ws.onclose = () => {
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.pingTimer = null;
      if (this.ws !== ws) return;
      this.ws = null;
      this.ready = false;
      if (this.closedByUser) {
        this.setState('closed');
        return;
      }
      this.scheduleReconnect();
    };
    ws.onerror = () => {
      /* onclose follows */
    };
  }

  private scheduleReconnect(): void {
    this.setState('reconnecting');
    const delay = Math.min(this.opts.maxBackoffMs ?? 15_000, 500 * 2 ** this.attempts);
    this.attempts += 1;
    this.reconnectTimer = setTimeout(() => this.open(), delay);
  }

  private handle(raw: string): void {
    let msg: ServerMessage;
    try {
      msg = JSON.parse(raw) as ServerMessage;
    } catch {
      return;
    }
    switch (msg.t) {
      case 'welcome':
        this.token = msg.token;
        this.playerId = msg.playerId;
        this.name = msg.name;
        this.ready = true;
        this.setState('open');
        this.emit('welcome', msg);
        for (const m of this.queue.splice(0)) this.sendNow(m);
        break;
      case 'table':
        this.table = msg.table;
        this.emit('table', msg.table);
        break;
      case 'left':
        this.table = null;
        this.emit('left', undefined);
        break;
      case 'chat':
        this.emit('chat', msg.line);
        break;
      case 'error':
        this.emit('error', { code: msg.code, message: msg.message });
        break;
      case 'pong':
        break;
    }
  }

  private sendNow(m: ClientMessage): void {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(m));
  }

  /** Sends now if connected, else queues until the next successful hello. */
  send(m: ClientMessage): void {
    if (this.ready) this.sendNow(m);
    else this.queue.push(m);
  }

  close(): void {
    this.closedByUser = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.ws?.close();
    if (!this.ws) this.setState('closed');
  }

  /** Drops the socket without telling the server, as a lost network would (for tests and app backgrounding). */
  dropConnection(): void {
    this.ws?.close();
  }

  setName(name: string): void {
    this.name = name;
    this.send({ t: 'setName', name });
  }
  createTable(game: GameId, opts: { seats?: number; rules?: Record<string, unknown> } = {}): void {
    this.send({ t: 'createTable', game, ...opts });
  }
  joinTable(code: string): void {
    this.send({ t: 'joinTable', code });
  }
  addBot(seat: number): void {
    this.send({ t: 'addBot', seat });
  }
  clearSeat(seat: number): void {
    this.send({ t: 'clearSeat', seat });
  }
  start(): void {
    this.send({ t: 'start' });
  }
  move(move: unknown): void {
    this.send({ t: 'move', move, version: this.table?.version ?? 0 });
  }
  rematch(): void {
    this.send({ t: 'rematch' });
  }
  leave(): void {
    this.send({ t: 'leave' });
  }
  chat(text: string): void {
    this.send({ t: 'chat', text });
  }
}
