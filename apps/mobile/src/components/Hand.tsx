import type { Card } from '@mycards/engine';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { CardView } from './CardView';

const CARD_W = 68;
const PAD = 12;

interface Props {
  cards: Card[];
  /** Cards that may be played now; others are shaded. Null means not your turn. */
  playable: Set<Card> | null;
  onPlay(card: Card): void;
}

/** The player's own hand: overlapping cards sized to fit the screen, legal ones lifted and tappable. */
export function Hand({ cards, playable, onPlay }: Props) {
  const { width } = useWindowDimensions();
  const n = cards.length;
  // Step between card left edges: as roomy as fits, never less than 24 px (then the row scrolls).
  const step = n <= 1 ? CARD_W : Math.max(24, Math.min(CARD_W + 6, (width - 2 * PAD - CARD_W) / (n - 1)));
  return (
    <ScrollView horizontal contentContainerStyle={[styles.row, { minWidth: width }]} showsHorizontalScrollIndicator={false}>
      {cards.map((card, i) => {
        const canPlay = !!playable?.has(card);
        return (
          <View key={card} style={{ marginLeft: i === 0 ? 0 : step - CARD_W }}>
            <CardView
              card={card}
              size="lg"
              raised={canPlay}
              dimmed={playable !== null && !canPlay}
              onPress={canPlay ? () => onPlay(card) : undefined}
            />
          </View>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { paddingTop: 16, paddingBottom: 8, paddingHorizontal: PAD, alignItems: 'flex-end', justifyContent: 'center' },
});
