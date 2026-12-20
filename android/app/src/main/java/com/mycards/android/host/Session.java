package com.mycards.android.host;

import com.mycards.android.engine.Json;

import org.json.JSONObject;

/**
 * Connects one client channel to the hub: rate limit, parsing, shape checks and the disconnect. Every way in (a
 * nearby phone's socket, this phone's own client) goes through here. Call it on the hub's loop.
 */
public final class Session {
    private final Hub hub;
    private final Conn conn;
    private long windowStart = System.currentTimeMillis();
    private int count;
    private boolean open = true;

    public Session(Hub hub, Conn conn) {
        this.hub = hub;
        this.conn = conn;
        hub.connect(conn);
    }

    /** One text message from the client. */
    public void receive(String raw) {
        if (!open)
            return;
        long now = System.currentTimeMillis();
        if (now - windowStart >= 1000) {
            windowStart = now;
            count = 0;
        }
        if (++count > hub.opts.maxMessagesPerSecond) {
            conn.close();
            return;
        }
        JSONObject msg = Validate.clientMessage(raw);
        if (msg == null) {
            conn.send(Json.obj("t", "error", "code", "bad_message", "message", "Malformed message").toString());
            return;
        }
        hub.message(conn, msg);
    }

    /** The connection is gone; safe to call more than once. */
    public void closed() {
        if (!open)
            return;
        open = false;
        hub.disconnect(conn);
    }
}
