package com.mycards.android.ui;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import com.mycards.android.net.GameClient;
import com.mycards.android.net.Protocol;

import org.json.JSONObject;

/**
 * The one screen of the app. What it shows follows the game: home (no table), the lobby, or the table in play,
 * with the connection's state along the bottom.
 */
public final class MainActivity extends Activity implements Play.Listener {
    private Ui ui;
    private Store store;
    private final Play play = Play.INSTANCE;
    private FrameLayout content;
    private LinearLayout bottom;
    private HomeScreen home;
    /** What the content shows now, so the home screen (with its text fields) is built only when it appears. */
    private String showing = "";

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        ui = new Ui(this);
        store = new Store(this);
        getWindow().setStatusBarColor(Ui.FELT_DARK);
        getWindow().setNavigationBarColor(Ui.FELT_DARK);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Ui.FELT);
        content = new FrameLayout(this);
        root.addView(content, new FrameLayout.LayoutParams(-1, -1));
        bottom = ui.column(8);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(-1, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM);
        lp.setMargins(ui.dp(8), 0, ui.dp(8), ui.dp(16));
        root.addView(bottom, lp);
        setContentView(root);
        Compat.padForSystemBars(root);

        takeInvite(getIntent());
        play.setListener(this);
        render();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        takeInvite(intent);
        if (play.table == null) {
            showing = "";
            render();
        }
    }

    /** An invite link (mycards://t/CODE) fills in the code to join online. */
    private void takeInvite(Intent intent) {
        Uri data = intent == null ? null : intent.getData();
        String code = data == null ? null : Protocol.parseTableCode(data.toString());
        if (code != null) {
            HomeScreen.takeInvite(code);
            new Store(this).tab("online");
        }
    }

    @Override
    protected void onDestroy() {
        play.setListener(null);
        // leaving the app for good ends a game hosted here, and frees the nearby port
        if (isFinishing())
            play.disconnect();
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        if (play.table != null) {
            confirmLeave();
            return;
        }
        if (play.client != null)
            play.disconnect();     // connecting, or stuck: back gets out of it
        super.onBackPressed();
    }

    private void confirmLeave() {
        JSONObject t = play.table;
        if (t == null || t.optString("status").equals("lobby") || t.optString("status").equals("gameOver")) {
            play.leave();
            return;
        }
        boolean hosting = play.mode != null && play.mode.kind == Play.Kind.NEARBY_HOST;
        new AlertDialog.Builder(this)
                .setTitle("Leave the game?")
                .setMessage(hosting ? "This phone is hosting: the game ends for everyone."
                        : play.mode != null && play.mode.kind == Play.Kind.OFFLINE ? "The game ends."
                        : "A bot takes your seat so the others can finish.")
                .setPositiveButton("Leave", (d, w) -> play.leave())
                .setNegativeButton("Stay", null)
                .show();
    }

    @Override
    public void onPlayChanged() {
        render();
    }

    private void render() {
        JSONObject t = play.table;
        String next = t == null ? "home" : t.optString("status").equals("lobby") ? "lobby" : "game";
        if (next.equals("home")) {
            if (!showing.equals("home")) {
                home = new HomeScreen(ui, store, play, this::rebuildHome);
                swap(home.build());
            } else {
                home.refresh();
            }
        } else if (next.equals("lobby")) {
            swap(LobbyScreen.build(ui, play, t));
        } else {
            swap(GameScreen.build(ui, play, t, this::confirmLeave));
        }
        showing = next;
        renderBottom();
    }

    private void rebuildHome() {
        showing = "";
        render();
    }

    private void swap(View v) {
        content.removeAllViews();
        content.addView(v, new FrameLayout.LayoutParams(-1, -1));
    }

    /** Banners (connecting, reconnecting, notices) and, when the host can't be reached, what to do about it. */
    private void renderBottom() {
        bottom.removeAllViews();
        GameClient.State s = play.state;
        Play.Mode m = play.mode;
        if (s == GameClient.State.UNREACHABLE && m != null)
            bottom.addView(unreachable(m), Ui.fill());
        if (s == GameClient.State.RECONNECTING)
            bottom.addView(banner(m != null && m.kind == Play.Kind.NEARBY_JOIN
                    ? "Lost the host phone. Reconnecting…" : "Connection lost. Reconnecting…", false), Ui.fill());
        if (s == GameClient.State.CONNECTING && play.table == null)
            bottom.addView(banner("Connecting…", false), Ui.fill());
        if (play.notice != null)
            bottom.addView(banner(play.notice, true), Ui.fill());
    }

    private View banner(String text, boolean error) {
        TextView t = ui.text(text, 14, error ? Ui.ACCENT_INK : Ui.INK, true);
        t.setGravity(Gravity.CENTER);
        t.setPadding(ui.dp(14), ui.dp(10), ui.dp(14), ui.dp(10));
        t.setBackground(Ui.rounded(error ? Ui.DANGER : 0xcc000000, ui.dp(12)));
        t.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        return t;
    }

    private View unreachable(Play.Mode m) {
        boolean nearby = m.kind == Play.Kind.NEARBY_JOIN;
        LinearLayout sheet = ui.column(12);
        android.graphics.drawable.GradientDrawable bg = Ui.rounded(Ui.FELT_DARK, ui.dp(16));
        bg.setStroke(ui.dp(1), Ui.DANGER);
        sheet.setBackground(bg);
        sheet.setPadding(ui.dp(16), ui.dp(16), ui.dp(16), ui.dp(16));
        sheet.setClickable(true);
        sheet.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_ASSERTIVE);
        TextView title = ui.text(nearby ? "Can't reach the host phone" : "Can't reach the game server", 18, Ui.INK, true);
        Compat.heading(title);
        sheet.addView(title);
        String reason = play.lastError();
        sheet.addView(ui.text(m.address + (reason != null ? " · " + reason : ""), 14, Ui.INK_MUTED, false));
        sheet.addView(ui.text(nearby
                ? "Check that both phones are on the same Wi-Fi or the host's hotspot, and that the address is right."
                : "Check your internet connection and the server address. You can still play offline against bots.",
                14, Ui.INK_MUTED, false));
        sheet.addView(ui.button("Try again", Ui.Kind.PRIMARY, v -> play.retry()), Ui.fill());
        LinearLayout row = ui.row(8);
        row.addView(ui.button(nearby ? "Change address" : "Server settings", Ui.Kind.SECONDARY, v -> {
            play.disconnect();
            store.tab(nearby ? "nearby" : "online");
            HomeScreen.showServer = !nearby;
            rebuildHome();
        }), Ui.weight(1));
        row.addView(ui.button("Play offline", Ui.Kind.SECONDARY, v -> {
            play.disconnect();
            store.tab("offline");
            rebuildHome();
        }), Ui.weight(1));
        sheet.addView(row, Ui.fill());
        return sheet;
    }
}
