# MyCards

A multiplayer card-table app that hosts classic card games. Friends join a table with a code or an invite link, and bots fill any empty seat. The full product design is in [docs/game-design.md](docs/game-design.md) (Deckhouse is the working name used there).

## What's in version 0.1

This is the design's prototype phase: the shared rules engine, the central game server and an Android client.

| Part | Folder | What it does |
| --- | --- | --- |
| Rules engine | `packages/engine` | Spades and Crazy Eights as pure, deterministic game plugins; secure shuffling; bots |
| Protocol | `packages/protocol` | JSON messages between app and server, plus a client that reconnects and resumes its seat |
| Game server | `server` | Tables with 6-character codes, seats, host controls, bots, reconnect grace, chat; WebSocket at `/ws`, health at `/health` |
| Android app | `apps/mobile` | Expo / React Native app: create or join a table, lobby, Spades and Crazy Eights tables. Also runs in a browser |

**Games:** Spades (4 players, partners, nil, bags, to 500) and Crazy Eights (2–7 players, eights wild, to 100).

**How fairness works:** the server shuffles with a cryptographic RNG, deals, and checks every move. Each phone receives only its own hand.

**Not in this version:** Bluetooth and peer-to-peer play, accounts and friends, saved games, turn timers, the other launch games, and smarter bots. See the roadmap in the design doc.

## Run it

Requires Node.js 22 or newer.

```bash
npm install
npm run server          # game server on port 8080 (ws://<host>:8080/ws)
npm run mobile          # Expo dev server for the app
```

### On an Android phone

1. Install **Expo Go** from the Play Store.
2. Make sure the phone and your computer are on the same Wi-Fi network.
3. Run `npm run server` and `npm run mobile`, then scan the QR code with Expo Go.
4. In the app, open **Server settings** and enter `ws://<your computer's IP>:8080/ws`.
   To skip this step, start Expo with `EXPO_PUBLIC_SERVER_URL=ws://<IP>:8080/ws npm run mobile`.

On the Android emulator the default address, `ws://10.0.2.2:8080/ws`, already points at your computer.

Ask a friend to join: tap **Invite friends** in the lobby to share the code and a `mycards://t/CODE` link, which opens the app with the code filled in.

### Building an installable APK

- With an Expo account: `npx eas-cli build -p android --profile preview`.
- With the Android SDK installed locally: `cd apps/mobile && npx expo run:android --variant release`.

Release builds block unencrypted `ws://` traffic by default. Deploy the server behind TLS and use a `wss://` address.

### Deploy the server

```bash
npm run build                 # bundles everything into server/dist/server.js
PORT=8080 node server/dist/server.js
```

`server/dist/server.js` has no runtime dependencies. You can copy it to any machine with Node 22 and run it there.

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | 8080 | Listening port |
| `HOST` | 0.0.0.0 | Listening address |
| `BOT_DELAY_MS` | 700 | Pause before a bot plays |
| `HAND_PAUSE_MS` | 4000 | How long a hand's result shows before the next deal |
| `RECONNECT_GRACE_MS` | 60000 | How long a dropped player's seat waits before a bot covers it |

Tables live in memory: restarting the server ends every game in progress.

## Develop

```bash
npm test            # engine rules + server integration tests (real WebSockets)
npm run typecheck   # all packages and the app
```

Adding a game means writing one `GameDefinition` in `packages/engine/src/games/`: `setup`, `legalMoves`, `applyMove`, `viewFor`, `status`, `nextHand` and `botMove`. Register it in `GAMES` and give the app a table component for it. The server needs no changes.
