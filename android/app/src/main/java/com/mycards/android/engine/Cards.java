package com.mycards.android.engine;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/** Cards are two-character codes, rank then suit: "QS" is the queen of spades, "TD" the ten of diamonds. */
public final class Cards {
    private Cards() {
    }

    public static final String SUITS = "SHDC";
    public static final String RANKS = "23456789TJQKA";
    private static final String[] SYMBOL = {"♠", "♥", "♦", "♣"};
    private static final String[] SUIT_NAME = {"spades", "hearts", "diamonds", "clubs"};
    private static final String[] RANK_NAME = {"two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
            "jack", "queen", "king", "ace"};

    public static char rank(String card) {
        return card.charAt(0);
    }

    public static char suit(String card) {
        return card.charAt(1);
    }

    /** 2 through 14, ace high. */
    public static int rankValue(String card) {
        return RANKS.indexOf(rank(card)) + 2;
    }

    public static boolean isCard(Object v) {
        if (!(v instanceof String))
            return false;
        String s = (String) v;
        return s.length() == 2 && RANKS.indexOf(s.charAt(0)) >= 0 && SUITS.indexOf(s.charAt(1)) >= 0;
    }

    public static boolean isSuit(Object v) {
        return v instanceof String && ((String) v).length() == 1 && SUITS.contains((String) v);
    }

    public static List<String> deck() {
        List<String> d = new ArrayList<>(52);
        for (char s : SUITS.toCharArray())
            for (char r : RANKS.toCharArray())
                d.add("" + r + s);
        return d;
    }

    /** By suit (spades, hearts, diamonds, clubs), then rank, low to high. */
    public static List<String> sortHand(List<String> cards) {
        List<String> out = new ArrayList<>(cards);
        Collections.sort(out, (a, b) -> {
            int bySuit = SUITS.indexOf(suit(a)) - SUITS.indexOf(suit(b));
            return bySuit != 0 ? bySuit : rankValue(a) - rankValue(b);
        });
        return out;
    }

    public static boolean red(String card) {
        char s = suit(card);
        return s == 'H' || s == 'D';
    }

    public static String symbol(char suit) {
        return SYMBOL[SUITS.indexOf(suit)];
    }

    public static String suitName(char suit) {
        return SUIT_NAME[SUITS.indexOf(suit)];
    }

    /** "10", "Q": the corner index. */
    public static String rankLabel(String card) {
        char r = rank(card);
        return r == 'T' ? "10" : String.valueOf(r);
    }

    /** "Q♠", "10♦". */
    public static String label(String card) {
        return rankLabel(card) + symbol(suit(card));
    }

    /** "queen of spades", for screen readers. */
    public static String name(String card) {
        return RANK_NAME[RANKS.indexOf(rank(card))] + " of " + suitName(suit(card));
    }
}
