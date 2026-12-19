import type { NetLike } from '@mycards/host';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { NativeModules } from 'react-native';
import type { TcpSupport } from './tcp';

export type { TcpSupport } from './tcp';

/**
 * Raw TCP sockets come from react-native-tcp-socket, a native module. Expo Go does not include it,
 * so nearby play needs the installed app build (EAS or `expo run:android`).
 */
export function tcpSupport(): TcpSupport {
  if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient || !NativeModules.TcpSockets) {
    return { net: null, reason: 'Nearby play needs the installed MyCards app. It is not available in Expo Go.' };
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('react-native-tcp-socket');
  return { net: (mod.default ?? mod) as NetLike, reason: null };
}
