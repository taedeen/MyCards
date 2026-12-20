package com.mycards.android.ui;

import android.content.Context;
import android.view.View;
import android.view.ViewGroup;

import java.util.List;
import java.util.Set;

/**
 * The player's cards in a row, overlapping as much as needed to fit the width. When it's their turn, cards they
 * may play stand a little higher and the rest are shaded.
 */
final class HandView extends ViewGroup {
    interface OnPlay {
        void onPlay(String card);
    }

    private final float d;
    private final int cardH, lift;
    private Set<String> playable;     // null: not choosing now

    HandView(Context c, int cardHeightDp) {
        super(c);
        d = c.getResources().getDisplayMetrics().density;
        cardH = Math.round(cardHeightDp * d);
        lift = Math.round(10 * d);
    }

    void setHand(List<String> cards, Set<String> playable, OnPlay onPlay) {
        removeAllViews();
        this.playable = playable;
        for (String card : cards) {
            CardView v = new CardView(getContext(), card);
            boolean can = playable != null && playable.contains(card);
            v.setShaded(playable != null && !can);
            if (can) {
                v.setOnClickListener(x -> onPlay.onPlay(card));
                v.setContentDescription(v.getContentDescription() + ", play");
            } else if (playable != null) {
                v.setContentDescription(v.getContentDescription() + ", can't play now");
            }
            v.setClickable(can);
            addView(v);
        }
        requestLayout();
    }

    private int cardW() {
        return Math.round(cardH * 0.7f);
    }

    @Override
    protected void onMeasure(int wSpec, int hSpec) {
        int w = MeasureSpec.getSize(wSpec);
        int spec = MeasureSpec.makeMeasureSpec(cardW(), MeasureSpec.EXACTLY);
        int hs = MeasureSpec.makeMeasureSpec(cardH, MeasureSpec.EXACTLY);
        for (int i = 0; i < getChildCount(); i++)
            getChildAt(i).measure(spec, hs);
        setMeasuredDimension(w, cardH + lift + getPaddingTop() + getPaddingBottom());
    }

    @Override
    protected void onLayout(boolean changed, int l, int t, int r, int b) {
        int n = getChildCount();
        if (n == 0)
            return;
        int cw = cardW();
        int avail = r - l - getPaddingLeft() - getPaddingRight();
        float gap = 4 * d;
        float step = n == 1 ? 0 : Math.min(cw + gap, (avail - cw) / (float) (n - 1));
        float total = cw + step * (n - 1);
        float x0 = getPaddingLeft() + (avail - total) / 2f;
        for (int i = 0; i < n; i++) {
            View v = getChildAt(i);
            boolean up = playable != null && v.isClickable();
            int top = getPaddingTop() + (up ? 0 : lift);
            int x = Math.round(x0 + step * i);
            v.layout(x, top, x + cw, top + cardH);
        }
    }
}
