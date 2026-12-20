import type { GameId } from '@mycards/engine';
import { parseTableCode } from '@mycards/protocol';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { Banner, Button } from './src/components/ui';
import { DEFAULT_SERVER_URL } from './src/config';
import { tcpSupport } from './src/net/tcp';
import { GameScreen } from './src/screens/GameScreen';
import { type HomeTab, HomeScreen } from './src/screens/HomeScreen';
import { LobbyScreen } from './src/screens/LobbyScreen';
import { colors, radius, space } from './src/theme';
import { type PlayMode, useGame } from './src/useGame';

export default function App() {
  const [name, setName] = useState('');
  const [serverUrl, setServerUrl] = useState(DEFAULT_SERVER_URL);
  const [showServer, setShowServer] = useState(false);
  const [tab, setTab] = useState<HomeTab>('online');
  const [joinCode, setJoinCode] = useState('');
  const [hostAddress, setHostAddress] = useState('');
  const game = useGame(name.trim());
  const { table, connection, mode } = game;
  const [nearbyUnavailable] = useState(() => tcpSupport().reason);
  /** Offline games skip the lobby: fill the empty seats with bots and deal straight away. */
  const autoDeal = useRef(false);

  // Invite links (mycards://t/CODE) fill in the join code.
  useEffect(() => {
    const take = (url: string | null | undefined) => {
      const code = url ? parseTableCode(url) : null;
      if (code) {
        setJoinCode(code);
        setTab('online');
      }
    };
    Linking.getInitialURL().then(take);
    const sub = Linking.addEventListener('url', (e) => take(e.url));
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!autoDeal.current || !table || table.status !== 'lobby' || !table.amHost) return;
    autoDeal.current = false;
    const c = game.client();
    if (!c) return;
    table.seats.filter((s) => !s.occupied).forEach((s) => c.addBot(s.seat));
    c.start();
  }, [table, game]);

  const run = (m: PlayMode, act: (c: ReturnType<typeof game.start>) => void) => {
    try {
      act(game.start(m));
    } catch (e) {
      // Only nearby play can fail to start (no TCP support); the tab already explains why.
      console.warn(e);
    }
  };

  const onCreate = (where: HomeTab, id: GameId, seats: number) => {
    const m: PlayMode =
      where === 'online' ? { kind: 'online', url: serverUrl.trim() } : where === 'offline' ? { kind: 'offline' } : { kind: 'nearbyHost' };
    autoDeal.current = where === 'offline';
    run(m, (c) => c.createTable(id, { seats }));
  };

  // Leaving a game this phone hosts, or one we can no longer reach, just ends it locally.
  const onLeave = () => {
    if (connection !== 'open' || mode?.kind === 'offline' || mode?.kind === 'nearbyHost') game.disconnect();
    else game.client()?.leave();
  };

  const busy = connection === 'connecting';
  let screen;
  if (!table) {
    screen = (
      <HomeScreen
        tab={tab}
        setTab={setTab}
        name={name}
        setName={setName}
        serverUrl={serverUrl}
        setServerUrl={setServerUrl}
        showServer={showServer}
        setShowServer={setShowServer}
        joinCode={joinCode}
        setJoinCode={setJoinCode}
        hostAddress={hostAddress}
        setHostAddress={setHostAddress}
        busy={busy}
        nearbyUnavailable={nearbyUnavailable}
        onCreate={onCreate}
        onJoinOnline={(code) => run({ kind: 'online', url: serverUrl.trim() }, (c) => c.joinTable(code))}
        onJoinNearby={(address, code) => run({ kind: 'nearbyJoin', address }, (c) => c.joinTable(code))}
      />
    );
  } else if (table.status === 'lobby') {
    const c = game.client();
    screen = (
      <LobbyScreen
        table={table}
        nearby={mode?.kind === 'nearbyHost' ? { address: game.nearbyAddress } : undefined}
        onAddBot={(seat) => c?.addBot(seat)}
        onClearSeat={(seat) => c?.clearSeat(seat)}
        onStart={() => c?.start()}
        onLeave={onLeave}
      />
    );
  } else {
    const c = game.client();
    screen = <GameScreen table={table} onMove={(move) => c?.move(move)} onRematch={() => c?.rematch()} onLeave={onLeave} />;
  }

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      {screen}
      {connection === 'unreachable' && mode && (
        <Unreachable
          mode={mode}
          reason={game.lastError}
          onRetry={game.retry}
          onSettings={() => {
            game.disconnect();
            setTab(mode.kind === 'nearbyJoin' ? 'nearby' : 'online');
            setShowServer(mode.kind === 'online');
          }}
          onOffline={() => {
            game.disconnect();
            setTab('offline');
          }}
        />
      )}
      <View style={styles.banners} pointerEvents="none">
        {connection === 'reconnecting' && (
          <Banner text={mode?.kind === 'nearbyJoin' ? 'Lost the host phone. Reconnecting…' : 'Connection lost. Reconnecting…'} />
        )}
        {connection === 'connecting' && !table && <Banner text="Connecting…" />}
        {game.notice && <Banner text={game.notice} tone="error" />}
      </View>
    </View>
  );
}

function Unreachable(p: { mode: PlayMode; reason: string | null; onRetry(): void; onSettings(): void; onOffline(): void }) {
  const nearby = p.mode.kind === 'nearbyJoin';
  const where = p.mode.kind === 'online' ? p.mode.url : p.mode.kind === 'nearbyJoin' ? p.mode.address : '';
  return (
    <View style={styles.sheet} accessibilityLiveRegion="assertive">
      <Text style={styles.sheetTitle}>{nearby ? "Can't reach the host phone" : "Can't reach the game server"}</Text>
      <Text style={styles.sheetBody}>
        {where}
        {p.reason ? ` · ${p.reason}` : ''}
      </Text>
      <Text style={styles.sheetBody}>
        {nearby
          ? 'Check that both phones are on the same Wi-Fi or the host’s hotspot, and that the address is right.'
          : 'Check your internet connection and the server address. You can still play offline against bots.'}
      </Text>
      <Button title="Try again" onPress={p.onRetry} />
      <View style={styles.sheetRow}>
        <Button title={nearby ? 'Change address' : 'Server settings'} kind="secondary" onPress={p.onSettings} style={{ flex: 1 }} />
        <Button title="Play offline" kind="secondary" onPress={p.onOffline} style={{ flex: 1 }} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.felt },
  banners: { position: 'absolute', left: space(2), right: space(2), bottom: space(4), gap: space(1) },
  sheet: {
    position: 'absolute',
    left: space(1),
    right: space(1),
    bottom: space(2),
    backgroundColor: colors.feltDark,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.danger,
    padding: space(2),
    gap: space(1.5),
  },
  sheetTitle: { color: colors.ink, fontSize: 18, fontWeight: '800' },
  sheetBody: { color: colors.inkMuted, fontSize: 14 },
  sheetRow: { flexDirection: 'row', gap: space(1) },
});
