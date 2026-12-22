# Project: GeoRush Playtesting, Ergonomics, Quality Inspection, and Excitement Proposals

## Architecture
- **Frontend**: Vanilla TypeScript + Vite 7 + D3-geo (v3.1.1) + TopoJSON-client (v3.1.0) + Web Audio API procedural synthesizer (`client/src`). Direct DOM manipulation via `el()`.
- **Backend**: Cloudflare Workers + Durable Objects (`GameRoom` for room relay/state/alarms, `RoomBroker` for capacity gate) in `worker/src`.
- **Multiplayer Relay Protocol**: Custom JSON WebSocket frames (`shared/protocol.ts`) supporting Discord Activity `instanceId` and browser room codes (`open:CODE`). Host-adjudicated verdicts verified by Durable Object relay.
- **Discord Embedded App SDK**: `@discord/embedded-app-sdk` v2.5.0 integration for OAuth2 tokens, guild member names/avatars, external links, and instance verification.
- **Test Automation Harness**: `playwright-core` (v1.62.1) launching Chrome / Chromium against `https://georush.losers-lab.workers.dev/` (and local dev server if needed).

---

## Feature Inventory
| # | Feature | Description | Milestone | Source | Status |
|---|---------|-------------|-----------|--------|--------|
| 1 | Solo Practice Flow | Single-player game mode running locally with full round progression and HUD | M1 | survey | DONE |
| 2 | Multiplayer Room Creation & Join | Browser room code (`open:CODE`) creation, lobby roster, URL join | M1 | survey | DONE |
| 3 | Map Selection & Voting | Host direct pick, random roll, and democratic map voting countdown | M1 | survey | DONE |
| 4 | Synchronized Round Engine | Seeded Fisher-Yates shuffle, shared target prompt, synchronized turn advance | M1 | survey | DONE |
| 5 | Seterra-Style Hit Identification | SVG polygon click detection, micro-region click halos, offshore helpers, constant dot scaling | M1, M2 | survey | DONE |
| 6 | Real-time Multiplayer Guessing & Scoring | Dual-bot concurrent guesses, host verdict adjudication, heat map tinting, score tallies | M1, M2 | survey | DONE |
| 7 | Victory Screen & Carry Wheel | Completion statistics, personal best, deterministic synchronized carry wheel spin | M1, M2 | survey | DONE |
| 8 | Live Gameplay Bug & Glitch Detection | Live-run verification of UI bugs, state desyncs, console/network errors during gameplay | M2 | user_req | DONE |
| 9 | Ergonomic Analysis | Evaluation of controls, click targets, panning/zooming, visual clarity, mobile/Discord viewport | M3 | user_req | DONE |
| 10 | Fun Factor, Pacing & Replayability | Assessment of tension, engagement, cooperative vs competitive dynamics in Discord | M3 | user_req | DONE |
| 11 | Concrete Feature Proposals | Prioritized quick wins and major features tailored for Discord Activity communities | M3 | user_req | DONE |
| 12 | Forensic Integrity Audit & Quality Gate | Independent verification of playtest traces, live evidence, and report integrity | M4 | teamwork | DONE |

---

## Milestones
| # | Name | Scope | Dependencies | Status |
|---|------|-------|-------------|--------|
| M1 | Automated Playtesting (Single & 2-Player Multiplayer) | Develop and execute Playwright test automation scripts exercising solo practice and 2-player real-time online game sessions on https://georush.losers-lab.workers.dev/. Capture complete run traces, logs, and screenshots. | Survey | DONE |
| M2 | Live Gameplay Bug & Quality Inspection | Document all bugs, glitches, UI/UX breakdowns, console errors, and network anomalies strictly derived from actual gameplay during live playtest runs. Include reproduction steps, severity, and observed vs expected. | M1 | DONE |
| M3 | Ergonomics, Fun Factor & Excitement Proposals | Deep evaluation of controls/ergonomics (Discord Activity viewport, map interaction) and gameplay excitement (pacing, Seterra comparison, social fun). Formulate prioritized proposals (quick wins vs larger features). | M1, M2 | DONE |
| M4 | Review, Forensic Audit & Final Report | Objective review and forensic audit of test traces, bug reports, and proposal soundness. Synthesize final comprehensive deliverable for the user/Sentinel. | M1, M2, M3 | DONE |

---

## Interface Contracts

### Playtesting Test Harness ↔ Inspection & Evaluation
- **Run Artifacts**:
  - Test scripts: `scripts/playtest-solo.mjs`, `scripts/playtest-multi.mjs`, `scripts/run-all-playtests.mjs`, `scripts/challenge-stress.mjs`, `scripts/inspect-ergonomics.mjs`
  - Test logs: `worker_playtest_m1/playtest.log` (120 lines, 10.3 KB)
  - Screenshots / Traces: 20 live production screenshots in `worker_playtest_m1/screenshots/`, 4 ergonomic captures in `reviewer_m1_2/`, stress captures in `challenger_m1_1/screenshots/`
- **Verified Live Bugs**:
  - `BUG-001`: Dormant HUD Hint Banner (`.hud-hint.hidden` never unhidden after 3 misses)
  - `BUG-002`: Roster Text Typography Crowding in `.player-row` ("♛HHostBotYOU")
  - `BUG-003`: SVG Landmass Centroid Midpoint Pitfall on Concave/Archipelago Polygons
  - `BUG-004`: Solo Practice Dead Markup Mount of Carry Wheel Container
  - `BUG-005`: Critical Mobile Webview (390x844) Prompt Target Name Squashing (7.78px width)
  - `BUG-006`: Touch Tap Targets Under 44x44pt Accessibility Minimum
  - `BUG-007`: Statically Centered `.click-label` Pill Misleadingly Fixed Over Scandinavia

---

## Code Layout
- `client/src/` — Frontend TypeScript source (main, UI screens, map rendering, audio SFX)
- `worker/src/` — Cloudflare Worker backend (GameRoom DO, RoomBroker DO, roomIds, token, instances)
- `shared/` — Shared protocols, map pack types, room codes, geometry utilities
- `tests/` — Existing unit and contract tests (44/44 pass)
- `scripts/` — Executable playtesting automation harnesses (`run-all-playtests.mjs`, `playtest-solo.mjs`, `playtest-multi.mjs`, `challenge-stress.mjs`, `inspect-ergonomics.mjs`)
- `.agents/teamwork/` — Multi-agent metadata, survey findings, logs, inspection reports, and handoffs
