package com.mycards.android.host;

import com.mycards.android.engine.Json;

import org.json.JSONObject;

/** Shape checks for client messages, as packages/host/src/validate.ts does them. */
final class Validate {
    private Validate() {
    }

    private static boolean str(Object v, int max) {
        return v instanceof String && ((String) v).length() <= max;
    }

    private static boolean intField(JSONObject m, String key) {
        return Json.optInt(m, key) != null;
    }

    /** The message if it is well formed, else null. */
    static JSONObject clientMessage(String raw) {
        JSONObject m = Json.parse(raw);
        if (m == null || !(m.opt("t") instanceof String))
            return null;
        switch (m.optString("t")) {
            case "hello":
                return intField(m, "v") && str(m.opt("name"), 200)
                        && (!m.has("token") || m.isNull("token") || str(m.opt("token"), 128)) ? m : null;
            case "setName":
                return str(m.opt("name"), 200) ? m : null;
            case "createTable": {
                String game = m.optString("game");
                if (!game.equals("spades") && !game.equals("crazyEights"))
                    return null;
                if (m.has("seats") && !m.isNull("seats") && !intField(m, "seats"))
                    return null;
                if (m.has("rules") && !m.isNull("rules") && !(m.opt("rules") instanceof JSONObject))
                    return null;
                return m;
            }
            case "joinTable":
                return str(m.opt("code"), 200) ? m : null;
            case "addBot":
            case "clearSeat":
                return intField(m, "seat") ? m : null;
            case "move":
                return intField(m, "version") && m.has("move") ? m : null;
            case "chat":
                return str(m.opt("text"), 1000) ? m : null;
            case "start":
            case "rematch":
            case "leave":
            case "ping":
                return m;
            default:
                return null;
        }
    }

    /** Display names: control characters removed, trimmed, 1 to 24 characters. */
    static String cleanName(String input) {
        String name = input.replaceAll("\\p{C}", "").trim();
        if (name.length() > 24)
            name = name.substring(0, 24);
        return name.isEmpty() ? "Player" : name;
    }

    static String cleanChat(String input) {
        String text = input.replaceAll("\\p{C}", " ").trim();
        return text.length() > 200 ? text.substring(0, 200) : text;
    }
}
