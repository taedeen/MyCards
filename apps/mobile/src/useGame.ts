import { Hub, type LanHost, lanWebSocket, loopbackWebSocket, startLanHost } from '@mycards/host';
import { type ChatLine, type ConnectionState, GameClient, type TableSnapshot } from '@mycards/protocol';
import { getIpAddressAsync } from 'expo-network';
import { useCallback, useEffect, useRef, useState } from 'react';
import { tcpSupport } from './net/tcp';

/** Where the table runs. Only "online" needs the central server. */
export type PlayMode =
  | { kind: 'online'; url: string }
  | { kind: 'offline' }
  | { kind: 'nearbyHost' }
  | { kind: 'nearbyJoin'; address: string };

const keyOf = (m: PlayMode) => JSON.stringify(m);

interface Backend {
  mode: PlayMode;
  key: string;
  client: GameClient;
  hub: Hub | null;
  lan: LanHost | null;
  offs: (() => void)[];
}

export interface GameSession {
  mode: PlayMode | null;
  connection: ConnectionState;
  lastError: string | null;
  table: TableSnapshot | null;
  chat: ChatLine[];
  /** Notice for the user (errors, "host closed the table"); clears itself. */
  notice: string | null;
  /** This phone's address while hosting nearby play. */
  nearbyAddress: string | null;
  /** Returns the client for this mode, starting it (and a local host, if needed) when it changes. */
  start(mode: PlayMode): GameClient;
  client(): GameClient | null;
  retry(): void;
  /** Ends the current session; a local host shuts down with it. */
  disconnect(): void;
}

export function useGame(name: string): GameSession {
  const ref = useRef<Backend | null>(null);
  const tokens = useRef(new Map<string, string>());
  const [mode, setMode] = useState<PlayMode | null>(null);
  const [connection, setConnection] = useState<ConnectionState>('idle');
  const [lastError, setLastError] = useState<string | null>(null);
  const [table, setTable] = useState<TableSnapshot | null>(null);
  const [chat, setChat] = useState<ChatLine[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [nearbyAddress, setNearbyAddress] = useState<string | null>(null);

  const disconnect = useCallback(() => {
    const b = ref.current;
    if (!b) return;
    ref.current = null;
    b.offs.forEach((off) => off());
    if (b.client.token) tokens.current.set(b.key, b.client.token);
    b.client.close();
    b.hub?.shutdown();
    b.lan?.close().catch(() => undefined);
    setMode(null);
    setConnection('idle');
    setLastError(null);
    setTable(null);
    setChat([]);
    setNearbyAddress(null);
  }, []);

  const start = useCallback(
    (m: PlayMode): GameClient => {
      const key = keyOf(m);
      const cur = ref.current;
      if (cur && cur.key === key && cur.client.state !== 'closed') {
        if (cur.client.name !== name) cur.client.setName(name);
        return cur.client;
      }
      disconnect();

      let hub: Hub | null = null;
      let client: GameClient;
      const token = tokens.current.get(key);
      if (m.kind === 'online') {
        client = new GameClient({ url: m.url, name, token });
      } else if (m.kind === 'nearbyJoin') {
        const { net, reason } = tcpSupport();
        if (!net) throw new Error(reason ?? 'Nearby play is not available');
        client = new GameClient({ url: `tcp://${m.address}`, name, token, WebSocketImpl: lanWebSocket(net) });
      } else {
        // Offline and nearby hosting: this phone runs the table itself.
        hub = new Hub();
        client = new GameClient({ url: 'local://', name, WebSocketImpl: loopbackWebSocket(hub) });
      }

      const backend: Backend = { mode: m, key, client, hub, lan: null, offs: [] };
      backend.offs = [
        client.on('state', (s) => {
          setConnection(s);
          setLastError(client.lastError);
        }),
        client.on('table', setTable),
        client.on('left', () => {
          setTable(null);
          setChat([]);
          // A nearby host that closes its table is gone for good: stop trying to reach it.
          if (m.kind === 'nearbyJoin' && ref.current === backend) {
            disconnect();
            setNotice('The host closed the table.');
          }
        }),
        client.on('chat', (line) => setChat((prev) => [...prev.slice(-49), line])),
        client.on('error', (e) => setNotice(e.message)),
      ];
      ref.current = backend;
      setMode(m);
      client.connect();

      if (m.kind === 'nearbyHost' && hub) {
        const { net, reason } = tcpSupport();
        if (!net) {
          setNotice(reason);
        } else {
          startLanHost(hub, net)
            .then(async (lan) => {
              if (ref.current !== backend) return void lan.close();
              backend.lan = lan;
              const ip = await getIpAddressAsync().catch(() => null);
              setNearbyAddress(ip && ip !== '0.0.0.0' ? ip : null);
            })
            .catch((e: Error) => setNotice(`Could not start hosting: ${e.message}`));
        }
      }
      return client;
    },
    [name, disconnect],
  );

  useEffect(() => disconnect, [disconnect]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(t);
  }, [notice]);

  return {
    mode,
    connection,
    lastError,
    table,
    chat,
    notice,
    nearbyAddress,
    start,
    client: () => ref.current?.client ?? null,
    retry: () => ref.current?.client.retry(),
    disconnect,
  };
}
