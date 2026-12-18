import type { GameId } from '@mycards/engine';
import { parseTableCode } from '@mycards/protocol';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { Banner } from './src/components/ui';
import { DEFAULT_SERVER_URL } from './src/config';
import { GameScreen } from './src/screens/GameScreen';
import { HomeScreen } from './src/screens/HomeScreen';
import { LobbyScreen } from './src/screens/LobbyScreen';
import { colors, space } from './src/theme';
import { useGame } from './src/useGame';

export default function App() {
  const [name, setName] = useState('');
  const [serverUrl, setServerUrl] = useState(DEFAULT_SERVER_URL);
  const [joinCode, setJoinCode] = useState('');
  const game = useGame(serverUrl.trim(), name.trim());
  const { table, connection } = game;

  // Invite links (mycards://t/CODE) fill in the join code.
  useEffect(() => {
    const take = (url: string | null | undefined) => {
      const code = url ? parseTableCode(url) : null;
      if (code) setJoinCode(code);
    };
    Linking.getInitialURL().then(take);
    const sub = Linking.addEventListener('url', (e) => take(e.url));
    return () => sub.remove();
  }, []);

  const busy = connection === 'connecting';
  let screen;
  if (!table) {
    screen = (
      <HomeScreen
        name={name}
        setName={setName}
        serverUrl={serverUrl}
        setServerUrl={setServerUrl}
        joinCode={joinCode}
        setJoinCode={setJoinCode}
        busy={busy}
        onCreate={(id: GameId, seats: number) => game.client().createTable(id, { seats })}
        onJoin={(code) => game.client().joinTable(code)}
      />
    );
  } else if (table.status === 'lobby') {
    screen = (
      <LobbyScreen
        table={table}
        onAddBot={(seat) => game.client().addBot(seat)}
        onClearSeat={(seat) => game.client().clearSeat(seat)}
        onStart={() => game.client().start()}
        onLeave={() => game.client().leave()}
      />
    );
  } else {
    screen = (
      <GameScreen
        table={table}
        onMove={(move) => game.client().move(move)}
        onRematch={() => game.client().rematch()}
        onLeave={() => game.client().leave()}
      />
    );
  }

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      {screen}
      <View style={styles.banners} pointerEvents="none">
        {connection === 'reconnecting' && <Banner text="Connection lost. Reconnecting…" />}
        {connection === 'connecting' && !table && <Banner text="Connecting to the game server…" />}
        {game.error && <Banner text={game.error} tone="error" />}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.felt },
  banners: { position: 'absolute', left: space(2), right: space(2), bottom: space(4), gap: space(1) },
});
