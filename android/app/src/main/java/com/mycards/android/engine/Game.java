package com.mycards.android.engine;

import org.json.JSONObject;

import java.util.List;

/**
 * A card game the app can host. The rules mirror packages/engine in TypeScript move for move, and views are the
 * same JSON, so a table hosted on this phone looks the same to every app as one hosted by the server.
 */
public abstract class Game {
    public final String id, name;
    public final int minPlayers, maxPlayers;

    protected Game(String id, String name, int minPlayers, int maxPlayers) {
        this.id = id;
        this.name = name;
        this.minPlayers = minPlayers;
        this.maxPlayers = maxPlayers;
    }

    /** Merges the given rules over the defaults; throws IllegalArgumentException with a message on a bad value. */
    public abstract JSONObject parseRules(JSONObject input);

    public abstract State setup(int players, JSONObject rules, Rng rng);

    /** Thrown for a move that is not legal now; the message is shown to the player. */
    public static final class IllegalMove extends Exception {
        public IllegalMove(String message) {
            super(message);
        }
    }

    /** One game in progress. apply() and nextHand() return a new state and never change this one. */
    public abstract static class State {
        /** "playing", "handOver" or "gameOver". */
        public abstract String status();

        /** The seat to act, or -1 between hands. */
        public abstract int toAct();

        public abstract List<JSONObject> legalMoves(int seat);

        public abstract State apply(int seat, JSONObject move, Rng rng) throws IllegalMove;

        public abstract State nextHand(Rng rng) throws IllegalMove;

        /** What one seat may see (never another seat's cards); seat -1 for a spectator. */
        public abstract JSONObject viewFor(int seat);

        public abstract JSONObject botMove(int seat, Rng rng);

        /** The legal move equal to the given one, or an IllegalMove saying why not. */
        protected JSONObject findLegal(int seat, JSONObject move) throws IllegalMove {
            String key = Json.key(move);
            for (JSONObject m : legalMoves(seat))
                if (Json.key(m).equals(key))
                    return m;
            throw new IllegalMove(toAct() == seat ? "That move is not allowed" : "It is not your turn");
        }
    }

    // ---- rules helpers ----

    protected static int intRule(JSONObject in, String key, int def, int min, int max) {
        if (in == null || !in.has(key))
            return def;
        Integer v = Json.intOf(in.opt(key));
        if (v == null || v < min || v > max)
            throw new IllegalArgumentException(key + " must be an integer from " + min + " to " + max);
        return v;
    }

    protected static boolean boolRule(JSONObject in, String key, boolean def) {
        if (in == null || !in.has(key))
            return def;
        Object v = in.opt(key);
        if (!(v instanceof Boolean))
            throw new IllegalArgumentException(key + " must be true or false");
        return (Boolean) v;
    }
}
