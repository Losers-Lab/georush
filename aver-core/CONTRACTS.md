# GeoRush Aver Architecture & State-Machine Contracts (`aver-core/CONTRACTS.md`)

> **Owner:** Planner / Spec & Proof Escalation (**Carbon / Neon**).
> Implementer models (**Helium / DeepSeek V4.1 Flash / GLM-5.3-Flash**) must treat all laws and invariants in this document as **read-only specifications** unless an explicit escalation note is approved and recorded in `aver-core/proof-manifest.json`.

---

## 1. Three-Bucket GeoRush Responsibility Split (Phase 0 Architecture Plan)

### Bucket 1 — Aver Pure Core (`effects []`, deterministic, WASM-GC + `aver-cert`)
All deterministic game rules, math, and state transitions live in `aver-core/src/*.av`:

| Concern | Aver Module | Responsibility & Representation |
| --- | --- | --- |
| Seeded PRNG, shuffle & weighted ticket roll | `Rng` (`aver-core/src/rng.av`) | Pure 32-bit `Int` + `Bits` PRNG (`nextSeed`, `rollBps` in `0..9999`), deterministic `seededShuffle`, and proportional `pickTicket` for democratic map nominations. |
| Votes, host handoff, disconnects & ghost sweep | `Votes` (`aver-core/src/votes.av`) | `isUnanimous`, `toggleLobbyVote`, solo-vs-crowd `packVote` window gating, disconnect settlement (auto-unanimity when the last holdout leaves, host handoff + `lastHostId` refresh reclaim), and `planGhostSweep` (eviction before liveness restamping). |
| Click adjudication, tint tiers, accuracy, hints, Blitz & Versus math | `Rules` (`aver-core/src/rules.av`) | Pre-verdict click gate, host/relay `adjudicateGuess`, wrong-attempt `heatTier` (`0..3`), rounded `accuracyBps` (`0..10000`) & `accuracyPercent`, co-op 3-miss hint vs Versus 12s shared stalemate hint (anti-farm), Versus penalty-box escalation (`1500 -> 3000 -> 5000` ms) + relay forgery clamp `(0, 5000]`, Blitz clock deltas (`+3000` / `+5000` / `-2000` ms + cap), `sanitizeRoundConfig`, `assignNextTeam`, `computeTeamScores`, and fixed-point "who carried" wheel shares (`MIN_SLICE = 900` bps) + deterministic winner index. |

### Bucket 2 — Aver HUD / Lobby / Scoreboard & Differential Map-Patch Layer (`effects []`)
| Concern | Aver Module | Responsibility & Representation |
| --- | --- | --- |
| Pure UI view models & targeted SVG region patches | `View` (`aver-core/src/view.av`) & `Georush` (`aver-core/src/georush.av`) | Derives `HudView` (clock `MM:SS`, `"NN%"` accuracy, `"🔥 Nx"` combo chip, lockout seconds, stalemate countdown, `"Menu (v/n)"` vote counter, Versus bar split), `LobbyVoteView` (windowless solo pick vs active countdown vs rolled reveal), and differential `RegionPatch` records so the JS shell updates only changed DOM/SVG attributes without re-parsing TopoJSON/SVG paths. |

### Bucket 3 — Thin JS/TS Host Shell (`worker/` & `client/`)
Kept strictly minimal and outside Aver:
- **Discord & OAuth:** `@discord/embedded-app-sdk` handshake (`ready`, `authorize`, `authenticate`, guild member nick/avatar) and Worker `/api/token` OAuth code exchange (`worker/src/token.ts`).
- **Cloudflare Runtime Exports & Storage:** `GameRoom` and `RoomBroker` `DurableObject` classes, hibernating WebSocket attachment/auto-response (`{"t":"ping"}` -> `{"t":"pong"}`), SQLite `ctx.storage` persistence & alarms, and `LIMITS_KV` dynamic room-capacity gate.
- **High-frequency / Browser I/O:** Live `(x, y)` peer cursor throttling & `requestAnimationFrame` cursor lerp (`PeerCursorLayer`), pointer/wheel/pinch SVG camera transforms (`MapView`), initial TopoJSON -> SVG `<path>` mounting, Web Audio synthesis (`sfx.ts`), and timers (`setTimeout`, `setInterval`).

---

## 2. Non-Negotiable Domain Invariants & `verify` Laws

### I1 — Deterministic Shuffle & Weighted Ticket Roll (`Rng`)
1. **Length preservation:** `List.len(seededShuffle(items, seed)) == List.len(items)` for all `items` and `seed`.
2. **Determinism:** Identical `(items, seed)` always produce identical region orders across `workerd`, Node, and browser V8.
3. **Ticket non-emptiness & membership:** `pickTicket([], rollBps) == Option.None`; for non-empty `tickets`, `pickTicket(tickets, rollBps)` returns `Option.Some(chosen)` with `List.contains(tickets, chosen) == true`, and repeating a pack `k` times gives it `k / N` of the `[0, 10000)` interval.

### I2 — Unanimity, Nominations & Seat Disconnects (`Votes`)
1. **Empty room:** `isUnanimous(votes, []) == false` always.
2. **Solo room:**
   - `isUnanimous([p], [p]) == true` (a solo player's `vote-lobby` returns to the picker immediately).
   - A solo player's `pack-vote` sits **windowless** (`packVoteDeadline == null`): it pre-selects a pack without starting a countdown roll until a second seat joins.
3. **Vote toggle & stale-voter hygiene:** Voting twice rescinds (`toggleLobbyVote`), and votes cast by seats no longer in `playerIds` are purged and never block or satisfy unanimity.
4. **Disconnect settlement (`settleSeatDeparture`):**
   - Dropping to `0` seats triggers room teardown.
   - Dropping to `<= 1` seat with `chosenPackId == null` clears `packVoteDeadline` back to windowless mode.
   - If the departing seat was the last holdout for `lobbyVotes` (in `playing`/`victory`) or `packVotes` (in `lobby` with an open deadline), unanimity triggers immediately without requiring another click.
   - If `hostId` departs, `lastHostId` records the departed host (for refresh reclaim) and `players[0]` becomes the new `hostId`.
5. **Ghost-seat sweep (`planGhostSweep`):**
   - Eviction check (`!isLive && now - lastSeen > graceMs`) executes **before** liveness restamping.
   - Unstamped legacy seats (`hasStamp == false`) are stamped to `now` on first sight and **never** evicted on that beat.
   - Live seats never appear in the eviction list.

### I3 — Click Adjudication, Tinting, Accuracy & Hints (`Rules`)
1. **Wrong-attempt tint tiers (`heatTier`):**
   - `misses <= 0 -> 0`, `misses == 1 -> 1`, `misses == 2 -> 2`, `misses >= 3 -> 3`. Monotonically non-decreasing and bounded in `[0, 3]`.
2. **Accuracy basis points (`accuracyBps`):**
   - `correct + misses <= 0 -> 10000` (`100%`).
   - Otherwise rounded basis points in `[0, 10000]`; `misses == 0 && correct >= 0 -> 10000`; `correct == 0 && misses > 0 -> 0`.
3. **Hint trigger & Versus anti-farm law (`computeHintActive`):**
   - When `hintsEnabled == false` or `hasTarget == false`, `computeHintActive` is always `false`.
   - In `coop`, `computeHintActive` is `true` iff `targetMisses >= 3`.
   - In `versus`, `computeHintActive` is **independent of `targetMisses`** (even 100 misses cannot farm a hint!) and is `true` iff `targetElapsedMs >= 12000`.
   - ` sanitizeRoundConfig` defaults `hints = false` when switching to `versus` unless `hints` is explicitly supplied.
4. **Versus penalty box & relay clamp (`versusLockoutMs`, `sanitizeLockoutMs`):**
   - Consecutive misses on the current target escalate `1 -> 1500 ms`, `2 -> 3000 ms`, `>= 3 -> 5000 ms` (monotone, capped at `5000`).
   - Relay `sanitizeLockoutMs(ms)` passes through `1..=5000` and drops `<= 0` or `> 5000` (`Option.None`) so forged client lockouts never broadcast.
5. **Blitz clock deltas (`computeBlitzDeltaMs`, `applyBlitzDelta`):**
   - Wrong verdict -> `-2000 ms` (resets blitz streak to `0`).
   - First correct (`nextStreak == 1`) -> `+3000 ms`; combo correct (`nextStreak >= 2`) -> `+5000 ms`.
   - Updated `deadlineAt` never exceeds `nowMs + max(timeLimitSec * 2000, 180000)`.
6. **"Who carried" wheel (`computeCarrySharesBps`, `pickCarryWinnerIndex`):**
   - Every seat in a multi-player scoreboard gets at least `MIN_SLICE = 900` bps before renormalization to `10000` bps, preventing zero-width SVG arc degeneracy for `0`-find players.
   - `pickCarryWinnerIndex(correctCounts, wheelSeed)` deterministically maps `wheelSeed` to the exact same player index in `0..N-1` on every client and across mid-victory page refreshes.

### I4 — Wire & Snapshot Compatibility (`scripts/verify-room.mjs`)
- Routine `RoomSnapshot` broadcasts omit `order` (sent only on `welcome` and `start` snapshots), while preserving `hostId`, `players`, `phase`, `packId`, `orderIndex`, `found`, `heat`, `tallies`, `foundBy`, `lobbyVotes`, `packVotes`, `packVoteDeadline`, `chosenPackId`, `hintsEnabled`, `wheelSeed` (in `victory`), `target`, `startedAt`, `targetStartedAt`, `serverNow`, `config`, `teams`, `deadlineAt`, and `endReason`.

---

## 3. Escalation Criteria (Implementer -> Carbon/Neon)

Stop immediately and escalate to **Carbon/Neon** whenever:
1. A `verify ... law` block fails `aver verify` or `aver verify --wasm-gc` and the implementation already matches Sections 1–2 above.
2. `aver compile --target wasm-gc --certify` or `aver-cert verify` declines a pure export that is expected to be `CERTIFIED`, or an exported `law-claim` / `source-bridge` fails Lean 4.35 (`leanchecker --fresh`) checking and requires a `because` lemma, `induction` hint, or `plans [...]` tactic script.
3. A proposed shell integration requires changing any wire field in `shared/protocol.ts` or any invariant in this file.
