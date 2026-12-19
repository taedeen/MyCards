import {
  GAMES,
  type GameDefinition,
  type GameId,
  IllegalMoveError,
  type Rng,
  cryptoRng,
} from '@mycards/engine';
import {
  CODE_ALPHABET,
  CODE_LENGTH,
  type ChatLine,
  type ClientMessage,
  type ErrorCode,
  PROTOCOL_VERSION,
  type ServerMessage,
  type TableSnapshot,
  type TableStatus,
  parseTableCode,
} from '@mycards/protocol';
import { cleanName } from './validate';

export interface HubOptions {
  /** Pause before a bot plays, so people can follow the game. */
  botDelayMs: number;
  /** Pause showing a hand's result before the next deal. */
  handPauseMs: number;
  /** How long a disconnected seat waits before a bot plays for it. */
  reconnectGraceMs: number;
  /** Tables with nobody connected and no activity for this long are removed. */
  idleTimeoutMs: number;
  /** Messages one connection may send per second before it is dropped (abuse guard). */
  maxMessagesPerSecond: number;
  rng: Rng;
}

export const DEFAULT_HUB_TIMINGS: Omit<HubOptions, 'rng'> = {
  botDelayMs: 700,
  handPauseMs: 4000,
  reconnectGraceMs: 60_000,
  idleTimeoutMs: 30 * 60_000,
  maxMessagesPerSecond: 40,
};

/** Random hex string from the hub's RNG (secure by default; works on phones and servers alike). */
function randomHex(rng: Rng, chars: number): string {
  let s = '';
  for (let i = 0; i < chars; i++) s += '0123456789abcdef'[rng.int(16)];
  return s;
}

/** Anything a hub can send to; a WebSocket in production. */
export interface Connection {
  send(data: string): void;
  close(): void;
}

interface Player {
  id: string;
  token: string;
  name: string;
  conn: Connection | null;
  tableCode: string | null;
  lastSeen: number;
}

interface Seat {
  playerId: string | null;
  name: string;
  bot: boolean;
  botStandIn: boolean;
  connected: boolean;
  graceTimer: ReturnType<typeof setTimeout> | null;
}

interface Table {
  code: string;
  game: GameDefinition<any, any, any, any>;
  rules: Record<string, unknown>;
  seats: Seat[];
  hostId: string;
  state: unknown | null;
  status: TableStatus;
  version: number;
  lastActivity: number;
  timer: ReturnType<typeof setTimeout> | null;
  chat: ChatLine[];
}

const emptySeat = (): Seat => ({ playerId: null, name: '', bot: false, botStandIn: false, connected: false, graceTimer: null });

class HubError extends Error {
  constructor(readonly code: ErrorCode, message: string) {
    super(message);
  }
}

/**
 * All host state: players, tables and the game in each. Transport-agnostic: the central server's
 * WebSockets, a phone's local-network sockets and the in-app loopback all feed it through
 * openSession(), so every way of playing runs the same table logic.
 */
export class Hub {
  readonly opts: HubOptions;
  private players = new Map<string, Player>();
  private byToken = new Map<string, Player>();
  private tables = new Map<string, Table>();
  private conns = new Map<Connection, Player | null>();

  constructor(opts: Partial<HubOptions> = {}) {
    const given = Object.fromEntries(Object.entries(opts).filter(([, v]) => v !== undefined)) as Partial<HubOptions>;
    // The RNG is created here, not at import, so a phone can install its crypto polyfill first.
    this.opts = { ...DEFAULT_HUB_TIMINGS, rng: given.rng ?? cryptoRng(), ...given };
  }

  stats() {
    return { players: this.players.size, tables: this.tables.size, connections: this.conns.size };
  }

  // ---- transport entry points -------------------------------------------------------------

  connect(conn: Connection): void {
    this.conns.set(conn, null);
  }

  message(conn: Connection, msg: ClientMessage): void {
    try {
      if (msg.t === 'ping') return this.send(conn, { t: 'pong' });
      if (msg.t === 'hello') return this.hello(conn, msg);
      const player = this.conns.get(conn);
      if (!player) throw new HubError('not_hello', 'Say hello first');
      player.lastSeen = Date.now();
      this.dispatch(player, msg);
    } catch (err) {
      if (err instanceof HubError) this.send(conn, { t: 'error', code: err.code, message: err.message });
      else if (err instanceof IllegalMoveError) this.send(conn, { t: 'error', code: 'illegal_move', message: err.message });
      else throw err;
    }
  }

  disconnect(conn: Connection): void {
    const player = this.conns.get(conn);
    this.conns.delete(conn);
    if (!player || player.conn !== conn) return;
    player.conn = null;
    player.lastSeen = Date.now();
    const found = this.seatOf(player);
    if (!found) return;
    const { table, seat } = found;
    const s = table.seats[seat]!;
    s.connected = false;
    if (table.status === 'lobby') {
      this.changed(table);
      return;
    }
    s.graceTimer = setTimeout(() => {
      s.graceTimer = null;
      if (!s.connected && s.playerId === player.id) {
        s.botStandIn = true;
        this.changed(table);
      }
    }, this.opts.reconnectGraceMs);
    this.changed(table);
  }

  /** Removes idle tables and forgotten players. Call periodically. */
  sweep(now = Date.now()): void {
    for (const table of this.tables.values()) {
      const anyoneConnected = table.seats.some((s) => s.connected);
      if (!anyoneConnected && now - table.lastActivity > this.opts.idleTimeoutMs) this.deleteTable(table);
    }
    for (const p of this.players.values()) {
      if (!p.conn && !p.tableCode && now - p.lastSeen > this.opts.idleTimeoutMs) {
        this.players.delete(p.id);
        this.byToken.delete(p.token);
      }
    }
  }

  shutdown(): void {
    for (const t of this.tables.values()) this.deleteTable(t);
  }

  // ---- messages ---------------------------------------------------------------------------

  private hello(conn: Connection, msg: Extract<ClientMessage, { t: 'hello' }>): void {
    if (msg.v !== PROTOCOL_VERSION) {
      throw new HubError('version_mismatch', `Server speaks protocol ${PROTOCOL_VERSION}; please update the app`);
    }
    let player = msg.token ? this.byToken.get(msg.token) : undefined;
    const resumed = !!player;
    if (player) {
      if (player.conn && player.conn !== conn) {
        const old = player.conn;
        this.conns.set(old, null);
        old.close();
      }
    } else {
      player = {
        id: randomHex(this.opts.rng, 16),
        token: randomHex(this.opts.rng, 48),
        name: cleanName(msg.name),
        conn: null,
        tableCode: null,
        lastSeen: Date.now(),
      };
      this.players.set(player.id, player);
      this.byToken.set(player.token, player);
    }
    player.conn = conn;
    player.lastSeen = Date.now();
    this.conns.set(conn, player);
    this.send(conn, { t: 'welcome', playerId: player.id, token: player.token, name: player.name, resumed });

    const found = this.seatOf(player);
    if (found) {
      const s = found.table.seats[found.seat]!;
      s.connected = true;
      s.botStandIn = false;
      if (s.graceTimer) clearTimeout(s.graceTimer);
      s.graceTimer = null;
      this.changed(found.table);
    }
  }

  private dispatch(player: Player, msg: ClientMessage): void {
    switch (msg.t) {
      case 'setName': {
        player.name = cleanName(msg.name);
        const found = this.seatOf(player);
        if (found) {
          found.table.seats[found.seat]!.name = player.name;
          this.changed(found.table);
        }
        return;
      }
      case 'createTable':
        return this.createTable(player, msg.game, msg.seats, msg.rules);
      case 'joinTable':
        return this.joinTable(player, msg.code);
      case 'addBot': {
        const table = this.hostTableInLobby(player);
        const seat = this.seatIndex(table, msg.seat);
        if (table.seats[seat]!.playerId || table.seats[seat]!.bot) throw new HubError('table_full', 'That seat is taken');
        table.seats[seat] = { ...emptySeat(), name: `Bot ${seat + 1}`, bot: true, connected: true };
        return this.changed(table);
      }
      case 'clearSeat': {
        const table = this.hostTableInLobby(player);
        const seat = this.seatIndex(table, msg.seat);
        const s = table.seats[seat]!;
        if (s.playerId === player.id) throw new HubError('bad_message', 'Use Leave to leave your own seat');
        if (s.playerId) {
          const kicked = this.players.get(s.playerId);
          if (kicked) {
            kicked.tableCode = null;
            if (kicked.conn) this.send(kicked.conn, { t: 'left' });
          }
        }
        table.seats[seat] = emptySeat();
        return this.changed(table);
      }
      case 'start': {
        const table = this.hostTableInLobby(player);
        if (table.seats.some((s) => !s.playerId && !s.bot)) throw new HubError('not_ready', 'Fill every seat with a player or a bot first');
        this.deal(table);
        return;
      }
      case 'rematch': {
        const table = this.tableOf(player);
        if (table.hostId !== player.id) throw new HubError('not_host', 'Only the host can start a rematch');
        if (table.status !== 'gameOver') throw new HubError('not_ready', 'The game is not over');
        this.deal(table);
        return;
      }
      case 'move':
        return this.move(player, msg.move, msg.version);
      case 'leave':
        return this.leave(player);
      case 'chat': {
        const found = this.seatOf(player);
        if (!found) throw new HubError('no_table', 'You are not at a table');
        const text = msg.text.replace(/[\p{C}]/gu, ' ').trim().slice(0, 200);
        if (!text) return;
        const line: ChatLine = { from: player.name, seat: found.seat, text, at: Date.now() };
        found.table.chat = [...found.table.chat.slice(-49), line];
        this.forEachMember(found.table, (_seat, conn) => this.send(conn, { t: 'chat', line }));
        return;
      }
      default:
        throw new HubError('bad_message', 'Unknown message');
    }
  }

  private createTable(player: Player, gameId: GameId, seatsIn: number | undefined, rulesIn: unknown): void {
    const game = GAMES[gameId];
    if (!game) throw new HubError('bad_message', 'Unknown game');
    const seats = seatsIn ?? (game.minPlayers === game.maxPlayers ? game.minPlayers : Math.min(4, game.maxPlayers));
    if (seats < game.minPlayers || seats > game.maxPlayers) {
      throw new HubError('bad_rules', `${game.name} needs ${game.minPlayers}–${game.maxPlayers} players`);
    }
    let rules: Record<string, unknown>;
    try {
      rules = game.parseRules(rulesIn) as Record<string, unknown>;
    } catch (e) {
      throw new HubError('bad_rules', (e as Error).message);
    }
    if (player.tableCode) this.leave(player);
    const table: Table = {
      code: this.newCode(),
      game,
      rules,
      seats: Array.from({ length: seats }, emptySeat),
      hostId: player.id,
      state: null,
      status: 'lobby',
      version: 0,
      lastActivity: Date.now(),
      timer: null,
      chat: [],
    };
    table.seats[0] = { ...emptySeat(), playerId: player.id, name: player.name, connected: true };
    this.tables.set(table.code, table);
    player.tableCode = table.code;
    this.changed(table);
  }

  private joinTable(player: Player, input: string): void {
    const code = parseTableCode(input);
    const table = code ? this.tables.get(code) : undefined;
    if (!table) throw new HubError('no_table', 'No table with that code. Check the code, or it may have expired.');
    if (player.tableCode === table.code) {
      this.changed(table);
      return;
    }
    if (table.status !== 'lobby') throw new HubError('already_started', 'That game has already started');
    const seat = table.seats.findIndex((s) => !s.playerId && !s.bot);
    if (seat < 0) throw new HubError('table_full', 'That table is full');
    if (player.tableCode) this.leave(player);
    table.seats[seat] = { ...emptySeat(), playerId: player.id, name: player.name, connected: true };
    player.tableCode = table.code;
    this.changed(table);
  }

  private move(player: Player, move: unknown, version: number): void {
    const { table, seat } = this.requireSeat(player);
    if (table.status !== 'playing' || !table.state) throw new HubError('not_ready', 'No hand is in play');
    if (version !== table.version) {
      if (player.conn) this.send(player.conn, { t: 'table', table: this.snapshot(table, seat) });
      throw new HubError('stale', 'The table changed; try again');
    }
    this.apply(table, seat, move);
  }

  private apply(table: Table, seat: number, move: unknown): void {
    table.state = table.game.applyMove(table.state, seat, move, this.opts.rng);
    table.status = table.game.status(table.state);
    this.changed(table);
  }

  private leave(player: Player): void {
    const found = this.seatOf(player);
    player.tableCode = null;
    if (player.conn) this.send(player.conn, { t: 'left' });
    if (!found) return;
    const { table, seat } = found;
    const s = table.seats[seat]!;
    if (s.graceTimer) clearTimeout(s.graceTimer);
    if (table.status === 'lobby') {
      table.seats[seat] = emptySeat();
    } else {
      // Mid-game a bot takes over the seat for good so the others can finish.
      table.seats[seat] = { ...emptySeat(), name: `${s.name} (bot)`, bot: true, connected: true };
    }
    if (!table.seats.some((x) => x.playerId)) {
      this.deleteTable(table);
      return;
    }
    if (table.hostId === player.id) table.hostId = table.seats.find((x) => x.playerId)!.playerId!;
    this.changed(table);
  }

  // ---- table lifecycle ---------------------------------------------------------------------

  private deal(table: Table): void {
    table.state = table.game.setup(table.seats.length, table.rules, this.opts.rng);
    table.status = table.game.status(table.state);
    table.chat = table.chat.slice(-20);
    this.changed(table);
  }

  /** Bumps the version, pushes snapshots and schedules whatever happens next on its own. */
  private changed(table: Table): void {
    table.version += 1;
    table.lastActivity = Date.now();
    this.forEachMember(table, (seat, conn) => this.send(conn, { t: 'table', table: this.snapshot(table, seat) }));
    this.schedule(table);
  }

  private schedule(table: Table): void {
    if (table.timer) clearTimeout(table.timer);
    table.timer = null;
    if (!table.state) return;
    const version = table.version;
    if (table.status === 'handOver') {
      table.timer = setTimeout(() => {
        if (table.version !== version || !this.tables.has(table.code)) return;
        table.state = table.game.nextHand(table.state, this.opts.rng);
        table.status = table.game.status(table.state);
        this.changed(table);
      }, this.opts.handPauseMs);
      return;
    }
    if (table.status !== 'playing') return;
    const seat = table.game.toAct(table.state);
    if (seat === null) return;
    const s = table.seats[seat]!;
    if (!s.bot && !s.botStandIn) return;
    table.timer = setTimeout(() => {
      if (table.version !== version || !this.tables.has(table.code)) return;
      this.apply(table, seat, table.game.botMove(table.state, seat, this.opts.rng));
    }, this.opts.botDelayMs);
  }

  private deleteTable(table: Table): void {
    if (table.timer) clearTimeout(table.timer);
    for (const s of table.seats) {
      if (s.graceTimer) clearTimeout(s.graceTimer);
      const p = s.playerId ? this.players.get(s.playerId) : undefined;
      if (p && p.tableCode === table.code) {
        p.tableCode = null;
        if (p.conn) this.send(p.conn, { t: 'left' });
      }
    }
    this.tables.delete(table.code);
  }

  snapshot(table: Table, seat: number): TableSnapshot {
    const me = table.seats[seat]!;
    return {
      code: table.code,
      game: table.game.id as GameId,
      gameName: table.game.name,
      rules: table.rules,
      status: table.status,
      seats: table.seats.map((s, i) => ({
        seat: i,
        occupied: !!s.playerId || s.bot,
        name: s.name,
        bot: s.bot,
        botStandIn: s.botStandIn,
        connected: s.connected,
        isHost: !!s.playerId && s.playerId === table.hostId,
        isYou: i === seat,
      })),
      mySeat: seat,
      amHost: me.playerId === table.hostId,
      version: table.version,
      view: table.state ? table.game.viewFor(table.state, seat) : null,
    };
  }

  // ---- helpers -----------------------------------------------------------------------------

  private newCode(): string {
    for (;;) {
      let code = '';
      for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[this.opts.rng.int(CODE_ALPHABET.length)];
      if (!this.tables.has(code)) return code;
    }
  }

  private seatOf(player: Player): { table: Table; seat: number } | null {
    if (!player.tableCode) return null;
    const table = this.tables.get(player.tableCode);
    if (!table) {
      player.tableCode = null;
      return null;
    }
    const seat = table.seats.findIndex((s) => s.playerId === player.id);
    return seat < 0 ? null : { table, seat };
  }

  private requireSeat(player: Player) {
    const found = this.seatOf(player);
    if (!found) throw new HubError('no_table', 'You are not at a table');
    return found;
  }

  private tableOf(player: Player): Table {
    return this.requireSeat(player).table;
  }

  private hostTableInLobby(player: Player): Table {
    const table = this.tableOf(player);
    if (table.hostId !== player.id) throw new HubError('not_host', 'Only the host can do that');
    if (table.status !== 'lobby') throw new HubError('already_started', 'The game has already started');
    return table;
  }

  private seatIndex(table: Table, seat: number): number {
    if (!Number.isInteger(seat) || seat < 0 || seat >= table.seats.length) throw new HubError('bad_message', 'No such seat');
    return seat;
  }

  private forEachMember(table: Table, fn: (seat: number, conn: Connection) => void): void {
    table.seats.forEach((s, i) => {
      const p = s.playerId ? this.players.get(s.playerId) : undefined;
      if (p?.conn && p.tableCode === table.code) fn(i, p.conn);
    });
  }

  private send(conn: Connection, msg: ServerMessage): void {
    try {
      conn.send(JSON.stringify(msg));
    } catch {
      /* socket already closing */
    }
  }
}
