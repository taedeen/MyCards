import { type Card, cardName, rankOf, SUIT_SYMBOL, suitOf } from '@mycards/engine';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, radius } from '../theme';

export type CardSize = 'sm' | 'md' | 'lg';
const SIZES: Record<CardSize, { w: number; h: number; rank: number; pip: number }> = {
  sm: { w: 38, h: 54, rank: 13, pip: 18 },
  md: { w: 56, h: 80, rank: 17, pip: 28 },
  lg: { w: 68, h: 96, rank: 20, pip: 34 },
};

interface Props {
  card?: Card;
  faceDown?: boolean;
  size?: CardSize;
  dimmed?: boolean;
  raised?: boolean;
  highlight?: boolean;
  onPress?: () => void;
}

export function CardView({ card, faceDown, size = 'md', dimmed, raised, highlight, onPress }: Props) {
  const s = SIZES[size];
  const box = [
    styles.card,
    { width: s.w, height: s.h },
    raised && styles.raised,
    highlight && styles.highlight,
  ];
  if (faceDown || !card) {
    return <View style={[box, styles.back]} accessibilityLabel="face-down card" />;
  }
  const suit = suitOf(card);
  const red = suit === 'H' || suit === 'D';
  const rank = rankOf(card) === 'T' ? '10' : rankOf(card);
  const color = red ? colors.red : colors.black;
  const body = (
    <View style={box}>
      <View style={styles.corner}>
        <Text style={[styles.rank, { fontSize: s.rank, color }]}>{rank}</Text>
        <Text style={[styles.cornerSuit, { fontSize: s.rank - 2, color }]}>{SUIT_SYMBOL[suit]}</Text>
      </View>
      <Text style={[styles.pip, { fontSize: s.pip, color }]}>{SUIT_SYMBOL[suit]}</Text>
      {dimmed && <View style={styles.shade} />}
    </View>
  );
  if (!onPress) return <View accessible accessibilityLabel={cardName(card)}>{body}</View>;
  return (
    <Pressable
      onPress={onPress}
      disabled={dimmed}
      accessibilityRole="button"
      accessibilityLabel={`Play ${cardName(card)}`}
      accessibilityState={{ disabled: !!dimmed }}
      hitSlop={4}
    >
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    paddingHorizontal: 3, overflow: 'hidden',
    paddingTop: 2,
    elevation: 2,
  },
  back: { backgroundColor: '#24407A', borderColor: '#F4F4F4', borderWidth: 2 },
  corner: { alignSelf: 'flex-start', alignItems: 'center' },
  rank: { fontWeight: '700' },
  cornerSuit: { marginTop: -4 },
  shade: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: radius.sm, backgroundColor: 'rgba(10,66,41,0.45)' },
  pip: { position: 'absolute', bottom: 4, right: 5 },
  raised: { transform: [{ translateY: -12 }], borderColor: colors.accent, borderWidth: 2 },
  highlight: { borderColor: colors.accent, borderWidth: 3 },
});
