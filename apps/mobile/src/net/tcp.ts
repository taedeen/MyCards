import type { NetLike } from '@mycards/host';

export interface TcpSupport {
  net: NetLike | null;
  /** Why nearby play is unavailable, if it is. */
  reason: string | null;
}

/** Web build: browsers cannot open raw TCP sockets, so nearby play is Android-only. */
export function tcpSupport(): TcpSupport {
  return { net: null, reason: 'Nearby play works in the Android app, not in a browser.' };
}
