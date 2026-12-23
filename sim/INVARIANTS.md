# GeoRush Negative-Space Invariants ("Laws of Physics")

> **Governance:** **Carbon / Neon** owns this document and `sim/dst/invariants.ts`.
> Implementer sessions (Helium / DeepSeek V4.1 Flash / GLM-5.3-Flash) must **never**
> weaken, delete, or comment out an invariant, skip a failing seed, or suppress a
> chaos event to make a build green. If an invariant itself appears contradictory,
> stop and escalate to Carbon / Neon with the failing seed and trace.

Every invariant below is checked after **every single simulated step** in
`sim/dst/runner.ts` and after every step of holdout scenario runs in `sim/holdouts/`.

## Invariant Families

### INV-1 — No Soft-Lock / Bounded Progress
- Whenever `players.length > 0`, `hostId !== null` and `players.some(p => p.id === hostId)`.
- Whenever `phase === "lobby"` and `packVoteDeadline !== null`:
  - `chosenPackId === null`
  - `players.length >= 2`
  - `Object.keys(packVotes).length > 0`
  - A `"pack-vote"` timer is scheduled (unless `nowMs >= packVoteDeadline` and it is due on the next tick).
- Whenever `phase === "playing"` and `config.timer === "blitz"`:
  - `deadlineAt !== null`
  - A `"blitz-timeout"` timer is scheduled (unless `nowMs >= deadlineAt` and it is due on the next tick).
- **Bounded liveness probe (end of seed):** If `players.length > 0`, advancing timers
  and/or issuing valid host/player actions from the remaining seats must reach
  `victory` or `lobby` within `order.length * 2 + 12` steps (never stuck waiting on
  a disconnected seat or missing alarm).

### INV-2 — Vote Bounds & Hygiene
- `0 <= lobbyVotes.length <= players.length`, and `lobbyVotes` contains no duplicates.
- Every player ID in `lobbyVotes`, `Object.keys(packVotes)`, and `Object.keys(teams)`
  exists in active `players` (disconnected or ghost-evicted seats never linger).
- While `phase !== "lobby"` and `players.length > 0`, `lobbyVotes.length < players.length`
  (unanimous vote must already have resolved back to `lobby`).
- Unanimous votes never resolve silently with `0` players.
- Every value in `packVotes` and `chosenPackId` (when non-null) is in `PACK_IDS`.

### INV-3 — Single-Score Guarantee
- `new Set(found).size === found.length` (no region can be scored/claimed twice).
- `found.length <= order.length`.
- `foundBy` keys match `found` exactly (`Object.keys(foundBy).length === found.length`
  and every `id` in `found` has an entry in `foundBy`).
- The sum of `correct` across all `tallies` equals `found.length`.

### INV-4 — Map-Pack Integrity
- When `phase === "playing"` or `phase === "victory"`, `packId !== null` and
  `PACK_IDS.includes(packId)`.
- `order` has no duplicates, and every feature ID in `order` exists in the loaded
  map pack's feature IDs.
- Every feature ID in `found` exists in `order`.
- `advance(idx)` may never move `orderIndex` onto a feature ID already in `found`.
- When `phase === "playing"`, `orderIndex !== null && orderIndex >= 0 && orderIndex < order.length`.

### INV-5 — Snapshot & Persistence Round-Trip
- `decodePersistedState(encodePersistedState(state))` deeply equals `state`.
- `encodeSnapshot(decodeSnapshot(encodeSnapshot(state, nowMs, true)), nowMs, true)`
  deeply equals `encodeSnapshot(state, nowMs, true)`.

### INV-6 — Phase & Score Sanity
- Valid phase transitions only:
  - `lobby -> lobby | playing`
  - `playing -> playing | victory | lobby`
  - `victory -> victory | lobby | playing`
- When `phase !== "playing"`:
  - `orderIndex === null`
  - `encodeSnapshot(state, nowMs).target === null`
  - `deadlineAt === null`
- When `phase === "lobby"`:
  - `found.length === 0`
  - `startedAt === null`
  - `targetStartedAt === null`
  - `wheelSeed === null`
  - `endReason === null`
  - `lobbyVotes.length === 0`
- When `phase === "victory"`:
  - `endReason === "cleared" || endReason === "timeout"`
  - `wheelSeed !== null`
- Every tally has finite integer `correct >= 0` and `misses >= 0`.
- Every `heat` value is a finite integer `>= 0`.
- `view(state, playerId, nowMs)` produces `stats.accuracyBps` and every
  `scoreboard[i].accuracyBps` as integers in `[0, 10000]`.
- When `players.length === 0`, the room is cleanly reset (`hostId === null`,
  `phase === "lobby"`, empty `found`, `lobbyVotes`, `packVotes`, `teams`).

## Non-Invariants (Subjective Tuning — Intentionally Unlocked)

The following game-design parameters are intentionally **not** locked here so
designers can retune them freely without breaking DST:
- Co-op miss threshold for hints (`3` misses)
- Versus stalemate hint delay (`12s`)
- Blitz time adjustments (`+3s` hit, `+5s` combo, `-2s` miss) and presets (`60s` / `90s`)
- Versus penalty-box lockout ladder (`1.5s` / `3s` / `5s`)
- Pack-vote window duration (`15s`)
- Ghost-seat grace window (`20m`) and maintenance alarm interval (`10m`)
- Animations, visual palettes, sound effects, UI copy, and scoring curves
