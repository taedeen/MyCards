package com.mycards.android.ui;

import android.text.Editable;
import android.text.InputFilter;
import android.text.InputType;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import com.mycards.android.engine.Game;
import com.mycards.android.engine.Games;
import com.mycards.android.net.GameClient;
import com.mycards.android.net.Protocol;

import java.util.ArrayList;
import java.util.List;

/** Name, then where to play: online (the game server), offline (bots on this phone) or nearby (same Wi-Fi). */
final class HomeScreen {
    /** Kept while the app runs, so a rebuilt screen shows the same choices. */
    static String game = "spades";
    static int seats = 4;
    static boolean showServer;
    static String joinCode = "";

    private final Ui ui;
    private final Store store;
    private final Play play;
    private final Runnable rebuild;
    private final List<Runnable> refreshers = new ArrayList<>();
    private EditText name;

    HomeScreen(Ui ui, Store store, Play play, Runnable rebuild) {
        this.ui = ui;
        this.store = store;
        this.play = play;
        this.rebuild = rebuild;
    }

    static void takeInvite(String code) {
        joinCode = code;
    }

    String playerName() {
        return name == null ? store.name().trim() : name.getText().toString().trim();
    }

    View build() {
        ScrollView scroll = new ScrollView(ui.c);
        scroll.setFillViewport(true);
        LinearLayout page = ui.column(14);
        page.setPadding(ui.dp(16), ui.dp(24), ui.dp(16), ui.dp(32));
        scroll.addView(page);

        TextView title = ui.text("MyCards", 34, Ui.INK, true);
        title.setGravity(Gravity.CENTER_HORIZONTAL);
        Compat.heading(title);
        TextView sub = ui.text("Card games with friends", 15, Ui.INK_MUTED, false);
        sub.setGravity(Gravity.CENTER_HORIZONTAL);
        LinearLayout head = ui.column(2);
        head.addView(title, Ui.fill());
        head.addView(sub, Ui.fill());
        page.addView(head);

        LinearLayout namePanel = ui.panel();
        namePanel.addView(ui.label("Your name"));
        name = ui.field("Name shown at the table", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_WORDS);
        name.setFilters(new InputFilter[]{new InputFilter.LengthFilter(24)});
        name.setText(store.name());
        name.setContentDescription("Your name");
        watch(name, s -> store.name(s));
        namePanel.addView(name, Ui.fill());
        page.addView(namePanel);

        page.addView(tabs());
        String tab = store.tab();
        if (tab.equals("offline"))
            offline(page);
        else if (tab.equals("nearby"))
            nearby(page);
        else
            online(page);
        refresh();
        return scroll;
    }

    private View tabs() {
        LinearLayout row = ui.row(6);
        row.setBackground(Ui.rounded(Ui.PANEL, ui.dp(12)));
        row.setPadding(ui.dp(4), ui.dp(4), ui.dp(4), ui.dp(4));
        String[][] tabs = {{"online", "Online"}, {"offline", "Offline"}, {"nearby", "Nearby"}};
        for (String[] t : tabs) {
            boolean on = store.tab().equals(t[0]);
            TextView b = ui.text(t[1], 15, on ? Ui.ACCENT_INK : Ui.INK, true);
            b.setGravity(Gravity.CENTER);
            b.setMinHeight(ui.dp(44));
            b.setBackground(on ? Ui.rounded(Ui.ACCENT, ui.dp(9)) : null);
            b.setSelected(on);
            b.setContentDescription(t[1] + " tab" + (on ? ", selected" : ""));
            b.setOnClickListener(v -> {
                store.tab(t[0]);
                rebuild.run();
            });
            row.addView(b, Ui.weight(1));
        }
        return row;
    }

    private Game chosen() {
        Game g = Games.byId(game);
        return g == null ? Games.SPADES : g;
    }

    /** The two games as choices, and a player count where the game allows several. */
    private void gamePicker(LinearLayout panel) {
        for (Game g : Games.ALL) {
            boolean on = g.id.equals(game);
            LinearLayout tile = ui.column(2);
            tile.setPadding(ui.dp(12), ui.dp(10), ui.dp(12), ui.dp(10));
            android.graphics.drawable.GradientDrawable bg = Ui.rounded(on ? 0x33ffc94d : 0x1affffff, ui.dp(12));
            bg.setStroke(ui.dp(on ? 2 : 1), on ? Ui.ACCENT : 0x33ffffff);
            tile.setBackground(bg);
            tile.addView(ui.text(g.name, 17, Ui.INK, true));
            String blurb = g == Games.SPADES ? "4 players · partners · bid and take tricks"
                    : "2–7 players · match suit or rank · eights are wild";
            tile.addView(ui.text(blurb, 13, Ui.INK_MUTED, false));
            tile.setContentDescription(g.name + ", " + blurb + (on ? ", selected" : ""));
            tile.setOnClickListener(v -> {
                game = g.id;
                seats = Math.min(g.maxPlayers, Math.max(g.minPlayers, seats));
                rebuild.run();
            });
            panel.addView(tile, Ui.fill());
        }
        Game g = chosen();
        if (g.minPlayers != g.maxPlayers) {
            LinearLayout row = ui.row(12);
            row.addView(ui.text("Players", 15, Ui.INK, false), Ui.weight(1));
            TextView count = ui.text(String.valueOf(seats), 20, Ui.INK, true);
            count.setGravity(Gravity.CENTER);
            count.setContentDescription(seats + " players");
            Button minus = ui.button("−", Ui.Kind.SECONDARY, v -> {
                seats = Math.max(g.minPlayers, seats - 1);
                rebuild.run();
            });
            minus.setContentDescription("Fewer players");
            Button plus = ui.button("+", Ui.Kind.SECONDARY, v -> {
                seats = Math.min(g.maxPlayers, seats + 1);
                rebuild.run();
            });
            plus.setContentDescription("More players");
            Ui.enable(minus, seats > g.minPlayers);
            Ui.enable(plus, seats < g.maxPlayers);
            row.addView(minus, new LinearLayout.LayoutParams(ui.dp(52), ui.dp(48)));
            row.addView(count, new LinearLayout.LayoutParams(ui.dp(36), ui.dp(48)));
            row.addView(plus, new LinearLayout.LayoutParams(ui.dp(52), ui.dp(48)));
            panel.addView(row, Ui.fill());
        } else {
            seats = g.minPlayers;
        }
    }

    private boolean busy() {
        return play.state == GameClient.State.CONNECTING;
    }

    private void online(LinearLayout page) {
        LinearLayout start = ui.panel();
        start.addView(ui.label("Start a table"));
        gamePicker(start);
        Button create = ui.button("Create " + chosen().name + " table", Ui.Kind.PRIMARY, v ->
                play.createTable(new Play.Mode(Play.Kind.ONLINE, store.serverUrl()), playerName(), game, seats));
        start.addView(create, Ui.fill());
        refreshers.add(() -> Ui.enable(create, !playerName().isEmpty() && !busy()));
        page.addView(start);

        LinearLayout join = ui.panel();
        join.addView(ui.label("Join a table"));
        EditText code = ui.codeField("Table code or invite link");
        code.setText(joinCode);
        join.addView(code, Ui.fill());
        Button go = ui.button("Join", Ui.Kind.SECONDARY, v -> {
            String c = Protocol.parseTableCode(joinCode);
            if (c != null)
                play.joinTable(new Play.Mode(Play.Kind.ONLINE, store.serverUrl()), playerName(), c);
        });
        watch(code, s -> joinCode = s);
        join.addView(go, Ui.fill());
        refreshers.add(() -> Ui.enable(go, Protocol.parseTableCode(joinCode) != null && !playerName().isEmpty() && !busy()));
        page.addView(join);

        TextView link = ui.text(showServer ? "Hide server settings" : "Server settings", 15, Ui.ACCENT, true);
        link.setGravity(Gravity.CENTER);
        link.setMinHeight(ui.dp(44));
        link.setOnClickListener(v -> {
            showServer = !showServer;
            rebuild.run();
        });
        page.addView(link, Ui.fill());
        if (showServer) {
            LinearLayout server = ui.panel();
            server.addView(ui.label("Game server"));
            EditText url = ui.field("ws://…", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
            url.setText(store.serverUrl());
            url.setContentDescription("Game server address");
            watch(url, store::serverUrl);
            server.addView(url, Ui.fill());
            server.addView(ui.text("Emulator: ws://10.0.2.2:8080/ws · Phone: ws://<your computer's IP>:8080/ws",
                    13, Ui.INK_MUTED, false));
            page.addView(server);
        }
    }

    private void offline(LinearLayout page) {
        LinearLayout p = ui.panel();
        p.addView(ui.text("Play against bots on this phone. No internet or server needed.", 15, Ui.INK, false));
        gamePicker(p);
        Button go = ui.button("Play " + chosen().name + " offline", Ui.Kind.PRIMARY, v ->
                play.createTable(new Play.Mode(Play.Kind.OFFLINE, null), playerName(), game, seats));
        p.addView(go, Ui.fill());
        refreshers.add(() -> Ui.enable(go, !playerName().isEmpty()));
        page.addView(p);
    }

    private void nearby(LinearLayout page) {
        page.addView(ui.text("Play with people in the same room. Everyone joins the same Wi-Fi, or the host's phone "
                + "hotspot. No internet or server needed.", 15, Ui.INK, false));

        LinearLayout host = ui.panel();
        host.addView(ui.label("Host a table on this phone"));
        gamePicker(host);
        Button go = ui.button("Host " + chosen().name, Ui.Kind.PRIMARY, v ->
                play.createTable(new Play.Mode(Play.Kind.NEARBY_HOST, null), playerName(), game, seats));
        host.addView(go, Ui.fill());
        refreshers.add(() -> Ui.enable(go, !playerName().isEmpty()));
        page.addView(host);

        LinearLayout join = ui.panel();
        join.addView(ui.label("Join a nearby table"));
        EditText address = ui.field("Host's address, e.g. 192.168.43.1", InputType.TYPE_CLASS_TEXT
                | InputType.TYPE_TEXT_VARIATION_URI);
        address.setText(store.hostAddress());
        address.setContentDescription("Host phone's address");
        watch(address, store::hostAddress);
        join.addView(address, Ui.fill());
        EditText code = ui.codeField("Table code");
        code.setText(joinCode);
        watch(code, s -> joinCode = s);
        join.addView(code, Ui.fill());
        Button j = ui.button("Join", Ui.Kind.SECONDARY, v -> {
            String c = Protocol.parseTableCode(joinCode);
            if (c != null && Protocol.parseLanAddress(store.hostAddress()) != null)
                play.joinTable(new Play.Mode(Play.Kind.NEARBY_JOIN, store.hostAddress()), playerName(), c);
        });
        join.addView(j, Ui.fill());
        refreshers.add(() -> Ui.enable(j, Protocol.parseTableCode(joinCode) != null
                && Protocol.parseLanAddress(store.hostAddress()) != null && !playerName().isEmpty() && !busy()));
        page.addView(join);
    }

    /** Re-checks which buttons may be pressed (after typing, or a connection change). */
    void refresh() {
        for (Runnable r : refreshers)
            r.run();
    }

    private interface OnText {
        void onText(String s);
    }

    private void watch(EditText e, OnText onText) {
        e.addTextChangedListener(new TextWatcher() {
            @Override
            public void beforeTextChanged(CharSequence s, int a, int b, int c) {
            }

            @Override
            public void onTextChanged(CharSequence s, int a, int b, int c) {
            }

            @Override
            public void afterTextChanged(Editable s) {
                onText.onText(s.toString());
                refresh();
            }
        });
    }
}
