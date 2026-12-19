package com.mycards.android;

import com.mycards.android.net.Loop;

import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;

/** The app's main thread, played by one executor thread. */
public final class TestLoop implements Loop {
    private final ScheduledExecutorService exec = Executors.newSingleThreadScheduledExecutor(r -> {
        Thread t = new Thread(r, "test-loop");
        t.setDaemon(true);
        return t;
    });
    public volatile Throwable crash;

    @Override
    public Cancel post(Runnable task, long delayMs) {
        if (exec.isShutdown())
            return () -> {
            };
        ScheduledFuture<?> f = exec.schedule(() -> {
            try {
                task.run();
            } catch (Throwable t) {
                if (crash == null)
                    crash = t;
                throw t;
            }
        }, delayMs, TimeUnit.MILLISECONDS);
        return () -> f.cancel(false);
    }

    /** Runs the callable on the loop and returns its result. */
    public <T> T call(Callable<T> c) throws Exception {
        return exec.submit(c).get(10, TimeUnit.SECONDS);
    }

    public void run(Runnable r) throws Exception {
        call(() -> {
            r.run();
            return null;
        });
    }

    /** Waits until the condition (checked on the loop) holds. */
    public void await(String what, Callable<Boolean> cond, long timeoutMs) throws Exception {
        long end = System.currentTimeMillis() + timeoutMs;
        while (System.currentTimeMillis() < end) {
            if (crash != null)
                throw new AssertionError("loop crashed", crash);
            if (call(cond))
                return;
            Thread.sleep(5);
        }
        throw new AssertionError("timed out waiting for: " + what);
    }

    public void shutdown() {
        exec.shutdownNow();
    }
}
