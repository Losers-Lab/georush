# GeoRush Agent Instructions (`AGENTS.md`)

> Single source of truth for **Antigravity**, **OpenChamber**, and CLI coding agents.
> Do not duplicate these rules in harness-specific files; keep adapters as thin pointers.

## Fresh-Chat Boot Sequence (Mandatory)

1. Confirm your branch: `git rev-parse --abbrev-ref HEAD` (work on `exp/dst-factory` or a feature branch, **never** commit directly to `main`).
2. Read `AGENTS.md` (this file) and `sim/INVARIANTS.md`.
3. Before declaring any task done, run `npm run verify:all` and report exact output (never truncate failing diagnostics with `head`/`tail`).

## Split Model Roles

- **Planner / Invariant Author / Judge (Carbon or Neon):**
  - Architecture, `shared/core/` effect boundaries, `sim/INVARIANTS.md` ownership, DTU fidelity decisions, and scoring trajectories against hidden holdout scenarios in an **isolated judge session** (see `sim/judge/README.md`).
- **Implementer / Fast Loop (Helium, DeepSeek V4.1 Flash, or GLM-5.3-Flash):**
  - Code changes inside `shared/core/`, thin shells (`worker/`, `client/`), DST/DTU plumbing, and fixing bugs surfaced by failing DST seeds.
  - See `sim/OPENCHAMBER.md` when running in OpenChamber.

## Verification Architecture (No-Human-in-the-Loop Gradient)

1. **Pure deterministic core (swappable boundary):** `shared/core/` exposes a single opaque `GameCore` interface (`tsGameCore`) from `shared/core/index.ts` with types in `shared/core/contract.ts`. Plain JSON-serializable values only (explicit `null`, PascalCase `type` tags, data-only `rngState` in `RoomState`, sorted record keys). Zero host I/O, clocks, callbacks, `Map`/`Set`, or timers. Enforced by `npm run check:determinism` (also rejects caller imports into internal `shared/core/*` files).
2. **Deterministic Simulation Testing (DST):** `sim/dst/` fuzzes `shared/core/` with virtual clock, seeded PRNG, network/player chaos, shrinking, and single-seed replay (`npm run sim:dst -- --seeds 10000`, `npm run sim:replay -- --seed <N>`).
3. **Digital Twin Universe (DTU):** `sim/twins/` runs the **real** `worker/src/index.ts`, `GameRoom`, `RoomBroker`, `CloudflareRoomLimit`, `exchangeCode`, and `verifyInstance` against deterministic Cloudflare DO/`LIMITS_KV` and Discord SDK/OAuth twins (`npm run sim:twins`).
4. **Holdout Scenario Runner & Judge:** `sim/holdouts/` executes hidden external scenarios from `GEORUSH_HOLDOUT_DIR` (default `../georush-holdouts`) and writes trajectories to `sim/trajectories/` (gitignored). Only 2 minimal public smoke fixtures live in `sim/fixtures/`.
5. **Minimal visual smoke shell:** `scripts/smoke-browser.mjs` (`npm run smoke:browser`) runs only 3 thin Playwright checks; selectors are treated as a **disposable cache**.

## Non-Negotiable Guardrails

- **Never weaken invariants / no reward-hacking:** Do not edit `sim/INVARIANTS.md` or `sim/dst/invariants.ts`, skip failing seeds, or suppress chaos events. If an invariant seems wrong, stop and escalate to **Carbon / Neon** with the failing seed and trace.
- **Keep `shared/core/` strictly deterministic:** Never introduce `Date.now()`, `new Date()`, `performance.now()`, `Math.random()`, `crypto.*`, `setTimeout`/`setInterval`, `fetch`, or `WebSocket` into `shared/core/`.
- **Keep hot paths out of the core:** 60fps `(x, y)` cursor traffic and SVG pan/zoom/hover stay in the thin `worker/src/room.ts` and `client/` shells — never route cursor traffic through `reduce()` or DST trace logs.
- **Holdout isolation (no peeking):** Never read, list, search, or create files inside `GEORUSH_HOLDOUT_DIR` (`../georush-holdouts`) during an implementation session.
- **Deploy safety:** Never deploy to production (`georush.losers-lab.workers.dev`). Any deploy must target **`georush-dev`** only and requires explicit user confirmation before running.
- **Never truncate verifier output:** Do not pipe `tsc`, `sim:dst`, `sim:twins`, `verify-room.mjs`, or `wrangler` diagnostics through `head`/`tail`.
