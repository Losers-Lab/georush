# Comprehensive Live Deployment & Test Automation Report

**Date**: 2026-11-12  
**Target Environment**: Production deployment at `https://georush.losers-lab.workers.dev/`  
**Explorer**: `teamwork_explorer` (`explorer_survey_3`)  
**Scope**: Live deployment verification, Windows tooling environment assessment, SVG interaction mechanics, and end-to-end automation blueprints for Single-Player and 2-Player Multiplayer playtesting.

---

## 1. Executive Summary

GeoRush is fully deployed, reachable, and operational at `https://georush.losers-lab.workers.dev/`. All production components — Cloudflare Workers, Durable Objects (`GameRoom`, `RoomBroker`), WebSocket relaying, static Vite client assets, and downloadable mappack TopoJSON files — are functioning without errors.

The local Windows workstation (`Node.js v26.13.0`, `npm 11.20.0`) already contains `client/node_modules/playwright-core` (`^1.62.1`), and standard installations of Google Chrome (v157) and Microsoft Edge (v157) are present on the filesystem. **No additional package installation, browser downloads, or background server processes are required.**

Browser automation can directly target the live production deployment. During empirical testing in this survey:
1. Production WebSocket relay contracts passed all 13 assertion suites (`node scripts/verify-room.mjs`).
2. An automated single-player round on the `Continents` map was executed to 100% completion (7/7 found, zero misses, clean victory screen transition).
3. A 2-player multiplayer cooperative game across two independent Playwright browser contexts was executed against an ephemeral open room (`open:SVYVBF`): room creation, code sharing, roster synchronization, pack voting, slot-machine reveal, turn-taking guesses, host adjudication, ticker sync, and victory scoreboard were verified end-to-end.

---

## 2. Live Deployment Analysis (`https://georush.losers-lab.workers.dev/`)

### 2.1 Reachability and CDN Performance
- **HTTP Status**: `200 OK`
- **Server**: `cloudflare` (Ray ID region: `EWR` / Newark edge)
- **Caching**: `cf-cache-status: HIT`, `cache-control: public, max-age=0, must-revalidate`
- **Encoding**: `zstd` / `br`
- **Security & Anti-Bot**: No Cloudflare Turnstile, Cloudflare Waiting Room, or CAPTCHA interstitials are active. Plain HTTP requests and Playwright browser instances are admitted directly without bot-block headers or 403 Forbidden responses.

### 2.2 Client Bundles & Assets Loaded
The SPA entry point (`/`) serves an HTML5 document loading:
- **Module JavaScript**: `/assets/index-DtdfWMQM.js` (Vite build `mw85x5i0`, bundled with `d3-geo`, `topojson-client`, `GameClient`, `MapView`)
- **Stylesheet**: `/assets/index-D5J878Uw.css` (Discord-dark theme, responsive safe-area CSS variables, SVG styling, animations)
- **Brand Favicon**: `/brand/favicon.svg`

### 2.3 Pack Data & TopoJSON Endpoints
All 11 shippable mappacks declared in `shared/pack-manifest.ts` are served statically by the Worker with correct MIME types:
- Metadata manifest: `/mappacks/<packId>.mappack.json` (contains projection configuration, feature list, and feature `centroidHint` coordinates)
- TopoJSON geometry: `/mappacks/<packId>.topojson` (contains pre-projected geometry collections and background layers)
- Verified active downloads: `continents`, `oceans`, `us-states`, `europe`, `asia`, `south-america`, `africa`, `north-america`, `oceania`, `world-landmarks`, `eu4-great-projects`.

### 2.4 API & WebSocket Endpoints
- **WebSocket Room Relay**: `/api/room/:roomId?player=:playerId`
  - Upgrades HTTP to WebSocket connection handled by a Cloudflare `GameRoom` Durable Object.
  - Supports browser open rooms (`open:<6-char-code>`) when `OPEN_ROOMS=1` (confirmed active on production).
  - Discord activity instances (`<instanceId>`) are separated by namespace; unauthorized Discord IDs are closed with code `4004 unknown-instance`.
- **OAuth Token Exchange**: `/api/token`
  - Accepts Discord authorization code for Discord Activity sessions; unused in plain browser open rooms (which degrade cleanly to guest mode).

### 2.5 Target Environment Comparison: Live vs Local Dev Server

| Attribute | Live Deployment (`https://georush.losers-lab.workers.dev/`) | Local Dev Server (`docker compose` / `wrangler dev`) |
| :--- | :--- | :--- |
| **Availability** | Instant, zero local setup required | Requires Docker engine running or Cloudflare Wrangler config |
| **Durable Objects** | Genuine Cloudflare DOs with real alarms and persistence | Miniflare emulation; alarm delays can behave differently |
| **WebSockets** | True cloud edge relay with global routing | Localhost loopback; cannot test multi-region latency |
| **Build State** | Production-optimized Vite bundle (`mw85x5i0`) | Dev mode or locally built preview |
| **Recommendation** | **Primary Target**: Meets all user requirements, tests real deployment, requires zero setup | Fallback only if offline or isolating uncommitted local patches |

---

## 3. Test Environment & Tooling Assessment

### 3.1 Local System Tooling
- **Operating System**: Windows 11 Pro (win32 x64)
- **Node.js**: `v26.13.0`
- **npm**: `11.20.0`
- **Installed Native Browsers**:
  - Google Chrome: `C:\Program Files\Google\Chrome\Application\chrome.exe` (Version 157.0.8103.78)
  - Microsoft Edge: `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe` (Version 157.0.4341.46)
- **Playwright Package**:
  - `client/node_modules/playwright-core` (`^1.62.1`) is already installed in the repository workspace.
  - Playwright cached binaries exist at `%LOCALAPPDATA%\ms-playwright` (`chromium-1243`, `chromium-1254`).

### 3.2 Browser Launch Configuration
No `npm install` or browser download step is needed. Playwright can launch either the installed Google Chrome, Microsoft Edge, or the cached Playwright Chromium:

```typescript
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require("./client/node_modules/playwright-core");

// Launch Chrome (Fastest, exactly matches user's desktop browser)
const browser = await chromium.launch({
  channel: "chrome",
  headless: true, // or false for visual observation
  args: ["--no-sandbox", "--disable-dev-shm-usage"]
});
```

### 3.3 Test Telemetry & Observability Configuration

To satisfy User Requirements R1 and R2, the automated test harness should configure the following listeners on every page/context:

1. **Console Logs**:
   ```typescript
   page.on("console", (msg) => {
     console.log(`[BROWSER ${playerName}] ${msg.type().toUpperCase()}: ${msg.text()}`);
     runLogs.push({ player: playerName, type: msg.type(), text: msg.text(), time: Date.now() });
   });
   ```

2. **Uncaught Page Errors**:
   ```typescript
   page.on("pageerror", (err) => {
     console.error(`[PAGE ERROR ${playerName}]: ${err.message}`);
     pageErrors.push({ player: playerName, message: err.message, stack: err.stack, time: Date.now() });
   });
   ```

3. **Failed Network Requests**:
   ```typescript
   page.on("requestfailed", (req) => {
     console.warn(`[NET FAILED] ${req.method()} ${req.url()}: ${req.failure()?.errorText}`);
     networkErrors.push({ url: req.url(), error: req.failure()?.errorText });
   });
   ```

4. **WebSocket Frame & Latency Monitoring**:
   ```typescript
   page.on("websocket", (ws) => {
     let guessTimestamp = 0;
     ws.on("framesent", (frame) => {
       try {
         const data = JSON.parse(frame.payload as string);
         if (data.t === "guess") {
           guessTimestamp = performance.now();
         }
       } catch {}
     });
     ws.on("framereceived", (frame) => {
       try {
         const data = JSON.parse(frame.payload as string);
         if (data.t === "verdict" && guessTimestamp > 0) {
           const roundTripMs = performance.now() - guessTimestamp;
           latencyRecords.push({ event: "verdict", ms: roundTripMs });
           guessTimestamp = 0;
         }
       } catch {}
     });
   });
   ```

5. **Playwright Tracing & Screenshots**:
   ```typescript
   await context.tracing.start({ screenshots: true, snapshots: true });
   // ... gameplay ...
   await page.screenshot({ path: `playtest_${mode}_victory.png`, fullPage: true });
   await context.tracing.stop({ path: `playtest_${mode}_trace.zip` });
   ```

---

## 4. Map Mechanics & SVG Click Challenges (The Centroid Solution)

### 4.1 The SVG Click Pitfall
During our empirical testing of the Single-Player automation, a critical bug / challenge was uncovered:
When attempting to click a region using standard Playwright bounding-box clicks:
```typescript
await page.locator(`path[data-region-id="NA"]`).first().click({ force: true });
```
Playwright calculates the geometric midpoint of the SVG path's bounding rectangle:
$$\text{center}_x = \text{bbox.x} + \frac{\text{bbox.width}}{2}, \quad \text{center}_y = \text{bbox.y} + \frac{\text{bbox.height}}{2}$$

For North America (`NA`), the bounding box encompasses the Aleutian Islands, Alaska, Greenland, and Central America. The center of this bounding box falls in Hudson Bay or the Atlantic Ocean! When Playwright fires pointer events at those coordinates, `document.elementFromPoint(clientX, clientY)` resolves to the SVG root background or water, which carries no `data-region-id`. Consequently:
- The click is swallowed or ignored.
- The prompt does not advance.
- The test times out waiting for `.found-stat` or victory.

### 4.2 The Reliable Solution: Matrix Projection of `centroidHint`
In `client/src/map/mapView.ts`, the developer anticipated this and used `pack.features[i].centroidHint` for placement of labels, badges, and zoom targets.

Every mappack JSON (`assets/mappacks/<id>.mappack.json`) provides a curated `{ x, y }` point guaranteed to lie on the visible landmass. To click this point with 100% reliability regardless of camera zoom (`k`), camera pan (`tx`, `ty`), or window viewport letterboxing, the test script converts SVG viewBox coordinates to screen coordinates using SVG's native `matrixTransform(g.getScreenCTM())`:

```typescript
const screenCoord = await page.evaluate((ch) => {
  const svg = document.querySelector("svg.map-svg") as SVGSVGElement;
  const g = document.querySelector("svg.map-svg > g") as SVGGElement;
  const pt = svg.createSVGPoint();
  pt.x = ch.x;
  pt.y = ch.y;
  const screenPt = pt.matrixTransform(g.getScreenCTM()!);
  return { x: screenPt.x, y: screenPt.y };
}, feature.centroidHint);

// Click directly via native pointer dispatch at the exact screen coordinates:
await page.mouse.click(screenCoord.x, screenCoord.y);
```

### 4.3 Small Regions and Offshore Helpers
For micro-regions (smaller than 26 viewBox units, e.g. Hawaii, Rhode Island, Luxembourg, Malta):
- GeoRush automatically renders an offshore helper circle: `g.helper[data-region-id="${id}"] .helper-circle`.
- It also generates an expanded invisible hit halo: `path.hit-area[data-region-id="${id}"]`.
- Clicking either the `centroidHint` or `g.helper[data-region-id="..."]` triggers the guess handler accurately.

---

## 5. Automation Blueprint: Single-Player Automated Playtest

### 5.1 Architecture & Flow

```
[Browser Context]
       │
       ▼
1. Navigate to https://georush.losers-lab.workers.dev/
       │
       ▼
2. Click "Solo practice" (.btn-ghost)
       │  (GameClient instantiates LocalConnection loopback)
       ▼
3. Select Map Pack (e.g. "Continents" or "Oceans")
       │
       ▼
4. Click "Start — [Pack Name]"
       │  (Phase transitions to "playing", MapView loads SVG)
       ▼
5. Game Loop (1..N features):
   a. Read target prompt from '.prompt-name'
   b. Look up feature's centroidHint from mappack JSON
   c. Project (x, y) to viewport via getScreenCTM()
   d. page.mouse.click(screenX, screenY)
   e. Verify verdict (green flash, .found-stat pop, audio trigger)
   f. Record latency / elapsed time
       │
       ▼
6. Victory Screen:
   a. Await '.victory-panel'
   b. Extract time, guesses, and accuracy stats
   c. Verify no console errors or network failures
   d. Capture victory screenshot
```

### 5.2 Standalone Playwright Script Outline

```typescript
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("./client/node_modules/playwright-core");

async function runSoloPlaytest(packId = "continents") {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();

  const logs: string[] = [];
  const errors: string[] = [];
  page.on("console", (msg) => logs.push(`[${msg.type()}] ${msg.text()}`));
  page.on("pageerror", (err) => errors.push(err.message));

  console.log("1. Loading GeoRush...");
  await page.goto("https://georush.losers-lab.workers.dev/", { waitUntil: "networkidle" });

  console.log("2. Entering Solo Practice...");
  await page.getByRole("button", { name: "Solo practice" }).click();
  await page.waitForTimeout(600);

  // Fetch pack manifest to resolve feature names to centroid hints
  const packRes = await fetch(`https://georush.losers-lab.workers.dev/mappacks/${packId}.mappack.json`);
  const pack = await packRes.json();
  const featuresByName = Object.fromEntries(pack.features.map((f: any) => [f.name, f]));

  console.log(`3. Selecting pack '${pack.displayName}'...`);
  await page.getByText(pack.displayName, { exact: true }).first().click();
  await page.waitForTimeout(400);

  console.log("4. Starting game...");
  await page.getByRole("button", { name: /^Start/ }).first().click();
  await page.waitForSelector(".hud", { timeout: 8000 });

  console.log(`5. Playing through all ${pack.features.length} rounds...`);
  for (let i = 0; i < pack.features.length; i++) {
    const prompt = (await page.textContent(".prompt-name"))?.trim();
    const feat = featuresByName[prompt!];
    if (!feat) throw new Error(`Unknown prompt: ${prompt}`);

    // Project centroid to screen coordinates
    const screenCoord = await page.evaluate((ch) => {
      const svg = document.querySelector("svg.map-svg") as SVGSVGElement;
      const g = document.querySelector("svg.map-svg > g") as SVGGElement;
      const pt = svg.createSVGPoint();
      pt.x = ch.x;
      pt.y = ch.y;
      const screenPt = pt.matrixTransform(g.getScreenCTM()!);
      return { x: screenPt.x, y: screenPt.y };
    }, feat.centroidHint);

    const t0 = performance.now();
    await page.mouse.click(screenCoord.x, screenCoord.y);
    const clickDuration = performance.now() - t0;

    await page.waitForTimeout(500);
    if (i < pack.features.length - 1) {
      const progress = await page.textContent(".found-stat");
      console.log(`  Round ${i + 1}/${pack.features.length}: Found ${prompt} (${progress}) [${Math.round(clickDuration)}ms]`);
    }
  }

  console.log("6. Verifying victory screen...");
  await page.waitForSelector(".victory-panel", { timeout: 5000 });
  const title = await page.textContent(".victory-title");
  const sub = await page.textContent(".victory-sub");
  const timeStat = await page.locator(".stat-cell .value").nth(0).textContent();
  const guessStat = await page.locator(".stat-cell .value").nth(1).textContent();
  const accStat = await page.locator(".stat-cell .value").nth(2).textContent();

  console.log(`Victory confirmed: "${title}" | "${sub}"`);
  console.log(`Final Stats -> Time: ${timeStat}, Guesses: ${guessStat}, Accuracy: ${accStat}`);

  await page.screenshot({ path: "solo_victory.png" });
  await browser.close();

  return { success: true, errors, title, stats: { timeStat, guessStat, accStat } };
}
```

---

## 6. Automation Blueprint: Multiplayer Automated Playtest (2 Players)

### 6.1 Multi-Player Architecture & Coordination
In GeoRush's architecture:
- **Player A (Host)** creates an open room. The browser generates a random 6-character room code (e.g. `SVYVBF`), replaces URL to `?room=SVYVBF`, and connects to `wss://georush.losers-lab.workers.dev/api/room/open:SVYVBF?player=PLAYER_A_UUID`.
- **Player B (Guest)** opens a separate, isolated browser context (with clean `localStorage` and independent WebSocket) and navigates to the same URL `?room=SVYVBF`.
- **Lobby Sync**: Both clients receive snapshot updates via WebSocket; Player A displays with a crown `♛` in the player list.
- **Democratic Nomination**: Both players vote for a map. When all players have voted, the relay triggers an instant roll. The UI plays the slot-machine reveal animation, and the host client auto-launches the game.
- **Host Adjudication Rule**: When Player B clicks a region, the click is sent to the relay as `{ t: "guess", featureId }`. The relay broadcasts it. **Player A's GameClient (the Host) receives the guess and evaluates it**, transmitting `{ t: "verdict", outcome }` back to the relay. The relay validates that the verdict sender is the host and updates the authoritative snapshot for all players!
- **Cooperative Play**: Players alternate guesses. Each correct guess updates the shared found counter, highlights the finder's avatar on the map, updates the ticker with the player's name, and advances the shared prompt.

### 6.2 Standalone Multiplayer Script Outline

```typescript
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("./client/node_modules/playwright-core");

async function runMultiplayerPlaytest(packId = "continents") {
  const browser = await chromium.launch({ channel: "chrome", headless: true });

  // 1. Create two isolated browser contexts
  const ctxA = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  const ctxB = await browser.newContext({ viewport: { width: 1200, height: 800 } });

  const pageA = await ctxA.newPage();
  const pageB = await ctxB.newPage();

  const logsA: string[] = [];
  const logsB: string[] = [];
  pageA.on("console", (m) => logsA.push(`[A] ${m.text()}`));
  pageB.on("console", (m) => logsB.push(`[B] ${m.text()}`));

  console.log("1. Player A: Creating online game...");
  await pageA.goto("https://georush.losers-lab.workers.dev/", { waitUntil: "networkidle" });
  await pageA.getByRole("button", { name: "Create online game" }).click();
  await pageA.waitForTimeout(1500);

  const roomUrl = pageA.url();
  const roomCode = new URL(roomUrl).searchParams.get("room");
  console.log(`   Room created with code: ${roomCode}`);

  console.log("2. Player B: Joining room via URL...");
  await pageB.goto(roomUrl, { waitUntil: "networkidle" });
  await pageB.waitForTimeout(1500);

  // Verify rosters
  const rosterA = await pageA.evaluate(() =>
    Array.from(document.querySelectorAll(".player-list .player-row")).map((el) => el.textContent?.trim())
  );
  const rosterB = await pageB.evaluate(() =>
    Array.from(document.querySelectorAll(".player-list .player-row")).map((el) => el.textContent?.trim())
  );
  console.log("   Roster A sees:", rosterA);
  console.log("   Roster B sees:", rosterB);

  console.log(`3. Both players nominating '${packId}'...`);
  const packRes = await fetch(`https://georush.losers-lab.workers.dev/mappacks/${packId}.mappack.json`);
  const pack = await packRes.json();
  const featuresByName = Object.fromEntries(pack.features.map((f: any) => [f.name, f]));

  await pageA.getByText(pack.displayName, { exact: true }).first().click();
  await pageA.waitForTimeout(400);
  await pageB.getByText(pack.displayName, { exact: true }).first().click();

  console.log("4. Waiting for slot-machine reveal & auto-start...");
  await pageA.waitForSelector(".hud", { timeout: 10000 });
  await pageB.waitForSelector(".hud", { timeout: 10000 });
  console.log("   Both players entered active gameplay!");

  console.log("5. Cooperative round execution (alternating turns)...");
  for (let round = 1; round <= pack.features.length; round++) {
    const isPlayerA = round % 2 === 1;
    const activePage = isPlayerA ? pageA : pageB;
    const actorName = isPlayerA ? "Player A" : "Player B";

    const promptA = (await pageA.textContent(".prompt-name"))?.trim();
    const promptB = (await pageB.textContent(".prompt-name"))?.trim();
    if (promptA !== promptB) {
      console.warn(`Desync warning: Prompt A (${promptA}) != Prompt B (${promptB})`);
    }

    const feat = featuresByName[promptA!];

    // Compute screen coordinate on active player's screen
    const screenCoord = await activePage.evaluate((ch) => {
      const svg = document.querySelector("svg.map-svg") as SVGSVGElement;
      const g = document.querySelector("svg.map-svg > g") as SVGGElement;
      const pt = svg.createSVGPoint();
      pt.x = ch.x;
      pt.y = ch.y;
      const screenPt = pt.matrixTransform(g.getScreenCTM()!);
      return { x: screenPt.x, y: screenPt.y };
    }, feat.centroidHint);

    console.log(`   Round ${round}: ${actorName} clicking ${promptA} at (${Math.round(screenCoord.x)}, ${Math.round(screenCoord.y)})`);
    await activePage.mouse.click(screenCoord.x, screenCoord.y);

    await pageA.waitForTimeout(600);
  }

  console.log("6. Verifying synchronized Victory screens & Carry Wheel...");
  await pageA.waitForSelector(".victory-panel", { timeout: 6000 });
  await pageB.waitForSelector(".victory-panel", { timeout: 6000 });

  const summaryA = await pageA.textContent(".victory-sub");
  const summaryB = await pageB.textContent(".victory-sub");
  console.log(`   Player A Victory: "${summaryA}"`);
  console.log(`   Player B Victory: "${summaryB}"`);

  const scoreboard = await pageA.evaluate(() =>
    Array.from(document.querySelectorAll(".score-list .score-row")).map((el) => el.textContent?.trim())
  );
  console.log("   Final Scoreboard:", scoreboard);

  await pageA.screenshot({ path: "multiplayer_victory_playerA.png" });
  await pageB.screenshot({ path: "multiplayer_victory_playerB.png" });

  await browser.close();
  return { success: true, roomCode, scoreboard };
}
```

---

## 7. Anti-Bot, Rate Limiting & Concurrency Considerations

1. **Durable Object Burst Throttling**:
   - `ARCHITECTURE.md` notes that non-cursor messages are rate-limited via a token bucket to prevent flood attacks on Cloudflare free tier.
   - Test scripts should insert modest delays (`300ms - 600ms`) between player guesses rather than spamming simultaneous clicks in tight loops.
2. **Cursor Broadcast Throttles**:
   - The relay floors cursor relaying at 150ms client-side and 150ms server-side, and only relays when more than one player is present in the room. Automated tests tracking cursor movements should expect ~6-7 cursor frames/second.
3. **Session Ghosts & Cleanup**:
   - Closed browser contexts disconnect WebSocket connections cleanly. If a test crashes abruptly without sending a WebSocket close frame, the Cloudflare DO alarm sweeps ghost seats within a 10-minute grace window, freeing the room.
4. **Room Identifiers**:
   - Always use `open:<6-char>` format (the alphabet is uppercase alphanumeric without confusing characters `0, O, 1, I, L`). Do not attempt to synthesize fake Discord IDs (the worker strictly rejects non-matching Discord instance IDs with code `4004`).

---

## 8. Summary Checklist for Implementation Agent

- [x] **Target Environment**: Point directly to `https://georush.losers-lab.workers.dev/`. No local build or server startup is required.
- [x] **Browser Runner**: Import `{ chromium }` from `./client/node_modules/playwright-core` and launch with `{ channel: "chrome", headless: true }`.
- [x] **Coordinate Precision**: Always map `centroidHint` via `matrixTransform(g.getScreenCTM())` to guarantee clicking directly on the SVG landmass.
- [x] **Multiplayer Structure**: Use two browser contexts on the same Chrome instance to simulate two distinct players in the same game room.
- [x] **Logging & Screenshots**: Capture console logs, WebSocket latency, and screenshots on game completion to fulfill Acceptance Criteria R1 & R2.
