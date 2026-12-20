package com.mycards.android.host;

import com.mycards.android.engine.Game;
import com.mycards.android.engine.Games;
import com.mycards.android.engine.Json;
import com.mycards.android.engine.Rng;
import com.mycards.android.net.Loop;
import com.mycards.android.net.Protocol;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.IdentityHashMap;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Hosts tables on this phone: players, seats, bots and the game at each table. It is the Java twin of
 * packages/host/src/hub.ts and speaks the same protocol, so the phone that hosts nearby play can seat players
 * running this app or the cross-platform one.
 *
 * Everything here runs on one thread (the Loop); sockets post what they read to it.
 */
public final class Hub {
    /** Pauses and limits; the defaults match the TypeScript hub's. */
    public static final class Options {
        public long botDelayMs = 700;
        public long handPauseMs = 4000;
        public long reconnectGraceMs = 60_000;
        public long idleTimeoutMs = 30 * 60_000;
        public int maxMessagesPerSecond = 40;
    }

    final Options opts;
    private final Loop loop;
    private final Rng rng;
    private final Map<String, Player> players = new HashMap<>();
    private final Map<String, Player> byToken = new HashMap<>();
    private final Map<String, Table> tables = new LinkedHashMap<>();
    private final Map<Conn, Player> conns = new IdentityHashMap<>();
    private boolean shutDown;

    public Hub(Loop loop, Rng rng, Options opts) {
        this.loop = loop;
        this.rng = rng;
        this.opts = opts == null ? new Options() : opts;
    }

    private static final class Player {
        String id, token, name;
        Conn conn;
        String tableCode;
        long lastSeen;
    }

    private static final class Seat {
        String playerId;
        String name = "";
        boolean bot, botStandIn, connected;
        Loop.Cancel graceTimer;
    }

    private static final class Table {
        String code;
        Game game;
        JSONObject rules;
        Seat[] seats;
        String hostId;
        Game.State state;
        String status = "lobby";        // lobby, playing, handOver, gameOver
        int version;
        long lastActivity;
        Loop.Cancel timer;
        List<JSONObject> chat = new ArrayList<>();
    }

    private static final class HubError extends Exception {
        final String code;

        HubError(String code, String message) {
            super(message);
            this.code = code;
        }
    }

    public int tableCount() {
        return tables.size();
    }

    public int connectionCount() {
        return conns.size();
    }

    // ---- transport entry points ----

    void connect(Conn conn) {
        conns.put(conn, null);
    }

    void message(Conn conn, JSONObject msg) {
        if (shutDown)
            return;
        try {
            String t = msg.optString("t");
            if (t.equals("ping")) {
                send(conn, Json.obj("t", "pong"));
                return;
            }
            if (t.equals("hello")) {
                hello(conn, msg);
                return;
            }
            Player p = conns.get(conn);
            if (p == null)
                throw new HubError("not_hello", "Say hello first");
            p.lastSeen = now();
            dispatch(p, msg);
        } catch (HubError e) {
            send(conn, Json.obj("t", "error", "code", e.code, "message", e.getMessage()));
        } catch (Game.IllegalMove e) {
            send(conn, Json.obj("t", "error", "code", "illegal_move", "message", e.getMessage()));
        }
    }

    void disconnect(Conn conn) {
        Player p = conns.remove(conn);
        if (p == null || p.conn != conn)
            return;
        p.conn = null;
        p.lastSeen = now();
        Table table = tableOf(p);
        if (table == null)
            return;
        int seat = seatIndexOf(table, p);
        Seat s = table.seats[seat];
        s.connected = false;
        if (table.status.equals("lobby")) {
            changed(table);
            return;
        }
        cancel(s.graceTimer);
        s.graceTimer = loop.post(() -> {
            s.graceTimer = null;
            if (!s.connected && p.id.equals(s.playerId) && tables.get(table.code) == table) {
                s.botStandIn = true;
                changed(table);
            }
        }, opts.reconnectGraceMs);
        changed(table);
    }

    /** Removes idle tables and forgotten players; call now and then. */
    public void sweep() {
        long now = now();
        for (Table t : new ArrayList<>(tables.values())) {
            boolean anyone = false;
            for (Seat s : t.seats)
                anyone |= s.connected && s.playerId != null;
            if (!anyone && now - t.lastActivity > opts.idleTimeoutMs)
                deleteTable(t);
        }
        for (Iterator<Player> it = players.values().iterator(); it.hasNext(); ) {
            Player p = it.next();
            if (p.conn == null && p.tableCode == null && now - p.lastSeen > opts.idleTimeoutMs) {
                it.remove();
                byToken.remove(p.token);
            }
        }
    }

    /** Ends every table: each player is told the table is gone. */
    public void shutdown() {
        for (Table t : new ArrayList<>(tables.values()))
            deleteTable(t);
        shutDown = true;
    }

    // ---- messages ----

    private void hello(Conn conn, JSONObject msg) throws HubError {
        if (Json.optInt(msg, "v") != Protocol.VERSION)
            throw new HubError("version_mismatch", "This host speaks protocol " + Protocol.VERSION + "; please update the app");
        String token = msg.optString("token", "");
        Player p = token.isEmpty() ? null : byToken.get(token);
        boolean resumed = p != null;
        if (p != null) {
            if (p.conn != null && p.conn != conn) {
                Conn old = p.conn;
                conns.put(old, null);
                old.close();
            }
        } else {
            p = new Player();
            p.id = randomHex(16);
            p.token = randomHex(48);
            p.name = Validate.cleanName(msg.optString("name"));
            players.put(p.id, p);
            byToken.put(p.token, p);
        }
        p.conn = conn;
        p.lastSeen = now();
        conns.put(conn, p);
        send(conn, Json.obj("t", "welcome", "playerId", p.id, "token", p.token, "name", p.name, "resumed", resumed));
        Table table = tableOf(p);
        if (table != null) {
            Seat s = table.seats[seatIndexOf(table, p)];
            s.connected = true;
            s.botStandIn = false;
            cancel(s.graceTimer);
            s.graceTimer = null;
            changed(table);
        }
    }

    private void dispatch(Player p, JSONObject msg) throws HubError, Game.IllegalMove {
        switch (msg.optString("t")) {
            case "setName": {
                p.name = Validate.cleanName(msg.optString("name"));
                Table t = tableOf(p);
                if (t != null) {
                    t.seats[seatIndexOf(t, p)].name = p.name;
                    changed(t);
                }
                return;
            }
            case "createTable":
                createTable(p, msg.optString("game"), Json.optInt(msg, "seats"), msg.optJSONObject("rules"));
                return;
            case "joinTable":
                joinTable(p, msg.optString("code"));
                return;
            case "addBot": {
                Table t = hostTableInLobby(p);
                int seat = seatIndex(t, msg);
                if (t.seats[seat].playerId != null || t.seats[seat].bot)
                    throw new HubError("table_full", "That seat is taken");
                Seat s = new Seat();
                s.name = "Bot " + (seat + 1);
                s.bot = true;
                s.connected = true;
                t.seats[seat] = s;
                changed(t);
                return;
            }
            case "clearSeat": {
                Table t = hostTableInLobby(p);
                int seat = seatIndex(t, msg);
                Seat s = t.seats[seat];
                if (p.id.equals(s.playerId))
                    throw new HubError("bad_message", "Use Leave to leave your own seat");
                if (s.playerId != null) {
                    Player kicked = players.get(s.playerId);
                    if (kicked != null) {
                        kicked.tableCode = null;
                        if (kicked.conn != null)
                            send(kicked.conn, Json.obj("t", "left"));
                    }
                }
                t.seats[seat] = new Seat();
                changed(t);
                return;
            }
            case "start": {
                Table t = hostTableInLobby(p);
                for (Seat s : t.seats)
                    if (s.playerId == null && !s.bot)
                        throw new HubError("not_ready", "Fill every seat with a player or a bot first");
                deal(t);
                return;
            }
            case "rematch": {
                Table t = requireTable(p);
                if (!t.hostId.equals(p.id))
                    throw new HubError("not_host", "Only the host can start a rematch");
                if (!t.status.equals("gameOver"))
                    throw new HubError("not_ready", "The game is not over");
                deal(t);
                return;
            }
            case "move":
                move(p, msg.opt("move"), Json.optInt(msg, "version"));
                return;
            case "leave":
                leave(p);
                return;
            case "chat": {
                Table t = requireTable(p);
                String text = Validate.cleanChat(msg.optString("text"));
                if (text.isEmpty())
                    return;
                JSONObject line = Json.obj("from", p.name, "seat", seatIndexOf(t, p), "text", text, "at", now());
                t.chat.add(line);
                while (t.chat.size() > 50)
                    t.chat.remove(0);
                JSONObject out = Json.obj("t", "chat", "line", line);
                for (int i = 0; i < t.seats.length; i++) {
                    Conn c = memberConn(t, i);
                    if (c != null)
                        send(c, out);
                }
                return;
            }
            default:
                throw new HubError("bad_message", "Unknown message");
        }
    }

    private void createTable(Player p, String gameId, Integer seatsIn, JSONObject rulesIn) throws HubError {
        Game game = Games.byId(gameId);
        if (game == null)
            throw new HubError("bad_message", "Unknown game");
        int seats = seatsIn != null ? seatsIn
                : game.minPlayers == game.maxPlayers ? game.minPlayers : Math.min(4, game.maxPlayers);
        if (seats < game.minPlayers || seats > game.maxPlayers)
            throw new HubError("bad_rules", game.name + " needs " + game.minPlayers + "–" + game.maxPlayers + " players");
        JSONObject rules;
        try {
            rules = game.parseRules(rulesIn);
        } catch (IllegalArgumentException e) {
            throw new HubError("bad_rules", e.getMessage());
        }
        if (p.tableCode != null)
            leave(p);
        Table t = new Table();
        t.code = newCode();
        t.game = game;
        t.rules = rules;
        t.seats = new Seat[seats];
        for (int i = 0; i < seats; i++)
            t.seats[i] = new Seat();
        t.seats[0].playerId = p.id;
        t.seats[0].name = p.name;
        t.seats[0].connected = true;
        t.hostId = p.id;
        t.lastActivity = now();
        tables.put(t.code, t);
        p.tableCode = t.code;
        changed(t);
    }

    private void joinTable(Player p, String input) throws HubError {
        String code = Protocol.parseTableCode(input);
        Table t = code == null ? null : tables.get(code);
        if (t == null)
            throw new HubError("no_table", "No table with that code. Check the code, or it may have expired.");
        if (t.code.equals(p.tableCode)) {
            changed(t);
            return;
        }
        if (!t.status.equals("lobby"))
            throw new HubError("already_started", "That game has already started");
        int seat = -1;
        for (int i = 0; i < t.seats.length && seat < 0; i++)
            if (t.seats[i].playerId == null && !t.seats[i].bot)
                seat = i;
        if (seat < 0)
            throw new HubError("table_full", "That table is full");
        if (p.tableCode != null)
            leave(p);
        Seat s = new Seat();
        s.playerId = p.id;
        s.name = p.name;
        s.connected = true;
        t.seats[seat] = s;
        p.tableCode = t.code;
        changed(t);
    }

    private void move(Player p, Object move, Integer version) throws HubError, Game.IllegalMove {
        Table t = requireTable(p);
        int seat = seatIndexOf(t, p);
        if (!t.status.equals("playing") || t.state == null)
            throw new HubError("not_ready", "No hand is in play");
        if (version == null || version != t.version) {
            if (p.conn != null)
                send(p.conn, Json.obj("t", "table", "table", snapshot(t, seat)));
            throw new HubError("stale", "The table changed; try again");
        }
        if (!(move instanceof JSONObject))
            throw new Game.IllegalMove("That move is not allowed");
        apply(t, seat, (JSONObject) move);
    }

    private void apply(Table t, int seat, JSONObject move) throws Game.IllegalMove {
        t.state = t.state.apply(seat, move, rng);
        t.status = t.state.status();
        changed(t);
    }

    private void leave(Player p) {
        Table t = tableOf(p);
        p.tableCode = null;
        if (p.conn != null)
            send(p.conn, Json.obj("t", "left"));
        if (t == null)
            return;
        int seat = seatIndexOf(t, p);
        Seat s = t.seats[seat];
        cancel(s.graceTimer);
        Seat replacement = new Seat();
        if (!t.status.equals("lobby")) {
            // mid-game a bot takes the seat for good, so the others can finish
            replacement.name = s.name + " (bot)";
            replacement.bot = true;
            replacement.connected = true;
        }
        t.seats[seat] = replacement;
        String nextHost = null;
        for (Seat x : t.seats)
            if (x.playerId != null && nextHost == null)
                nextHost = x.playerId;
        if (nextHost == null) {
            deleteTable(t);
            return;
        }
        if (t.hostId.equals(p.id))
            t.hostId = nextHost;
        changed(t);
    }

    // ---- table lifecycle ----

    private void deal(Table t) {
        t.state = t.game.setup(t.seats.length, t.rules, rng);
        t.status = t.state.status();
        while (t.chat.size() > 20)
            t.chat.remove(0);
        changed(t);
    }

    /** Bumps the version, sends everyone their snapshot and schedules what happens next on its own. */
    private void changed(Table t) {
        t.version++;
        t.lastActivity = now();
        for (int i = 0; i < t.seats.length; i++) {
            Conn c = memberConn(t, i);
            if (c != null)
                send(c, Json.obj("t", "table", "table", snapshot(t, i)));
        }
        schedule(t);
    }

    private void schedule(Table t) {
        cancel(t.timer);
        t.timer = null;
        if (t.state == null)
            return;
        int version = t.version;
        if (t.status.equals("handOver")) {
            t.timer = loop.post(() -> {
                if (t.version != version || tables.get(t.code) != t)
                    return;
                try {
                    t.state = t.state.nextHand(rng);
                } catch (Game.IllegalMove e) {
                    return;
                }
                t.status = t.state.status();
                changed(t);
            }, opts.handPauseMs);
            return;
        }
        if (!t.status.equals("playing"))
            return;
        int seat = t.state.toAct();
        if (seat < 0)
            return;
        Seat s = t.seats[seat];
        if (!s.bot && !s.botStandIn)
            return;
        t.timer = loop.post(() -> {
            if (t.version != version || tables.get(t.code) != t)
                return;
            try {
                apply(t, seat, t.state.botMove(seat, rng));
            } catch (Game.IllegalMove e) {
                throw new IllegalStateException("A bot chose an illegal move", e);
            }
        }, opts.botDelayMs);
    }

    private void deleteTable(Table t) {
        cancel(t.timer);
        t.timer = null;
        tables.remove(t.code);
        for (Seat s : t.seats) {
            cancel(s.graceTimer);
            Player p = s.playerId == null ? null : players.get(s.playerId);
            if (p != null && t.code.equals(p.tableCode)) {
                p.tableCode = null;
                if (p.conn != null)
                    send(p.conn, Json.obj("t", "left"));
            }
        }
    }

    JSONObject snapshot(Table t, int seat) {
        Seat me = t.seats[seat];
        JSONArray seats = new JSONArray();
        for (int i = 0; i < t.seats.length; i++) {
            Seat s = t.seats[i];
            seats.put(Json.obj(
                    "seat", i,
                    "occupied", s.playerId != null || s.bot,
                    "name", s.name,
                    "bot", s.bot,
                    "botStandIn", s.botStandIn,
                    "connected", s.connected,
                    "isHost", s.playerId != null && s.playerId.equals(t.hostId),
                    "isYou", i == seat));
        }
        return Json.obj(
                "code", t.code,
                "game", t.game.id,
                "gameName", t.game.name,
                "rules", t.rules,
                "status", t.status,
                "seats", seats,
                "mySeat", seat,
                "amHost", me.playerId != null && me.playerId.equals(t.hostId),
                "version", t.version,
                "view", t.state == null ? null : t.state.viewFor(seat));
    }

    // ---- helpers ----

    private String newCode() {
        for (; ; ) {
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < Protocol.CODE_LENGTH; i++)
                sb.append(Protocol.CODE_ALPHABET.charAt(rng.nextInt(Protocol.CODE_ALPHABET.length())));
            if (!tables.containsKey(sb.toString()))
                return sb.toString();
        }
    }

    private String randomHex(int chars) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < chars; i++)
            sb.append("0123456789abcdef".charAt(rng.nextInt(16)));
        return sb.toString();
    }

    private Table tableOf(Player p) {
        if (p.tableCode == null)
            return null;
        Table t = tables.get(p.tableCode);
        if (t == null || seatIndexOf(t, p) < 0) {
            p.tableCode = null;
            return null;
        }
        return t;
    }

    private Table requireTable(Player p) throws HubError {
        Table t = tableOf(p);
        if (t == null)
            throw new HubError("no_table", "You are not at a table");
        return t;
    }

    private static int seatIndexOf(Table t, Player p) {
        for (int i = 0; i < t.seats.length; i++)
            if (p.id.equals(t.seats[i].playerId))
                return i;
        return -1;
    }

    private Table hostTableInLobby(Player p) throws HubError {
        Table t = requireTable(p);
        if (!t.hostId.equals(p.id))
            throw new HubError("not_host", "Only the host can do that");
        if (!t.status.equals("lobby"))
            throw new HubError("already_started", "The game has already started");
        return t;
    }

    private static int seatIndex(Table t, JSONObject msg) throws HubError {
        Integer seat = Json.optInt(msg, "seat");
        if (seat == null || seat < 0 || seat >= t.seats.length)
            throw new HubError("bad_message", "No such seat");
        return seat;
    }

    private Conn memberConn(Table t, int seat) {
        String id = t.seats[seat].playerId;
        Player p = id == null ? null : players.get(id);
        return p != null && p.conn != null && t.code.equals(p.tableCode) ? p.conn : null;
    }

    private static void cancel(Loop.Cancel c) {
        if (c != null)
            c.cancel();
    }

    private static long now() {
        return System.currentTimeMillis();
    }

    private static void send(Conn conn, JSONObject msg) {
        try {
            conn.send(msg.toString());
        } catch (RuntimeException ignored) {
            // the socket is already closing
        }
    }
}
