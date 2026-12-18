import type { GameId } from '@mycards/engine';
import { parseTableCode } from '@mycards/protocol';
import { useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button, Label, Panel } from '../components/ui';
import { colors, radius, space } from '../theme';

const GAMES: { id: GameId; name: string; blurb: string; seats: [number, number] }[] = [
  { id: 'spades', name: 'Spades', blurb: '4 players · partners · bid and take tricks', seats: [4, 4] },
  { id: 'crazyEights', name: 'Crazy Eights', blurb: '2–7 players · match suit or rank · eights are wild', seats: [2, 7] },
];

interface Props {
  name: string;
  setName(v: string): void;
  serverUrl: string;
  setServerUrl(v: string): void;
  joinCode: string;
  setJoinCode(v: string): void;
  busy: boolean;
  onCreate(game: GameId, seats: number): void;
  onJoin(code: string): void;
}

export function HomeScreen(p: Props) {
  const [game, setGame] = useState<GameId>('spades');
  const [seats, setSeats] = useState(4);
  const [showServer, setShowServer] = useState(false);
  const def = GAMES.find((g) => g.id === game)!;
  const code = parseTableCode(p.joinCode);
  const nameOk = p.name.trim().length > 0;

  const pick = (id: GameId) => {
    setGame(id);
    const g = GAMES.find((x) => x.id === id)!;
    setSeats((s) => Math.min(g.seats[1], Math.max(g.seats[0], s)));
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="height">
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <Text style={styles.title} accessibilityRole="header">MyCards</Text>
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

        <Panel style={styles.gap}>
          <Label>Start a table</Label>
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
              <Text style={styles.seatsCount} accessibilityLabel={`${seats} players`}>{seats}</Text>
              <Button title="+" kind="secondary" style={styles.step} disabled={seats >= def.seats[1]} onPress={() => setSeats(seats + 1)} />
            </View>
          )}
          <Button title={`Create ${def.name} table`} disabled={!nameOk || p.busy} onPress={() => p.onCreate(game, seats)} />
        </Panel>

        <Panel style={styles.gap}>
          <Label>Join a table</Label>
          <TextInput
            value={p.joinCode}
            onChangeText={p.setJoinCode}
            placeholder="Table code or invite link"
            autoCapitalize="characters"
            autoCorrect={false}
            style={[styles.input, p.joinCode ? styles.codeInput : styles.codePlaceholder]}
            accessibilityLabel="Table code"
          />
          <Button title="Join" kind="secondary" disabled={!code || !nameOk || p.busy} onPress={() => code && p.onJoin(code)} />
        </Panel>

        <Pressable onPress={() => setShowServer(!showServer)} accessibilityRole="button">
          <Text style={styles.link}>{showServer ? 'Hide server settings' : 'Server settings'}</Text>
        </Pressable>
        {showServer && (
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
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  page: { padding: space(2), paddingTop: space(6), gap: space(2) },
  title: { color: colors.ink, fontSize: 36, fontWeight: '800', textAlign: 'center' },
  subtitle: { color: colors.inkMuted, fontSize: 16, textAlign: 'center', marginBottom: space(1) },
  gap: { gap: space(1.5) },
  input: { backgroundColor: colors.input, borderRadius: radius.md, paddingHorizontal: 12, minHeight: 48, fontSize: 16, color: '#111' },
  codeInput: { letterSpacing: 4, fontSize: 20, fontWeight: '700', textAlign: 'center' },
  codePlaceholder: { textAlign: 'center' },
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
