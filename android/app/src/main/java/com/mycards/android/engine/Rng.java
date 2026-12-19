package com.mycards.android.engine;

import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/** Uniform random integers. Real games deal with a secure one; tests use a seeded one. */
public interface Rng {
    /** A uniform integer from 0 up to (not including) max. */
    int nextInt(int max);

    static Rng secure() {
        SecureRandom r = new SecureRandom();
        return r::nextInt;
    }

    /** Deterministic (mulberry32, as in the TypeScript engine), for tests and replays only. */
    static Rng seeded(int seed) {
        int[] s = {seed};
        return max -> {
            s[0] += 0x6d2b79f5;
            int t = s[0];
            t = (t ^ (t >>> 15)) * (t | 1);
            t ^= t + (t ^ (t >>> 7)) * (t | 61);
            long u = (t ^ (t >>> 14)) & 0xffffffffL;
            return (int) Math.floor(u / 4294967296.0 * max);
        };
    }

    /** Fisher–Yates; returns a new list. */
    static <T> List<T> shuffle(List<T> items, Rng rng) {
        List<T> out = new ArrayList<>(items);
        for (int i = out.size() - 1; i > 0; i--)
            Collections.swap(out, i, rng.nextInt(i + 1));
        return out;
    }
}
