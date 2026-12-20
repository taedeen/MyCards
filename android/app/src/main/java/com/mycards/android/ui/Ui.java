package com.mycards.android.ui;

import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.text.InputFilter;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

/** The app's look (a card table: green felt, white cards, gold accents) and the views it is built from. */
final class Ui {
    static final int FELT = 0xff0e5a3a, FELT_DARK = 0xff0a4229, INK = 0xffffffff, INK_MUTED = 0xffb8d4c6,
            ACCENT = 0xffffc94d, ACCENT_INK = 0xff3a2a00, DANGER = 0xffff8a80, PANEL = 0x40000000,
            CARD = 0xffffffff, CARD_EDGE = 0xffc9d1cc, RED = 0xffc62828, BLACK = 0xff1b1b1b, BACK = 0xff1e3a8a;

    enum Kind {PRIMARY, SECONDARY, GHOST}

    final Context c;
    final float d;

    Ui(Context c) {
        this.c = c;
        this.d = c.getResources().getDisplayMetrics().density;
    }

    int dp(float v) {
        return Math.round(v * d);
    }

    static GradientDrawable rounded(int color, float radiusPx) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(color);
        g.setCornerRadius(radiusPx);
        return g;
    }

    LinearLayout column(int gapDp) {
        LinearLayout l = new LinearLayout(c);
        l.setOrientation(LinearLayout.VERTICAL);
        if (gapDp > 0) {
            l.setShowDividers(LinearLayout.SHOW_DIVIDER_MIDDLE);
            l.setDividerDrawable(gap(gapDp));
        }
        return l;
    }

    LinearLayout row(int gapDp) {
        LinearLayout l = new LinearLayout(c);
        l.setOrientation(LinearLayout.HORIZONTAL);
        l.setGravity(Gravity.CENTER_VERTICAL);
        if (gapDp > 0) {
            l.setShowDividers(LinearLayout.SHOW_DIVIDER_MIDDLE);
            l.setDividerDrawable(gap(gapDp));
        }
        return l;
    }

    private Drawable gap(int dp) {
        GradientDrawable g = new GradientDrawable();
        g.setSize(dp(dp), dp(dp));
        g.setColor(0);
        return g;
    }

    /** A rounded, darker area grouping related controls. */
    LinearLayout panel() {
        LinearLayout l = column(10);
        l.setBackground(rounded(PANEL, dp(16)));
        l.setPadding(dp(16), dp(14), dp(16), dp(16));
        return l;
    }

    TextView text(String s, float sp, int color, boolean bold) {
        TextView t = new TextView(c);
        t.setText(s);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        t.setTextColor(color);
        if (bold)
            t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }

    TextView label(String s) {
        TextView t = text(s.toUpperCase(java.util.Locale.ROOT), 12, INK_MUTED, true);
        t.setLetterSpacing(0.08f);
        return t;
    }

    Button button(String title, Kind kind, View.OnClickListener onClick) {
        Button b = new Button(c);
        b.setText(title);
        b.setAllCaps(false);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setMinHeight(dp(48));
        b.setMinimumHeight(dp(48));
        b.setPadding(dp(16), 0, dp(16), 0);
        b.setStateListAnimator(null);
        int bg = kind == Kind.PRIMARY ? ACCENT : kind == Kind.SECONDARY ? 0x33ffffff : 0;
        b.setTextColor(kind == Kind.PRIMARY ? ACCENT_INK : INK);
        GradientDrawable shape = rounded(bg, dp(12));
        if (kind == Kind.SECONDARY)
            shape.setStroke(dp(1), 0x55ffffff);
        b.setBackground(new RippleDrawable(ColorStateList.valueOf(0x33000000 | (kind == Kind.PRIMARY ? 0 : 0xffffff)),
                shape, rounded(0xffffffff, dp(12))));
        b.setOnClickListener(onClick);
        return b;
    }

    static void enable(View v, boolean on) {
        v.setEnabled(on);
        v.setAlpha(on ? 1f : 0.4f);
    }

    EditText field(String hint, int inputType) {
        EditText e = new EditText(c);
        e.setHint(hint);
        e.setSingleLine(true);
        e.setInputType(inputType);
        e.setTextColor(BLACK);
        e.setHintTextColor(0xff7a857f);
        e.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        e.setBackground(rounded(0xffffffff, dp(10)));
        e.setPadding(dp(12), dp(10), dp(12), dp(10));
        e.setMinHeight(dp(48));
        return e;
    }

    EditText codeField(String hint) {
        EditText e = field(hint, InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS
                | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS | InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD);
        e.setFilters(new InputFilter[]{new InputFilter.LengthFilter(200)});
        e.setContentDescription("Table code");
        return e;
    }

    /** A player at the table: name, what they're doing, and whether it's their turn. */
    View seatTag(JSONObject seat, boolean active, String detail) {
        LinearLayout l = column(0);
        l.setGravity(Gravity.CENTER_HORIZONTAL);
        l.setBackground(rounded(active ? ACCENT : PANEL, dp(10)));
        l.setPadding(dp(10), dp(6), dp(10), dp(6));
        l.setMinimumWidth(dp(92));
        String status = seat.optBoolean("botStandIn") ? " · bot playing" : seat.optBoolean("bot") ? " · bot"
                : !seat.optBoolean("connected") ? " · offline" : "";
        TextView name = text(seat.optString("name"), 14, active ? ACCENT_INK : INK, true);
        name.setSingleLine(true);
        name.setMaxWidth(dp(120));
        name.setEllipsize(android.text.TextUtils.TruncateAt.END);
        TextView det = text((detail == null ? "" : detail) + status, 12, active ? ACCENT_INK : INK_MUTED, false);
        det.setSingleLine(true);
        l.addView(name);
        l.addView(det);
        l.setContentDescription(seat.optString("name") + status + (detail == null ? "" : ", " + detail)
                + (active ? ", to play" : ""));
        l.setFocusable(true);
        return l;
    }

    static LinearLayout.LayoutParams wrap() {
        return new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
    }

    static LinearLayout.LayoutParams fill() {
        return new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
    }

    static LinearLayout.LayoutParams weight(float w) {
        return new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, w);
    }

    static String signed(int n) {
        return n > 0 ? "+" + n : String.valueOf(n);
    }
}
