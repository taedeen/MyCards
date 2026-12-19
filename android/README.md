# MyCards for Android (native)

A native Android app for MyCards, written in Java with the Android framework's own views. It has no
cross-platform layer and one library (OkHttp, for the game server's WebSocket). It plays the same games, over the
same protocol, as the Expo app in `apps/mobile`, and it plays with it: a phone running either app can host a
nearby table that phones running the other app join.

- **Online:** tables on the game server (`server/`), over `ws://` or `wss://`.
- **Offline:** Spades or Crazy Eights against bots, with no network at all.
- **Nearby:** one phone hosts and the others join over the same Wi-Fi or the host's hotspot, with no internet
  and no server. The host shows its address (for example `192.168.43.1`) and the table code.

Android 5.1 (API 22) and later, phones and tablets.

## How it is built

| Folder | What it is |
| --- | --- |
| `engine/` | Spades and Crazy Eights, ported move for move from `packages/engine`. Views are the same JSON the server sends, so the screens read a table the same way whoever hosts it |
| `host/` | The table host (`Hub`), ported from `packages/host`: seats, bots, reconnect grace, rematch. `LanHost` serves nearby players on TCP port 8642; `LocalTransport` connects this phone's own seat |
| `net/` | Protocol v1, the reconnecting `GameClient`, and its transports: WebSocket (server), TCP (nearby host), local (this phone) |
| `ui/` | One activity whose views are built in code: home (Online, Offline, Nearby), lobby, and the two game tables |

The hub and the client run on the main thread. Sockets do their blocking work on their own threads and hand
what they read to it, so nothing touches the network from the main thread.

## Build

The **Native Android app** workflow (`.github/workflows/android.yml`) runs on every push that changes `android/`:
unit tests, lint, then an APK you can download from the run's artifacts. Push a tag such as `android-v0.1.0` to
attach the APK to a GitHub release.

Locally, with the Android SDK (or Android Studio):

```bash
cd android
./gradlew testDebugUnitTest     # rules, hub, and nearby play over real sockets
./gradlew lintDebug             # fails on any call that Android 5.1 doesn't have
./gradlew assembleDebug         # app/build/outputs/apk/debug/app-debug.apk
```

### Signed releases

Without a key the workflow builds a debug APK. To sign release builds, add these repository secrets
(Settings → Secrets and variables → Actions):

| Secret | What |
| --- | --- |
| `ANDROID_SIGNING_KEY` | The keystore file, base64-encoded (`base64 -w0 mycards.jks`) |
| `ANDROID_KEYSTORE_PASSWORD` | The keystore's password |
| `ANDROID_KEY_ALIAS` | The key's alias |
| `ANDROID_KEY_PASSWORD` | The key's password |

### The default game server

The Online tab starts with `ws://10.0.2.2:8080/ws`, which on the emulator is your computer. To build in your own
server, set the repository **variable** `MYCARDS_SERVER_URL` (for example `wss://cards.example.com/ws`). Players can
still change it under **Server settings**.

## Notes

- The app id is `com.mycards.android`, so it installs alongside the Expo app (`com.mycards.app`).
- Both apps open `mycards://t/CODE` invite links; with both installed, Android asks which to use.
- A phone hosting nearby play must stay in the app: Android may stop an app in the background, and the table ends
  with it. Leaving the table, or closing the app, ends the game for everyone at it.
- Plain `ws://` is allowed (`res/xml/network_security_config.xml`) because a game server on the local network
  rarely has a certificate. Use `wss://` for a server on the internet.
