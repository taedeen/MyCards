import { type Card, type SpadesMove, type SpadesView } from '@mycards/engine';
import type { TableSnapshot } from '@mycards/protocol';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CardView } from '../components/CardView';
import { Hand } from '../components/Hand';
import { colors, radius, space } from '../theme';
import { SeatTag } from './common';

interface Props {
  table: TableSnapshot;
  onMove(move: SpadesMove): void;
}

export function SpadesTable({ table, onMove }: Props) {
  const v = table.view as SpadesView;
  const me = table.mySeat;
  const left = (me + 1) % 4;
  const across = (me + 2) % 4;
  const right = (me + 3) % 4;
  const myTeam = me % 2;
  const myTurn = v.toAct === me;
  const playable = myTurn && v.phase === 'playing' ? new Set(v.legal.flatMap((m) => (m.type === 'play' ? [m.card] : []))) : null;
  const shownTrick = v.trick.length > 0 ? v.trick : (v.lastTrick ?? []);
  const trickCard = (seat: number): Card | undefined => shownTrick.find((t) => t.seat === seat)?.card;

  const detail = (seat: number) => {
    const bid = v.bids[seat];
    const bidText = bid === null ? 'bidding…' : bid === 0 ? 'nil' : `bid ${bid}`;
    return `${bidText} · ${v.tricksWon[seat]} won`;
  };
  const seatTag = (seat: number) => <SeatTag seat={table.seats[seat]!} active={v.toAct === seat} detail={detail(seat)} />;

  return (
    <View style={styles.page}>
      <View style={styles.scores} accessible accessibilityLabel={`Your team ${v.scores[myTeam]}, opponents ${v.scores[1 - myTeam]}, playing to ${v.rules.targetScore}`}>
        <Score label="You + partner" score={v.scores[myTeam]} bags={v.bags[myTeam]} mine />
        <Text style={styles.target}>to {v.rules.targetScore}</Text>
        <Score label="Opponents" score={v.scores[1 - myTeam]} bags={v.bags[1 - myTeam]} />
      </View>

      <View style={styles.tableArea}>
        <View style={styles.top}>{seatTag(across)}</View>
        <View style={styles.middle}>
          <View style={styles.side}>{seatTag(left)}</View>
          <View style={styles.trick} accessibilityLabel="Current trick">
            <View style={styles.trickTop}>{slot(trickCard(across))}</View>
            <View style={styles.trickMid}>
              {slot(trickCard(left))}
              {slot(trickCard(right))}
            </View>
            <View style={styles.trickTop}>{slot(trickCard(me))}</View>
          </View>
          <View style={styles.side}>{seatTag(right)}</View>
        </View>
        <Text style={styles.status} accessibilityLiveRegion="polite">
          {statusLine(v, table)}
        </Text>
      </View>

      {myTurn && v.phase === 'bidding' && <BidPicker legal={v.legal} onBid={(bid) => onMove({ type: 'bid', bid })} />}

      <View style={styles.mine}>
        <View style={styles.myTag}>{seatTag(me)}</View>
        <Hand cards={v.hand} playable={playable} onPlay={(card) => onMove({ type: 'play', card })} />
      </View>
    </View>
  );
}

function slot(card?: Card) {
  return <View style={styles.slot}>{card ? <CardView card={card} size="md" /> : null}</View>;
}

function Score({ label, score, bags, mine }: { label: string; score: number; bags: number; mine?: boolean }) {
  return (
    <View style={styles.scoreBox}>
      <Text style={[styles.scoreLabel, mine && { color: colors.accent }]}>{label}</Text>
      <Text style={styles.scoreValue}>{score}</Text>
      <Text style={styles.bags}>{bags} bags</Text>
    </View>
  );
}

function BidPicker({ legal, onBid }: { legal: SpadesMove[]; onBid(bid: number): void }) {
  const bids = legal.flatMap((m) => (m.type === 'bid' ? [m.bid] : []));
  return (
    <View style={styles.bidPanel}>
      <Text style={styles.bidTitle}>How many tricks will you take?</Text>
      <View style={styles.bidGrid}>
        {bids.map((b) => (
          <Pressable
            key={b}
            onPress={() => onBid(b)}
            style={({ pressed }) => [styles.bid, pressed && { opacity: 0.7 }]}
            accessibilityRole="button"
            accessibilityLabel={b === 0 ? 'Bid nil' : `Bid ${b}`}
          >
            <Text style={styles.bidText}>{b === 0 ? 'Nil' : b}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function statusLine(v: SpadesView, t: TableSnapshot): string {
  const name = (seat: number | null) => (seat === null ? '' : seat === t.mySeat ? 'You' : t.seats[seat]!.name);
  if (v.phase === 'handOver' || v.phase === 'gameOver') {
    const last = v.history[v.history.length - 1];
    if (!last) return '';
    const mine = t.mySeat % 2;
    return `Hand ${v.handNumber}: your team ${fmt(last.points[mine])}, opponents ${fmt(last.points[1 - mine])}`;
  }
  if (v.trick.length === 0 && v.lastTrickWinner !== null && v.lastTrick) {
    return `${name(v.lastTrickWinner)} took the trick · ${name(v.toAct)} to lead`;
  }
  if (v.phase === 'bidding') return v.toAct === t.mySeat ? 'Your bid' : `${name(v.toAct)} is bidding`;
  return v.toAct === t.mySeat ? (v.trick.length === 0 ? 'Your lead' : 'Your play') : `${name(v.toAct)} to play`;
}

const fmt = (n: number) => (n > 0 ? `+${n}` : `${n}`);

const styles = StyleSheet.create({
  page: { flex: 1, paddingTop: space(1) },
  scores: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', paddingHorizontal: space(2) },
  scoreBox: { alignItems: 'center', minWidth: 110 },
  scoreLabel: { color: colors.inkMuted, fontSize: 13, fontWeight: '600' },
  scoreValue: { color: colors.ink, fontSize: 26, fontWeight: '800' },
  bags: { color: colors.inkMuted, fontSize: 12 },
  target: { color: colors.inkMuted, fontSize: 13 },
  tableArea: { flex: 1, justifyContent: 'center', gap: space(1) },
  top: { alignItems: 'center' },
  middle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8 },
  side: { width: 100, alignItems: 'center' },
  trick: { alignItems: 'center', gap: 4 },
  trickTop: { alignItems: 'center' },
  trickMid: { flexDirection: 'row', gap: 36 },
  slot: { width: 56, height: 80, borderRadius: radius.sm, borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)', borderStyle: 'dashed' },
  status: { color: colors.ink, textAlign: 'center', fontSize: 15, minHeight: 20 },
  bidPanel: { backgroundColor: colors.feltDark, marginHorizontal: space(1), borderRadius: radius.lg, padding: space(1.5) },
  bidTitle: { color: colors.ink, fontWeight: '700', fontSize: 16, textAlign: 'center', marginBottom: 8 },
  bidGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
  bid: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  bidText: { color: colors.accentInk, fontWeight: '800', fontSize: 16 },
  mine: { backgroundColor: colors.feltDark, paddingTop: space(1), paddingBottom: space(2) },
  myTag: { alignItems: 'center' },
});
