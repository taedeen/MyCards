package com.mycards.android.host;

import com.mycards.android.net.LineSocket;
import com.mycards.android.net.Loop;

import java.io.IOException;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Lets nearby phones join this phone's hub over the local network (the same Wi-Fi, or this phone's hotspot),
 * with no internet or server. Newline-delimited JSON over TCP, as in packages/host/src/lan.ts, so phones running
 * the cross-platform app can join too.
 */
public final class LanHost {
    public interface Started {
        void onStarted(LanHost host);

        void onFailed(String reason);
    }

    private final Hub hub;
    private final Loop loop;
    private final ServerSocket server;
    private final List<LineSocket> sockets = new ArrayList<>();   // loop only
    private volatile boolean closed;

    private LanHost(Hub hub, Loop loop, ServerSocket server) {
        this.hub = hub;
        this.loop = loop;
        this.server = server;
    }

    /** Opens the port on a background thread and reports back on the loop. */
    public static void start(Hub hub, Loop loop, int port, Started cb) {
        Thread t = new Thread(() -> {
            ServerSocket server;
            try {
                server = new ServerSocket();
                server.setReuseAddress(true);
                server.bind(new InetSocketAddress(port));
            } catch (IOException e) {
                String why = e.getMessage() == null ? e.toString() : e.getMessage();
                loop.post(() -> cb.onFailed(why));
                return;
            }
            LanHost host = new LanHost(hub, loop, server);
            loop.post(() -> cb.onStarted(host));
            host.acceptLoop();
        }, "mycards-host");
        t.setDaemon(true);
        t.start();
    }

    public int port() {
        return server.getLocalPort();
    }

    private void acceptLoop() {
        while (!closed) {
            Socket s;
            try {
                s = server.accept();
            } catch (IOException e) {
                return;
            }
            loop.post(() -> admit(s));
        }
    }

    private void admit(Socket socket) {
        if (closed) {
            closeQuietly(socket);
            return;
        }
        LineSocket[] holder = new LineSocket[1];
        Session[] session = new Session[1];
        Conn conn = new Conn() {
            @Override
            public void send(String data) {
                holder[0].send(data);
            }

            @Override
            public void close() {
                holder[0].close();
            }
        };
        holder[0] = new LineSocket(socket, loop, new LineSocket.Events() {
            @Override
            public void onLine(String line) {
                session[0].receive(line);
            }

            @Override
            public void onClosed(boolean failed) {
                sockets.remove(holder[0]);
                session[0].closed();
            }
        });
        sockets.add(holder[0]);
        session[0] = new Session(hub, conn);
        holder[0].start();
    }

    /** Stops accepting and drops everyone connected. Call on the loop. */
    public void close() {
        closed = true;
        for (LineSocket s : new ArrayList<>(sockets))
            s.close();
        sockets.clear();
        new Thread(() -> {
            try {
                server.close();
            } catch (IOException ignored) {
            }
        }).start();
    }

    private static void closeQuietly(Socket s) {
        new Thread(() -> {
            try {
                s.close();
            } catch (IOException ignored) {
            }
        }).start();
    }

    /**
     * The addresses others can reach this phone at: private IPv4 addresses on Wi-Fi or the hotspot. The hotspot's
     * own address (often 192.168.43.1) comes first, then Wi-Fi.
     */
    public static List<String> localAddresses() {
        List<String> hotspot = new ArrayList<>(), other = new ArrayList<>();
        try {
            for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback())
                    continue;
                String name = ni.getName() == null ? "" : ni.getName();
                if (name.startsWith("rmnet") || name.startsWith("ccmni") || name.startsWith("tun"))
                    continue;         // mobile data and VPNs: not reachable from the room
                for (InetAddress a : Collections.list(ni.getInetAddresses())) {
                    if (!(a instanceof Inet4Address) || !a.isSiteLocalAddress())
                        continue;
                    boolean ap = name.startsWith("ap") || name.startsWith("swlan") || name.equals("wlan1")
                            || a.getHostAddress().equals("192.168.43.1");
                    (ap ? hotspot : other).add(a.getHostAddress());
                }
            }
        } catch (IOException | RuntimeException ignored) {
        }
        hotspot.addAll(other);
        return hotspot;
    }
}
