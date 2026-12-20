package com.mycards.android.engine;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/** Crazy Eights for 2 to 7 players: match the suit or rank of the top card; eights are wild. */
public final class CrazyEights extends Game {
    public CrazyEights() {
        super("crazyEights", "Crazy Eights", 2, 7);
    }

    @Override
    public JSONObject parseRules(JSONObject in) {
        return Json.obj(
                "targetScore", intRule(in, "targetScore", 100, 25, 1000),
                "drawUntilPlay", boolRule(in, "drawUntilPlay", false));
    }

    @Override
    public State setup(int players, JSONObject rules, Rng rng) {
        if (players < minPlayers || players > maxPlayers)
            throw new IllegalArgumentException("Crazy Eights needs 2 to 7 players");
        S s = new S();
        s.target = rules.optInt("targetScore", 100);
        s.drawUntilPlay = rules.optBoolean("drawUntilPlay", false);
        s.players = players;
        s.handNumber = 1;
        s.dealer = rng.nextInt(players);
        s.scores = new int[players];
        s.deal(rng);
        return s;
    }

    /** What a card left in hand costs: eights 50, faces 10, aces 1, the rest face value. */
    static int cardPoints(String card) {
        char r = Cards.rank(card);
        if (r == '8')
            return 50;
        if (r == 'A')
            return 1;
        if (r == 'T' || r == 'J' || r == 'Q' || r == 'K')
            return 10;
        return r - '0';
    }

    static int handPoints(List<String> hand) {
        int sum = 0;
        for (String c : hand)
            sum += cardPoints(c);
        return sum;
    }

    static final class HandResult {
        final int winner, points;
        final boolean blocked;

        HandResult(int winner, int points, boolean blocked) {
            this.winner = winner;
            this.points = points;
            this.blocked = blocked;
        }
    }

    static final class S extends State {
        int target;
        boolean drawUntilPlay;
        int players;
        String phase = "playing";       // playing, handOver, gameOver
        int handNumber, dealer, turn;
        List<List<String>> hands = new ArrayList<>();
        List<String> stock = new ArrayList<>();      // drawn from its end
        List<String> discard = new ArrayList<>();
        char activeSuit = 'S';
        boolean hasDrawn;
        int passes;
        int[] scores;
        List<HandResult> history = new ArrayList<>();
        int winner = -1;

        S copy() {
            S c = new S();
            c.target = target;
            c.drawUntilPlay = drawUntilPlay;
            c.players = players;
            c.phase = phase;
            c.handNumber = handNumber;
            c.dealer = dealer;
            c.turn = turn;
            for (List<String> h : hands)
                c.hands.add(new ArrayList<>(h));
            c.stock = new ArrayList<>(stock);
            c.discard = new ArrayList<>(discard);
            c.activeSuit = activeSuit;
            c.hasDrawn = hasDrawn;
            c.passes = passes;
            c.scores = scores.clone();
            c.history = new ArrayList<>(history);
            c.winner = winner;
            return c;
        }

        String top() {
            return discard.get(discard.size() - 1);
        }

        boolean canPlay(String card) {
            return Cards.rank(card) == '8' || Cards.suit(card) == activeSuit || Cards.rank(card) == Cards.rank(top());
        }

        boolean canDraw() {
            return !stock.isEmpty() || discard.size() > 1;
        }

        void deal(Rng rng) {
            List<String> deck = Rng.shuffle(Cards.deck(), rng);
            int size = players == 2 ? 7 : 5;
            hands = new ArrayList<>();
            for (int p = 0; p < players; p++)
                hands.add(Cards.sortHand(deck.subList(p * size, p * size + size)));
            List<String> rest = new ArrayList<>(deck.subList(players * size, deck.size()));
            // the first non-eight is the starter; eights turned over before it go to the bottom of the stock
            int first = 0;
            while (Cards.rank(rest.get(first)) == '8')
                first++;
            String starter = rest.remove(first);
            stock = rest;
            discard = new ArrayList<>();
            discard.add(starter);
            activeSuit = Cards.suit(starter);
            hasDrawn = false;
            passes = 0;
            phase = "playing";
            turn = (dealer + 1) % players;
        }

        void draw(int seat, Rng rng) {
            if (stock.isEmpty()) {
                String keep = discard.remove(discard.size() - 1);
                stock = Rng.shuffle(discard, rng);
                discard = new ArrayList<>();
                discard.add(keep);
            }
            List<String> hand = new ArrayList<>(hands.get(seat));
            hand.add(stock.remove(stock.size() - 1));
            hands.set(seat, Cards.sortHand(hand));
        }

        /** The winner takes the points left in everyone else's hand. */
        void endHand(int w, boolean blocked) {
            int points = 0;
            for (int s = 0; s < players; s++)
                if (s != w)
                    points += handPoints(hands.get(s));
            scores[w] += points;
            history.add(new HandResult(w, points, blocked));
            if (scores[w] >= target) {
                phase = "gameOver";
                winner = w;
            } else {
                phase = "handOver";
            }
        }

        void advance() {
            turn = (turn + 1) % players;
            hasDrawn = false;
        }

        @Override
        public String status() {
            return phase;
        }

        @Override
        public int toAct() {
            return phase.equals("playing") ? turn : -1;
        }

        @Override
        public List<JSONObject> legalMoves(int seat) {
            List<JSONObject> moves = new ArrayList<>();
            if (toAct() != seat)
                return moves;
            int playable = 0;
            for (String c : hands.get(seat)) {
                if (!canPlay(c))
                    continue;
                playable++;
                if (Cards.rank(c) == '8')
                    for (char suit : Cards.SUITS.toCharArray())
                        moves.add(Json.obj("type", "play", "card", c, "suit", String.valueOf(suit)));
                else
                    moves.add(Json.obj("type", "play", "card", c));
            }
            boolean stockLeft = canDraw();
            if (drawUntilPlay) {
                if (playable == 0)
                    moves.add(Json.obj("type", stockLeft ? "draw" : "pass"));
            } else if (!hasDrawn && stockLeft) {
                moves.add(Json.obj("type", "draw"));
            } else if (hasDrawn || playable == 0) {
                moves.add(Json.obj("type", "pass"));
            }
            return moves;
        }

        @Override
        public State apply(int seat, JSONObject move, Rng rng) throws IllegalMove {
            JSONObject legal = findLegal(seat, move);
            S s = copy();
            String type = legal.optString("type");
            if (type.equals("draw")) {
                s.draw(seat, rng);
                s.hasDrawn = true;
                return s;
            }
            if (type.equals("pass")) {
                s.passes++;
                if (s.passes >= s.players && !s.canDraw()) {
                    // nobody can go out: the lowest hand wins
                    int low = 0;
                    for (int p = 1; p < s.players; p++)
                        if (handPoints(s.hands.get(p)) < handPoints(s.hands.get(low)))
                            low = p;
                    s.endHand(low, true);
                    return s;
                }
                s.advance();
                return s;
            }
            String card = legal.optString("card");
            s.passes = 0;
            s.hands.get(seat).remove(card);
            s.discard.add(card);
            String suit = legal.optString("suit", "");
            s.activeSuit = suit.isEmpty() ? Cards.suit(card) : suit.charAt(0);
            if (s.hands.get(seat).isEmpty()) {
                s.endHand(seat, false);
                return s;
            }
            s.advance();
            return s;
        }

        @Override
        public State nextHand(Rng rng) throws IllegalMove {
            if (!phase.equals("handOver"))
                throw new IllegalMove("The hand is not over");
            S s = copy();
            s.handNumber++;
            s.dealer = (s.dealer + 1) % s.players;
            s.deal(rng);
            return s;
        }

        @Override
        public JSONObject viewFor(int seat) {
            JSONArray counts = new JSONArray(), hist = new JSONArray(), winners = new JSONArray();
            for (List<String> h : hands)
                counts.put(h.size());
            for (HandResult r : history)
                hist.put(Json.obj("winner", r.winner, "points", r.points, "blocked", r.blocked));
            if (winner >= 0)
                winners.put(winner);
            int act = toAct();
            return Json.obj(
                    "game", "crazyEights",
                    "status", phase,
                    "phase", phase,
                    "mySeat", seat < 0 ? null : seat,
                    "toAct", act < 0 ? null : act,
                    "legal", Json.array(seat < 0 ? new ArrayList<JSONObject>() : legalMoves(seat)),
                    "winners", winners,
                    "hand", Json.strings(seat < 0 ? new ArrayList<String>() : hands.get(seat)),
                    "handCounts", counts,
                    "topCard", top(),
                    "activeSuit", String.valueOf(activeSuit),
                    "stockCount", stock.size(),
                    "dealer", dealer,
                    "hasDrawn", hasDrawn,
                    "scores", Json.ints(scores),
                    "history", hist,
                    "handNumber", handNumber,
                    "rules", Json.obj("targetScore", target, "drawUntilPlay", drawUntilPlay));
        }

        @Override
        public JSONObject botMove(int seat, Rng rng) {
            List<JSONObject> legal = legalMoves(seat);
            if (legal.isEmpty())
                throw new IllegalStateException("Bot has no legal move");
            JSONObject eight = null;
            for (JSONObject m : legal) {
                if (!m.optString("type").equals("play"))
                    continue;
                if (Cards.rank(m.optString("card")) != '8')
                    return m;
                if (eight == null)
                    eight = m;
            }
            if (eight != null) {
                // name the suit we hold most of, eights aside
                String card = eight.optString("card");
                int[] counts = new int[4];
                for (String c : hands.get(seat))
                    if (!c.equals(card) && Cards.rank(c) != '8')
                        counts[Cards.SUITS.indexOf(Cards.suit(c))]++;
                int best = 0;
                for (int i = 1; i < 4; i++)
                    if (counts[i] > counts[best])
                        best = i;
                return Json.obj("type", "play", "card", card, "suit", String.valueOf(Cards.SUITS.charAt(best)));
            }
            for (JSONObject m : legal)
                if (m.optString("type").equals("draw"))
                    return m;
            return legal.get(0);
        }
    }
}
