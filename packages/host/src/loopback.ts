import type { Hub } from './hub';
import { type Session, openSession } from './session';
import { CLOSED, CONNECTING, OPEN, type WebSocketFactory, type WebSocketLike } from '@mycards/protocol';

/**
 * A WebSocket stand-in that talks to a Hub running in the same app: offline play with no network.
 * Messages are delivered asynchronously, like a real socket, so client code behaves identically.
 */
export function loopbackWebSocket(hub: Hub): WebSocketFactory {
  return class LoopbackSocket implements WebSocketLike {
    readyState = CONNECTING;
    onopen: WebSocketLike['onopen'] = null;
    onmessage: WebSocketLike['onmessage'] = null;
    onclose: WebSocketLike['onclose'] = null;
    onerror: WebSocketLike['onerror'] = null;
    private session: Session | null = null;

    constructor(_url: string) {
      setTimeout(() => {
        if (this.readyState !== CONNECTING) return;
        this.readyState = OPEN;
        this.session = openSession(hub, {
          send: (data) => setTimeout(() => this.readyState === OPEN && this.onmessage?.({ data }), 0),
          close: () => this.shutdown(),
        });
        this.onopen?.({});
      }, 0);
    }

    send(data: string): void {
      if (this.readyState !== OPEN) return;
      const session = this.session!;
      setTimeout(() => session.receive(data), 0);
    }

    close(): void {
      this.shutdown();
    }

    private shutdown(): void {
      if (this.readyState === CLOSED) return;
      this.readyState = CLOSED;
      this.session?.closed();
      setTimeout(() => this.onclose?.({}), 0);
    }
  };
}
