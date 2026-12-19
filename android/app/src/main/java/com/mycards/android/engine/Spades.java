package com.mycards.android.engine;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/** Spades for four players in two partnerships (seats 0 and 2 against 1 and 3). */
public final class Spades extends Game {
    static final int PLAYERS = 4;

    public Spades() {
        super("spades", "Spades", PLAYERS, PLAYERS);
    }

    @Override
    public JSONObject parseRules(JSONObject in) {
        return Json.obj(
                "targetScore", intRule(in, "targetScore", 500, 50, 1000),
                "nil", boolRule(in, "nil", true),
                "bagPenalty", boolRule(in, "bagPenalty", true));
    }

    @Override
    public State setup(int players, JSONObject rules, Rng rng) {
        if (players != PLAYERS)
            throw new IllegalArgumentException("Spades needs exactly 4 players");
        S s = new S();
        s.target = rules.optInt("targetScore", 500);
        s.nil = rules.optBoolean("nil", true);
        s.bagPenalty = rules.optBoolean("bagPenalty", true);
        s.handNumber = 1;
        s.dealer = rng.nextInt(PLAYERS);
        s.deal(rng);
        return s;
    }

    static int teamOf(int seat) {
        return seat % 2;
    }

    static int next(int seat) {
        return (seat + 1) % PLAYERS;
    }

    /** One card in a trick. */
    static final class Played {
        final int seat;
        final String card;

        Played(int seat, String card) {
            this.seat = seat;
            this.card = card;
        }

        JSONObject json() {
            return Json.obj("seat", seat, "card", card);
        }
    }

    static final class HandResult {
        int[] bids, tricks;
        int[] points = new int[2];
        boolean[] bagPenalty = new boolean[2];

        JSONObject json() {
            JSONArray pen = new JSONArray();
            pen.put(bagPenalty[0]);
            pen.put(bagPenalty[1]);
            return Json.obj("bids", Json.ints(bids), "tricks", Json.ints(tricks), "points", Json.ints(points),
                    "bagPenalty", pen);
        }
    }

    /** Seat that wins a complete trick: the highest spade, else the highest card of the suit led. */
    static int trickWinner(List<Played> trick) {
        Played best = trick.get(0);
        for (int i = 1; i < trick.size(); i++) {
            Played t = trick.get(i);
            char bs = Cards.suit(best.card), ts = Cards.suit(t.card);
            if ((ts == bs && Cards.rankValue(t.card) > Cards.rankValue(best.card)) || (ts == 'S' && bs != 'S'))
                best = t;
        }
        return best.seat;
    }

    /** A simple trick estimate: aces, guarded kings, top spades and long spades. */
    static int estimateTricks(List<String> hand) {
        int tricks = 0;
        for (char suit : new char[]{'H', 'D', 'C'}) {
            List<String> cards = bySuit(hand, suit);
            if (hasRank(cards, 'A'))
                tricks++;
            if (hasRank(cards, 'K') && cards.size() >= 2 && cards.size() <= 5)
                tricks++;
        }
        List<String> spades = bySuit(hand, 'S');
        for (char r : new char[]{'A', 'K', 'Q'})
            if (hasRank(spades, r))
                tricks++;
        tricks += Math.max(0, spades.size() - 3);
        return Math.min(13, Math.max(1, tricks));
    }

    private static List<String> bySuit(List<String> hand, char suit) {
        List<String> out = new ArrayList<>();
        for (String c : hand)
            if (Cards.suit(c) == suit)
                out.add(c);
        return out;
    }

    private static boolean hasRank(List<String> cards, char rank) {
        for (String c : cards)
            if (Cards.rank(c) == rank)
                return true;
        return false;
    }

    /** The cheapest card: non-spades first, then by rank. */
    private static String lowest(List<String> cards) {
        String best = null;
        for (String c : cards)
            if (best == null || cheaper(c, best))
                best = c;
        return best;
    }

    private static boolean cheaper(String a, String b) {
        int sa = Cards.suit(a) == 'S' ? 1 : 0, sb = Cards.suit(b) == 'S' ? 1 : 0;
        return sa != sb ? sa < sb : Cards.rankValue(a) < Cards.rankValue(b);
    }

    static final class S extends State {
        int target;
        boolean nil, bagPenalty;
        String phase = "bidding";       // bidding, playing, handOver, gameOver
        int handNumber, dealer, turn;
        List<List<String>> hands = new ArrayList<>();
        Integer[] bids = new Integer[PLAYERS];
        List<Played> trick = new ArrayList<>();
        List<Played> lastTrick;          // null before the first trick of a hand
        int lastTrickWinner = -1;
        int[] tricksWon = new int[PLAYERS];
        boolean spadesBroken;
        int[] scores = new int[2], bags = new int[2];
        List<HandResult> history = new ArrayList<>();
        int winnerTeam = -1;

        S copy() {
            S c = new S();
            c.target = target;
            c.nil = nil;
            c.bagPenalty = bagPenalty;
            c.phase = phase;
            c.handNumber = handNumber;
            c.dealer = dealer;
            c.turn = turn;
            for (List<String> h : hands)
                c.hands.add(new ArrayList<>(h));
            c.bids = bids.clone();
            c.trick = new ArrayList<>(trick);
            c.lastTrick = lastTrick == null ? null : new ArrayList<>(lastTrick);
            c.lastTrickWinner = lastTrickWinner;
            c.tricksWon = tricksWon.clone();
            c.spadesBroken = spadesBroken;
            c.scores = scores.clone();
            c.bags = bags.clone();
            c.history = new ArrayList<>(history);   // results are never changed once recorded
            c.winnerTeam = winnerTeam;
            return c;
        }

        void deal(Rng rng) {
            List<String> deck = Rng.shuffle(Cards.deck(), rng);
            hands = new ArrayList<>();
            for (int p = 0; p < PLAYERS; p++)
                hands.add(Cards.sortHand(deck.subList(p * 13, p * 13 + 13)));
            bids = new Integer[PLAYERS];
            trick = new ArrayList<>();
            lastTrick = null;
            lastTrickWinner = -1;
            tricksWon = new int[PLAYERS];
            spadesBroken = false;
            phase = "bidding";
            turn = next(dealer);
        }

        @Override
        public String status() {
            return phase.equals("handOver") || phase.equals("gameOver") ? phase : "playing";
        }

        @Override
        public int toAct() {
            return phase.equals("bidding") || phase.equals("playing") ? turn : -1;
        }

        List<String> legalPlays(int seat) {
            List<String> hand = hands.get(seat);
            if (trick.isEmpty()) {
                if (spadesBroken)
                    return hand;
                List<String> nonSpades = new ArrayList<>();
                for (String c : hand)
                    if (Cards.suit(c) != 'S')
                        nonSpades.add(c);
                return nonSpades.isEmpty() ? hand : nonSpades;
            }
            List<String> following = bySuit(hand, Cards.suit(trick.get(0).card));
            return following.isEmpty() ? hand : following;
        }

        @Override
        public List<JSONObject> legalMoves(int seat) {
            List<JSONObject> moves = new ArrayList<>();
            if (toAct() != seat)
                return moves;
            if (phase.equals("bidding")) {
                for (int bid = nil ? 0 : 1; bid <= 13; bid++)
                    moves.add(Json.obj("type", "bid", "bid", bid));
                return moves;
            }
            for (String c : legalPlays(seat))
                moves.add(Json.obj("type", "play", "card", c));
            return moves;
        }

        @Override
        public State apply(int seat, JSONObject move, Rng rng) throws IllegalMove {
            JSONObject legal = findLegal(seat, move);
            S s = copy();
            if (legal.optString("type").equals("bid")) {
                s.bids[seat] = legal.optInt("bid");
                s.turn = next(seat);
                boolean all = true;
                for (Integer b : s.bids)
                    all &= b != null;
                if (all) {
                    s.phase = "playing";
                    s.turn = next(s.dealer);
                }
                return s;
            }
            String card = legal.optString("card");
            s.hands.get(seat).remove(card);
            s.trick.add(new Played(seat, card));
            if (Cards.suit(card) == 'S')
                s.spadesBroken = true;
            if (s.trick.size() < PLAYERS) {
                s.turn = next(seat);
                return s;
            }
            int winner = trickWinner(s.trick);
            s.tricksWon[winner]++;
            s.lastTrick = s.trick;
            s.lastTrickWinner = winner;
            s.trick = new ArrayList<>();
            s.turn = winner;
            boolean empty = true;
            for (List<String> h : s.hands)
                empty &= h.isEmpty();
            if (empty)
                s.scoreHand();
            return s;
        }

        private void scoreHand() {
            HandResult r = new HandResult();
            r.bids = new int[PLAYERS];
            for (int i = 0; i < PLAYERS; i++)
                r.bids[i] = bids[i] == null ? 0 : bids[i];
            r.tricks = tricksWon.clone();
            for (int team = 0; team < 2; team++) {
                int points = 0, contract = 0, taken = 0, newBags = 0;
                for (int s : new int[]{team, team + 2}) {
                    int bid = bids[s], tricks = tricksWon[s];
                    if (bid == 0 && nil) {
                        points += tricks == 0 ? 100 : -100;
                        newBags += tricks;          // a failed nil's tricks still count as overtricks
                    } else {
                        contract += bid;
                        taken += tricks;
                    }
                }
                if (contract > 0) {
                    if (taken >= contract) {
                        points += contract * 10 + (taken - contract);
                        newBags += taken - contract;
                    } else {
                        points -= contract * 10;
                    }
                } else {
                    newBags += taken;
                    points += taken;
                }
                bags[team] += newBags;
                if (bagPenalty && bags[team] >= 10) {
                    bags[team] -= 10;
                    points -= 100;
                    r.bagPenalty[team] = true;
                }
                scores[team] += points;
                r.points[team] = points;
            }
            history.add(r);
            int a = scores[0], b = scores[1];
            if ((a >= target || b >= target) && a != b) {
                phase = "gameOver";
                winnerTeam = a > b ? 0 : 1;
            } else if ((a <= -target || b <= -target) && a != b) {
                // a team sunk to minus the target loses, so a game cannot run forever
                phase = "gameOver";
                winnerTeam = a > b ? 0 : 1;
            } else {
                phase = "handOver";
            }
        }

        @Override
        public State nextHand(Rng rng) throws IllegalMove {
            if (!phase.equals("handOver"))
                throw new IllegalMove("The hand is not over");
            S s = copy();
            s.handNumber++;
            s.dealer = next(s.dealer);
            s.deal(rng);
            return s;
        }

        private static JSONArray tricks(List<Played> t) {
            if (t == null)
                return null;
            JSONArray a = new JSONArray();
            for (Played p : t)
                a.put(p.json());
            return a;
        }

        @Override
        public JSONObject viewFor(int seat) {
            JSONArray counts = new JSONArray(), hist = new JSONArray(), winners = new JSONArray();
            for (List<String> h : hands)
                counts.put(h.size());
            for (HandResult r : history)
                hist.put(r.json());
            if (winnerTeam >= 0) {
                winners.put(winnerTeam);
                winners.put(winnerTeam + 2);
            }
            int act = toAct();
            return Json.obj(
                    "game", "spades",
                    "status", status(),
                    "phase", phase,
                    "mySeat", seat < 0 ? null : seat,
                    "toAct", act < 0 ? null : act,
                    "legal", Json.array(seat < 0 ? new ArrayList<JSONObject>() : legalMoves(seat)),
                    "winners", winners,
                    "hand", Json.strings(seat < 0 ? new ArrayList<String>() : hands.get(seat)),
                    "handCounts", counts,
                    "dealer", dealer,
                    "bids", Json.ints(bids),
                    "trick", tricks(trick),
                    "lastTrick", tricks(lastTrick),
                    "lastTrickWinner", lastTrickWinner < 0 ? null : lastTrickWinner,
                    "tricksWon", Json.ints(tricksWon),
                    "spadesBroken", spadesBroken,
                    "scores", Json.ints(scores),
                    "bags", Json.ints(bags),
                    "history", hist,
                    "handNumber", handNumber,
                    "rules", Json.obj("targetScore", target, "nil", nil, "bagPenalty", bagPenalty),
                    "winnerTeam", winnerTeam < 0 ? null : winnerTeam);
        }

        @Override
        public JSONObject botMove(int seat, Rng rng) {
            List<JSONObject> legal = legalMoves(seat);
            if (legal.isEmpty())
                throw new IllegalStateException("Bot has no legal move");
            if (phase.equals("bidding")) {
                int bid = estimateTricks(hands.get(seat));
                return Json.obj("type", "bid", "bid", bid);
            }
            List<String> cards = new ArrayList<>();
            for (JSONObject m : legal)
                cards.add(m.optString("card"));
            return Json.obj("type", "play", "card", chooseCard(seat, cards));
        }

        private String chooseCard(int seat, List<String> legal) {
            if (trick.isEmpty()) {
                for (String c : legal)
                    if (Cards.rank(c) == 'A' && Cards.suit(c) != 'S')
                        return c;
                return lowest(legal);
            }
            if (teamOf(trickWinner(trick)) == teamOf(seat))
                return lowest(legal);
            List<String> beaters = new ArrayList<>();
            for (String c : legal) {
                List<Played> t = new ArrayList<>(trick);
                t.add(new Played(seat, c));
                if (trickWinner(t) == seat)
                    beaters.add(c);
            }
            return lowest(beaters.isEmpty() ? legal : beaters);
        }
    }
}
