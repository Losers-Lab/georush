# Handoff Report — GeoRush Specification Mining

**Date**: 2026-11-12T05:50:00Z  
**Agent**: Gameplay Mechanics & Specification Miner (`spec_miner_survey_2`)  
**Parent Conversation ID**: `4772057b-9c76-4215-a658-6a0916d2a844`  
**Deliverable**: `c:\Users\arham\programs\georush\.agents\teamwork\spec_miner_survey_2\survey_spec.md`  

---

## 1. Observation

Direct observations from codebase inspection, tests, and live network probes:

- **User Request & Requirements**:
  - `ORIGINAL_REQUEST.md:42-50`: "1) This is primarily a Discord game (Discord Activity). 2) This is inspired by Seterra, though we don't have to strictly adhere to Seterra's mechanics/format."
- **Wire Contract**:
  - `shared/protocol.ts:10-51`: `RoomSnapshot` contains `hostId`, `players`, `phase: "lobby" | "playing" | "victory"`, `packId`, `order?`, `orderIndex`, `found`, `heat`, `tallies`, `foundBy`, `lobbyVotes`, `packVotes`, `packVoteDeadline`, `chosenPackId`, `hintsEnabled`, `wheelSeed`, `target`, `startedAt`, `serverNow`.
  - `shared/protocol.ts:105-108`: Close codes `CLOSE_CAPACITY = 4002`, `CLOSE_ROOM_FULL = 4003`, `CLOSE_HELLO_TIMEOUT = 4001`, `CLOSE_UNVERIFIED = 4004`.
- **Discord Integration & Identity**:
  - `client/package.json:12`: `"@discord/embedded-app-sdk": "^2.5.0"`.
  - `client/src/main.ts:148-188`: SDK initialized with `new DiscordSDK(CLIENT_ID)`, handshake `sdk.ready()`, authorization `sdk.commands.authorize({ scope: ["identify", "applications.commands", "guilds.members.read"] })`, token exchange via `/api/token`, authentication `sdk.commands.authenticate({ access_token })`. External links routed via `sdk.commands.openExternalLink`.
  - `worker/src/token.ts:13-22`: POST `/api/token` exchanges code with `https://discord.com/api/oauth2/token`.
  - `worker/src/instances.ts:28-54`: Confirms Discord `roomId` via `https://discord.com/api/applications/${env.DISCORD_CLIENT_ID}/activity-instances/${roomId}` using `DISCORD_BOT_TOKEN`.
- **Map Identification Mechanics**:
  - `client/src/map/mapView.ts:12-32`: `HIT_MIN_UNITS = 26`, `TINY_MAX_SCALE = 4`, `HALO_MAX_SCREEN_PX = 90`. Micro-regions have an invisible fat-stroke halo with stroke `(26 - minDim)*2 + 8` px.
  - `client/src/map/mapView.ts:562-605`: Seterra-style floating helpers with leader lines to centroid for small regions.
  - `client/src/map/mapView.ts:1004-1049`: Dot packs (`dotPack: true`) counter-scale dots on zoom (`scale(1 / k)`) so dense clusters separate.
  - `client/src/map/mapView.ts:1142-1145`: Hit testing resolves region ID via `document.elementFromPoint(clientX, clientY)?.closest("[data-region-id]")`.
- **Multiplayer State Machine & Adjudication**:
  - `client/src/game/gameClient.ts:403-437`: Host client adjudicates incoming guesses: checks `featureId === target` and emits authoritative `{ t: "verdict", outcome }`.
  - `worker/src/room.ts:533-595`: Relay verifies verdicts from host, records tallies, updates heat, and fans out verdict.
  - `worker/src/room.ts:21-55`: `MAX_PARTICIPANTS = 30`, `HELLO_TIMEOUT_MS = 30_000`, `ALARM_INTERVAL_MS = 10 * 60_000`, `GHOST_GRACE_MS = 20 * 60_000`, `PACK_VOTE_WINDOW_MS = 15_000`.
- **Test Executions**:
  - Command: `npm test` -> 44/44 tests passed (`✔ pass 44, duration_ms 292.6465`).
  - Command: `npm run verify:room` against `wss://georush.losers-lab.workers.dev/api/room` -> 13/13 assertions passed, including live relay alarm roll, countdown triggers, canary room reset, and fake instance rejection (`got "4004 unknown-instance"`).

---

## 2. Logic Chain

1. **Architecture Discovery**:
   - Examining `ARCHITECTURE.md` and `shared/protocol.ts` proves GeoRush uses a host-relay model where the client acting as host evaluates guesses against target prompts, while Cloudflare Worker Durable Objects (`GameRoom`) enforce access control, deduplicate verdicts, persist round history, and handle vote timers.
2. **Gameplay Identification vs Distance**:
   - Inspection of `mapView.ts` (specifically `regionIdAtPoint` using `document.elementFromPoint`) confirms GeoRush strictly implements polygon-boundary and helper-circle SVG identification (inspired by Seterra), with zero distance-based coordinate scoring. Small features are assisted by invisible halos, static SVG enlargement, and leader-line helper circles.
3. **Multiplayer Synchronization & Determinism**:
   - Investigating `gameClient.ts:265-271` and `room.ts:504-530` reveals that round order is generated once with a seeded Fisher-Yates shuffle and transmitted only in initial/welcome snapshots. All players simultaneously hunt `order[orderIndex]`.
   - Investigating `vote-math.ts` and `carryWheel.ts` reveals server-owned determinism: both democratic map selection and victory wheel results are rolled on the server (`pickTicket` and `wheelSeed`) and broadcast to all clients, preventing client-side desync.
4. **Resilience & Edge Cases**:
   - Inspecting `room.ts` and `ghost-sweep.ts` demonstrates robust error handling: ghost seats are reclaimed after 20 minutes, disconnected hosts can reclaim host crown upon refreshing, rate limits throttle cursor traffic and message bursts, and unauthorized/fake room connections are rejected with explicit 4000-series WebSocket close codes.
5. **Discord Activity Integration**:
   - Inspecting `client/src/main.ts`, `worker/src/token.ts`, and `worker/src/instances.ts` proves full compliance with the Discord Embedded App SDK (v2.5.0), including OAuth2 code exchange, guild member server nickname/avatar resolution, sanctioned external link handling, and server-side instance validation.

---

## 3. Caveats

- **No Caveats**: All five assigned focus areas (Game Modes & Rules, Multiplayer & Synchronization, Scoring & Win Conditions, Edge Cases & State Transitions, Discord Activity Integration) were thoroughly probed in source code and validated against runnable test suites and live deployed infrastructure.

---

## 4. Conclusion

GeoRush is an exceptionally well-engineered, lightweight collaborative geography game specifically optimized for Discord Activities. Its host-adjudicated, relay-verified architecture on Cloudflare Workers and Durable Objects delivers real-time multiplayer with minimal server billing overhead (hibernating WebSockets, auto-responded keepalives, throttled cursors, and omission of order sequences from routine snapshots). Seterra-style map identification is enhanced with micro-region halos, centroid enlargements, offshore helpers, and constant-size dot packs.

The complete specification report has been compiled and saved to:
`c:\Users\arham\programs\georush\.agents\teamwork\spec_miner_survey_2\survey_spec.md`.

---

## 5. Verification Method

To independently verify the observations and findings in this report:

1. **Run Full Test Suite**:
   ```sh
   npm test
   ```
   *Expected result*: 44 passing tests covering answer normalization, scoring, hints, ghost sweeping, pack contract, room codes, shuffle determinism, and vote math.

2. **Verify Live Wire Protocol Against Production**:
   ```sh
   npm run verify:room
   ```
   *Expected result*: Connects to `wss://georush.losers-lab.workers.dev/api/room`, exercises room creation, solo pre-selection, crowd countdown, instant unanimity, relay alarm map roll, and fake instance ID rejection (exits 0 with "room contract verified").

3. **Verify Map Pack Contracts**:
   Inspect `tests/shipped-packs.test.mjs` or run:
   ```sh
   node --test tests/shipped-packs.test.mjs
   ```
   *Expected result*: Verifies all 11 shipped map packs conform to geometry and feature joins.
