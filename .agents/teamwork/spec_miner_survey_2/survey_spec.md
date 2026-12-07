# GeoRush Complete System Specification & Architecture Survey

**Date**: 2026-11-12  
**Target Environment**: Deployed Worker (`https://georush.losers-lab.workers.dev/`) & Local Dev (`http://localhost:8787`)  
**Specification Sources**: 
- Authoritative Codebase (`client/`, `worker/`, `shared/`, `assets/`, `scripts/`)
- User Request & Context (`ORIGINAL_REQUEST.md`)
- Technical Research & Design Docs (`docs/research/discord-activities.md`, `docs/research/seterra-mechanics.md`, `docs/mappack-contract.md`, `ARCHITECTURE.md`)
- Unit & Live Network Test Suites (`tests/*.test.ts`, `tests/*.test.mjs`, `scripts/verify-room.mjs`)

---

## 1. Executive Summary & Product Architecture

GeoRush is a collaborative, real-time geography identification quiz designed primarily as a **Discord Activity** (embedded in voice channels/DMs via iframe / mobile webview) and secondarily as a standalone browser web application with room codes and solo practice. Inspired by Seterra and map-quiz genre mechanics, GeoRush converts solo geography speedruns into a cooperative social conversation engine where all players in a room hunt the same geographic feature simultaneously with live cursor presence, shared feedback, real-time attribution, and a "Who Carried" victory wheel.

### Architecture Topology
```
[Browser / Discord Activity iframe]
  │  Vite + TS + d3-geo + TopoJSON + @discord/embedded-app-sdk
  │  Static assets + /api/token + /api/health
  ▼
Cloudflare Worker (worker/src/index.ts)
  │
  ├──► GameRoom Durable Object (worker/src/room.ts)
  │      - One DO instance per active room (Discord instanceId or "open:CODE")
  │      - Hibernating WebSockets with zero-cost ping/pong auto-responder
  │      - Host-adjudicated verdict verification & persistent state storage
  │      - Periodic alarm: ghost-seat sweep (20m grace) & broker heartbeat (10m)
  │      - Nomination deadline alarm (15s democratic map roll)
  │
  └──► RoomBroker Durable Object (worker/src/broker.ts)
         - Singleton DO tracking global active rooms and capacity gate
         - Default free tier ceiling: 10 rooms (3M DO requests/mo)
         - Dynamic limit overrides via LIMITS_KV without redeployment
```

---

## 2. Features Discovered

| # | Category | Feature | Description | Inputs | Outputs | Error Behavior | Discovered Via |
|---|----------|---------|-------------|--------|---------|----------------|----------------|
| 1 | Mode | Solo Practice | In-browser single-player mode running locally without connecting to network relay | User clicks "Solo practice" on boot screen | Immediate entrance into lobby / map picker | Degrades gracefully; no remote sync needed | `client/src/main.ts`, `localConnection.ts` |
| 2 | Mode | Online Multiplayer (Browser) | Multi-user room created via 6-character human-transcribable room code | User clicks "Create online game" or enters code | URL updated with `?room=CODE`, connects to `open:CODE` DO | Code syntax validated; invalid codes rejected | `client/src/main.ts`, `shared/roomCodes.ts` |
| 3 | Mode | Online Multiplayer (Discord Activity) | Embedded multiplayer room inside Discord voice channel using shared `instanceId` | Discord client launches Activity iframe/webview | Auto-connects to `GameRoom` keyed by Discord `instanceId` | Handshake timeout (20s) falls back to guest solo | `client/src/main.ts`, `@discord/embedded-app-sdk` |
| 4 | Map Selection | Direct Host Map Selection | Room host clicks map pack card and hits "Start" | Host clicks pack in lobby list | Room transitions to `playing` with selected pack | Disabled for non-hosts; loads verified before launch | `client/src/ui/lobbyScreen.ts`, `worker/src/room.ts` |
| 5 | Map Selection | Random Map Roll (Host) | Host triggers random map from manifest with single click | Host clicks "🎲 Random map" button | Random pack selected from `PACK_MANIFEST` and started | None; pulls guaranteed valid pack from manifest | `client/src/ui/lobbyScreen.ts` |
| 6 | Map Selection | Democratic Map Nomination | Non-host and host players vote on packs; weighted random roll after 15s | Players click pack cards (`pack-vote`) | Avatar stack on cards, 15s countdown banner, roll animation | Vote for unknown pack rejected with `rejected` frame | `worker/src/room.ts`, `worker/src/vote-math.ts` |
| 7 | Map Selection | Instant Unanimous Map Roll | When 100% of room members vote on maps, countdown closes immediately | All players submit a `pack-vote` | `packVoteDeadline` resolves instantly; slot reveal triggered | If player leaves, unanimity re-evaluated immediately | `worker/src/room.ts`, `worker/src/vote-math.ts` |
| 8 | Map Selection | Map Reveal Animation | Slot-machine sweep across nominated packs decelerating onto the server-chosen winner | Inbound snapshot with `chosenPackId` | Visual sweeping highlight with rising pitch audio ticks, auto-starts after 700ms | 8s timeout auto-cleans stuck reveal if host AFKs | `client/src/ui/lobbyScreen.ts`, `client/src/audio/sfx.ts` |
| 9 | Round Engine | Deterministic Shuffled Order | Host generates seeded Fisher-Yates shuffle sent once on game start | `start { packId, order }` | Relay stores sequence, sends with start/welcome snapshots | Duplicate IDs or >1000 items rejected | `client/src/game/shuffle.ts`, `worker/src/room.ts` |
| 10 | Round Engine | Synchronized Shared Prompt | All players hunt identical target at index `orderIndex`; derived banner display | Current `target = order[orderIndex]` | Bottom HUD shows "Find [Region Name]", found count, elapsed clock | If no target, displays "…" | `client/src/ui/playScreen.ts`, `client/src/game/gameClient.ts` |
| 11 | Mechanics | Seterra-Style Hit Identification | Polygon hit testing via SVG elements; distinct from coordinate distance | Pointer click on map canvas | Resolves `data-region-id` via `document.elementFromPoint` | Click outside valid regions produces no action | `client/src/map/mapView.ts` |
| 12 | Mechanics | Micro-Region Click Halos | Invisible expanded hit area for small regions (`minDim < 26px`) | Map loaded | Fat-stroke hit element with stroke `(26 - minDim)*2 + 8`, capped at 90px | Screen cap stops extreme zoom from flooding viewport | `client/src/map/mapView.ts` |
| 13 | Mechanics | Micro-Region Static Enlargement | Small islands enlarged up to 4x about center with thinned borders in country packs | Pack load with geometry | Static SVG transform `scale(minDim)` and scaled stroke-width | Bounded to `TINY_MAX_SCALE = 4` | `client/src/map/mapView.ts` |
| 14 | Mechanics | Offshore Helper Circles | Seterra-style floating circles offshore with leader lines to centroid | Pack loaded with `helpers` array | Floating circles render with leader lines; clickable as target | Must reference valid `feature.id` | `client/src/map/mapView.ts`, `shared/mappack.ts` |
| 15 | Mechanics | Constant-Size Dot Packs | POI/monument packs counter-scale dots on zoom (`scale(1/k)`) | Viewport zoom changes | Dots retain constant on-screen size; dense clusters separate | Never shrinks below minimum interactive dot radius | `client/src/map/mapView.ts`, `shared/mappack.ts` |
| 16 | Mechanics | Interactive Region Name Flash | Clicking any region reveals its true name for 1100ms in prominent banner | Pointer click on feature | Name displayed in `click-label` div over map | Unknown feature produces no banner | `client/src/main.ts` |
| 17 | Mechanics | Local Duplicate Click Swallowing | Repeated clicks on already-found or already-ruled-out regions swallowed locally | Guess click on found/missed region | Acknowledged locally with miss flash; 0 network traffic | Prevents flooding relay or degrading accuracy | `client/src/game/gameClient.ts` |
| 18 | Mechanics | Miss-Streak Adaptive Hint | Dashed outline, SVG hint ring, and camera auto-zoom after 3 misses on same target | 3 misses recorded on `target` | Outline pulses, `hint-ring` rendered, camera zooms to target | Host can disable hint toggle before starting | `client/src/game/gameClient.ts`, `client/src/map/mapView.ts` |
| 19 | Mechanics | Live Peer Cursors | Real-time cursor coordinates and avatars of all room participants | Pointer move on map canvas | Throttled (150ms base + 50ms/seat) cursor frames relayed | Solo play drops all cursor transmission | `client/src/map/peerCursors.ts`, `worker/src/room.ts` |
| 20 | Adjudication | Host-Relay Verdict Protocol | Guesses echoed to host client; host evaluates and issues authoritative verdict | Relay echoes `{ guess, byPlayer }` | Host evaluates `featureId === target`, emits `{ verdict }` | Non-host verdicts rejected by relay | `client/src/game/gameClient.ts`, `worker/src/room.ts` |
| 21 | Scoring | Heat Map Color Coding | Regions tinted permanently upon discovery according to attempts needed | Correct verdict received | 0 misses: green (`heat-clean`); 1-2: yellow (`heat-warm`); 3+: red (`heat-hard`) | Survives rejoin via relay `snapshot.heat` | `client/src/map/mapView.ts`, `worker/src/room.ts` |
| 22 | Scoring | Finder Avatar Badges | Region centroid displays finder's avatar chip clipped to region polygon | Correct verdict received | Circle-clipped avatar icon rendered at region centroid | If no avatar, draws circle with player initial | `client/src/map/mapView.ts` |
| 23 | Scoring | Per-Player Scoreboard | Live tally of correct hits, misses, and accuracy ratio per player | Inbound verdicts | Scoreboard ranked by volume first (`correct`), broken by accuracy | Rejoining seat recovers score history | `client/src/ui/victoryScreen.ts`, `client/src/game/gameClient.ts` |
| 24 | Win State | Synchronized Carry Wheel | Spectacle wheel with slice size proportional to finds; identical spin across seats | Victory triggered | Deterministic spin using relay `wheelSeed`, crowns carried player | Refresh mid-victory re-crowns same winner | `client/src/ui/carryWheel.ts`, `worker/src/room.ts` |
| 25 | Win State | Personal Best Tracking | Fastest completion time per map pack saved to browser local storage | Round win stamped | Displays "⚡ New personal best!" or existing record | Private mode swallows storage errors | `client/src/ui/victoryScreen.ts` |
| 26 | Controls | Unanimous Return to Lobby | Non-hosts can vote to abort round or leave victory; unanimous vote returns room | Player clicks "Menu" button | Vote count displayed on button; resets room to lobby when all agree | Host can reset lobby unconditionally anytime | `client/src/ui/playScreen.ts`, `worker/src/room.ts` |
| 27 | Integration | Discord OAuth2 Handshake | Authorize & code exchange via embedded SDK with Worker backend | Activity boot in Discord iframe | Scopes: `identify`, `applications.commands`, `guilds.members.read` | Failure falls back to guest identity with toast | `client/src/main.ts`, `worker/src/token.ts` |
| 28 | Integration | Discord Guild Member Identity | Fetches guild nickname and server-specific avatar when launched inside a server | Authenticated token + `sdk.guildId` | Uses guild nickname and guild avatar in UI & cursors | Falls back to global Discord username/avatar | `client/src/main.ts` |
| 29 | Integration | Sanctioned External Links | External GitHub and Discord invite links opened via Discord SDK command | User clicks external link button | Invokes `sdk.commands.openExternalLink({ url })` | Standard `window.open` blocked by iframe sandbox | `client/src/ui/linkButtons.ts`, `client/src/main.ts` |
| 30 | Integration | Activity Instance Verification | Worker verifies Discord room IDs against Discord Bot API | Inbound WS upgrade on Discord room | Calls `/applications/{id}/activity-instances/{roomId}` | 404 closed with code 4004; network errors fail open | `worker/src/instances.ts` |
| 31 | Audio | Synthesized WebAudio SFX | Procedural audio effects without external MP3/WAV assets | Game events | Distinct chimes for correct (660Hz+880Hz), miss (150Hz), roll tick, and win fanfare | Persists mute preference in `localStorage` | `client/src/audio/sfx.ts` |
| 32 | Animation | Canvas Confetti | Celebratory particle shower upon map clearance | Round victory | 140 colored confetti pieces showering canvas for 3.2s | Automatically disabled if `prefers-reduced-motion` | `client/src/ui/confetti.ts` |

---

## 3. Edge Cases & Resilience

| # | Feature / Boundary | Input / Condition | Observed Behavior | Handled By |
|---|--------------------|-------------------|-------------------|------------|
| 1 | Room Admission | Non-existent or malformed room code | Rejected at HTTP/WS upgrade with code 4004 (`invalid-room`) | `worker/src/roomIds.ts` |
| 2 | Room Admission | Discord instance ID spoofing / foreign ID | Checked against Discord API; 404 closed with code 4004 (`unknown-instance`) | `worker/src/instances.ts` |
| 3 | Room Admission | Roster ceiling reached (30 players) | Socket upgrade rejected with code 4003 (`room-full`). Returning players permitted | `worker/src/room.ts` |
| 4 | Room Admission | Cloudflare capacity ceiling reached | Socket upgrade rejected with code 4002 (`capacity`). Rejoining players permitted | `worker/src/broker.ts` |
| 5 | Connection | Hello frame not sent within 30 seconds | Server socket closed with code 4001 (`hello-timeout`) | `worker/src/room.ts` |
| 6 | Connection | Mid-game network disconnect | Client initiates exponential backoff reconnect (up to 6 attempts: 1s, 2s, 4s, 8s, 16s, 32s) | `client/src/main.ts` |
| 7 | Connection | Fatal close codes (1000, 4001, 4002, 4003, 4004) | Non-retryable; client halts reconnection and gracefully degrades to solo practice | `client/src/main.ts` |
| 8 | Disconnect | Ghost seat (app killed, no close frame) | Durable Object alarm checks liveness; evicted after 20-minute grace window | `worker/src/ghost-sweep.ts` |
| 9 | Disconnect | Host disconnects mid-round | Relay promotes first remaining player (`players[0]`) to host, broadcasts `host` frame | `worker/src/room.ts` |
| 10 | Disconnect | Host refreshes browser / reconnects | Refreshed host reclaims host status via `lastHostId` (lobby) or `roundHostId` (game) | `worker/src/room.ts` |
| 11 | Disconnect | Last player leaves room | `teardown()` triggers: all storage deleted, alarm cancelled, room released from broker | `worker/src/room.ts` |
| 12 | Network | Flood of inbound non-cursor messages | Sliding bucket drops messages exceeding 25 per 1-second window per seat | `worker/src/room.ts` |
| 13 | Network | Cursor flood in large voice call | Sender floor 150ms + 50ms per participant; solo rooms drop cursors completely | `worker/src/room.ts` |
| 14 | Gameplay | Simultaneous click race on last feature | Duplicate correct verdict acknowledged with green flash but scored only once | `client/src/game/gameClient.ts` |
| 15 | Gameplay | Repeated clicks on same wrong region | Swallowed locally on second attempt; flashes miss without sending message or penalizing | `client/src/game/gameClient.ts` |
| 16 | Gameplay | Host submits unearned win | Relay validates `found.length >= order.length`; rejects bogus win with `rejected` frame | `worker/src/room.ts` |
| 17 | Gameplay | Host submits duplicate or invalid advance | Relay verifies index is strictly monotonic (`index > current`) and within bounds | `worker/src/room.ts` |
| 18 | Map Voting | Solo player nominates pack in lobby | Kept as pre-selection without countdown window until second player joins | `worker/src/room.ts` |
| 19 | Map Voting | All participants vote before 15s deadline | Unanimity detected; countdown bypassed and roll triggered immediately | `worker/src/room.ts` |
| 20 | Map Voting | Voter disconnects during countdown | Leaver's vote removed; remaining votes re-evaluated for instant unanimity | `worker/src/room.ts` |
| 21 | Map Voting | Client throttled in background tab | Relay's own DO alarm resolves roll at deadline; client nudges are advisory | `worker/src/room.ts` |
| 22 | Camera | Extreme zoom on map | Max zoom clamped to 12x; hit halo capped to 90px; pan clamped to retain ≥25% visible | `client/src/map/mapView.ts` |
| 23 | Viewport | Mobile portrait orientation | Initial camera auto-scales to fill letterbox width up to 1.8x rather than thin strip | `client/src/map/mapView.ts` |
| 24 | Rejoin | Player joins mid-round in progress | Relay sends full `RoomSnapshot` (found IDs, heat, tallies, target); toast informs player | `client/src/main.ts` |
| 25 | Rejoin | Player refreshes mid-victory screen | Snapshot carries persisted `wheelSeed`; wheel crowns identical winner | `tests/game-client.test.ts` |

---

## 4. In-Depth Specification by Assigned Category

### 4.1. Game Modes & Rules
1. **Single-Player vs. Multiplayer Flows**:
   - **Single-Player (Solo Practice)**:
     - Implemented by `LocalConnection` (`client/src/net/localConnection.ts`).
     - Loopback architecture: Client dispatches `ClientMessage` into an in-memory `LocalRoom` state machine that immediately emits `ServerMessage` back to `GameClient`.
     - Solo players are permanently host (`hostId === playerId`).
     - Peer cursors are completely omitted.
     - Unanimous votes (`vote-lobby`) resolve instantly.
     - Map nominations do not trigger a rolling timer; player directly clicks Start.
     - Fast, fully functional offline or disconnected from servers.
   - **Multiplayer (Live Room)**:
     - Implemented by `SocketConnection` (`client/src/net/socketConnection.ts`) connecting via WebSocket to Cloudflare Worker `GameRoom` Durable Object.
     - Full state synchronization, democratic map voting, peer cursors, host adjudication, shared tallies, and victory carry wheel.

2. **Rounds & Progression**:
   - Round initialization: Host selects pack (or democratic roll selects pack) and clicks Start.
   - Host generates a deterministically shuffled order of all feature IDs using seeded Fisher-Yates (`seededShuffle` in `shuffle.ts`).
   - The sequence is sent via `start { packId, order, hints }`.
   - The relay persists `room.order`, sets `orderIndex = 0`, sets `room.phase = "playing"`, stamps `room.startedAt = Date.now()`, and broadcasts `snapshot` with the full order.
   - Subsequent routine snapshots **omit** the order array to minimize network egress.
   - Target prompt: `target` is derived as `order[orderIndex]`. All players see the exact same prompt simultaneously.
   - Progression: When a correct verdict is reached, if `found.length < order.length`, host sends `{ t: "advance", index: orderIndex + 1 }`.
   - When `found.length >= order.length`, host sends `{ t: "win", seconds, guesses }`.

3. **Map Click / Identification Mechanics (Seterra-Style)**:
   - **Pure Region Identification (Not coordinate distance)**: GeoRush does not calculate distance deltas to coordinates (unlike GeoGuessr). It tests SVG element boundaries.
   - Hit testing: `regionIdAtPoint(clientX, clientY)` invokes `document.elementFromPoint`, checking for the nearest element with `[data-region-id]`.
   - **Hit-Area Halos**: For features with small bounding dimensions (`minDim < 26px`), an invisible SVG path (`hit-area`) is appended with stroke width `(26 - minDim)*2 + 8`, capped at `HALO_MAX_SCREEN_PX = 90px`.
   - **Centroid Enlargement**: In country packs, micro-islands are visually scaled about their center by `Math.min(4, 26 / minDim)` with stroke width proportionally reduced, making them clearly visible and clickable.
   - **Helper Circles**: Shipped packs include `helpers` (anchor point offshore + leader line to region centroid hint). Clicking either the polygon or the offshore circle registers as the region.
   - **Dot Packs (`dotPack: true`)**: For monument and landmark packs (e.g. `world-landmarks`, `eu4-great-projects`), dots are counter-scaled when zooming (`scale(1 / k)`), keeping their visual radius constant on screen so dense clusters separate when zooming in.
   - **Feedback**:
     - On click: Immediate neutral press feedback (260ms) and clicked region name flashes in `click-label` for 1100ms.
     - Correct: Green pop animation (420ms) and high two-tone chime (660Hz -> 880Hz).
     - Incorrect: Red flash animation (700ms) and low buzzer (150Hz).
     - Duplicate clicks on already solved or already ruled-out regions are swallowed client-side to prevent spamming.

4. **Timers & Hints**:
   - Elapsed timer: Starts at `startedAt`. Synchronized with server clock via `serverNow` offset. Client ticks every 500ms.
   - Miss-Streak Hint: If enabled by host (`hintsEnabled`), when `missesByTarget.get(target) >= 3`:
     - Target region path receives `.hint` class (pulsing dashed outline).
     - Tiny targets spawn a pulsating SVG `hint-ring` at their centroid.
     - Camera gently pans and auto-zooms to the region (`zoomToRegion`, max 5x) if player has not manually panned.

---

### 4.2. Multiplayer & Synchronization
1. **Room Identifiers & Namespaces**:
   - **Discord Namespace**: Raw unguessable Discord instance ID string (up to 128 chars). Verified against Discord REST API with bot token (`DISCORD_BOT_TOKEN`).
   - **Browser Namespace**: `open:<6-char-code>`. Alphabet: `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (32 characters; excludes ambiguous 0, 1, I, L, O).
   - Strict namespace separation: Discord embeds cannot join `open:` rooms; browser clients cannot join Discord rooms without an authentic instance ID.

2. **Lobby State & Host Controls**:
   - Lobby roster: Displays all players with Discord avatar or initial, name, and host crown (`♛`).
   - Browser room code displayed as `#ABCDEF ⧉` (copies full URL to clipboard).
   - Host permissions: Only `hostId` can send `start`, `lobby`, `advance`, `verdict`, `win`. Non-host attempts receive `{ t: "rejected", reason: "not-host" }`.
   - Host migration: If host leaves, relay promotes `players[0]` to host. If previous host refreshes, they reclaim host status on rejoin.

3. **Democratic Map Roll System**:
   - Any player can nominate a map pack (`pack-vote`).
   - Solo player: nomination is a pre-selection without a timer.
   - 2+ players: First nomination starts a 15-second countdown (`PACK_VOTE_WINDOW_MS = 15_000`).
   - Avatar stack renders on each pack card showing voters.
   - Instant resolution: If all players vote, countdown closes immediately.
   - Roll math (`pickTicket` in `vote-math.ts`): Each vote is a ticket in an array. A pseudorandom float `[0, 1)` selects the ticket. A map with 3 votes is 3x more likely to win than a map with 1 vote.
   - Reveal animation: Slot-machine sweep across candidates with decelerating step timing and pitch-rising ticks (`sfx.tick`), landing cleanly on the server-selected winner. Auto-starts 700ms after landing.

4. **Real-Time Wire Protocol**:
   - WebSocket JSON messages defined in `shared/protocol.ts`:
     - **Client -> Server**:
       - `hello`: `{ t: "hello", name, avatar }`
       - `ping`: `{ t: "ping" }`
       - `start`: `{ t: "start", packId, order, hints }`
       - `guess`: `{ t: "guess", featureId }`
       - `verdict`: `{ t: "verdict", outcome: { featureId, byPlayer, correct, remaining } }`
       - `advance`: `{ t: "advance", index }`
       - `win`: `{ t: "win", seconds, guesses }`
       - `lobby`: `{ t: "lobby" }`
       - `vote-lobby`: `{ t: "vote-lobby" }`
       - `pack-vote`: `{ t: "pack-vote", packId }`
       - `pack-vote-resolve`: `{ t: "pack-vote-resolve" }`
       - `cursor`: `{ t: "cursor", x, y }`
     - **Server -> Client**:
       - `welcome`: `{ t: "welcome", you, snapshot }`
       - `snapshot`: `{ t: "snapshot", snapshot }`
       - `host`: `{ t: "host", hostId }`
       - `guess`: `{ t: "guess", featureId, byPlayer }`
       - `verdict`: `{ t: "verdict", outcome }`
       - `win`: `{ t: "win", seconds, guesses, wheelSeed }`
       - `cursor`: `{ t: "cursor", byPlayer, x, y }`
       - `rejected`: `{ t: "rejected", reason }`
       - `pong`: `{ t: "pong" }`
   - **Hibernation Auto-Response**:
     - `PING_MESSAGE` and `PONG_MESSAGE` registered with `ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(...))`. Keepalives answered automatically at the edge without waking the Durable Object.

5. **Guess & Score Broadcast Pipeline**:
   ```
   [Player Click]
         │
         ▼
     client.guess(id)  (checks if already found/missed)
         │
         ▼
     Client sends { t: "guess", featureId }
         │
         ▼
     Relay broadcasts { t: "guess", featureId, byPlayer }
         │
         ├──► Guesser client displays press feedback & region name banner
         │
         └──► Host Client receives guess, runs adjudicate(byPlayer, featureId):
                - checks: is featureId === target?
                - checks: was featureId already solved?
                - sends { t: "verdict", outcome }
                     │
                     ▼
                 Relay verifies verdict:
                   - verifies player exists
                   - updates room.found, room.tallies, room.heat, room.foundBy
                   - broadcasts { t: "verdict", outcome }
                         │
                         ├──► All clients flash green/red, play sfx, update ticker
                         │
                         └──► Host client advances index or triggers win:
                                - if found.length < order.length: sends { t: "advance", index }
                                - if found.length >= order.length: sends { t: "win", seconds, guesses }
   ```

---

### 4.3. Scoring & Win Conditions
1. **Formulas & Metrics**:
   - Accuracy Percentage: `Math.round((correct / (correct + misses)) * 100)%`.
   - Region Heat Map: Tracked in `room.heat[featureId]` by counting wrong guesses submitted while that feature was the active target:
     - 0 wrong clicks: `heat-clean` (green fill).
     - 1-2 wrong clicks: `heat-warm` (yellow/orange fill).
     - 3+ wrong clicks: `heat-hard` (red fill).
   - Finder Attribution: Tracked in `room.foundBy[featureId] = byPlayer`. Centroid of solved region renders finder's circular avatar chip clipped to the region polygon.

2. **Leaderboard & Ranking**:
   - Displayed in Victory Screen (`client/src/ui/victoryScreen.ts`).
   - Ranking logic:
     ```ts
     ranked = state.scoreboard.sort((a, b) =>
       b.row.correct - a.row.correct ||
       (b.row.correct / (b.row.correct + b.row.misses)) -
       (a.row.correct / (a.row.correct + a.row.misses))
     );
     ```
     - Primary sort: Total correct regions found (`correct` count - volume first).
     - Tie-breaker: Accuracy percentage (`correct / attempts`).
   - Displays avatar, name, `X/total found`, and accuracy percentage.

3. **Victory Screen & "Who Carried" Wheel**:
   - Headline metrics: Total Time (stamped by server), Guesses (total attempts), Team Accuracy (%).
   - Personal Best: Stored in `localStorage` as `georush:best:<packId>`. Compares server finish time against stored best, displays `⚡ New personal best — MM:SS!` if beaten.
   - Confetti: Full-screen canvas particle shower (140 brand-colored confetti pieces, 3.2s duration, self-cleaning, disabled if reduced motion requested).
   - **The Carry Wheel**:
     - Visual SVG pie wheel divided into slices for all participating players.
     - Slice angle is proportional to player's correct finds, with a minimum 9% slice clamped for zero-find players so no one is excluded.
     - Deterministic synchronized spin: Relay rolls `wheelSeed = crypto.getRandomValues(new Uint32Array(1))[0]`. Client seeds a `mulberry32` PRNG. Wheel executes 4 full rotations (3800ms easing) and lands exactly on the deterministic winner on every screen simultaneously.

---

### 4.4. Edge Cases & State Transitions
1. **Reconnection & Disconnection**:
   - Client detects unexpected socket closure, runs `handleLinkLost`.
   - Exponential backoff: `RECONNECT_BASE_MS * 2 ** (attempt - 1)` (1s, 2s, 4s, 8s, 16s, 32s).
   - Reconnect notice displayed: `Connection lost — reconnecting (X/6)…`.
   - If fatal close code (1000, 4001, 4002, 4003, 4004) or 6 attempts exhausted, degrades gracefully to local solo room: `Couldn't stay in the room (reason) — playing solo`.
   - Rejoin state recovery: Relay immediately sends `welcome` containing complete snapshot: `players`, `phase`, `packId`, `order` (carried forward), `orderIndex`, `found`, `heat`, `tallies`, `foundBy`, `wheelSeed`. Rejoined player seamlessly resumes with zero state loss. Mid-round joiner receives a toast: `Joined a round in progress — jump in`.

2. **Host Failover & Crown Reclaim**:
   - If host disconnects, relay assigns `hostId = room.players[0].id` and emits `host` message.
   - If former host refreshes page, new socket connects with same `playerId`. Reclaiming logic checks `lastHostId` (in lobby) or `roundHostId` (in game), automatically re-assigning host back to original owner.

3. **Ghost Seats & Capacity Limits**:
   - Grace period: `GHOST_GRACE_MS = 20 * 60_000` (20 minutes).
   - DO alarm wakes periodically (`ALARM_INTERVAL_MS = 10 minutes`).
   - Executes `planGhostSweep`: seats with no active WebSocket connection whose `lastSeenAt < now - GHOST_GRACE_MS` are evicted, freeing slots.
   - Room max participants: 30 players (`MAX_PARTICIPANTS = 30`). Beyond 30, non-returning upgrades rejected with code 4003 (`room-full`).

4. **Rate Limiting & Safety**:
   - Non-cursor messages: Sliding 1000ms window, maximum 25 messages per player (`MESSAGE_BURST_LIMIT = 25`). Excess messages dropped.
   - Cursor updates: Throttled to 150ms minimum, scaled by `50ms * seatCount`. Dropped if 1 or 0 sockets in room.
   - Order validation: Maximum order length 1000 entries, max feature ID 64 chars, duplicate entries rejected.

---

### 4.5. Discord Activity Integration
1. **Embedded App SDK**:
   - Package: `@discord/embedded-app-sdk` v2.5.0 in `client/package.json`.
   - Environment: Detected via `window.self !== window.top` (iframe) OR `/discord/i.test(navigator.userAgent)` (Discord mobile webview).
   - Client ID: Injected at build time via `VITE_DISCORD_CLIENT_ID`.

2. **Authentication & Handshake Flow**:
   ```
   [Activity Launch inside Discord]
         │
         ▼
     new DiscordSDK(CLIENT_ID)
         │
         ▼
     Promise.race([sdk.ready(), 20s timeout])
         │
         ▼
     sdk.commands.authorize({
       client_id: CLIENT_ID,
       response_type: "code",
       scope: ["identify", "applications.commands", "guilds.members.read"],
       prompt: "none"
     })
         │
         ▼
     POST /api/token { code } -> Worker
         │
         ▼
     Worker exchanges with https://discord.com/api/oauth2/token
     using DISCORD_CLIENT_ID + DISCORD_CLIENT_SECRET
         │
         ▼
     Worker returns { access_token }
         │
         ▼
     sdk.commands.authenticate({ access_token })
         │
         ▼
     User profile resolved (id, username, global_name, avatar)
         │
         ▼
     If sdk.guildId present:
       fetch https://discord.com/api/users/@me/guilds/{guildId}/member
       Resolves member.nick and member.avatar (server identity)
         │
         ▼
     Room connected via sdk.instanceId
   ```

3. **External Link Handling**:
   - Standard browser `target="_blank"` anchor tags fail inside Discord Activity iframes due to sandbox restrictions.
   - Handled via `setExternalLinkOpener`: invokes `sdk.commands.openExternalLink({ url })`.
   - Used for GitHub repository link and Discord Server Invite buttons.

4. **Server-Side Instance Verification**:
   - Worker checks whether connecting `roomId` corresponds to an active Discord activity instance.
   - Calls `https://discord.com/api/applications/{DISCORD_CLIENT_ID}/activity-instances/{roomId}` using `DISCORD_BOT_TOKEN`.
   - Caches positive verifications for 60 seconds (`POSITIVE_CACHE_TTL_MS = 60_000`).
   - If Discord returns 404, connection rejected with code 4004 (`unknown-instance`).
   - If bot token is not configured or network error occurs, fails open to guarantee game availability.

---

## 5. Map Packs & Content Manifest

All map packs are stored as pre-projected TopoJSON and companion contract JSON metadata in `assets/mappacks/`, listed in `shared/pack-manifest.ts`:

| Pack ID | Display Name | Group | Feature Count | Projection Kind | Key Features & Notes |
|---------|--------------|-------|---------------|-----------------|----------------------|
| `us-states` | US States | USA | 51 | `albers-usa-preprojected` | 50 US States + DC; offshore helpers for DC, MD, DE, RI |
| `europe` | Europe | Countries | 47 | `conic-conformal-preprojected` | Portugal to Russia; microstate helpers (Malta, Monaco, etc.) |
| `asia` | Asia | Countries | 49 | `conic-conformal-preprojected` | Mediterranean to Pacific; Singapore, Bahrain, Maldives helpers |
| `south-america` | South America | Countries | 12 | `conic-conformal-preprojected` | Caribbean coast to Cape Horn |
| `africa` | Africa | Countries | 56 | `conic-conformal-preprojected` | Maghreb to Madagascar; island helpers (Seychelles, Mauritius, etc.) |
| `north-america` | North America | Countries | 24 | `conic-conformal-preprojected` | 23 countries + Greenland; Caribbean island helpers |
| `oceania` | Oceania | Countries | 23 | `mercator-preprojected` | Pacific nations/islands; Tuvalu, Nauru, Kiribati helpers |
| `continents` | Continents | World | 7 | `equirectangular-geo` | 7 world continents on one global frame |
| `oceans` | Oceans | World | 5 | `equirectangular-geo` | 5 world oceans |
| `world-landmarks` | World Landmarks | World | 46 | `equirectangular-geo` | Dot pack (`dotPack: true`); counter-scaling dots on zoom |
| `eu4-great-projects`| Great Projects (EU4) | World | 70+ | `equirectangular-geo` | Dot pack (`dotPack: true`); EU4 historical monuments |

---

## 6. Verification Evidence Summary

- **Unit Tests**: 44 tests in `tests/*.test.ts` and `tests/*.test.mjs` pass cleanly (duration ~292ms). Tested areas: answer normalization, gameClient scoring/hints/reconnects, ghost seat eviction, map pack contract validation, room code validation, seed shuffle determinism, and democratic vote math.
- **Live Wire Verification**: `scripts/verify-room.mjs` executed against the live deployed worker (`wss://georush.losers-lab.workers.dev/api/room`). Verified live:
  - Canary room recovery to clean picker
  - Solo nomination sitting windowless
  - Second seat arrival triggering countdown
  - Cross-seat pack nomination broadcast
  - Full participation instant roll
  - Abandoned round returning to clean picker
  - Refusal of premature roll nudges
  - Server alarm rolling map at deadline without client nudges
  - Silent absorption of vote-lobby in lobby phase
  - Refusal of fake Discord instance IDs with code 4004 (`unknown-instance`)
- **Map View Browser Tests**: Documented in `scripts/verify-mapview.mjs` asserting all 11 map packs render exact feature counts, camera bounds, and portrait initial camera scaling.
