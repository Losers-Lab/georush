# Handoff Report — Codebase Survey & Playtesting Blueprint

**Agent**: `teamwork_explorer` (`explorer_survey_1`)  
**Date**: 2026-11-12  
**Handoff Type**: Hard (Task Complete)  
**Deliverable**: `.agents/teamwork/explorer_survey_1/survey_codebase.md`

---

## 1. Observation

1. **Root Configuration & Dependencies**:
   - `package.json` line 8 defines: `"test": "node --test tests/*.test.mjs tests/*.test.ts"`.
   - `client/package.json` lines 11-22 specifies:
     - Runtime dependencies: `@discord/embedded-app-sdk` (`^2.5.0`), `d3-geo` (`^3.1.1`), `topojson-client` (`^3.1.0`).
     - Dev dependencies: `playwright-core` (`^1.62.1`), `typescript` (`^5.9.2`), `vite` (`^7.1.0`).
     - Note: No React, Vue, or JSX components exist in `client/package.json` or `client/src`.
2. **Server Architecture & Worker**:
   - `worker/src/index.ts` lines 8-9 exports `GameRoom` from `./room` and `RoomBroker` from `./broker`.
   - Lines 37-46 route `/api/room/:roomId` to `enterRoom()`, checking `admitRoomId()` and `admit()`.
   - `worker/src/roomIds.ts` lines 16-25 & 40-46 parses room IDs with prefix `open:`, validating the 6-character alphabet from `shared/roomCodes.ts` and confirming `env.OPEN_ROOMS`.
3. **Client Architecture & DOM**:
   - `client/src/main.ts` lines 237-265 resolves identity (falling back to guest in browser), parses `?room=` parameter via `normalizeJoinCode()`, and chooses `"socket"` if `instanceId` or `joinCode` exists, else `"local"`.
   - Lines 546-599 mounts `bootPanel` with `"Solo practice"`, `"Create online game"`, and `"Join with a code"`.
   - `client/src/ui/lobbyScreen.ts` renders `.panel.lobby-panel`, `.name-field input`, `.player-list`, `.pack-scroller`, `.pack-card`, `.roll-banner`, `.hint-toggle`, and Start button (`.btn.full`).
   - `client/src/ui/playScreen.ts` lines 21-75 renders HUD: `.prompt-name`, `.stat.found-stat`, `.stat.time`, `.stat.bad`/`.stat.good`, `.menu-btn`, `.sfx-btn`, `.zoom-controls`.
   - `client/src/map/mapView.ts` lines 180-217 renders SVG paths with `class="region"` and `data-region-id="${id}"`, plus `class="hit-area"` for regions smaller than 26 units. Lines 1142-1145 resolves clicks with `element.closest("[data-region-id]")?.getAttribute("data-region-id")`.
   - `client/src/ui/victoryScreen.ts` lines 67-135 renders `.panel.victory-panel`, `.stat-grid`, `.score-list`, `.carry-wheel`, Play Again button, Change Map button, and Vote for Menu button.
4. **Tooling & Environment Execution**:
   - `node -v` output: `v26.13.0`; `npm -v` output: `11.20.0`.
   - `npm test` executed: 44 tests passed in 456ms (`tests/*.test.mjs`, `tests/*.test.ts`).
   - `node scripts/verify-room.mjs` against `wss://georush.losers-lab.workers.dev/api/room` passed all assertions including solo nomination, crowd deadline, alarm roll, and closed door on fake Discord IDs.
   - Registry check confirmed `C:\Program Files\Google\Chrome\Application\chrome.exe` (Chrome 157) and `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`.
   - `Test-Path "$env:LOCALAPPDATA\ms-playwright"` confirmed Playwright Chromium binaries `chromium-1243` and `chromium-1254`.
   - Executing `const { chromium } = require('./client/node_modules/playwright-core'); await chromium.launch({ channel: 'chrome', headless: true })` launched Chrome in < 2 seconds and navigated to `https://georush.losers-lab.workers.dev/`.
   - Single-player automation test launched `Oceans` pack, read prompt (`"Arctic Ocean"`), clicked `[data-region-id="AR"]`, and observed score advance to `"1 / 5"`.
   - Multiplayer automation test connected two browser pages to `https://georush.losers-lab.workers.dev/?room=TEST99`; Player 1 received host crown `♛`, Player 2 joined as guest, and both observed each other in `.player-list`.

---

## 2. Logic Chain

1. **Tech Stack & Architecture Determination**:
   - Observations 1 and 2 demonstrate that GeoRush is a full-stack TypeScript project using Vite for the client and Cloudflare Workers with Durable Objects (`GameRoom`, `RoomBroker`) for the backend.
   - Observation 1 confirms there is no React or virtual DOM layer; UI updates are direct DOM mutations triggered by state broadcasts from `GameClient`.
2. **DOM Selector Completeness**:
   - Observations 3 directly map out the DOM structure from initial boot to lobby, active gameplay HUD, SVG map regions, and victory screen.
   - Because SVG region elements have explicit `data-region-id` attributes matching pack feature IDs, Playwright scripts can target them deterministically (`page.locator('[data-region-id="..."]')`) without coordinate guessing.
3. **Execution Readiness on Local Machine**:
   - Observation 4 confirms that `node`, `playwright-core`, system Chrome, and Playwright Chromium cache are present and operational on this Windows machine.
   - The test script executions prove that both single-player practice and real-time multiplayer games can be automated against `https://georush.losers-lab.workers.dev/` right now without requiring local server spin-up or Discord OAuth mocks.

---

## 3. Caveats

1. **Windows PATH issue in `scripts/verify-mapview.mjs`**: The existing repo script `scripts/verify-mapview.mjs` uses `sh -c command -v` which fails on native Windows PowerShell unless `$env:MAPVIEW_CHROME` is set to the absolute path of `chrome.exe`. This does not affect custom automation scripts using `playwright-core`.
2. **Discord SDK vs Guest Mode**: In a standard browser, Discord SDK handshake is timed out / skipped, degrading gracefully to guest mode (`identity.name = "Player"` or user-renamed). Automated playtesting in browser tests guest/browser multiplayer rather than the native Discord client iframe, but uses the exact same `GameClient`, WebSocket protocol, and Cloudflare Worker DO room infrastructure.

---

## 4. Conclusion

The GeoRush codebase is fully analyzed and documented in `.agents/teamwork/explorer_survey_1/survey_codebase.md`.
The application is entirely ready for automated browser playtesting (single-player and 2-bot multiplayer) using `playwright-core` and the deployed worker at `https://georush.losers-lab.workers.dev/`. All DOM selectors, message flows, and test commands are verified and documented.

---

## 5. Verification Method

1. **Verify Unit Tests**:
   ```powershell
   npm test
   ```
   *Expected outcome*: 44 tests pass.
2. **Verify Live Cloudflare WebSocket Relay**:
   ```powershell
   node scripts/verify-room.mjs
   ```
   *Expected outcome*: "room contract verified", exits 0.
3. **Verify Playwright Browser Execution**:
   ```powershell
   node -e "const { chromium } = require('./client/node_modules/playwright-core'); (async () => { const b = await chromium.launch({ channel: 'chrome', headless: true }); const p = await b.newPage(); await p.goto('https://georush.losers-lab.workers.dev/'); console.log(await p.title()); await b.close(); })();"
   ```
   *Expected outcome*: Prints `"GeoRush"`.
4. **Inspect Survey Report**:
   Inspect `.agents/teamwork/explorer_survey_1/survey_codebase.md` for complete architecture diagrams, wire contracts, and selector lists.
