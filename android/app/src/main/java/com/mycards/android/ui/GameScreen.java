package com.mycards.android.ui;

import android.app.AlertDialog;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.GridLayout;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.TextView;

import com.mycards.android.engine.Cards;
import com.mycards.android.engine.Json;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashSet;
import java.util.Set;

/** A hand in play: the header, the game's table, and the result when the game ends. */
final class GameScreen {
    private final Ui ui;
    private final Play play;
    private final JSONObject table, view;
    private final JSONArray seats;
    private final int me;

    private GameScreen(Ui ui, Play play, JSONObject table) {
        this.ui = ui;
        this.play = play;
        this.table = table;
        this.view = table.optJSONObject("view");
        this.seats = table.optJSONArray("seats");
        this.me = table.optInt("mySeat");
    }

    static View build(Ui ui, Play play, JSONObject table, Runnable confirmLeave) {
        return new GameScreen(ui, play, table).build(confirmLeave);
    }

    private View build(Runnable confirmLeave) {
        FrameLayout root = new FrameLayout(ui.c);
        LinearLayout col = ui.column(0);
        root.addView(col, new FrameLayout.LayoutParams(-1, -1));

        LinearLayout header = ui.row(8);
        header.setBackground(new android.graphics.drawable.ColorDrawable(Ui.FELT_DARK));
        header.setPadding(ui.dp(16), ui.dp(4), ui.dp(8), ui.dp(4));
        TextView title = ui.text(table.optString("gameName") + " · hand " + view.optInt("handNumber") + " · "
                + table.optString("code"), 14, Ui.INK_MUTED, false);
        title.setSingleLine(true);
        header.addView(title, Ui.weight(1));
        header.addView(ui.button("Leave", Ui.Kind.GHOST, v -> confirmLeave.run()), Ui.wrap());
        col.addView(header, Ui.fill());

        View body = table.optString("game").equals("spades") ? spades() : crazyEights();
        col.addView(body, new LinearLayout.LayoutParams(-1, 0, 1));

        if (table.optString("status").equals("gameOver"))
            root.addView(gameOver(), new FrameLayout.LayoutParams(-1, -1));
        return root;
    }

    private String nameOf(int seat) {
        return seat == me ? "You" : seats.optJSONObject(seat).optString("name");
    }

    private Integer toAct() {
        return view.isNull("toAct") ? null : view.optInt("toAct");
    }

    private boolean myTurn() {
        Integer t = toAct();
        return t != null && t == me;
    }

    private View seatTag(int seat, String detail) {
        Integer t = toAct();
        return ui.seatTag(seats.optJSONObject(seat), t != null && t == seat, detail);
    }

    /** My seat and my cards, at the bottom. */
    private View myArea(String detail, Set<String> playable, HandView.OnPlay onPlay) {
        LinearLayout mine = ui.column(6);
        mine.setBackground(new android.graphics.drawable.ColorDrawable(Ui.FELT_DARK));
        mine.setPadding(ui.dp(4), ui.dp(8), ui.dp(4), ui.dp(12));
        mine.setGravity(Gravity.CENTER_HORIZONTAL);
        mine.addView(seatTag(me, detail), Ui.wrap());
        HandView hand = new HandView(ui.c, 96);
        hand.setPadding(ui.dp(4), 0, ui.dp(4), 0);
        hand.setHand(Json.stringList(view.optJSONArray("hand")), playable, onPlay);
        mine.addView(hand, Ui.fill());
        return mine;
    }

    private TextView status(String s) {
        TextView t = ui.text(s, 16, Ui.INK, false);
        t.setGravity(Gravity.CENTER);
        t.setMinHeight(ui.dp(22));
        t.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        return t;
    }

    // ---- Spades ----

    private View spades() {
        int left = (me + 1) % 4, across = (me + 2) % 4, right = (me + 3) % 4, myTeam = me % 2;
        String phase = view.optString("phase");
        int[] scores = Json.intArray(view.optJSONArray("scores")), bags = Json.intArray(view.optJSONArray("bags"));
        Integer[] bids = Json.nullableInts(view.optJSONArray("bids"));
        int[] won = Json.intArray(view.optJSONArray("tricksWon"));
        int target = view.optJSONObject("rules").optInt("targetScore");

        LinearLayout page = ui.column(0);
        page.setPadding(0, ui.dp(8), 0, 0);

        LinearLayout scoreRow = ui.row(0);
        scoreRow.setPadding(ui.dp(16), 0, ui.dp(16), 0);
        scoreRow.addView(score("You + partner", scores[myTeam], bags[myTeam], true), Ui.weight(1));
        TextView to = ui.text("to " + target, 13, Ui.INK_MUTED, false);
        to.setGravity(Gravity.CENTER);
        scoreRow.addView(to, Ui.wrap());
        scoreRow.addView(score("Opponents", scores[1 - myTeam], bags[1 - myTeam], false), Ui.weight(1));
        scoreRow.setContentDescription("Your team " + scores[myTeam] + ", opponents " + scores[1 - myTeam]
                + ", playing to " + target);
        scoreRow.setFocusable(true);
        page.addView(scoreRow, Ui.fill());

        // the table: partner across the top, opponents either side, the trick in the middle
        JSONArray trick = view.optJSONArray("trick");
        JSONArray shown = trick.length() > 0 || view.isNull("lastTrick") ? trick : view.optJSONArray("lastTrick");
        String[] cardAt = new String[4];
        for (int i = 0; i < shown.length(); i++)
            cardAt[shown.optJSONObject(i).optInt("seat")] = shown.optJSONObject(i).optString("card");

        LinearLayout area = ui.column(8);
        area.setGravity(Gravity.CENTER);
        area.addView(centered(seatTag(across, spadesDetail(bids, won, across))), Ui.fill());
        LinearLayout middle = ui.row(0);
        middle.setPadding(ui.dp(6), 0, ui.dp(6), 0);
        middle.addView(centered(seatTag(left, spadesDetail(bids, won, left))), new LinearLayout.LayoutParams(ui.dp(104), -2));
        LinearLayout cross = ui.column(4);
        cross.setGravity(Gravity.CENTER_HORIZONTAL);
        cross.setContentDescription("Current trick");
        cross.addView(slot(cardAt[across]));
        LinearLayout mid = ui.row(36);
        mid.addView(slot(cardAt[left]));
        mid.addView(slot(cardAt[right]));
        cross.addView(mid);
        cross.addView(slot(cardAt[me]));
        middle.addView(cross, Ui.weight(1));
        middle.addView(centered(seatTag(right, spadesDetail(bids, won, right))), new LinearLayout.LayoutParams(ui.dp(104), -2));
        area.addView(middle, Ui.fill());
        area.addView(status(spadesStatus(phase, trick)), Ui.fill());
        page.addView(area, new LinearLayout.LayoutParams(-1, 0, 1));

        if (myTurn() && phase.equals("bidding"))
            page.addView(bidPicker(), Ui.fill());

        Set<String> playable = null;
        if (myTurn() && phase.equals("playing")) {
            playable = new HashSet<>();
            JSONArray legal = view.optJSONArray("legal");
            for (int i = 0; i < legal.length(); i++)
                if (legal.optJSONObject(i).optString("type").equals("play"))
                    playable.add(legal.optJSONObject(i).optString("card"));
        }
        page.addView(myArea(spadesDetail(bids, won, me), playable,
                card -> play.client.move(Json.obj("type", "play", "card", card))), Ui.fill());
        return page;
    }

    private static String spadesDetail(Integer[] bids, int[] won, int seat) {
        Integer bid = bids[seat];
        String b = bid == null ? "bidding…" : bid == 0 ? "nil" : "bid " + bid;
        return b + " · " + won[seat] + " won";
    }

    private String spadesStatus(String phase, JSONArray trick) {
        Integer act = toAct();
        if (phase.equals("handOver") || phase.equals("gameOver")) {
            JSONArray hist = view.optJSONArray("history");
            if (hist.length() == 0)
                return "";
            int[] pts = Json.intArray(hist.optJSONObject(hist.length() - 1).optJSONArray("points"));
            int mine = me % 2;
            return "Hand " + view.optInt("handNumber") + ": your team " + Ui.signed(pts[mine]) + ", opponents "
                    + Ui.signed(pts[1 - mine]);
        }
        if (trick.length() == 0 && !view.isNull("lastTrickWinner") && !view.isNull("lastTrick"))
            return nameOf(view.optInt("lastTrickWinner")) + " took the trick · " + (act == null ? "" : nameOf(act)) + " to lead";
        if (act == null)
            return "";
        if (phase.equals("bidding"))
            return act == me ? "Your bid" : nameOf(act) + " is bidding";
        return act == me ? (trick.length() == 0 ? "Your lead" : "Your play") : nameOf(act) + " to play";
    }

    private View score(String label, int score, int bags, boolean mine) {
        LinearLayout l = ui.column(0);
        l.setGravity(Gravity.CENTER_HORIZONTAL);
        l.addView(ui.text(label, 13, mine ? Ui.ACCENT : Ui.INK_MUTED, true));
        l.addView(ui.text(String.valueOf(score), 26, Ui.INK, true));
        l.addView(ui.text(bags + " bags", 12, Ui.INK_MUTED, false));
        return l;
    }

    private View slot(String card) {
        FrameLayout f = new FrameLayout(ui.c);
        GradientDrawable g = Ui.rounded(0, ui.dp(6));
        g.setStroke(ui.dp(1), 0x26ffffff, ui.dp(4), ui.dp(3));
        f.setBackground(g);
        if (card != null)
            f.addView(new CardView(ui.c, card), new FrameLayout.LayoutParams(-1, -1));
        f.setLayoutParams(new LinearLayout.LayoutParams(ui.dp(56), ui.dp(80)));
        return f;
    }

    private View centered(View v) {
        LinearLayout l = ui.column(0);
        l.setGravity(Gravity.CENTER_HORIZONTAL);
        l.addView(v, Ui.wrap());
        return l;
    }

    private View bidPicker() {
        LinearLayout panel = ui.column(8);
        panel.setBackground(Ui.rounded(Ui.FELT_DARK, ui.dp(16)));
        panel.setPadding(ui.dp(12), ui.dp(12), ui.dp(12), ui.dp(12));
        LinearLayout.LayoutParams lp = Ui.fill();
        lp.setMargins(ui.dp(8), 0, ui.dp(8), ui.dp(8));
        panel.setLayoutParams(lp);
        TextView t = ui.text("How many tricks will you take?", 16, Ui.INK, true);
        t.setGravity(Gravity.CENTER);
        panel.addView(t, Ui.fill());
        GridLayout grid = new GridLayout(ui.c);
        grid.setColumnCount(7);
        JSONArray legal = view.optJSONArray("legal");
        for (int i = 0; i < legal.length(); i++) {
            JSONObject m = legal.optJSONObject(i);
            if (!m.optString("type").equals("bid"))
                continue;
            int bid = m.optInt("bid");
            TextView b = ui.text(bid == 0 ? "Nil" : String.valueOf(bid), 16, Ui.ACCENT_INK, true);
            b.setGravity(Gravity.CENTER);
            GradientDrawable circle = new GradientDrawable();
            circle.setShape(GradientDrawable.OVAL);
            circle.setColor(Ui.ACCENT);
            b.setBackground(circle);
            b.setContentDescription(bid == 0 ? "Bid nil" : "Bid " + bid);
            b.setOnClickListener(v -> play.client.move(Json.obj("type", "bid", "bid", bid)));
            GridLayout.LayoutParams glp = new GridLayout.LayoutParams();
            glp.width = ui.dp(44);
            glp.height = ui.dp(44);
            glp.setMargins(ui.dp(3), ui.dp(3), ui.dp(3), ui.dp(3));
            grid.addView(b, glp);
        }
        LinearLayout wrap = ui.column(0);
        wrap.setGravity(Gravity.CENTER_HORIZONTAL);
        wrap.addView(grid, Ui.wrap());
        panel.addView(wrap, Ui.fill());
        return panel;
    }

    // ---- Crazy Eights ----

    private View crazyEights() {
        String phase = view.optString("phase");
        int[] counts = Json.intArray(view.optJSONArray("handCounts")), scores = Json.intArray(view.optJSONArray("scores"));
        JSONArray legal = view.optJSONArray("legal");
        boolean myTurn = myTurn();
        Set<String> playable = myTurn ? new HashSet<>() : null;
        boolean canDraw = false, canPass = false;
        for (int i = 0; myTurn && i < legal.length(); i++) {
            JSONObject m = legal.optJSONObject(i);
            String type = m.optString("type");
            if (type.equals("play"))
                playable.add(m.optString("card"));
            canDraw |= type.equals("draw");
            canPass |= type.equals("pass");
        }

        LinearLayout page = ui.column(0);
        page.setPadding(0, ui.dp(8), 0, 0);

        HorizontalScrollView othersScroll = new HorizontalScrollView(ui.c);
        othersScroll.setHorizontalScrollBarEnabled(false);
        LinearLayout others = ui.row(8);
        others.setPadding(ui.dp(8), 0, ui.dp(8), 0);
        int n = seats.length();
        for (int i = 1; i < n; i++) {
            int seat = (me + i) % n;
            others.addView(seatTag(seat, counts[seat] + " cards · " + scores[seat] + " pts"), Ui.wrap());
        }
        othersScroll.addView(others);
        page.addView(othersScroll, Ui.fill());

        LinearLayout center = ui.column(16);
        center.setGravity(Gravity.CENTER);
        LinearLayout piles = ui.row(32);
        int stock = view.optInt("stockCount");
        piles.addView(pile(null, stock + " left", "Draw pile, " + stock + " cards"));
        char suit = view.optString("activeSuit", "S").charAt(0);
        String top = view.optString("topCard");
        piles.addView(pile(top, "Follow " + Cards.symbol(suit) + " " + Cards.suitName(suit),
                "Top card " + Cards.name(top) + ". Follow " + Cards.suitName(suit)));
        center.addView(piles, Ui.wrap());

        String status;
        if (!phase.equals("playing")) {
            JSONArray hist = view.optJSONArray("history");
            JSONObject last = hist.length() == 0 ? null : hist.optJSONObject(hist.length() - 1);
            status = last == null ? "" : nameOf(last.optInt("winner")) + (last.optBoolean("blocked")
                    ? " had the lowest hand" : " went out") + " · +" + last.optInt("points");
        } else if (myTurn) {
            status = !playable.isEmpty() ? "Your turn: play a card" : canDraw ? "No match: draw a card" : "No match: pass";
        } else {
            Integer act = toAct();
            status = act == null ? "" : nameOf(act) + " to play";
        }
        center.addView(status(status), Ui.fill());

        LinearLayout actions = ui.row(12);
        actions.setMinimumHeight(ui.dp(48));
        if (canDraw)
            actions.addView(ui.button("Draw", Ui.Kind.PRIMARY, v -> play.client.move(Json.obj("type", "draw"))),
                    new LinearLayout.LayoutParams(ui.dp(120), ui.dp(48)));
        if (canPass)
            actions.addView(ui.button("Pass", Ui.Kind.SECONDARY, v -> play.client.move(Json.obj("type", "pass"))),
                    new LinearLayout.LayoutParams(ui.dp(120), ui.dp(48)));
        center.addView(actions, Ui.wrap());
        page.addView(center, new LinearLayout.LayoutParams(-1, 0, 1));

        int target = view.optJSONObject("rules").optInt("targetScore");
        page.addView(myArea(scores[me] + " pts · to " + target, playable, card -> {
            if (Cards.rank(card) == '8')
                chooseSuit(card);
            else
                play.client.move(Json.obj("type", "play", "card", card));
        }), Ui.fill());
        return page;
    }

    private View pile(String card, String caption, String description) {
        LinearLayout l = ui.column(6);
        l.setGravity(Gravity.CENTER_HORIZONTAL);
        l.addView(new CardView(ui.c, card), new LinearLayout.LayoutParams(ui.dp(76), ui.dp(108)));
        l.addView(ui.text(caption, 13, Ui.INK_MUTED, false));
        l.setContentDescription(description);
        l.setFocusable(true);
        return l;
    }

    /** Eights are wild: the player names the suit to follow. */
    private void chooseSuit(String card) {
        LinearLayout row = ui.row(10);
        row.setGravity(Gravity.CENTER);
        row.setPadding(ui.dp(16), ui.dp(16), ui.dp(16), ui.dp(8));
        AlertDialog dialog = new AlertDialog.Builder(ui.c)
                .setTitle("Eights are wild: name the suit")
                .setView(row)
                .setNegativeButton("Cancel", null)
                .create();
        for (char s : Cards.SUITS.toCharArray()) {
            TextView b = ui.text(Cards.symbol(s), 34, s == 'H' || s == 'D' ? Ui.RED : Ui.BLACK, false);
            b.setGravity(Gravity.CENTER);
            b.setBackground(Ui.rounded(0xffeeeeee, ui.dp(10)));
            b.setContentDescription(Cards.suitName(s));
            b.setOnClickListener(v -> {
                dialog.dismiss();
                play.client.move(Json.obj("type", "play", "card", card, "suit", String.valueOf(s)));
            });
            row.addView(b, new LinearLayout.LayoutParams(ui.dp(60), ui.dp(60)));
        }
        dialog.show();
    }

    // ---- the end ----

    private View gameOver() {
        FrameLayout shade = new FrameLayout(ui.c);
        shade.setBackgroundColor(0x99000000);
        shade.setClickable(true);
        LinearLayout card = ui.column(12);
        card.setBackground(Ui.rounded(Ui.FELT_DARK, ui.dp(16)));
        card.setPadding(ui.dp(20), ui.dp(20), ui.dp(20), ui.dp(16));
        JSONArray winners = view.optJSONArray("winners");
        boolean won = false;
        for (int i = 0; i < winners.length(); i++)
            won |= winners.optInt(i) == me;
        TextView title = ui.text(won ? "You win!" : "Game over", 26, Ui.INK, true);
        title.setGravity(Gravity.CENTER);
        Compat.heading(title);
        card.addView(title, Ui.fill());
        TextView body = ui.text(resultLine(winners), 16, Ui.INK_MUTED, false);
        body.setGravity(Gravity.CENTER);
        card.addView(body, Ui.fill());
        if (table.optBoolean("amHost"))
            card.addView(ui.button("Rematch", Ui.Kind.PRIMARY, v -> play.client.rematch()), Ui.fill());
        else
            card.addView(ui.text("Waiting for the host to start a rematch…", 15, Ui.INK_MUTED, false));
        card.addView(ui.button("Leave table", Ui.Kind.GHOST, v -> play.leave()), Ui.fill());
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(-1, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER);
        lp.setMargins(ui.dp(24), 0, ui.dp(24), 0);
        shade.addView(card, lp);
        return shade;
    }

    private String resultLine(JSONArray winners) {
        StringBuilder names = new StringBuilder();
        for (int i = 0; i < winners.length(); i++) {
            if (i > 0)
                names.append(" & ");
            names.append(nameOf(winners.optInt(i)));
        }
        int[] scores = Json.intArray(view.optJSONArray("scores"));
        int hi = Integer.MIN_VALUE, lo = Integer.MAX_VALUE;
        for (int s : scores) {
            hi = Math.max(hi, s);
            lo = Math.min(lo, s);
        }
        if (table.optString("game").equals("spades"))
            return names + " won " + hi + " to " + lo + ".";
        return names + " reached " + hi + " points.";
    }
}
