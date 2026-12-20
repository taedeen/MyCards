import { inviteLink, type TableSnapshot } from '@mycards/protocol';
import { ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { Button, Label, Panel } from '../components/ui';
import { colors, space } from '../theme';

interface Props {
  table: TableSnapshot;
  /** Set when this phone hosts nearby play: how others reach it. Undefined for online tables. */
  nearby?: { address: string | null };
  onAddBot(seat: number): void;
  onClearSeat(seat: number): void;
  onStart(): void;
  onLeave(): void;
}

export function LobbyScreen({ table, nearby, onAddBot, onClearSeat, onStart, onLeave }: Props) {
  const full = table.seats.every((s) => s.occupied);
  const empty = table.seats.filter((s) => !s.occupied);
  const share = () =>
    Share.share({
      message: nearby
        ? `Join my ${table.gameName} table on MyCards: open Nearby, then Join with address ${nearby.address ?? '(see my screen)'} and code ${table.code}. We need to be on the same Wi-Fi.`
        : `Join my ${table.gameName} table on MyCards: ${inviteLink(table.code)}  (code ${table.code})`,
    });

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Text style={styles.game}>{table.gameName}</Text>
      <Panel style={styles.codePanel}>
        <Label>Table code</Label>
        <Text style={styles.code} selectable accessibilityLabel={`Table code ${table.code.split('').join(' ')}`}>
          {table.code}
        </Text>
        {nearby && (
          <View style={styles.nearby}>
            <Text style={styles.nearbyLabel}>Nearby players join at</Text>
            <Text style={styles.nearbyAddress} selectable>
              {nearby.address ?? 'Connect to Wi-Fi or turn on your hotspot'}
            </Text>
            <Text style={styles.hint}>They open Nearby → Join a nearby table, and enter this address and the code.</Text>
          </View>
        )}
        <Button title="Invite friends" onPress={share} />
      </Panel>

      <Panel style={{ gap: space(1) }}>
        <Label>Seats</Label>
        {table.seats.map((s) => (
          <View key={s.seat} style={styles.seat}>
            <Text style={styles.seatNo}>{s.seat + 1}</Text>
            <Text style={[styles.seatName, !s.occupied && styles.empty]} numberOfLines={1}>
              {s.occupied ? s.name : 'Open seat'}
              {s.isYou ? ' (you)' : ''}
              {s.isHost ? ' · host' : ''}
              {s.occupied && !s.bot && !s.connected ? ' · offline' : ''}
            </Text>
            {table.amHost && !s.occupied && <Button title="Add bot" kind="secondary" onPress={() => onAddBot(s.seat)} />}
            {table.amHost && s.occupied && !s.isYou && <Button title="Remove" kind="ghost" onPress={() => onClearSeat(s.seat)} />}
          </View>
        ))}
        {table.game === 'spades' && <Text style={styles.hint}>Seats 1 and 3 are partners, as are seats 2 and 4.</Text>}
        {table.amHost && empty.length > 1 && (
          <Button title="Fill empty seats with bots" kind="secondary" onPress={() => empty.forEach((s) => onAddBot(s.seat))} />
        )}
      </Panel>

      {table.amHost ? (
        <Button title={full ? 'Deal' : 'Fill every seat to deal'} disabled={!full} onPress={onStart} />
      ) : (
        <Text style={styles.wait}>Waiting for the host to deal…</Text>
      )}
      <Button title="Leave table" kind="ghost" onPress={onLeave} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: space(2), paddingTop: space(5), gap: space(2) },
  game: { color: colors.ink, fontSize: 28, fontWeight: '800', textAlign: 'center' },
  codePanel: { alignItems: 'stretch', gap: space(1) },
  code: { color: colors.accent, fontSize: 44, fontWeight: '800', letterSpacing: 8, textAlign: 'center' },
  seat: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  seatNo: { color: colors.inkMuted, fontSize: 16, width: 20 },
  seatName: { color: colors.ink, fontSize: 17, flex: 1 },
  empty: { color: colors.inkMuted, fontStyle: 'italic' },
  hint: { color: colors.inkMuted, fontSize: 13 },
  wait: { color: colors.inkMuted, textAlign: 'center', fontSize: 16 },
  nearby: { alignItems: 'center', gap: 4, paddingVertical: space(1) },
  nearbyLabel: { color: colors.inkMuted, fontSize: 13 },
  nearbyAddress: { color: colors.ink, fontSize: 22, fontWeight: '700' },
});
