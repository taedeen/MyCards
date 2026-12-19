import type { Connection, Hub } from './hub';
import { parseClientMessage } from './validate';

export interface Session {
  /** Feed one raw text message received from the client. */
  receive(raw: string): void;
  /** Tell the hub the connection is gone. Safe to call more than once. */
  closed(): void;
}

/**
 * Connects one client channel to the hub: rate limiting, parsing, validation and disconnect.
 * Every transport (WebSocket, local-network TCP, in-app loopback) goes through here.
 */
export function openSession(hub: Hub, channel: Connection): Session {
  const maxMessagesPerSecond = hub.opts.maxMessagesPerSecond;
  hub.connect(channel);
  let windowStart = Date.now();
  let count = 0;
  let open = true;
  return {
    receive(raw) {
      if (!open) return;
      const now = Date.now();
      if (now - windowStart >= 1000) {
        windowStart = now;
        count = 0;
      }
      if (++count > maxMessagesPerSecond) {
        channel.close();
        return;
      }
      const msg = parseClientMessage(raw);
      if (!msg) {
        channel.send(JSON.stringify({ t: 'error', code: 'bad_message', message: 'Malformed message' }));
        return;
      }
      hub.message(channel, msg);
    },
    closed() {
      if (!open) return;
      open = false;
      hub.disconnect(channel);
    },
  };
}
