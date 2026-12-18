# Deckhouse: multiplayer card game platform design

Dec 18, 2026 · @Tae

## Overview

Deckhouse (working name) is one card-table app that hosts many classic card games, where friends join a table by link, by Bluetooth in the same room, or through a public server lobby. One shared rules engine runs every game, and one transport layer hides how players are connected, so adding a game never touches networking and adding a connection mode never touches rules.

**Goals**

- Start a game with friends in under 30 seconds: pick a game, share a link or a nearby code, play.
- Play with no internet: two to eight phones in a room over Bluetooth or local Wi-Fi.
- Six games at launch, with house-rule toggles per table.
- Fair play: no player can see another’s hand or stack the deck, in any connection mode.
- Drop-in bots to fill empty seats and replace disconnected players.

**Non-goals for v1**

- Real-money play or wagering of any kind.
- Ranked global ladders and tournaments (planned for a later phase).
- Voice chat; the app ships text chat and emoji reactions only.

## Game library

Six traditional games ship at launch, picked to cover trick-taking, melding and shedding so the engine is proven on all three families from day one.

| Game | Family | Players | Deck | Teams | Typical length | House-rule toggles |
| --- | --- | --- | --- | --- | --- | --- |
| Spades | Trick-taking, bidding | 4 (2-player variant) | 52 | 2 vs 2 | 20–40 min to 500 | Nil and blind nil, bag penalty, target score |
| Hearts | Trick-taking, avoidance | 4 (3–6 variants) | 52 | None | 15–25 min to 100 | Passing pattern, jack of diamonds, shoot-the-moon scoring |
| Euchre | Trick-taking, trump | 4 | 24 (9–A) | 2 vs 2 | 15–20 min to 10 | Stick the dealer, going alone, farmer’s hand |
| Rummy (Gin) | Melding | 2 | 52 | None | 10–20 min to 100 | Knock limit, big gin bonus, undercut bonus |
| Rummy 500 / Kalooki-style Rummy | Melding | 2–6 | 52 or 104 + jokers | None | 20–40 min | Jokers wild, discard-pile pickup depth, contracts per round |
| Crazy Eights | Shedding | 2–7 | 52 | None | 5–10 min | Draw-until-play, special cards (2 = draw two, Q = skip) |

**Next wave (phase 2):** Bridge (rubber and duplicate), Canasta, Cribbage, Pinochle, Oh Hell, Durak, Teen Patti and Callbreak for regional audiences.

Every game is a plugin that declares its deck, seats, teams, phases (deal, bid, pass, play, score) and legal-move function. A table’s host picks the game, the house rules and the target score before dealing; the choices are shown to every player in the lobby.

## Player experience

A game goes from idea to first card in four screens, and no account is needed to join: a guest picks a display name and an avatar.

1. **Home.** Pick a game tile, or tap Join and scan a QR code, type a 6-character table code, or choose a nearby table.
2. **Create table.** The host sets the game, house rules, target score, turn timer (off, 30 s, 60 s) and who may join (anyone with the link, nearby only, or public lobby).
3. **Invite.** One share sheet offers: copy link, QR code, nearby broadcast over Bluetooth, and “Fill with bots”.
4. **Lobby.** Players see seats around the table; partners in team games can swap seats. A ready check starts the deal when every seat is filled by a person or a bot.
5. **Play.** Hand at the bottom, table in the middle, opponents’ card counts and bids around the edge. Legal cards are lit and illegal ones dimmed; tapping a card plays it, dragging reorders the hand. A score pad slides up between hands.
6. **Game over.** Final scores, a hand-by-hand replay, and one-tap Rematch that keeps the same seats and settings.

**Social layer:** quick emoji reactions, short text chat (mutable per player), recent-players list, and a friends list once accounts exist. Spectators may watch a table with hands hidden unless the host allows open-hand teaching mode.

**Accessibility:** four-colour deck option, large-card mode, full screen-reader announcements of each play (“West plays queen of spades”), left-handed layout and no time pressure unless the host turns the timer on.

## Connectivity modes

The host picks how friends join when creating a table; the game itself plays identically in all three modes because only the transport underneath changes.

```mermaid
flowchart TB
    L["<b>Invite link</b><br/>URL, QR code or 6-char code<br/>Joins from anywhere online<br/>Web client: no install needed<br/><i>Hosted by: server (v1)<br/>or host phone via WebRTC (v1.1)</i>"]
    B["<b>Bluetooth / nearby</b><br/>Host broadcasts the table<br/>No internet needed<br/>BLE finds, local Wi-Fi plays<br/><i>Hosted by: host phone<br/>Up to 8 players in one room</i>"]
    S["<b>Central server lobby</b><br/>Public or private tables<br/>Matchmaking with strangers<br/>Survives any player leaving<br/><i>Hosted by: server<br/>Required for ranked play</i>"]
    T["<b>Same table, same rules engine, same game state in every mode</b>"]
    L --> T
    B --> T
    S --> T
```

*Three ways to join a table, one game underneath.*

Links suit remote friends, Bluetooth suits a kitchen table with no signal, and the server lobby suits strangers and ranked play.

|  | Invite link | Bluetooth / nearby | Central server lobby |
| --- | --- | --- | --- |
| Internet needed | Yes | No | Yes |
| Who holds the true game state | Server (v1); host phone (v1.1 P2P option) | Host phone | Server |
| Join by | URL, QR code, 6-character code | Nearby list, QR code | Browse lobby, quick match, code |
| Host leaves | Server: no effect; P2P: host migrates | Host migrates to next phone | No effect |
| Running cost to us | Low (server) or near zero (P2P, plus relay) | Zero | Highest |
| Ranked play | Server-hosted tables only | No | Yes |

Link format: `https://<domain>/t/K7Q2XM`. Codes are 6 characters from a 31-letter alphabet with no look-alikes (no 0/O, 1/I/L), about 890 million combinations, and expire after 30 minutes idle.

## Architecture

Every table has exactly one authority — the central server, or the host phone in link-P2P and Bluetooth modes — and it alone shuffles, deals and accepts moves; every other device only sends move intents and renders what it is told.

```mermaid
flowchart LR
    subgraph Device["Each player's device"]
        direction TB
        UI["<b>Table UI</b><br/>hand, table, lobby, score pad"]
        SC["<b>Session client</b><br/>own view of the game, instant feedback"]
        CE["<b>Rules engine (shared copy)</b><br/>lights legal cards, re-checks moves"]
        CT["<b>Transport adapter</b><br/>WebSocket, WebRTC or Bluetooth"]
        UI --- SC --- CE --- CT
    end
    subgraph Authority["Authority: server or host phone"]
        direction TB
        AE["<b>Rules engine + game plugins</b><br/>Spades, Hearts, Euchre, Rummy, ..."]
        TA["<b>Table authority</b><br/>shuffles, deals, validates, scores"]
        BO["<b>Bots</b><br/>fill empty seats, cover dropped players"]
        AT["<b>Transport adapter</b><br/>same interface in every mode"]
        AE --- TA --- BO --- AT
    end
    CT -- "move intents" --> AT
    AT -- "filtered state (own hand only)" --> CT
```

*Devices send moves; only the authority deals and decides.*

The same rules engine package runs on both sides: on the authority it decides, on each device it lights legal cards and re-checks moves to catch a faulty host.

**Transport interface.** Each connection mode implements four calls: `connect(tableCode)`, `send(message)`, `onMessage(handler)`, `onPeerLost(handler)`. The session and authority code above it never knows which mode is in use.

**State sync.** The authority keeps an append-only log of moves, each with a sequence number. It sends every player a filtered view (their own hand, public cards, counts, scores). A client that misses a sequence number asks for a snapshot. Messages are small JSON (under 1 KB per move), well within Bluetooth LE limits.

**Game plugin contract.** A game supplies `setup(players, rules)`, `legalMoves(state, seat)`, `applyMove(state, move)`, `viewFor(state, seat)`, `isHandOver(state)` and `score(state)`. All are pure functions, so the same move log replays identically for reconnects, replays and dispute checks.

## Fairness and security

Whoever is the authority (the server, or the host phone) deals; every other device receives only its own hand, so a modified client cannot read cards it was never sent.

| Threat | Server mode | Peer modes (link P2P, Bluetooth) |
| --- | --- | --- |
| Reading other hands | Server sends each player only their cards | Host sends each peer only their cards, encrypted per peer |
| Stacked or rigged deck | Server shuffles with a CSPRNG (Fisher–Yates) | Commit–reveal shuffle: every player contributes a random seed, the host commits to the hash of the deck order before the deal and reveals it at hand end so all clients verify it |
| Illegal moves | Server validates every move | Host validates; every client re-validates and flags a mismatch |
| Cheating host | Not applicable | Commit–reveal makes deck tampering detectable; hand peeking by the host is still possible, so P2P tables are labelled “friends” and never count toward ratings |
| Collusion between partners | Server-side pattern checks on ranked tables (phase 3) | Out of scope for casual play |
| Impersonation, spam | Accounts, rate limits, report and block | Table codes expire after 30 minutes of inactivity |

All traffic is TLS to the server or encrypted per session on local links (Bluetooth LE pairing plus a session key exchanged in the join handshake). Chat passes a profanity filter that each player can switch off for themselves.

## Reconnects, bots and edge cases

A dropped player never ends the game: their seat waits, then a bot plays it until they return.

- **Player drops.** The seat shows “reconnecting” for 60 seconds; after that a bot plays on their behalf. On return they get a full state snapshot and take the seat back at the next turn.
- **Host drops (peer modes).** Every client keeps the last signed state. The next player in seat order becomes host, and play resumes from the last confirmed move; hidden hands are re-sent from each player’s own copy.
- **Host migration to server.** If a link-based P2P table loses its host and every remaining player is online, the table can move to the central server in one tap.
- **App backgrounded.** Treated as a drop after 15 seconds; push notification “It’s your turn” on server tables.
- **Bots.** Three levels per game: Easy (random legal move), Normal (rule-based heuristics), Hard (Monte Carlo sampling of unseen hands). Bots run on whichever device is the authority, so they work offline.
- **Mixed versions.** The join handshake checks protocol and game-plugin versions; a mismatch prompts an update rather than risking desync.
- **Misdeal or stalled game.** Host can vote to redeal the current hand; three players agreeing ends a game early with current scores.

## Tech stack and roadmap

One TypeScript rules engine runs on phones, in the browser and on the server, so every mode plays by identical code.

| Layer | Choice | Why |
| --- | --- | --- |
| Client app | React Native (iOS, Android) + the same UI as a web app | One codebase; web build makes link joins work with no install |
| Rules engine | TypeScript package, pure functions, deterministic | Shared by client host, server and bots; easy to unit-test per game |
| Bluetooth / nearby | BLE for discovery and pairing; Wi-Fi Direct / Multipeer Connectivity for play when available | BLE alone carries a card game’s traffic, but local Wi-Fi is faster and longer-range |
| Link P2P | WebRTC data channels, with a small signalling service and TURN relay | Works through most home networks; falls back to relay when direct fails |
| Central server | Node.js game servers holding tables in memory, WebSockets to clients, Redis for table directory and pub/sub | Low latency, horizontal scale by table |
| Storage | Postgres for accounts, friends, stats, game history | Relational data, modest volume |
| Deep links | Universal Links / App Links, e.g. `/t/K7Q2XM` | Opens the app if installed, else the web client |

**Phases**

1. **Prototype:** rules engine with Spades and Crazy Eights, server mode only, bots at Easy.
2. **v1 launch:** all six games, link invites (server-hosted), Bluetooth/local play, guest play, Normal bots.
3. **v1.1:** link-based P2P with host migration, accounts and friends, game history and replays.
4. **Phase 3:** ranked server tables with ratings, tournaments, Hard bots, phase-2 games.

## Open questions

- [ ] Business model: free with cosmetic decks and table themes, a one-time premium unlock, or ads between games?
- [ ] Should v1 links default to server-hosted (simplest, fairest) and leave P2P links for v1.1, as the roadmap assumes?
- [ ] Which regional games make phase 2 first: Callbreak and Teen Patti (South Asia), Durak (Eastern Europe), or Bridge and Canasta (older Western players)?
- [ ] Maximum Bluetooth table size to support and test: 4 phones, or up to 8 for Rummy 500?
- [ ] Final product name, after a trademark search on “Deckhouse”.
