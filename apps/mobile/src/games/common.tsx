import type { SeatInfo } from '@mycards/protocol';
import { StyleSheet, Text, View } from 'react-native';
import { colors, radius } from '../theme';

/** Seats in table order starting from the seat on your left, ending with yours. */
export function seatsFromLeft(seats: SeatInfo[], mySeat: number): SeatInfo[] {
  const n = seats.length;
  return Array.from({ length: n }, (_, i) => seats[(mySeat + 1 + i) % n]!);
}

export function SeatTag({ seat, active, detail }: { seat: SeatInfo; active: boolean; detail?: string }) {
  const status = seat.botStandIn ? ' · bot playing' : seat.bot ? ' · bot' : !seat.connected ? ' · offline' : '';
  return (
    <View
      style={[styles.tag, active && styles.active]}
      accessible
      accessibilityLabel={`${seat.name}${status}${detail ? `, ${detail}` : ''}${active ? ', to play' : ''}`}
    >
      <Text style={[styles.name, active && { color: colors.accentInk }]} numberOfLines={1}>
        {seat.name}
      </Text>
      <Text style={[styles.detail, active && { color: colors.accentInk }]} numberOfLines={1}>
        {detail}
        {status}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  tag: { backgroundColor: colors.panel, borderRadius: radius.md, paddingVertical: 6, paddingHorizontal: 10, minWidth: 92, alignItems: 'center' },
  active: { backgroundColor: colors.accent },
  name: { color: colors.ink, fontWeight: '700', fontSize: 14, maxWidth: 110 },
  detail: { color: colors.inkMuted, fontSize: 12 },
});
