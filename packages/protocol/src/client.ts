import type { GameId } from '@mycards/engine';
import { type ChatLine, type ClientMessage, PROTOCOL_VERSION, type ServerMessage, type TableSnapshot } from './messages';
import type { WebSocketFactory, WebSocketLike } from './socketLike';

/**
 * - connecting: first attempt in progress.
 * - open: connected and greeted by the host.
 * - reconnecting: the connection dropped after working; retrying with backoff.
 * - unreachable: the first attempt failed or timed out; no automatic retries (call retry()).
 * - closed: closed on purpose.
 */
export type ConnectionState = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'unreachable' | 'closed';

export interface GameClientOptions {
  /** ws://, wss://, or a transport-specific address (tcp://host:port, local://). */
  url: string;
  name: string;
  /** Resume token from a previous session, to take your seat back. */
  token?: string;
  /** Socket constructor; defaults to the global WebSocket (browsers, React Native, Node 22+). */
  WebSocketImpl?: WebSocketFactory;
  /** Give up on one attempt if the host has not greeted us within this time, ms. */
  connectTimeoutMs?: number;
  /** Max delay between reconnect attempts after a drop, ms. */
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
 * A connection to a table host (the central server, a nearby phone, or this phone) that
 * reconnects after drops and resumes its seat using the host-issued token.
 */
export class GameClient {
  private ws: WebSocketLike | null = null;
  private listeners = new Map<keyof Events, Set<(payload: never) => void>>();
  private attempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private connectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private closedByUser = false;
  private queue: ClientMessage[] = [];
  private ready = false;
  /** True once any attempt has been greeted; only then do drops trigger automatic reconnects. */
  private everConnected = false;

  state: ConnectionState = 'idle';
  /** Why the last attempt failed, for display. */
  lastError: string | null = null;
  token: string | undefined;
  playerId: string | undefined;
  name: string;
  table: TableSnapshot | null = null;

  constructor(private readonly opts: GameClientOptions) {
    this.token = opts.token;
    this.name = opts.name;
  }

  get url(): string {
    return this.opts.url;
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
    if (this.state === s) return;
    this.state = s;
    this.emit('state', s);
  }

  connect(): void {
    this.closedByUser = false;
    this.open();
  }

  /** Tries again after "unreachable" (or right away while waiting to reconnect). */
  retry(): void {
    if (this.state !== 'unreachable' && this.state !== 'reconnecting') return;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.attempts = 0;
    this.closedByUser = false;
    this.open();
  }

  private open(): void {
    const WS = this.opts.WebSocketImpl ?? (globalThis.WebSocket as unknown as WebSocketFactory);
    this.setState(this.everConnected ? 'reconnecting' : 'connecting');
    this.ready = false;
    let ws: WebSocketLike;
    try {
      ws = new WS(this.opts.url);
    } catch (e) {
      this.ws = null;
      this.onAttemptFailed(`Bad address: ${(e as Error).message}`);
      return;
    }
    this.ws = ws;
    this.connectTimer = setTimeout(() => this.lose(ws, 'The host did not answer in time'), this.opts.connectTimeoutMs ?? 10_000);
    ws.onopen = () => {
      if (this.ws !== ws) return;
      ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, name: this.name, token: this.token } satisfies ClientMessage));
      this.pingTimer = setInterval(() => this.sendNow({ t: 'ping' }), 20_000);
    };
    ws.onmessage = (ev) => {
      if (this.ws === ws) this.handle(String(ev.data));
    };
    // Some platforms report a failed connection only through onerror, never onclose,
    // so either one ends the attempt.
    ws.onerror = () => this.lose(ws, this.ready ? 'Connection lost' : 'Could not connect');
    ws.onclose = () => this.lose(ws, this.ready ? 'Connection lost' : 'Could not connect');
  }

  /** Ends the given socket's attempt or session, once, and decides what happens next. */
  private lose(ws: WebSocketLike, reason: string): void {
    if (this.ws !== ws) return;
    this.ws = null;
    ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null;
    try {
      ws.close();
    } catch {
      /* already closed */
    }
    this.clearTimers();
    this.ready = false;
    if (this.closedByUser) {
      this.setState('closed');
      return;
    }
    this.onAttemptFailed(reason);
  }

  private onAttemptFailed(reason: string): void {
    this.lastError = reason;
    if (!this.everConnected) {
      // Never reached the host: stop, and drop anything the user tapped meanwhile so it
      // is not replayed by surprise if the host appears later.
      this.queue = [];
      this.setState('unreachable');
      return;
    }
    this.setState('reconnecting');
    const delay = Math.min(this.opts.maxBackoffMs ?? 15_000, 500 * 2 ** this.attempts);
    this.attempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.open();
    }, delay);
  }

  private clearTimers(): void {
    if (this.connectTimer) clearTimeout(this.connectTimer);
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.connectTimer = null;
    this.pingTimer = null;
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
        if (this.connectTimer) clearTimeout(this.connectTimer);
        this.connectTimer = null;
        this.token = msg.token;
        this.playerId = msg.playerId;
        this.name = msg.name;
        this.ready = true;
        this.everConnected = true;
        this.attempts = 0;
        this.lastError = null;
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
        if (msg.code === 'version_mismatch' && !this.ready && this.ws) {
          // Retrying cannot help; stop and say why.
          this.everConnected = false;
          this.lose(this.ws, msg.message);
          return;
        }
        this.emit('error', { code: msg.code, message: msg.message });
        break;
      case 'pong':
        break;
    }
  }

  private sendNow(m: ClientMessage): void {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(m));
  }

  /** Sends now if connected, else queues until the next successful greeting. */
  send(m: ClientMessage): void {
    if (this.ready) this.sendNow(m);
    else if (this.state === 'connecting' || this.state === 'reconnecting') this.queue.push(m);
    else this.emit('error', { code: 'not_connected', message: 'Not connected to a table host' });
  }

  close(): void {
    this.closedByUser = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.queue = [];
    if (this.ws) this.lose(this.ws, 'Closed');
    else this.setState('closed');
  }

  /** Drops the socket without telling the host, as a lost network would (for tests). */
  dropConnection(): void {
    if (this.ws) this.lose(this.ws, 'Connection lost');
  }

  setName(name: string): void {
    this.name = name;
    if (this.ready) this.send({ t: 'setName', name });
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
