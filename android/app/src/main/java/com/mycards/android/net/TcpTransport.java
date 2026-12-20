package com.mycards.android.net;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.Socket;

/** Joins a nearby phone's table over the local network. Addresses: "192.168.43.1", "host:port", "tcp://host:port". */
public final class TcpTransport implements Link.Transport {
    private final Loop loop;
    private final int connectTimeoutMs;

    public TcpTransport(Loop loop, int connectTimeoutMs) {
        this.loop = loop;
        this.connectTimeoutMs = connectTimeoutMs;
    }

    @Override
    public Link open(String address, Link.Events events) {
        Protocol.Address addr = Protocol.parseLanAddress(address);
        if (addr == null)
            throw new IllegalArgumentException("Not a valid address: " + address);
        return new TcpLink(addr, events);
    }

    private final class TcpLink implements Link {
        private final Events events;
        private LineSocket line;          // set on the loop once connected
        private boolean done;             // closed or failed (loop only)
        private final Socket socket = new Socket();

        TcpLink(Protocol.Address addr, Events events) {
            this.events = events;
            Thread t = new Thread(() -> {
                try {
                    socket.connect(new InetSocketAddress(addr.host, addr.port), connectTimeoutMs);
                } catch (IOException | RuntimeException e) {
                    loop.post(() -> finish(true));
                    return;
                }
                loop.post(this::connected);
            }, "mycards-connect");
            t.setDaemon(true);
            t.start();
        }

        private void connected() {
            if (done) {
                closeQuietly();
                return;
            }
            line = new LineSocket(socket, loop, new LineSocket.Events() {
                @Override
                public void onLine(String text) {
                    if (!done)
                        events.onMessage(text);
                }

                @Override
                public void onClosed(boolean failed) {
                    finish(failed);
                }
            });
            line.start();
            events.onOpen();
        }

        private void finish(boolean failed) {
            if (done)
                return;
            done = true;
            events.onClosed(failed);
        }

        private void closeQuietly() {
            new Thread(() -> {
                try {
                    socket.close();
                } catch (IOException ignored) {
                }
            }).start();
        }

        @Override
        public void send(String text) {
            if (line != null && !done)
                line.send(text);
        }

        @Override
        public void close() {
            if (line != null)
                line.close();
            else
                closeQuietly();   // still connecting: connected() closes it if the connect wins the race
            loop.post(() -> finish(false));
        }
    }
}
