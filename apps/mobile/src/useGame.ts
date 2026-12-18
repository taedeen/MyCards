import { useCallback, useEffect, useRef, useState } from 'react';
import { type ChatLine, type ConnectionState, GameClient, type TableSnapshot } from '@mycards/protocol';

export interface GameSession {
  connection: ConnectionState;
  table: TableSnapshot | null;
  chat: ChatLine[];
  error: string | null;
  clearError(): void;
  /** Returns a connected (or connecting) client for this server and name. */
  client(): GameClient;
  disconnect(): void;
}

/** Owns the one GameClient the app uses and mirrors its events into React state. */
export function useGame(serverUrl: string, name: string): GameSession {
  const ref = useRef<{ client: GameClient; url: string; offs: (() => void)[] } | null>(null);
  const [connection, setConnection] = useState<ConnectionState>('closed');
  const [table, setTable] = useState<TableSnapshot | null>(null);
  const [chat, setChat] = useState<ChatLine[]>([]);
  const [error, setError] = useState<string | null>(null);

  const teardown = useCallback(() => {
    const cur = ref.current;
    if (!cur) return;
    cur.offs.forEach((off) => off());
    cur.client.close();
    ref.current = null;
    setConnection('closed');
    setTable(null);
    setChat([]);
  }, []);

  const client = useCallback((): GameClient => {
    const cur = ref.current;
    if (cur && cur.url === serverUrl) {
      if (cur.client.name !== name) cur.client.setName(name);
      return cur.client;
    }
    const token = cur?.client.token;
    teardown();
    const c = new GameClient({ url: serverUrl, name, token });
    const offs = [
      c.on('state', setConnection),
      c.on('table', (t) => setTable(t)),
      c.on('left', () => {
        setTable(null);
        setChat([]);
      }),
      c.on('chat', (line) => setChat((prev) => [...prev.slice(-49), line])),
      c.on('error', (e) => setError(e.message)),
    ];
    ref.current = { client: c, url: serverUrl, offs };
    c.connect();
    return c;
  }, [serverUrl, name, teardown]);

  useEffect(() => teardown, [teardown]);

  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(null), 4000);
    return () => clearTimeout(t);
  }, [error]);

  return { connection, table, chat, error, clearError: () => setError(null), client, disconnect: teardown };
}
