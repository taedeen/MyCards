package com.mycards.android.ui;

import android.content.Context;
import android.content.SharedPreferences;

import com.mycards.android.BuildConfig;

/** What the app remembers between launches: the player's name and the addresses they used. */
final class Store {
    private final SharedPreferences p;

    Store(Context c) {
        p = c.getApplicationContext().getSharedPreferences("mycards", Context.MODE_PRIVATE);
    }

    String name() {
        return p.getString("name", "");
    }

    void name(String v) {
        p.edit().putString("name", v).apply();
    }

    String serverUrl() {
        String v = p.getString("server", "");
        return v.isEmpty() ? BuildConfig.DEFAULT_SERVER : v;
    }

    void serverUrl(String v) {
        p.edit().putString("server", v.trim().equals(BuildConfig.DEFAULT_SERVER) ? "" : v.trim()).apply();
    }

    String hostAddress() {
        return p.getString("hostAddress", "");
    }

    void hostAddress(String v) {
        p.edit().putString("hostAddress", v.trim()).apply();
    }

    String tab() {
        return p.getString("tab", "online");
    }

    void tab(String v) {
        p.edit().putString("tab", v).apply();
    }
}
