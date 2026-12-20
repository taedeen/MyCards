import { getRandomValues } from 'expo-crypto';

// Hermes (Android) has no Web Crypto. Hosting a table on the phone (offline or nearby play)
// shuffles with crypto.getRandomValues, so supply it before anything else loads.
const g = globalThis as { crypto?: { getRandomValues?: unknown } };
if (!g.crypto?.getRandomValues) {
  g.crypto = { ...(g.crypto ?? {}), getRandomValues };
}
