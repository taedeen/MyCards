package com.mycards.android.host;

import com.mycards.android.net.Link;
import com.mycards.android.net.Loop;

/**
 * This phone's own client talking to this phone's hub, for offline play and for the host's seat in nearby play.
 * Messages go through the loop, like a real socket's, so the client behaves the same either way.
 */
public final class LocalTransport implements Link.Transport {
    private final Hub hub;
    private final Loop loop;

    public LocalTransport(Hub hub, Loop loop) {
        this.hub = hub;
        this.loop = loop;
    }

    @Override
    public Link open(String address, Link.Events events) {
        return new LocalLink(events);
    }

    private final class LocalLink implements Link {
        private final Link.Events events;
        private Session session;
        private boolean open, done;

        /** The hub's end: what it sends reaches the client on a later turn of the loop. */
        private final Conn hubEnd = new Conn() {
            @Override
            public void send(String data) {
                loop.post(() -> {
                    if (open)
                        events.onMessage(data);
                });
            }

            @Override
            public void close() {
                LocalLink.this.close();
            }
        };

        LocalLink(Link.Events events) {
            this.events = events;
            loop.post(() -> {
                if (done)
                    return;
                open = true;
                session = new Session(hub, hubEnd);
                events.onOpen();
            });
        }

        @Override
        public void send(String text) {
            if (!open)
                return;
            Session s = session;
            loop.post(() -> s.receive(text));
        }

        @Override
        public void close() {
            if (done)
                return;
            done = true;
            open = false;
            if (session != null)
                session.closed();
            loop.post(() -> events.onClosed(false));
        }
    }
}
