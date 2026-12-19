package com.mycards.android.ui;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.view.View;

import com.mycards.android.engine.Cards;

/** One playing card, drawn to whatever size it is given (about 5 wide by 7 tall). Null card: face down. */
final class CardView extends View {
    private String card;
    private boolean shaded;
    private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG), edge = new Paint(Paint.ANTI_ALIAS_FLAG),
            ink = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF r = new RectF();
    private final float d;

    CardView(Context c, String card) {
        super(c);
        d = c.getResources().getDisplayMetrics().density;
        edge.setStyle(Paint.Style.STROKE);
        ink.setTypeface(Typeface.DEFAULT_BOLD);
        setCard(card);
    }

    void setCard(String card) {
        this.card = card;
        setContentDescription(card == null ? "Face-down card" : Cards.name(card));
        invalidate();
    }

    String card() {
        return card;
    }

    /** Darkened: a card that can't be played now. */
    void setShaded(boolean s) {
        if (shaded != s) {
            shaded = s;
            invalidate();
        }
    }

    @Override
    protected void onDraw(Canvas cv) {
        float w = getWidth(), h = getHeight(), rad = Math.min(w, h) * 0.1f;
        r.set(d * 0.5f, d * 0.5f, w - d * 0.5f, h - d * 0.5f);
        edge.setStrokeWidth(d);
        if (card == null) {
            fill.setColor(Ui.BACK);
            cv.drawRoundRect(r, rad, rad, fill);
            edge.setColor(0xffffffff);
            float in = Math.min(w, h) * 0.08f;
            RectF inner = new RectF(r.left + in, r.top + in, r.right - in, r.bottom - in);
            cv.drawRoundRect(inner, rad * 0.6f, rad * 0.6f, edge);
            // a lattice of diagonals inside the border
            edge.setColor(0x55ffffff);
            cv.save();
            cv.clipRect(inner);
            float step = Math.max(6 * d, w / 6);
            for (float x = inner.left - h; x < inner.right; x += step) {
                cv.drawLine(x, inner.top, x + h, inner.top + h, edge);
                cv.drawLine(x + h, inner.top, x, inner.top + h, edge);
            }
            cv.restore();
            return;
        }
        fill.setColor(Ui.CARD);
        cv.drawRoundRect(r, rad, rad, fill);
        edge.setColor(Ui.CARD_EDGE);
        cv.drawRoundRect(r, rad, rad, edge);
        int color = Cards.red(card) ? Ui.RED : Ui.BLACK;
        ink.setColor(color);
        String rank = Cards.rankLabel(card), suit = Cards.symbol(Cards.suit(card));
        // corner index, top left: readable even when cards overlap
        float idx = Math.max(w * 0.3f, 11 * d);
        ink.setTextAlign(Paint.Align.LEFT);
        ink.setTextSize(idx);
        float x = w * 0.1f;
        cv.drawText(rank, x - (rank.length() > 1 ? w * 0.04f : 0), idx * 1.0f + h * 0.03f, ink);
        ink.setTextSize(idx * 0.9f);
        cv.drawText(suit, x, idx * 1.95f + h * 0.03f, ink);
        // the big suit in the middle-right
        ink.setTextAlign(Paint.Align.CENTER);
        ink.setTextSize(w * 0.55f);
        cv.drawText(suit, w * 0.6f, h * 0.72f, ink);
        if (shaded) {
            fill.setColor(0x73000000);
            cv.drawRoundRect(r, rad, rad, fill);
        }
    }
}
