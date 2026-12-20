package com.mycards.android.engine;

/** Every game the app can host. */
public final class Games {
    private Games() {
    }

    public static final Game SPADES = new Spades();
    public static final Game CRAZY_EIGHTS = new CrazyEights();
    public static final Game[] ALL = {SPADES, CRAZY_EIGHTS};

    public static Game byId(String id) {
        for (Game g : ALL)
            if (g.id.equals(id))
                return g;
        return null;
    }
}
