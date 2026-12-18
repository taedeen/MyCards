import { startGameServer } from './server';

const port = Number(process.env.PORT ?? 8080);
const host = process.env.HOST ?? '0.0.0.0';
const num = (name: string) => (process.env[name] ? Number(process.env[name]) : undefined);

const server = await startGameServer({
  port,
  host,
  botDelayMs: num('BOT_DELAY_MS'),
  handPauseMs: num('HAND_PAUSE_MS'),
  reconnectGraceMs: num('RECONNECT_GRACE_MS'),
});
console.log(`MyCards server listening on ${host}:${server.port} (WebSocket path /ws)`);

const stop = async () => {
  await server.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
