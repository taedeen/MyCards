package com.mycards.android;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import com.mycards.android.engine.Cards;
import com.mycards.android.engine.Game;
import com.mycards.android.engine.Games;
import com.mycards.android.engine.Json;
import com.mycards.android.engine.Rng;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

import java.util.HashSet;
import java.util.List;
import java.util.Set;

public class EngineTest {
    /** Bots play every seat until the game ends; checks that cards are conserved and hidden hands stay hidden. */
    private static Game.State playOut(Game game, int players, JSONObject rules, int seed) throws Exception {
        Rng rng = Rng.seeded(seed);
        Game.State s = game.setup(players, game.parseRules(rules), rng);
        for (int step = 0; step < 100_000; step++) {
            String status = s.status();
            if (status.equals("gameOver"))
                return s;
            if (status.equals("handOver")) {
                s = s.nextHand(rng);
                continue;
            }
            int seat = s.toAct();
            assertTrue(seat >= 0);
            checkView(s, seat, players);
            JSONObject move = s.botMove(seat, rng);
            Game.State before = s;
            String beforeView = before.viewFor(seat).toString();
            s = s.apply(seat, move, rng);
            assertEquals("apply must not change the old state", beforeView, before.viewFor(seat).toString());
        }
        fail("game did not end");
        return null;
    }

    private static void checkView(Game.State s, int seat, int players) {
        int total = 0;
        for (int p = 0; p < players; p++) {
            JSONObject v = s.viewFor(p);
            assertEquals(p, v.optInt("mySeat"));
            total += v.optJSONArray("hand").length();
            if (p != seat)
                assertEquals("only the seat to act has moves", 0, v.optJSONArray("legal").length());
        }
        JSONObject spectator = s.viewFor(-1);
        assertTrue(spectator.isNull("mySeat"));
        assertEquals(0, spectator.optJSONArray("hand").length());
        JSONObject v = s.viewFor(seat);
        assertTrue(v.optJSONArray("legal").length() > 0);
        if (v.optString("game").equals("crazyEights")) {
            // the view shows only the top discard; the state's own pile completes the count
            assertEquals(52, total + v.optInt("stockCount") + discardSize(s));
        } else {
            int inTrick = v.optJSONArray("trick").length();
            int played = 0;
            for (int t : Json.intArray(v.optJSONArray("tricksWon")))
                played += t * 4;
            assertEquals(52, total + inTrick + played);
        }
    }

    private static int discardSize(Game.State s) {
        try {
            java.lang.reflect.Field f = s.getClass().getDeclaredField("discard");
            f.setAccessible(true);
            return ((List<?>) f.get(s)).size();
        } catch (ReflectiveOperationException e) {
            throw new AssertionError(e);
        }
    }

    @Test
    public void spadesBotsFinishGames() throws Exception {
        for (int seed = 1; seed <= 12; seed++) {
            Game.State s = playOut(Games.SPADES, 4, Json.obj("targetScore", 200), seed);
            JSONObject v = s.viewFor(0);
            assertEquals("gameOver", v.optString("status"));
            JSONArray w = v.optJSONArray("winners");
            assertEquals(2, w.length());
            assertEquals(w.optInt(0) + 2, w.optInt(1));
            int[] scores = Json.intArray(v.optJSONArray("scores"));
            assertTrue(scores[0] != scores[1]);
        }
    }

    @Test
    public void spadesWithoutNilOrBags() throws Exception {
        Game.State s = playOut(Games.SPADES, 4, Json.obj("nil", false, "bagPenalty", false, "targetScore", 100), 7);
        assertEquals("gameOver", s.status());
    }

    @Test
    public void crazyEightsBotsFinishGamesForEveryTableSize() throws Exception {
        for (int players = 2; players <= 7; players++)
            for (int seed = 1; seed <= 4; seed++) {
                Game.State s = playOut(Games.CRAZY_EIGHTS, players, Json.obj("drawUntilPlay", seed % 2 == 0), seed * 31 + players);
                assertEquals(1, s.viewFor(0).optJSONArray("winners").length());
            }
    }

    @Test
    public void illegalMovesAreRefusedWithReasons() throws Exception {
        Rng rng = Rng.seeded(3);
        Game.State s = Games.SPADES.setup(4, Games.SPADES.parseRules(null), rng);
        int seat = s.toAct();
        int other = (seat + 1) % 4;
        try {
            s.apply(other, Json.obj("type", "bid", "bid", 3), rng);
            fail();
        } catch (Game.IllegalMove e) {
            assertEquals("It is not your turn", e.getMessage());
        }
        try {
            s.apply(seat, Json.obj("type", "bid", "bid", 14), rng);
            fail();
        } catch (Game.IllegalMove e) {
            assertEquals("That move is not allowed", e.getMessage());
        }
        // 3.0 is the same number as 3, as it is in JavaScript
        Game.State after = s.apply(seat, new JSONObject("{\"bid\":3.0,\"type\":\"bid\"}"), rng);
        assertEquals(3, after.viewFor(seat).optJSONArray("bids").optInt(seat));
    }

    @Test
    public void spadesCannotLeadSpadesUntilBroken() throws Exception {
        Rng rng = Rng.seeded(11);
        Game.State s = Games.SPADES.setup(4, Games.SPADES.parseRules(null), rng);
        for (int i = 0; i < 4; i++)
            s = s.apply(s.toAct(), Json.obj("type", "bid", "bid", 2), rng);
        int leader = s.toAct();
        List<String> hand = Json.stringList(s.viewFor(leader).optJSONArray("hand"));
        boolean hasOther = false;
        for (String c : hand)
            hasOther |= Cards.suit(c) != 'S';
        if (hasOther)
            for (JSONObject m : s.legalMoves(leader))
                assertFalse(Cards.suit(m.optString("card")) == 'S');
    }

    @Test
    public void eightsNameASuit() throws Exception {
        Rng rng = Rng.seeded(5);
        for (int seed = 0; seed < 200; seed++) {
            Game.State s = Games.CRAZY_EIGHTS.setup(3, Games.CRAZY_EIGHTS.parseRules(null), Rng.seeded(seed));
            int seat = s.toAct();
            for (JSONObject m : s.legalMoves(seat)) {
                if (!m.optString("type").equals("play") || Cards.rank(m.optString("card")) != '8')
                    continue;
                Game.State after = s.apply(seat, Json.obj("type", "play", "card", m.optString("card"), "suit", "H"), rng);
                assertEquals("H", after.viewFor(0).optString("activeSuit"));
                return;
            }
        }
        fail("no deal had a playable eight");
    }

    @Test
    public void rulesAreChecked() {
        assertEquals(500, Games.SPADES.parseRules(null).optInt("targetScore"));
        assertEquals(300, Games.SPADES.parseRules(Json.obj("targetScore", 300)).optInt("targetScore"));
        for (JSONObject bad : new JSONObject[]{Json.obj("targetScore", 10), Json.obj("targetScore", 2.5),
                Json.obj("nil", "yes"), Json.obj("targetScore", "500")}) {
            try {
                Games.SPADES.parseRules(bad);
                fail("accepted " + bad);
            } catch (IllegalArgumentException expected) {
                assertNotNull(expected.getMessage());
            }
        }
    }

    @Test
    public void cardsAndDealsAreSound() {
        assertEquals(52, new HashSet<>(Cards.deck()).size());
        assertEquals("10♦", Cards.label("TD"));
        assertEquals("queen of spades", Cards.name("QS"));
        Set<String> seen = new HashSet<>();
        Rng r = Rng.secure();
        for (int i = 0; i < 2000; i++)
            seen.add(Rng.shuffle(Cards.deck(), r).get(0));
        assertEquals("a secure shuffle reaches every card", 52, seen.size());
    }
}
