package com.mycards.android.ui;

import android.os.Handler;
import android.os.Looper;

import com.mycards.android.net.Loop;

/** The app's loop: the main thread. The hub, the client and the screens all run here. */
final class MainLoop implements Loop {
    static final MainLoop INSTANCE = new MainLoop();

    private final Handler handler = new Handler(Looper.getMainLooper());

    private MainLoop() {
    }

    @Override
    public Cancel post(Runnable task, long delayMs) {
        // a wrapper per post, so cancelling one never removes another post of the same task
        Runnable r = task::run;
        handler.postDelayed(r, delayMs);
        return () -> handler.removeCallbacks(r);
    }
}
