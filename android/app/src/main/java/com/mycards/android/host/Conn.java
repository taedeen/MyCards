package com.mycards.android.host;

/** Anything the hub can send to: a nearby phone's socket, or this phone's own client. */
public interface Conn {
    void send(String data);

    void close();
}
