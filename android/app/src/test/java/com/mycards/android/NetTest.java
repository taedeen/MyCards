package com.mycards.android;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import com.mycards.android.engine.Json;
import com.mycards.android.engine.Rng;
import com.mycards.android.host.Hub;
import com.mycards.android.host.LanHost;
import com.mycards.android.host.LocalTransport;
import com.mycards.android.net.GameClient;
import com.mycards.android.net.Link;
import com.mycards.android.net.Protocol;
import com.mycards.android.net.TcpTransport;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

public class NetTest {
    private TestLoop loop;
    private Hub hub;
    private final List<LanHost> hosts = new ArrayList<>();

    @Before
    public void setUp() {
        loop = new TestLoop();
        Hub.Options o = new Hub.Options();
        o.botDelayMs = 1;
        o.handPauseMs = 1;
        o.maxMessagesPerSecond = 10_000;
        hub = new Hub(loop, Rng.secure(), o);
    }

    @After
    public void tearDown() throws Exception {
        loop.run(() -> {
            for (LanHost h : hosts)
                h.close();
            hub.shutdown();
        });
        loop.shutdown();
    }

    /** A player: records what the client reports, and plays its own seat with the first legal move. */
    private final class Player implements GameClient.Listener {
        GameClient client;
        final List<GameClient.State> states = new ArrayList<>();
        final List<String> errors = new ArrayList<>();
        JSONObject table;
        int lefts;
        boolean autoplay;
        int playedVersion = -1;

        Player(Link.Transport transport, String address, String name) throws Exception {
            loop.run(() -> {
                client = new GameClient(loop, transport, address, name, null, this, 2000, 2000);
                client.connect();
            });
        }

        GameClient.State state() throws Exception {
            return loop.call(() -> client.state());
        }

        @Override
        public void onState(GameClient.State s) {
            states.add(s);
        }

        @Override
        public void onWelcome(boolean resumed) {
        }

        @Override
        public void onTable(JSONObject t) {
            table = t;
            if (!autoplay || t.isNull("view"))
                return;
            JSONObject v = t.optJSONObject("view");
            JSONArray legal = v.optJSONArray("legal");
            int version = t.optInt("version");
            if (legal.length() > 0 && version != playedVersion) {
                playedVersion = version;
                JSONObject move = legal.optJSONObject(0);
                // in Spades bid 3 rather than nil every hand, so the game ends
                if (move.optString("type").equals("bid"))
                    move = Json.obj("type", "bid", "bid", 3);
                client.move(move);
            }
        }

        @Override
        public void onLeft() {
            table = null;
            lefts++;
        }

        @Override
        public void onChat(JSONObject line) {
        }

        @Override
        public void onError(String code, String message) {
            errors.add(code);
        }

        /** Call on the loop (inside an await condition). */
        String status() {
            return table == null ? null : table.optString("status");
        }
    }

    @Test
    public void offlineGameAgainstBots() throws Exception {
        Player me = new Player(new LocalTransport(hub, loop), "local://", "Ana");
        loop.await("open", () -> me.client.state() == GameClient.State.OPEN, 5000);
        loop.run(() -> me.client.createTable("crazyEights", 4, Json.obj("targetScore", 50)));
        loop.await("lobby", () -> me.table != null, 5000);
        loop.run(() -> {
            me.autoplay = true;
            for (int s = 1; s < 4; s++)
                me.client.addBot(s);
            me.client.start();
        });
        loop.await("game over", () -> "gameOver".equals(me.status()), 20_000);
        assertEquals(0, loop.call(() -> me.errors.size()).intValue());
        JSONObject seats = loop.call(() -> me.table.optJSONArray("seats").optJSONObject(1));
        assertTrue(seats.optBoolean("bot"));
        // a rematch deals again
        loop.run(() -> me.client.rematch());
        loop.await("rematch", () -> "playing".equals(me.status()) || "handOver".equals(me.status()), 5000);
    }

    @Test
    public void nearbySpadesWithThreePhonesAndABot() throws Exception {
        LanHost lan = startLan();
        TcpTransport tcp = new TcpTransport(loop, 2000);
        String address = "127.0.0.1:" + lan.port();
        Player host = new Player(new LocalTransport(hub, loop), "local://", "Host");
        loop.await("host open", () -> host.client.state() == GameClient.State.OPEN, 5000);
        loop.run(() -> host.client.createTable("spades", 4, Json.obj("targetScore", 100)));
        loop.await("lobby", () -> host.table != null, 5000);
        String code = loop.call(() -> host.table.optString("code"));

        Player a = new Player(tcp, address, "Bea");
        Player b = new Player(tcp, "tcp://" + address, "Cy");
        loop.await("guests open", () -> a.client.state() == GameClient.State.OPEN
                && b.client.state() == GameClient.State.OPEN, 5000);
        loop.run(() -> {
            a.client.joinTable(code.toLowerCase());
            b.client.joinTable("mycards://t/" + code);
        });
        loop.await("seated", () -> a.table != null && b.table != null, 5000);
        loop.run(() -> {
            host.autoplay = a.autoplay = b.autoplay = true;
            host.client.addBot(3);
            host.client.start();
        });
        loop.await("game over", () -> "gameOver".equals(host.status()) && "gameOver".equals(a.status())
                && "gameOver".equals(b.status()), 60_000);
        loop.run(() -> {
            // the guests joined at the same moment, so either may have the first open seat
            int seatA = a.table.optInt("mySeat"), seatB = b.table.optInt("mySeat");
            assertEquals(3, seatA + seatB);
            assertEquals("Cy", host.table.optJSONArray("seats").optJSONObject(seatB).optString("name"));
            // nobody else's cards reach a guest
            assertTrue(a.table.optJSONObject("view").has("hand"));
            assertFalse(a.table.optJSONObject("view").has("hands"));
        });
        assertEquals(new ArrayList<String>(), loop.call(() -> a.errors));

        // the host ends the table: guests are told
        loop.run(() -> hub.shutdown());
        loop.await("guests told", () -> a.lefts == 1 && b.lefts == 1, 5000);
    }

    @Test
    public void droppedGuestResumesItsSeat() throws Exception {
        LanHost lan = startLan();
        TcpTransport tcp = new TcpTransport(loop, 2000);
        Player host = new Player(new LocalTransport(hub, loop), "local://", "Host");
        loop.await("open", () -> host.client.state() == GameClient.State.OPEN, 5000);
        loop.run(() -> host.client.createTable("crazyEights", 2, null));
        loop.await("lobby", () -> host.table != null, 5000);
        Player g = new Player(tcp, "127.0.0.1:" + lan.port(), "Guest");
        loop.await("guest open", () -> g.client.state() == GameClient.State.OPEN, 5000);
        loop.run(() -> g.client.joinTable(host.table.optString("code")));
        loop.await("seated", () -> g.table != null, 5000);
        String token = loop.call(() -> g.client.token());

        loop.run(() -> {
            try {
                java.lang.reflect.Method m = GameClient.class.getDeclaredMethod("dropConnection");
                m.setAccessible(true);
                m.invoke(g.client);
            } catch (ReflectiveOperationException e) {
                throw new AssertionError(e);
            }
        });
        loop.await("host sees guest offline", () -> !host.table.optJSONArray("seats").optJSONObject(1).optBoolean("connected"), 5000);
        loop.await("guest back", () -> g.client.state() == GameClient.State.OPEN
                && host.table.optJSONArray("seats").optJSONObject(1).optBoolean("connected"), 10_000);
        assertEquals(token, loop.call(() -> g.client.token()));
        assertEquals(1, loop.call(() -> g.table.optInt("mySeat")).intValue());
        assertTrue(loop.call(() -> g.states.contains(GameClient.State.RECONNECTING)));
    }

    @Test
    public void unreachableHostStopsAndKeepsNothingQueued() throws Exception {
        int port;
        try (ServerSocket s = new ServerSocket(0)) {
            port = s.getLocalPort();          // closed again: nothing listens here
        }
        Player p = new Player(new TcpTransport(loop, 2000), "127.0.0.1:" + port, "Lone");
        loop.run(() -> p.client.createTable("spades", 4, null));   // tapped while connecting
        loop.await("unreachable", () -> p.client.state() == GameClient.State.UNREACHABLE, 5000);
        assertEquals("Could not connect", loop.call(() -> p.client.lastError()));

        // a host appears later: retry() connects, and the earlier tap is not replayed
        LanHost lan = startLan(port);
        assertNotNull(lan);
        loop.run(() -> p.client.retry());
        loop.await("open", () -> p.client.state() == GameClient.State.OPEN, 5000);
        Thread.sleep(200);
        assertNull(loop.call(() -> p.table));
        assertEquals(0, loop.call(() -> hub.tableCount()).intValue());
    }

    @Test
    public void silentHostTimesOut() throws Exception {
        try (ServerSocket silent = new ServerSocket(0)) {
            Player p = new Player(new TcpTransport(loop, 2000), "127.0.0.1:" + silent.getLocalPort(), "Lone");
            loop.await("unreachable", () -> p.client.state() == GameClient.State.UNREACHABLE, 6000);
            assertEquals("The host did not answer in time", loop.call(() -> p.client.lastError()));
        }
    }

    @Test
    public void rawSocketProtocolAndLimits() throws Exception {
        LanHost lan = startLan();
        try (Socket s = new Socket()) {
            s.connect(new InetSocketAddress("127.0.0.1", lan.port()), 2000);
            s.setSoTimeout(5000);
            OutputStream out = s.getOutputStream();
            BufferedReader in = new BufferedReader(new InputStreamReader(s.getInputStream(), StandardCharsets.UTF_8));
            // a message split across packets, then two in one packet
            out.write("{\"t\":\"hello\",\"v\":1,".getBytes(StandardCharsets.UTF_8));
            out.flush();
            Thread.sleep(50);
            out.write("\"name\":\"Zoë\\u0007 \"}\n{\"t\":\"ping\"}\nnot json\n".getBytes(StandardCharsets.UTF_8));
            out.flush();
            JSONObject welcome = new JSONObject(in.readLine());
            assertEquals("welcome", welcome.optString("t"));
            assertEquals("Zoë", welcome.optString("name"));
            assertEquals(48, welcome.optString("token").length());
            assertEquals("pong", new JSONObject(in.readLine()).optString("t"));
            assertEquals("bad_message", new JSONObject(in.readLine()).optString("code"));
            out.write("{\"t\":\"hello\",\"v\":2,\"name\":\"x\"}\n".getBytes(StandardCharsets.UTF_8));
            out.flush();
            assertEquals("version_mismatch", new JSONObject(in.readLine()).optString("code"));
            out.write("{\"t\":\"move\",\"move\":{},\"version\":1}\n".getBytes(StandardCharsets.UTF_8));
            out.flush();
            assertEquals("no_table", new JSONObject(in.readLine()).optString("code"));
            // a line past the limit ends the connection
            byte[] big = new byte[20 * 1024];
            java.util.Arrays.fill(big, (byte) 'x');
            out.write(big);
            out.flush();
            assertNull(in.readLine());
        }
        loop.await("hub forgets the socket", () -> hub.connectionCount() == 0, 5000);
    }

    @Test
    public void floodingIsCutOff() throws Exception {
        Hub.Options o = new Hub.Options();
        o.maxMessagesPerSecond = 5;
        Hub strict = new Hub(loop, Rng.secure(), o);
        LanHost[] h = new LanHost[1];
        LanHost.start(strict, loop, 0, new LanHost.Started() {
            @Override
            public void onStarted(LanHost host) {
                h[0] = host;
            }

            @Override
            public void onFailed(String reason) {
                throw new AssertionError(reason);
            }
        });
        loop.await("started", () -> h[0] != null, 5000);
        hosts.add(h[0]);
        try (Socket s = new Socket("127.0.0.1", h[0].port())) {
            s.setSoTimeout(5000);
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < 20; i++)
                sb.append("{\"t\":\"ping\"}\n");
            s.getOutputStream().write(sb.toString().getBytes(StandardCharsets.UTF_8));
            BufferedReader in = new BufferedReader(new InputStreamReader(s.getInputStream(), StandardCharsets.UTF_8));
            int pongs = 0;
            while (in.readLine() != null)
                pongs++;
            assertEquals(5, pongs);
        }
    }

    @Test
    public void addressesAndCodesParse() {
        assertEquals(Protocol.LAN_PORT, Protocol.parseLanAddress("192.168.43.1").port);
        assertEquals(9000, Protocol.parseLanAddress("tcp://10.0.0.2:9000").port);
        assertEquals("fe80::1", Protocol.parseLanAddress("[fe80::1]:8642").host);
        assertNull(Protocol.parseLanAddress("not an address"));
        assertNull(Protocol.parseLanAddress("host:70000"));
        assertEquals("K7Q2XM", Protocol.parseTableCode("mycards://t/K7Q2XM"));
        assertEquals("K7Q2XM", Protocol.parseTableCode(" k7q2xm "));
        assertNull(Protocol.parseTableCode("K7Q2X0"));     // 0 is not in the alphabet
        assertNull(Protocol.parseTableCode("short"));
    }

    private LanHost startLan() throws Exception {
        return startLan(0);
    }

    private LanHost startLan(int port) throws Exception {
        LanHost[] h = new LanHost[1];
        String[] err = new String[1];
        LanHost.start(hub, loop, port, new LanHost.Started() {
            @Override
            public void onStarted(LanHost host) {
                h[0] = host;
            }

            @Override
            public void onFailed(String reason) {
                err[0] = reason;
            }
        });
        loop.await("lan host", () -> h[0] != null || err[0] != null, 5000);
        if (err[0] != null)
            throw new AssertionError(err[0]);
        hosts.add(h[0]);
        return h[0];
    }
}
