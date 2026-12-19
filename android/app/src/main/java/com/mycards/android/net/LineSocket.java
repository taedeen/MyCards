package com.mycards.android.net;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Socket;
import java.nio.charset.Charset;
import java.util.concurrent.LinkedBlockingQueue;

/**
 * Newline-delimited JSON over a TCP socket, the nearby-play wire format (the same as packages/host/src/lan.ts).
 * A reader thread and a writer thread do the blocking work; lines and the close are posted to the loop, so
 * callers never touch the network from the main thread.
 */
public final class LineSocket {
    /** The longest line accepted; a longer one ends the connection. */
    public static final int MAX_LINE = 16 * 1024;
    private static final Charset UTF8 = Charset.forName("UTF-8");
    private static final String CLOSE = new String("close");   // a unique marker for the writer queue

    public interface Events {
        void onLine(String line);

        void onClosed(boolean failed);
    }

    private final Socket socket;
    private final Loop loop;
    private final Events events;
    private final LinkedBlockingQueue<String> out = new LinkedBlockingQueue<>();
    private volatile boolean closed;
    private boolean reported;        // only touched on the loop

    public LineSocket(Socket socket, Loop loop, Events events) {
        this.socket = socket;
        this.loop = loop;
        this.events = events;
        try {
            socket.setTcpNoDelay(true);       // small, latency-sensitive messages: send each at once
        } catch (IOException ignored) {
        }
    }

    public void start() {
        Thread reader = new Thread(this::readLoop, "mycards-read");
        Thread writer = new Thread(this::writeLoop, "mycards-write");
        reader.setDaemon(true);
        writer.setDaemon(true);
        reader.start();
        writer.start();
    }

    /** Queues one line; the newline is added here. */
    public void send(String line) {
        if (!closed)
            out.offer(line);
    }

    /** Sends what is already queued, then closes. */
    public void close() {
        if (!closed) {
            closed = true;
            out.offer(CLOSE);     // the writer closes the socket once the queue is sent
            Thread t = new Thread(() -> {
                try {
                    Thread.sleep(3000);       // a peer that stopped reading cannot hold the socket open
                } catch (InterruptedException ignored) {
                }
                closeSocket();
            }, "mycards-close");
            t.setDaemon(true);
            t.start();
        }
        report(false);
    }

    private void shut(boolean failed) {
        if (!closed) {
            closed = true;
            out.offer(CLOSE);
        }
        closeSocket();
        report(failed);
    }

    private void closeSocket() {
        try {
            socket.close();
        } catch (IOException ignored) {
        }
    }

    private void report(boolean failed) {
        loop.post(() -> {
            if (reported)
                return;
            reported = true;
            events.onClosed(failed);
        });
    }

    private void readLoop() {
        boolean failed = false;
        try {
            InputStream in = socket.getInputStream();
            ByteArrayOutputStream line = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while (!closed && (n = in.read(buf)) > 0) {
                for (int i = 0; i < n; i++) {
                    if (buf[i] != '\n') {
                        line.write(buf[i]);
                        continue;
                    }
                    String text = new String(line.toByteArray(), UTF8);
                    line.reset();
                    if (!text.trim().isEmpty())
                        loop.post(() -> {
                            if (!reported)
                                events.onLine(text);
                        });
                }
                if (line.size() > MAX_LINE) {
                    failed = true;
                    break;
                }
            }
        } catch (IOException e) {
            failed = !closed;
        }
        if (closed)
            report(false);    // closing on purpose: the writer closes the socket once it has sent the rest
        else
            shut(failed);
    }

    private void writeLoop() {
        try {
            OutputStream os = socket.getOutputStream();
            for (; ; ) {
                String line = out.take();
                if (line == CLOSE) {
                    closeSocket();
                    return;
                }
                os.write((line + "\n").getBytes(UTF8));
                os.flush();
            }
        } catch (IOException e) {
            shut(true);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
