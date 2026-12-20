package com.mycards.android.engine;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Iterator;
import java.util.List;

/**
 * Small helpers over org.json, which throws checked exceptions on Android for things that cannot fail here
 * (a non-null key, a finite number). Messages, moves and views are plain JSON, the same shapes the TypeScript
 * server sends, so the app reads a table the same way whoever hosts it.
 */
public final class Json {
    private Json() {
    }

    /** An object from key, value pairs; a null value is written as JSON null. */
    public static JSONObject obj(Object... kv) {
        JSONObject o = new JSONObject();
        for (int i = 0; i < kv.length; i += 2)
            put(o, (String) kv[i], kv[i + 1]);
        return o;
    }

    public static JSONObject put(JSONObject o, String key, Object value) {
        try {
            o.put(key, value == null ? JSONObject.NULL : value);
        } catch (JSONException e) {
            throw new IllegalArgumentException(e);
        }
        return o;
    }

    public static JSONArray strings(Collection<String> items) {
        JSONArray a = new JSONArray();
        for (String s : items)
            a.put(s);
        return a;
    }

    public static JSONArray ints(int[] items) {
        JSONArray a = new JSONArray();
        for (int v : items)
            a.put(v);
        return a;
    }

    /** Integers that may be missing (a bid not made yet): null becomes JSON null. */
    public static JSONArray ints(Integer[] items) {
        JSONArray a = new JSONArray();
        for (Integer v : items)
            a.put(v == null ? JSONObject.NULL : v);
        return a;
    }

    public static JSONArray array(Collection<?> items) {
        JSONArray a = new JSONArray();
        for (Object o : items)
            a.put(o);
        return a;
    }

    /** Parses an object, or returns null when the text is not a JSON object. */
    public static JSONObject parse(String text) {
        try {
            Object v = new org.json.JSONTokener(text).nextValue();
            return v instanceof JSONObject ? (JSONObject) v : null;
        } catch (JSONException e) {
            return null;
        } catch (RuntimeException e) {
            return null;
        }
    }

    /** The whole number a JSON value holds (3, or 3.0 as JavaScript reads it), else null. */
    public static Integer intOf(Object v) {
        if (!(v instanceof Number))
            return null;
        double d = ((Number) v).doubleValue();
        if (Double.isNaN(d) || Double.isInfinite(d) || d != Math.rint(d) || Math.abs(d) > Integer.MAX_VALUE)
            return null;
        return (int) d;
    }

    public static Integer optInt(JSONObject o, String key) {
        return o == null || !o.has(key) ? null : intOf(o.opt(key));
    }

    /** A value that is null when missing or JSON null. */
    public static Object opt(JSONObject o, String key) {
        Object v = o == null ? null : o.opt(key);
        return v == JSONObject.NULL ? null : v;
    }

    public static List<String> stringList(JSONArray a) {
        List<String> out = new ArrayList<>();
        if (a != null)
            for (int i = 0; i < a.length(); i++)
                out.add(a.optString(i));
        return out;
    }

    public static int[] intArray(JSONArray a) {
        int[] out = new int[a == null ? 0 : a.length()];
        for (int i = 0; i < out.length; i++)
            out[i] = a.optInt(i);
        return out;
    }

    /** Integers where JSON null is kept as null. */
    public static Integer[] nullableInts(JSONArray a) {
        Integer[] out = new Integer[a == null ? 0 : a.length()];
        for (int i = 0; i < out.length; i++)
            out[i] = a.isNull(i) ? null : intOf(a.opt(i));
        return out;
    }

    /**
     * A canonical form for comparing moves by value: keys sorted, whole numbers written without a fraction.
     * Same idea as moveKey() in the TypeScript engine.
     */
    public static String key(Object v) {
        StringBuilder sb = new StringBuilder();
        key(v, sb);
        return sb.toString();
    }

    private static void key(Object v, StringBuilder sb) {
        if (v == null || v == JSONObject.NULL) {
            sb.append("null");
        } else if (v instanceof JSONObject) {
            JSONObject o = (JSONObject) v;
            List<String> keys = new ArrayList<>();
            for (Iterator<String> it = o.keys(); it.hasNext(); )
                keys.add(it.next());
            java.util.Collections.sort(keys);
            sb.append('{');
            boolean first = true;
            for (String k : keys) {
                if (!first)
                    sb.append(',');
                first = false;
                sb.append(JSONObject.quote(k)).append(':');
                key(o.opt(k), sb);
            }
            sb.append('}');
        } else if (v instanceof JSONArray) {
            JSONArray a = (JSONArray) v;
            sb.append('[');
            for (int i = 0; i < a.length(); i++) {
                if (i > 0)
                    sb.append(',');
                key(a.opt(i), sb);
            }
            sb.append(']');
        } else if (v instanceof Number) {
            Integer i = intOf(v);
            sb.append(i != null ? i.toString() : v.toString());
        } else if (v instanceof Boolean) {
            sb.append(v.toString());
        } else {
            sb.append(JSONObject.quote(v.toString()));
        }
    }
}
