package com.mycards.android.ui;

import com.mycards.android.BuildConfig;
import com.mycards.android.engine.Rng;
import com.mycards.android.host.Hub;
import com.mycards.android.host.LanHost;
import com.mycards.android.host.LocalTransport;
import com.mycards.android.net.GameClient;
import com.mycards.android.net.Link;
import com.mycards.android.net.Loop;
import com.mycards.android.net.Protocol;
import com.mycards.android.net.TcpTransport;
import com.mycards.android.net.WsTransport;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * The game in progress, whoever hosts it, kept for as long as the app runs (rotating the screen or leaving the
 * app for a moment keeps the table). Only "online" needs the game server: offline and nearby play run a hub on
 * this phone. Main thread only.
 */
final class Play implements GameClient.Listener {
    enum Kind {ONLINE, OFFLINE, NEARBY_HOST, NEARBY_JOIN}

    /** Where the table runs; address is the server URL or the host phone's address. */
    static final class Mode {
        final Kind kind;
        final String address;

        Mode(Kind kind, String address) {
            this.kind = kind;
            this.address = address == null ? "" : address;
        }

        String key() {
            return kind + "|" + address;
        }
    }

    interface Listener {
        void onPlayChanged();
    }

    static final Play INSTANCE = new Play();

    private final Loop loop = MainLoop.INSTANCE;
    private final Map<String, String> tokens = new HashMap<>();   // resume tokens, per host
    private final List<JSONObject> chat = new ArrayList<>();
    private Listener listener;

    Mode mode;
    GameClient client;
    private Hub hub;
    private LanHost lan;
    GameClient.State state = GameClient.State.IDLE;
    JSONObject table;
    /** A message for the player (errors, "the host closed the table"); it clears itself. */
    String notice;
    private Loop.Cancel noticeTimer, sweepTimer;
    /** This phone's addresses while it hosts nearby play; empty when it has none on Wi-Fi or a hotspot. */
    List<String> nearbyAddresses = new ArrayList<>();
    boolean hosting;           // the nearby port is open
    /** Offline tables skip the lobby: empty seats get bots and the cards are dealt at once. */
    private boolean autoDeal;
    /** This player asked to leave, so a "left" from the host is the answer, not the host closing the table. */
    private boolean leaving;

    private Play() {
    }

    void setListener(Listener l) {
        listener = l;
    }

    private void changed() {
        if (listener != null)
            listener.onPlayChanged();
    }

    /** The client for this mode, started (with a hub on this phone where needed) if it isn't already. */
    GameClient start(Mode m, String name) {
        if (mode != null && mode.key().equals(m.key()) && client != null && client.state() != GameClient.State.CLOSED) {
            if (!client.name().equals(name))
                client.setName(name);
            return client;
        }
        disconnect();
        mode = m;
        Link.Transport transport;
        String address;
        String token = tokens.get(m.key());
        switch (m.kind) {
            case ONLINE:
                transport = new WsTransport(loop, "MyCards-Android/" + BuildConfig.VERSION_NAME);
                address = m.address;
                break;
            case NEARBY_JOIN:
                transport = new TcpTransport(loop, 8000);
                address = m.address;
                break;
            default:
                Hub.Options o = new Hub.Options();
                hub = new Hub(loop, Rng.secure(), o);
                transport = new LocalTransport(hub, loop);
                address = "local://";
                token = null;
                sweepTimer = loop.post(sweep, 60_000);
                break;
        }
        client = new GameClient(loop, transport, address, name, token, this, 10_000, 15_000);
        client.connect();
        if (m.kind == Kind.NEARBY_HOST) {
            Hub h = hub;
            LanHost.start(hub, loop, Protocol.LAN_PORT, new LanHost.Started() {
                @Override
                public void onStarted(LanHost host) {
                    if (hub != h) {
                        host.close();
                        return;
                    }
                    lan = host;
                    hosting = true;
                    nearbyAddresses = LanHost.localAddresses();
                    changed();
                }

                @Override
                public void onFailed(String reason) {
                    if (hub == h)
                        notice("Couldn't start hosting: " + reason);
                }
            });
        }
        changed();
        return client;
    }

    private final Runnable sweep = new Runnable() {
        @Override
        public void run() {
            if (hub == null)
                return;
            hub.sweep();
            sweepTimer = loop.post(this, 60_000);
        }
    };

    void createTable(Mode m, String name, String game, int seats) {
        autoDeal = m.kind == Kind.OFFLINE;
        start(m, name).createTable(game, seats, null);
    }

    void joinTable(Mode m, String name, String code) {
        start(m, name).joinTable(code);
    }

    /** Looks again for this phone's address (after joining Wi-Fi or turning on the hotspot). */
    void refreshAddresses() {
        if (hosting) {
            nearbyAddresses = LanHost.localAddresses();
            changed();
        }
    }

    void retry() {
        if (client != null)
            client.retry();
    }

    /** Leaving: a table this phone hosts, or one it can no longer reach, simply ends here. */
    void leave() {
        if (client == null)
            return;
        if (state != GameClient.State.OPEN || mode.kind == Kind.OFFLINE || mode.kind == Kind.NEARBY_HOST) {
            disconnect();
        } else {
            leaving = true;
            client.leave();
        }
    }

    /** Ends the session; a hub on this phone shuts down with it, and nearby guests are told. */
    void disconnect() {
        if (client == null && hub == null)
            return;
        if (client != null) {
            if (client.token() != null && mode != null && (mode.kind == Kind.ONLINE || mode.kind == Kind.NEARBY_JOIN))
                tokens.put(mode.key(), client.token());
            GameClient c = client;
            client = null;
            c.close();
        }
        if (hub != null)
            hub.shutdown();
        if (lan != null)
            lan.close();
        if (sweepTimer != null)
            sweepTimer.cancel();
        hub = null;
        lan = null;
        sweepTimer = null;
        hosting = false;
        nearbyAddresses = new ArrayList<>();
        mode = null;
        state = GameClient.State.IDLE;
        table = null;
        chat.clear();
        autoDeal = false;
        leaving = false;
        changed();
    }

    String lastError() {
        return client == null ? null : client.lastError();
    }

    void notice(String text) {
        notice = text;
        if (noticeTimer != null)
            noticeTimer.cancel();
        noticeTimer = loop.post(() -> {
            notice = null;
            changed();
        }, 5000);
        changed();
    }

    // ---- GameClient.Listener ----

    @Override
    public void onState(GameClient.State s) {
        if (client == null)
            return;
        state = s;
        changed();
    }

    @Override
    public void onWelcome(boolean resumed) {
    }

    @Override
    public void onTable(JSONObject t) {
        if (client == null)
            return;
        table = t;
        if (autoDeal && t.optString("status").equals("lobby") && t.optBoolean("amHost")) {
            autoDeal = false;
            JSONArray seats = t.optJSONArray("seats");
            for (int i = 0; i < seats.length(); i++)
                if (!seats.optJSONObject(i).optBoolean("occupied"))
                    client.addBot(i);
            client.start();
        }
        changed();
    }

    @Override
    public void onLeft() {
        if (client == null)
            return;
        table = null;
        chat.clear();
        boolean asked = leaving;
        leaving = false;
        if (mode.kind == Kind.NEARBY_JOIN) {
            // a nearby host only matters for its table: once off it, stop trying to reach it
            disconnect();
            if (!asked)
                notice("The host closed the table.");
            return;
        }
        if (!asked && mode.kind == Kind.ONLINE)
            notice("You are no longer at the table.");
        changed();
    }

    @Override
    public void onChat(JSONObject line) {
        chat.add(line);
        while (chat.size() > 50)
            chat.remove(0);
        changed();
    }

    @Override
    public void onError(String code, String message) {
        if (client != null)
            notice(message);
    }
}
