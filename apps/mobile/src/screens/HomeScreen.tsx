import type { GameId } from '@mycards/engine';
import { parseLanAddress } from '@mycards/host';
import { parseTableCode } from '@mycards/protocol';
import { useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button, Label, Panel } from '../components/ui';
import { colors, radius, space } from '../theme';

const GAMES: { id: GameId; name: string; blurb: string; seats: [number, number] }[] = [
  { id: 'spades', name: 'Spades', blurb: '4 players · partners · bid and take tricks', seats: [4, 4] },
  { id: 'crazyEights', name: 'Crazy Eights', blurb: '2–7 players · match suit or rank · eights are wild', seats: [2, 7] },
];

export type HomeTab = 'online' | 'offline' | 'nearby';

interface Props {
  tab: HomeTab;
  setTab(t: HomeTab): void;
  name: string;
  setName(v: string): void;
  serverUrl: string;
  setServerUrl(v: string): void;
  showServer: boolean;
  setShowServer(v: boolean): void;
  joinCode: string;
  setJoinCode(v: string): void;
  hostAddress: string;
  setHostAddress(v: string): void;
  busy: boolean;
  /** Null when nearby play is available here; otherwise why not. */
  nearbyUnavailable: string | null;
  onCreate(where: HomeTab, game: GameId, seats: number): void;
  onJoinOnline(code: string): void;
  onJoinNearby(address: string, code: string): void;
}

export function HomeScreen(p: Props) {
  const [game, setGame] = useState<GameId>('spades');
  const [seats, setSeats] = useState(4);
  const def = GAMES.find((g) => g.id === game)!;
  const code = parseTableCode(p.joinCode);
  const nameOk = p.name.trim().length > 0;
  const addressOk = !!parseLanAddress(p.hostAddress);

  const pick = (id: GameId) => {
    setGame(id);
    const g = GAMES.find((x) => x.id === id)!;
    setSeats((s) => Math.min(g.seats[1], Math.max(g.seats[0], s)));
  };

  const gamePicker = (
    <>
      {GAMES.map((g) => (
        <Pressable
          key={g.id}
          onPress={() => pick(g.id)}
          style={[styles.gameTile, game === g.id && styles.gameTileOn]}
          accessibilityRole="radio"
          accessibilityState={{ selected: game === g.id }}
        >
          <Text style={styles.gameName}>{g.name}</Text>
          <Text style={styles.gameBlurb}>{g.blurb}</Text>
        </Pressable>
      ))}
      {def.seats[0] !== def.seats[1] && (
        <View style={styles.seatsRow}>
          <Text style={styles.seatsText}>Players</Text>
          <Button title="−" kind="secondary" style={styles.step} disabled={seats <= def.seats[0]} onPress={() => setSeats(seats - 1)} />
          <Text style={styles.seatsCount} accessibilityLabel={`${seats} players`}>
            {seats}
          </Text>
          <Button title="+" kind="secondary" style={styles.step} disabled={seats >= def.seats[1]} onPress={() => setSeats(seats + 1)} />
        </View>
      )}
    </>
  );

  const codeInput = (
    <TextInput
      value={p.joinCode}
      onChangeText={p.setJoinCode}
      placeholder={p.tab === 'online' ? 'Table code or invite link' : 'Table code'}
      autoCapitalize="characters"
      autoCorrect={false}
      style={[styles.input, p.joinCode ? styles.codeInput : styles.codePlaceholder]}
      accessibilityLabel="Table code"
    />
  );

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="height">
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <Text style={styles.title} accessibilityRole="header">
          MyCards
        </Text>
        <Text style={styles.subtitle}>Card games with friends</Text>

        <Panel style={styles.gap}>
          <Label>Your name</Label>
          <TextInput
            value={p.name}
            onChangeText={p.setName}
            placeholder="Name shown at the table"
            maxLength={24}
            style={styles.input}
            autoCapitalize="words"
            accessibilityLabel="Your name"
          />
        </Panel>

        <View style={styles.tabs} accessibilityRole="tablist">
          {(
            [
              ['online', 'Online'],
              ['offline', 'Offline'],
              ['nearby', 'Nearby'],
            ] as [HomeTab, string][]
          ).map(([id, label]) => (
            <Pressable
              key={id}
              onPress={() => p.setTab(id)}
              style={[styles.tab, p.tab === id && styles.tabOn]}
              accessibilityRole="tab"
              accessibilityState={{ selected: p.tab === id }}
            >
              <Text style={[styles.tabText, p.tab === id && styles.tabTextOn]}>{label}</Text>
            </Pressable>
          ))}
        </View>

        {p.tab === 'online' && (
          <>
            <Panel style={styles.gap}>
              <Label>Start a table</Label>
              {gamePicker}
              <Button title={`Create ${def.name} table`} disabled={!nameOk || p.busy} onPress={() => p.onCreate('online', game, seats)} />
            </Panel>
            <Panel style={styles.gap}>
              <Label>Join a table</Label>
              {codeInput}
              <Button title="Join" kind="secondary" disabled={!code || !nameOk || p.busy} onPress={() => code && p.onJoinOnline(code)} />
            </Panel>
            <Pressable onPress={() => p.setShowServer(!p.showServer)} accessibilityRole="button">
              <Text style={styles.link}>{p.showServer ? 'Hide server settings' : 'Server settings'}</Text>
            </Pressable>
            {p.showServer && (
              <Panel style={styles.gap}>
                <Label>Game server</Label>
                <TextInput
                  value={p.serverUrl}
                  onChangeText={p.setServerUrl}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                  style={styles.input}
                  accessibilityLabel="Game server address"
                />
                <Text style={styles.hint}>Emulator: ws://10.0.2.2:8080/ws · Phone: ws://&lt;your computer's IP&gt;:8080/ws</Text>
              </Panel>
            )}
          </>
        )}

        {p.tab === 'offline' && (
          <Panel style={styles.gap}>
            <Text style={styles.body}>Play against bots on this phone. No internet or server needed.</Text>
            {gamePicker}
            <Button title={`Play ${def.name} offline`} disabled={!nameOk} onPress={() => p.onCreate('offline', game, seats)} />
          </Panel>
        )}

        {p.tab === 'nearby' && (
          <>
            <Text style={styles.body}>
              Play with people in the same room. Everyone joins the same Wi-Fi, or the host's phone hotspot. No internet or
              server needed.
            </Text>
            {p.nearbyUnavailable && <Text style={styles.warn}>{p.nearbyUnavailable}</Text>}
            <Panel style={styles.gap}>
              <Label>Host a table on this phone</Label>
              {gamePicker}
              <Button
                title={`Host ${def.name}`}
                disabled={!nameOk || !!p.nearbyUnavailable}
                onPress={() => p.onCreate('nearby', game, seats)}
              />
            </Panel>
            <Panel style={styles.gap}>
              <Label>Join a nearby table</Label>
              <TextInput
                value={p.hostAddress}
                onChangeText={p.setHostAddress}
                placeholder="Host's address, e.g. 192.168.43.1"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="numbers-and-punctuation"
                style={styles.input}
                accessibilityLabel="Host phone's address"
              />
              {codeInput}
              <Button
                title="Join"
                kind="secondary"
                disabled={!code || !addressOk || !nameOk || p.busy || !!p.nearbyUnavailable}
                onPress={() => code && p.onJoinNearby(p.hostAddress.trim(), code)}
              />
            </Panel>
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  page: { padding: space(2), paddingTop: space(6), gap: space(2) },
  title: { color: colors.ink, fontSize: 36, fontWeight: '800', textAlign: 'center' },
  subtitle: { color: colors.inkMuted, fontSize: 16, textAlign: 'center', marginBottom: space(1) },
  gap: { gap: space(1.5) },
  body: { color: colors.ink, fontSize: 15, lineHeight: 21 },
  warn: { color: colors.accent, fontSize: 14 },
  input: { backgroundColor: colors.input, borderRadius: radius.md, paddingHorizontal: 12, minHeight: 48, fontSize: 16, color: '#111' },
  codeInput: { letterSpacing: 4, fontSize: 20, fontWeight: '700', textAlign: 'center' },
  codePlaceholder: { textAlign: 'center' },
  tabs: { flexDirection: 'row', backgroundColor: colors.panel, borderRadius: radius.md, padding: 4 },
  tab: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm },
  tabOn: { backgroundColor: colors.accent },
  tabText: { color: colors.ink, fontSize: 15, fontWeight: '700' },
  tabTextOn: { color: colors.accentInk },
  gameTile: { borderRadius: radius.md, borderWidth: 1, borderColor: colors.feltLight, padding: 12 },
  gameTileOn: { borderColor: colors.accent, borderWidth: 2, backgroundColor: 'rgba(255,201,77,0.1)' },
  gameName: { color: colors.ink, fontSize: 18, fontWeight: '700' },
  gameBlurb: { color: colors.inkMuted, fontSize: 14, marginTop: 2 },
  seatsRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  seatsText: { color: colors.ink, fontSize: 16, flex: 1 },
  seatsCount: { color: colors.ink, fontSize: 20, fontWeight: '700', minWidth: 24, textAlign: 'center' },
  step: { width: 48 },
  link: { color: colors.inkMuted, textAlign: 'center', textDecorationLine: 'underline', padding: 8 },
  hint: { color: colors.inkMuted, fontSize: 13 },
});
