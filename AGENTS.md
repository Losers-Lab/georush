# GeoRush Agent Instructions (`AGENTS.md`)

> Single source of truth for **Antigravity**, **OpenChamber**, and CLI coding agents.
> Do not duplicate these rules in harness-specific files; keep adapters as thin pointers.

## Fresh-Chat Boot Sequence (Mandatory)

1. Confirm your branch: `git rev-parse --abbrev-ref HEAD` (work on `exp/bend-core`, `exp/dst-factory`, or a feature branch, **never** commit directly to `main`).
2. Read `AGENTS.md` (this file), `sim/INVARIANTS.md`, and (when editing `bend-core/`) `bend-core/LAWS.md` plus `npm run bend:guide` / `npm run bend:base`.
3. Before declaring any task done, run `npm run bend:check`, `npm run bend:verdict`, `npm run bend:build`, `npm run sim:diff -- --seeds 1000`, and `npm run verify:all`, reporting exact output (never truncate failing diagnostics with `head`/`tail`).

## Split Model Roles

- **Planner / Invariant & Proof Owner (Carbon or Neon):**
  - Architecture, `shared/core/` effect boundaries, `sim/INVARIANTS.md`, `bend-core/SPEC.bend`, `bend-core/LAWS.bend`, `bend-core/lemmas.bend`, escalated `PROOF.bend` terms, DTU fidelity decisions, and scoring trajectories against hidden holdout scenarios in an **isolated judge session** (see `sim/judge/README.md`).
- **Implementer / Fast Loop (Helium, DeepSeek V4.1 Flash, or GLM-5.3-Flash):**
  - Code changes inside `bend-core/` (non-law modules) and `shared/core/bend.ts`, thin shells (`worker/`, `client/`), DST/DTU plumbing, and fixing bugs or divergences surfaced by failing DST / `sim:diff` seeds.
  - **Hard cap: 6–8 checker retries per stuck proof.** If a single `PROOF.bend` definition stalls or hits a `--verdict` fuel limit, stop looping and escalate that single `def` to **Carbon / Neon**.
  - See `sim/OPENCHAMBER.md` when running in OpenChamber.

## Verification Architecture (No-Human-in-the-Loop Gradient)

1. **Formally proved Bend 2 core + TS adapter (swappable boundary):** `bend-core/` implements `GameCore` in Bend 2 (`v2.0.41`), with 28 formal laws (`LAWS.bend`, `SPEC.bend`, `lemmas.bend`, `PROOF.bend`) checked by both `bend` and the Lean `v4.34.0` BendTT kernel (`--verdict`), compiled strictly inside Docker (`docker/bend.Dockerfile`, opt-in Compose profiles `bend` / `bend-verdict`) to `bend-core/dist/core.mjs` (gitignored). `shared/core/index.ts` exports both `bendGameCore` (default) and `tsGameCore` (reference / instant rollback). Plain JSON-serializable values only (explicit `null`, PascalCase `type` tags, data-only `rngState`, sorted record keys). Enforced by `npm run check:determinism` (scans `shared/core/`, `shared/roundConfig.ts`, `bend-core/**/*.bend`, and caller imports) and `npm run bend:verify` (`scripts/check-bend-proofs.mjs`).
2. **Deterministic Simulation Testing (DST) & Differential Fuzzing:** `sim/dst/` fuzzes `shared/core/` (`npm run sim:dst -- --seeds 10000`, `npm run sim:replay -- --seed <N>`) and differentially fuzzes `tsGameCore` vs `bendGameCore` step-by-step (`npm run sim:diff -- --seeds 10000`, `npm run sim:diff:replay -- --seed <N>`).
3. **Digital Twin Universe (DTU):** `sim/twins/` runs the **real** `worker/src/index.ts`, `GameRoom`, `RoomBroker`, `CloudflareRoomLimit`, `exchangeCode`, and `verifyInstance` against deterministic Cloudflare DO/`LIMITS_KV` and Discord SDK/OAuth twins (`npm run sim:twins`).
4. **Holdout Scenario Runner & Judge:** `sim/holdouts/` executes hidden external scenarios from `GEORUSH_HOLDOUT_DIR` (default `../georush-holdouts`) and writes trajectories to `sim/trajectories/` (gitignored). Only 2 minimal public smoke fixtures live in `sim/fixtures/`.
5. **Minimal visual smoke shell:** `scripts/smoke-browser.mjs` (`npm run smoke:browser`) runs only 3 thin Playwright checks; selectors are treated as a **disposable cache**.

## Non-Negotiable Guardrails

- **Never weaken invariants / laws / no reward-hacking:** Do not edit `sim/INVARIANTS.md`, `sim/dst/invariants.ts`, `shared/core/contract.ts`, `bend-core/LAWS.bend`, or `bend-core/SPEC.bend`, skip failing seeds, or suppress chaos events. If an invariant or law seems wrong, stop and escalate to **Carbon / Neon** with the failing seed/trace.
- **Zero soundness escape hatches in `bend-core/`:** Ban `@unsafe`, `foreign`, `IO`, `Array.fork`, `Array.join`, `?TODO`, and `?` proof holes (enforced by `check:determinism` and `check-bend-proofs.mjs`).
- **Docker-only Bend 2 & Lean toolchain:** Never install Bend 2, `elan`, `lean`, `bun`, or `clang` natively on the host or in WSL. Always run via `npm run bend:*` (`scripts/bend.mjs`).
- **Keep `shared/core/` strictly deterministic:** Never introduce `Date.now()`, `new Date()`, `performance.now()`, `Math.random()`, `crypto.*`, `setTimeout`/`setInterval`, `eval`, `new Function`, `queueMicrotask`, `fetch`, or `WebSocket` into `shared/core/`.
- **Keep hot paths out of the core:** 60fps `(x, y)` cursor traffic and SVG pan/zoom/hover stay in the thin `worker/src/room.ts` and `client/` shells — never route cursor traffic through `reduce()` or DST trace logs.
- **Holdout isolation (no peeking):** Never read, list, search, or create files inside `GEORUSH_HOLDOUT_DIR` (`../georush-holdouts`) during an implementation session.
- **Deploy safety:** Never deploy to production (`georush.losers-lab.workers.dev`). Any deploy must target **`georush-dev`** only and requires explicit user confirmation before running.
- **Never truncate verifier output:** Do not pipe `tsc`, `bend`, `--verdict`, `sim:dst`, `sim:diff`, `sim:twins`, `verify-room.mjs`, or `wrangler` diagnostics through `head`/`tail`.
