package com.mycards.android.net;

/** One connection to a table host: a WebSocket, a nearby phone's socket, or this phone's own hub. */
public interface Link {
    void send(String text);

    /** Closes the link; the events receive onClosed once, unless they already did. */
    void close();

    /** Called on the loop, in order: onOpen, any messages, then onClosed exactly once. */
    interface Events {
        void onOpen();

        void onMessage(String text);

        /** failed: it ended with an error (or never opened), rather than being closed by either side. */
        void onClosed(boolean failed);
    }

    /** Opens links to one kind of host. */
    interface Transport {
        /** Starts connecting; throws IllegalArgumentException for an address it cannot use. */
        Link open(String address, Events events);
    }
}
