export type Suit = 'S' | 'H' | 'D' | 'C';
export const SUITS: readonly Suit[] = ['S', 'H', 'D', 'C'];

export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'] as const;
export type Rank = (typeof RANKS)[number];

/** A card is a two-character code: rank then suit, e.g. "QS" (queen of spades), "TD" (ten of diamonds). */
export type Card = `${Rank}${Suit}`;

export const SUIT_SYMBOL: Record<Suit, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
export const SUIT_NAME: Record<Suit, string> = { S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' };
const RANK_NAME: Record<Rank, string> = {
  '2': 'two', '3': 'three', '4': 'four', '5': 'five', '6': 'six', '7': 'seven', '8': 'eight',
  '9': 'nine', T: 'ten', J: 'jack', Q: 'queen', K: 'king', A: 'ace',
};

export const rankOf = (card: Card): Rank => card[0] as Rank;
export const suitOf = (card: Card): Suit => card[1] as Suit;

/** Numeric rank, 2 through 14 (ace high). */
export const rankValue = (card: Card): number => RANKS.indexOf(rankOf(card)) + 2;

export function isCard(value: unknown): value is Card {
  return (
    typeof value === 'string' &&
    value.length === 2 &&
    (RANKS as readonly string[]).includes(value[0]!) &&
    (SUITS as readonly string[]).includes(value[1]!)
  );
}

export function isSuit(value: unknown): value is Suit {
  return typeof value === 'string' && (SUITS as readonly string[]).includes(value);
}

/** The 52-card deck in a fixed order. */
export function standardDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of SUITS) for (const rank of RANKS) deck.push(`${rank}${suit}`);
  return deck;
}

/** Sorts by suit (in the given order), then by rank, low to high. */
export function sortHand(cards: readonly Card[], suitOrder: readonly Suit[] = SUITS): Card[] {
  return [...cards].sort(
    (a, b) => suitOrder.indexOf(suitOf(a)) - suitOrder.indexOf(suitOf(b)) || rankValue(a) - rankValue(b),
  );
}

/** Short label for display, e.g. "Q♠", "10♦". */
export function cardLabel(card: Card): string {
  const rank = rankOf(card);
  return `${rank === 'T' ? '10' : rank}${SUIT_SYMBOL[suitOf(card)]}`;
}

/** Spoken name for screen readers, e.g. "queen of spades". */
export function cardName(card: Card): string {
  return `${RANK_NAME[rankOf(card)]} of ${SUIT_NAME[suitOf(card)]}`;
}
