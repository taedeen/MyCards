package com.mycards.android.net;

/**
 * The one thread that the hub and the client run on: the main thread in the app, a single-thread executor in
 * tests. Sockets do their blocking work on their own threads and post what they read here.
 */
public interface Loop {
    /** Runs the task after the delay; the returned handle cancels it. */
    Cancel post(Runnable task, long delayMs);

    interface Cancel {
        void cancel();
    }

    default Cancel post(Runnable task) {
        return post(task, 0);
    }
}
