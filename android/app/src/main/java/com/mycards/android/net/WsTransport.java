package com.mycards.android.net;

import java.util.concurrent.TimeUnit;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;

/** The central game server, over a WebSocket (ws:// or wss://). */
public final class WsTransport implements Link.Transport {
    private static OkHttpClient client;

    private final Loop loop;
    private final String userAgent;

    public WsTransport(Loop loop, String userAgent) {
        this.loop = loop;
        this.userAgent = userAgent;
    }

    private static synchronized OkHttpClient client() {
        if (client == null)
            client = new OkHttpClient.Builder()
                    .connectTimeout(10, TimeUnit.SECONDS)
                    .readTimeout(60, TimeUnit.SECONDS)     // the client pings every 20 s
                    .pingInterval(25, TimeUnit.SECONDS)
                    .build();
        return client;
    }

    @Override
    public Link open(String address, Link.Events events) {
        String url = address.trim();
        if (!url.startsWith("ws://") && !url.startsWith("wss://"))
            throw new IllegalArgumentException("The server address starts with ws:// or wss://");
        Request req;
        try {
            req = new Request.Builder().url(url).header("User-Agent", userAgent).build();
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException("Not a valid server address: " + url);
        }
        return new WsLink(req, events);
    }

    private final class WsLink implements Link {
        private final Events events;
        private final WebSocket ws;
        private boolean done;    // loop only

        WsLink(Request req, Events events) {
            this.events = events;
            ws = client().newWebSocket(req, new WebSocketListener() {
                @Override
                public void onOpen(WebSocket s, Response r) {
                    loop.post(() -> {
                        if (!done)
                            WsLink.this.events.onOpen();
                    });
                }

                @Override
                public void onMessage(WebSocket s, String text) {
                    loop.post(() -> {
                        if (!done)
                            WsLink.this.events.onMessage(text);
                    });
                }

                @Override
                public void onClosing(WebSocket s, int code, String reason) {
                    s.close(1000, null);
                }

                @Override
                public void onClosed(WebSocket s, int code, String reason) {
                    loop.post(() -> finish(false));
                }

                @Override
                public void onFailure(WebSocket s, Throwable t, Response r) {
                    loop.post(() -> finish(true));
                }
            });
        }

        private void finish(boolean failed) {
            if (done)
                return;
            done = true;
            events.onClosed(failed);
        }

        @Override
        public void send(String text) {
            if (!done)
                ws.send(text);
        }

        @Override
        public void close() {
            ws.close(1000, "bye");
            loop.post(() -> finish(false));
        }
    }
}
