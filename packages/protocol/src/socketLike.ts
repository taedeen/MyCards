/** The part of the WebSocket interface GameClient uses; local transports implement it too. */
export interface WebSocketLike {
  readonly readyState: number;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: unknown) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  send(data: string): void;
  close(): void;
}

export type WebSocketFactory = new (url: string) => WebSocketLike;

export const CONNECTING = 0;
export const OPEN = 1;
export const CLOSED = 3;
