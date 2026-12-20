import { type Card, type CrazyEightsMove, type CrazyEightsView, rankOf, SUIT_NAME, SUIT_SYMBOL, type Suit } from '@mycards/engine';
import type { TableSnapshot } from '@mycards/protocol';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { CardView } from '../components/CardView';
import { Hand } from '../components/Hand';
import { Button } from '../components/ui';
import { colors, radius, space } from '../theme';
import { SeatTag, seatsFromLeft } from './common';

interface Props {
  table: TableSnapshot;
  onMove(move: CrazyEightsMove): void;
}

export function CrazyEightsTable({ table, onMove }: Props) {
  const v = table.view as CrazyEightsView;
  const me = table.mySeat;
  const myTurn = v.toAct === me;
  const [eight, setEight] = useState<Card | null>(null);
  const plays = myTurn ? v.legal.filter((m): m is Extract<CrazyEightsMove, { type: 'play' }> => m.type === 'play') : [];
  const playable = myTurn ? new Set(plays.map((m) => m.card)) : null;
  const canDraw = myTurn && v.legal.some((m) => m.type === 'draw');
  const canPass = myTurn && v.legal.some((m) => m.type === 'pass');
  const others = seatsFromLeft(table.seats, me).filter((s) => s.seat !== me);
  const name = (seat: number | null) => (seat === null ? '' : seat === me ? 'You' : table.seats[seat]!.name);

  const play = (card: Card) => {
    if (rankOf(card) === '8') setEight(card);
    else onMove({ type: 'play', card });
  };

  let status: string;
  if (v.phase !== 'playing') {
    const last = v.history[v.history.length - 1];
    status = last ? `${name(last.winner)} ${last.blocked ? 'had the lowest hand' : 'went out'} · +${last.points}` : '';
  } else if (myTurn) {
    status = plays.length > 0 ? 'Your turn: play a card' : canDraw ? 'No match: draw a card' : 'No match: pass';
  } else {
    status = `${name(v.toAct)} to play`;
  }

  return (
    <View style={styles.page}>
      <ScrollView horizontal style={{ flexGrow: 0 }} contentContainerStyle={styles.others} showsHorizontalScrollIndicator={false}>
        {others.map((s) => (
          <SeatTag key={s.seat} seat={s} active={v.toAct === s.seat} detail={`${v.handCounts[s.seat]} cards · ${v.scores[s.seat]} pts`} />
        ))}
      </ScrollView>

      <View style={styles.center}>
        <View style={styles.piles}>
          <View style={styles.pile} accessible accessibilityLabel={`Draw pile, ${v.stockCount} cards`}>
            <CardView faceDown size="lg" />
            <Text style={styles.pileText}>{v.stockCount} left</Text>
          </View>
          <View style={styles.pile}>
            <CardView card={v.topCard} size="lg" />
            <Text style={styles.pileText}>
              Follow {SUIT_SYMBOL[v.activeSuit]} {SUIT_NAME[v.activeSuit]}
            </Text>
          </View>
        </View>
        <Text style={styles.status} accessibilityLiveRegion="polite">
          {status}
        </Text>
        <View style={styles.actions}>
          {canDraw && <Button title="Draw" onPress={() => onMove({ type: 'draw' })} style={styles.action} />}
          {canPass && <Button title="Pass" kind="secondary" onPress={() => onMove({ type: 'pass' })} style={styles.action} />}
        </View>
      </View>

      <View style={styles.mine}>
        <View style={{ alignItems: 'center' }}>
          <SeatTag seat={table.seats[me]!} active={myTurn} detail={`${v.scores[me]} pts · to ${v.rules.targetScore}`} />
        </View>
        <Hand cards={v.hand} playable={playable} onPlay={play} />
      </View>

      <Modal visible={eight !== null} transparent animationType="fade" onRequestClose={() => setEight(null)}>
        <View style={styles.modalBack}>
          <View style={styles.modal}>
            <Text style={styles.modalTitle}>Eights are wild: name the suit</Text>
            <View style={styles.suits}>
              {(['S', 'H', 'D', 'C'] as Suit[]).map((suit) => (
                <Pressable
                  key={suit}
                  style={styles.suit}
                  accessibilityRole="button"
                  accessibilityLabel={SUIT_NAME[suit]}
                  onPress={() => {
                    if (eight) onMove({ type: 'play', card: eight, suit });
                    setEight(null);
                  }}
                >
                  <Text style={[styles.suitText, (suit === 'H' || suit === 'D') && { color: colors.red }]}>{SUIT_SYMBOL[suit]}</Text>
                </Pressable>
              ))}
            </View>
            <Button title="Cancel" kind="ghost" onPress={() => setEight(null)} />
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, paddingTop: space(1) },
  others: { paddingHorizontal: space(1), gap: space(1), alignItems: 'flex-start' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space(2) },
  piles: { flexDirection: 'row', gap: space(4) },
  pile: { alignItems: 'center', gap: 6 },
  pileText: { color: colors.inkMuted, fontSize: 13 },
  status: { color: colors.ink, fontSize: 16, textAlign: 'center' },
  actions: { flexDirection: 'row', gap: space(1.5), minHeight: 48 },
  action: { minWidth: 110 },
  mine: { backgroundColor: colors.feltDark, paddingTop: space(1), paddingBottom: space(2) },
  modalBack: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: space(3) },
  modal: { backgroundColor: colors.feltDark, borderRadius: radius.lg, padding: space(2), gap: space(2) },
  modalTitle: { color: colors.ink, fontSize: 18, fontWeight: '700', textAlign: 'center' },
  suits: { flexDirection: 'row', justifyContent: 'space-around' },
  suit: { width: 64, height: 64, borderRadius: radius.md, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  suitText: { fontSize: 36, color: colors.black },
});
