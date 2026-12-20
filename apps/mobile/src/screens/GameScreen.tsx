import type { CrazyEightsView, SpadesView } from '@mycards/engine';
import type { TableSnapshot } from '@mycards/protocol';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from '../components/ui';
import { CrazyEightsTable } from '../games/CrazyEightsTable';
import { SpadesTable } from '../games/SpadesTable';
import { colors, radius, space } from '../theme';

interface Props {
  table: TableSnapshot;
  onMove(move: unknown): void;
  onRematch(): void;
  onLeave(): void;
}

export function GameScreen({ table, onMove, onRematch, onLeave }: Props) {
  const view = table.view;
  if (!view) return null;
  return (
    <View style={{ flex: 1 }}>
      <View style={styles.header}>
        <Text style={styles.headerText}>
          {table.gameName} · hand {(view as SpadesView | CrazyEightsView).handNumber} · {table.code}
        </Text>
        <Button title="Leave" kind="ghost" onPress={onLeave} />
      </View>
      {table.game === 'spades' ? <SpadesTable table={table} onMove={onMove} /> : <CrazyEightsTable table={table} onMove={onMove} />}
      {table.status === 'gameOver' && (
        <View style={styles.overlay}>
          <View style={styles.card}>
            <Text style={styles.title} accessibilityRole="header">
              {view.winners.includes(table.mySeat) ? 'You win!' : 'Game over'}
            </Text>
            <Text style={styles.body}>{resultLine(table)}</Text>
            {table.amHost ? (
              <Button title="Rematch" onPress={onRematch} />
            ) : (
              <Text style={styles.body}>Waiting for the host to start a rematch…</Text>
            )}
            <Button title="Leave table" kind="ghost" onPress={onLeave} />
          </View>
        </View>
      )}
    </View>
  );
}

function resultLine(t: TableSnapshot): string {
  const names = (seats: number[]) => seats.map((s) => (s === t.mySeat ? 'You' : t.seats[s]!.name)).join(' & ');
  if (t.game === 'spades') {
    const v = t.view as SpadesView;
    return `${names(v.winners)} won ${Math.max(...v.scores)} to ${Math.min(...v.scores)}.`;
  }
  const v = t.view as CrazyEightsView;
  return `${names(v.winners)} reached ${Math.max(...v.scores)} points.`;
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: space(3), paddingLeft: space(2) },
  headerText: { color: colors.inkMuted, fontSize: 14 },
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: space(3) },
  card: { backgroundColor: colors.feltDark, borderRadius: radius.lg, padding: space(3), gap: space(2) },
  title: { color: colors.accent, fontSize: 30, fontWeight: '800', textAlign: 'center' },
  body: { color: colors.ink, fontSize: 16, textAlign: 'center' },
});
