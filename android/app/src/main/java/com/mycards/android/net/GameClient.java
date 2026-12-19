package com.mycards.android.net;

import com.mycards.android.engine.Json;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * A connection to a table host (the game server, a nearby phone, or this phone) that reconnects after a drop
 * and takes its seat back with the host's token. The Java twin of packages/protocol/src/client.ts.
 *
 * States: connecting (the first try), open (greeted by the host), reconnecting (the link dropped after working;
 * retrying with backoff), unreachable (the first try failed; no automatic retries, call retry()), closed.
 * Runs on the loop; so do the listener's calls.
 */
public final class GameClient {
    public enum State {IDLE, CONNECTING, OPEN, RECONNECTING, UNREACHABLE, CLOSED}

    public interface Listener {
        void onState(State state);

        void onWelcome(boolean resumed);

        void onTable(JSONObject table);

        void onLeft();

        void onChat(JSONObject line);

        void onError(String code, String message);
    }

    private final Loop loop;
    private final Link.Transport transport;
    private final String address;
    private final Listener listener;
    private final long connectTimeoutMs, maxBackoffMs;

    private Link link;
    private Loop.Cancel reconnectTimer, connectTimer, pingTimer;
    private int attempts;
    private boolean closedByUser, ready, everConnected;
    private final List<JSONObject> queue = new ArrayList<>();

    private State state = State.IDLE;
    private String lastError;
    private String token, playerId, name;
    private JSONObject table;

    public GameClient(Loop loop, Link.Transport transport, String address, String name, String token,
                      Listener listener, long connectTimeoutMs, long maxBackoffMs) {
        this.loop = loop;
        this.transport = transport;
        this.address = address;
        this.name = name;
        this.token = token;
        this.listener = listener;
        this.connectTimeoutMs = connectTimeoutMs;
        this.maxBackoffMs = maxBackoffMs;
    }

    public State state() {
        return state;
    }

    /** Why the last attempt failed, for display. */
    public String lastError() {
        return lastError;
    }

    public String token() {
        return token;
    }

    public String name() {
        return name;
    }

    public String address() {
        return address;
    }

    public JSONObject table() {
        return table;
    }

    private void setState(State s) {
        if (state == s)
            return;
        state = s;
        listener.onState(s);
    }

    public void connect() {
        closedByUser = false;
        open();
    }

    /** Tries again after "unreachable", or at once while waiting to reconnect. */
    public void retry() {
        if (state != State.UNREACHABLE && state != State.RECONNECTING)
            return;
        cancel(reconnectTimer);
        reconnectTimer = null;
        attempts = 0;
        closedByUser = false;
        open();
    }

    private void open() {
        setState(everConnected ? State.RECONNECTING : State.CONNECTING);
        ready = false;
        Link[] self = new Link[1];
        Link.Events events = new Link.Events() {
            @Override
            public void onOpen() {
                if (link != self[0])
                    return;
                JSONObject hello = Json.obj("t", "hello", "v", Protocol.VERSION, "name", name);
                if (token != null)
                    Json.put(hello, "token", token);
                self[0].send(hello.toString());
                cancel(pingTimer);
                pingTimer = loop.post(ping, 20_000);
            }

            @Override
            public void onMessage(String text) {
                if (link == self[0])
                    handle(text);
            }

            @Override
            public void onClosed(boolean failed) {
                lose(self[0], ready ? "Connection lost" : "Could not connect");
            }
        };
        try {
            self[0] = transport.open(address, events);
        } catch (IllegalArgumentException e) {
            link = null;
            attemptFailed(e.getMessage());
            return;
        }
        link = self[0];
        Link opened = self[0];
        connectTimer = loop.post(() -> lose(opened, "The host did not answer in time"), connectTimeoutMs);
    }

    private final Runnable ping = new Runnable() {
        @Override
        public void run() {
            sendNow(Json.obj("t", "ping"));
            pingTimer = loop.post(this, 20_000);
        }
    };

    /** Ends this link's attempt or session, once, and decides what happens next. */
    private void lose(Link l, String reason) {
        if (link != l || l == null)
            return;
        link = null;
        l.close();
        clearTimers();
        ready = false;
        if (closedByUser) {
            setState(State.CLOSED);
            return;
        }
        attemptFailed(reason);
    }

    private void attemptFailed(String reason) {
        lastError = reason;
        if (!everConnected) {
            // never reached the host: stop, and drop anything tapped meanwhile so it is not replayed by surprise
            queue.clear();
            setState(State.UNREACHABLE);
            return;
        }
        setState(State.RECONNECTING);
        long delay = Math.min(maxBackoffMs, 500L << Math.min(attempts, 20));
        attempts++;
        reconnectTimer = loop.post(() -> {
            reconnectTimer = null;
            open();
        }, delay);
    }

    private void clearTimers() {
        cancel(connectTimer);
        cancel(pingTimer);
        connectTimer = null;
        pingTimer = null;
    }

    private void handle(String raw) {
        JSONObject msg = Json.parse(raw);
        if (msg == null)
            return;
        switch (msg.optString("t")) {
            case "welcome":
                cancel(connectTimer);
                connectTimer = null;
                token = msg.optString("token", token);
                playerId = msg.optString("playerId");
                name = msg.optString("name", name);
                ready = true;
                everConnected = true;
                attempts = 0;
                lastError = null;
                setState(State.OPEN);
                listener.onWelcome(msg.optBoolean("resumed"));
                List<JSONObject> pending = new ArrayList<>(queue);
                queue.clear();
                for (JSONObject m : pending)
                    sendNow(m);
                break;
            case "table":
                table = msg.optJSONObject("table");
                if (table != null)
                    listener.onTable(table);
                break;
            case "left":
                table = null;
                listener.onLeft();
                break;
            case "chat":
                JSONObject line = msg.optJSONObject("line");
                if (line != null)
                    listener.onChat(line);
                break;
            case "error":
                String code = msg.optString("code"), message = msg.optString("message");
                if (code.equals("version_mismatch") && !ready && link != null) {
                    everConnected = false;      // retrying cannot help: stop and say why
                    lose(link, message);
                    return;
                }
                listener.onError(code, message);
                break;
            default:
                break;
        }
    }

    private void sendNow(JSONObject m) {
        if (link != null && ready)
            link.send(m.toString());
    }

    /** Sends now if connected, queues while connecting, else reports that there is no host. */
    public void send(JSONObject m) {
        if (ready)
            sendNow(m);
        else if (state == State.CONNECTING || state == State.RECONNECTING)
            queue.add(m);
        else
            listener.onError("not_connected", "Not connected to a table host");
    }

    public void close() {
        closedByUser = true;
        cancel(reconnectTimer);
        reconnectTimer = null;
        queue.clear();
        if (link != null)
            lose(link, "Closed");
        else
            setState(State.CLOSED);
    }

    /** Drops the link without telling the host, as a lost network would (for tests). */
    void dropConnection() {
        if (link != null)
            lose(link, "Connection lost");
    }

    public void setName(String n) {
        name = n;
        if (ready)
            send(Json.obj("t", "setName", "name", n));
    }

    public void createTable(String game, int seats, JSONObject rules) {
        JSONObject m = Json.obj("t", "createTable", "game", game, "seats", seats);
        if (rules != null)
            Json.put(m, "rules", rules);
        send(m);
    }

    public void joinTable(String code) {
        send(Json.obj("t", "joinTable", "code", code));
    }

    public void addBot(int seat) {
        send(Json.obj("t", "addBot", "seat", seat));
    }

    public void clearSeat(int seat) {
        send(Json.obj("t", "clearSeat", "seat", seat));
    }

    public void start() {
        send(Json.obj("t", "start"));
    }

    public void move(JSONObject move) {
        send(Json.obj("t", "move", "move", move, "version", table == null ? 0 : table.optInt("version")));
    }

    public void rematch() {
        send(Json.obj("t", "rematch"));
    }

    public void leave() {
        send(Json.obj("t", "leave"));
    }

    public void chat(String text) {
        send(Json.obj("t", "chat", "text", text));
    }

    private static void cancel(Loop.Cancel c) {
        if (c != null)
            c.cancel();
    }
}
