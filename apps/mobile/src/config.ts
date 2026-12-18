/**
 * Default game server address. 10.0.2.2 is the host machine as seen from the Android emulator;
 * on a real phone, enter your computer's LAN address (e.g. ws://192.168.1.20:8080/ws) on the home
 * screen, or set EXPO_PUBLIC_SERVER_URL before starting Expo.
 */
export const DEFAULT_SERVER_URL = process.env.EXPO_PUBLIC_SERVER_URL ?? 'ws://10.0.2.2:8080/ws';
