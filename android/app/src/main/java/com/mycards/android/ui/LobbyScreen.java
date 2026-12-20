package com.mycards.android.ui;

import android.content.Intent;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import com.mycards.android.net.Protocol;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/** The table before the deal: its code, who is seated, bots for empty seats, and Deal for the host. */
final class LobbyScreen {
    private LobbyScreen() {
    }

    static View build(Ui ui, Play play, JSONObject table) {
        ScrollView scroll = new ScrollView(ui.c);
        LinearLayout page = ui.column(14);
        page.setPadding(ui.dp(16), ui.dp(20), ui.dp(16), ui.dp(32));
        scroll.addView(page);
        boolean host = table.optBoolean("amHost");
        boolean nearby = play.mode != null && play.mode.kind == Play.Kind.NEARBY_HOST;
        String code = table.optString("code"), gameName = table.optString("gameName");

        TextView title = ui.text(gameName, 26, Ui.INK, true);
        title.setGravity(Gravity.CENTER_HORIZONTAL);
        Compat.heading(title);
        page.addView(title, Ui.fill());

        LinearLayout codePanel = ui.panel();
        codePanel.setGravity(Gravity.CENTER_HORIZONTAL);
        codePanel.addView(ui.label("Table code"));
        TextView codeText = ui.text(code, 40, Ui.ACCENT, true);
        codeText.setLetterSpacing(0.2f);
        codeText.setTextIsSelectable(true);
        codeText.setContentDescription("Table code " + spaced(code));
        codePanel.addView(codeText);
        String address = play.nearbyAddresses.isEmpty() ? null : play.nearbyAddresses.get(0);
        if (nearby) {
            codePanel.addView(ui.text("Nearby players join at", 13, Ui.INK_MUTED, false));
            TextView addr = ui.text(address != null ? android.text.TextUtils.join("  or  ", play.nearbyAddresses)
                    : play.hosting ? "Connect to Wi-Fi or turn on your hotspot" : "Starting…", 22, Ui.INK, true);
            addr.setGravity(Gravity.CENTER);
            addr.setTextIsSelectable(true);
            codePanel.addView(addr);
            TextView hint = ui.text("They open Nearby → Join a nearby table, and enter this address and the code.",
                    13, Ui.INK_MUTED, false);
            hint.setGravity(Gravity.CENTER);
            codePanel.addView(hint);
            if (address == null && play.hosting)
                codePanel.addView(ui.button("Look again", Ui.Kind.GHOST, v -> play.refreshAddresses()), Ui.fill());
        }
        String message = nearby
                ? "Join my " + gameName + " table on MyCards: open Nearby, then Join with address "
                + (address != null ? address : "(see my screen)") + " and code " + code
                + ". We need to be on the same Wi-Fi."
                : "Join my " + gameName + " table on MyCards: " + Protocol.inviteLink(code) + "  (code " + code + ")";
        codePanel.addView(ui.button("Invite friends", Ui.Kind.PRIMARY, v -> {
            Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, message);
            ui.c.startActivity(Intent.createChooser(send, "Invite friends"));
        }), Ui.fill());
        page.addView(codePanel);

        LinearLayout seatsPanel = ui.panel();
        seatsPanel.addView(ui.label("Seats"));
        JSONArray seats = table.optJSONArray("seats");
        List<Integer> empty = new ArrayList<>();
        for (int i = 0; i < seats.length(); i++) {
            JSONObject s = seats.optJSONObject(i);
            boolean occupied = s.optBoolean("occupied");
            if (!occupied)
                empty.add(i);
            LinearLayout row = ui.row(10);
            row.setMinimumHeight(ui.dp(48));
            TextView no = ui.text(String.valueOf(i + 1), 15, Ui.INK_MUTED, true);
            row.addView(no, new LinearLayout.LayoutParams(ui.dp(20), -2));
            String label = occupied ? s.optString("name") : "Open seat";
            if (s.optBoolean("isYou"))
                label += " (you)";
            if (s.optBoolean("isHost"))
                label += " · host";
            if (occupied && !s.optBoolean("bot") && !s.optBoolean("connected"))
                label += " · offline";
            TextView name = ui.text(label, 16, occupied ? Ui.INK : Ui.INK_MUTED, occupied);
            name.setSingleLine(true);
            name.setEllipsize(android.text.TextUtils.TruncateAt.END);
            row.addView(name, Ui.weight(1));
            int seat = i;
            if (host && !occupied)
                row.addView(ui.button("Add bot", Ui.Kind.SECONDARY, v -> play.client.addBot(seat)), Ui.wrap());
            if (host && occupied && !s.optBoolean("isYou"))
                row.addView(ui.button("Remove", Ui.Kind.GHOST, v -> play.client.clearSeat(seat)), Ui.wrap());
            seatsPanel.addView(row, Ui.fill());
        }
        if (table.optString("game").equals("spades"))
            seatsPanel.addView(ui.text("Seats 1 and 3 are partners, as are seats 2 and 4.", 13, Ui.INK_MUTED, false));
        if (host && empty.size() > 1)
            seatsPanel.addView(ui.button("Fill empty seats with bots", Ui.Kind.SECONDARY, v -> {
                for (int s : empty)
                    play.client.addBot(s);
            }), Ui.fill());
        page.addView(seatsPanel);

        if (host) {
            Button deal = ui.button(empty.isEmpty() ? "Deal" : "Fill every seat to deal", Ui.Kind.PRIMARY,
                    v -> play.client.start());
            Ui.enable(deal, empty.isEmpty());
            page.addView(deal, Ui.fill());
        } else {
            TextView wait = ui.text("Waiting for the host to deal…", 16, Ui.INK_MUTED, false);
            wait.setGravity(Gravity.CENTER);
            page.addView(wait, Ui.fill());
        }
        page.addView(ui.button("Leave table", Ui.Kind.GHOST, v -> play.leave()), Ui.fill());
        return scroll;
    }

    private static String spaced(String code) {
        StringBuilder sb = new StringBuilder();
        for (char ch : code.toCharArray())
            sb.append(ch).append(' ');
        return sb.toString().trim();
    }
}
