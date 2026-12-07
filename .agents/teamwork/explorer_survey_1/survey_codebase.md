# GeoRush Codebase & Architecture Survey Report

**Survey Date**: 2026-11-12  
**Target Project**: GeoRush (`c:\Users\arham\programs\georush`)  
**Deployment Target**: `https://georush.losers-lab.workers.dev/`  
**Investigator**: `teamwork_explorer` (`explorer_survey_1`)

---

## Executive Summary

GeoRush is a real-time collaborative Seterra-style geography quiz game designed primarily as a **Discord Activity** (voice channel embedded app) with full browser compatibility (standalone solo practice and browser-based multiplayer via 6-character room codes).

The system features:
1. **Frontend**: Lightweight, high-performance vanilla TypeScript client built with **Vite 7**; rendering is done via **SVG + D3-geo** and **TopoJSON-client** (no React/Vue/Angular). UI is managed with a functional declarative DOM helper (`el()`). Audio is synthesized procedurally in-browser via the Web Audio API without external audio files.
2. **Backend**: Cloudflare Worker + Cloudflare **Durable Objects** (`GameRoom` for room state & relay, `RoomBroker` for capacity gating and room discovery) running over native WebSockets with DO hibernation support.
3. **Multiplayer Mechanics**: Host-adjudicated guesses with relay verification and persistence; deterministic PRNG round shuffle; democratic map nomination and countdown rolls; live peer cursor broadcasting; live scoreboard with Discord avatars; and a weighted "who carried" victory wheel.
4. **Browser Automation Readiness**: `playwright-core` (`^1.62.1`) is already installed in `client/node_modules/playwright-core`. System Google Chrome (`v157`), Microsoft Edge, and Playwright Chromium binaries (`1243`, `1254`) are pre-installed on this Windows machine. Automated single-player and multiplayer sessions (with two or more concurrent players interacting in real-time) have been verified to execute smoothly against `https://georush.losers-lab.workers.dev/` without needing any extra installations.

---

## 1. Architecture and Tech Stack

### 1.1 High-Level Architecture Topology

```
                  ┌────────────────────────────────────────┐
                  │ Browser / Discord Activity Iframe      │
                  │   - Vite + TypeScript (client/src/)    │
                  │   - D3-geo + TopoJSON SVG rendering    │
                  │   - Web Audio API Sound Synthesizer    │
                  └───────────────────┬────────────────────┘
                                      │ HTTP Assets + API / WebSockets
                                      ▼
                  ┌────────────────────────────────────────┐
                  │ Cloudflare Worker (worker/src/index.ts)│
                  │   - Static Asset Serving (env.AppAssets│
                  │   - OAuth2 Code Exchange (/api/token)  │
                  │   - WebSocket Upgrades (/api/room/*)   │
                  └─────────┬───────────────────┬──────────┘
                            │                   │
                  admit()   ▼                   ▼
       ┌────────────────────────┐      ┌─────────────────────────┐
       │ RoomBroker DO          │      │ GameRoom DO             │
       │ (worker/src/broker.ts) │      │ (worker/src/room.ts)    │
       │  - Singleton registry  │      │  - 1 DO per room        │
       │  - Room capacity gate  │      │  - Hibernating sockets  │
       │  - Stale room eviction │      │  - Ghost-seat alarms    │
       └────────────────────────┘      │  - Nomination roll alarm│
                                       └─────────────────────────┘
```

### 1.2 Tech Stack Inventory

| Component | Technology | Version | Location / Config |
| :--- | :--- | :--- | :--- |
| **Client Bundler** | Vite | `^7.1.0` | `client/package.json` |
| **Client Language** | TypeScript | `^5.9.2` | `client/tsconfig.json` |
| **Map Rendering** | D3-geo | `^3.1.1` | `client/src/map/mapView.ts` |
| **Geometry Parser** | topojson-client | `^3.1.0` | `client/src/map/mapView.ts` |
| **Discord SDK** | @discord/embedded-app-sdk | `^2.5.0` | `client/src/main.ts` |
| **Audio** | Web Audio API (Synthesizer) | Native Browser | `client/src/audio/sfx.ts` |
| **Server Runtime** | Cloudflare Workers & Durable Objects | `compat_date: 2024-11-01` | `worker/wrangler.jsonc` |
| **Server Language** | TypeScript + Cloudflare Workers Types | `^5.20260820.1` | `worker/tsconfig.json` |
| **Test Runner** | Node.js Test Runner (`node --test`) | v26.13.0 native | `package.json` (`npm test`) |
| **Browser Automation**| Playwright Core | `^1.62.1` | `client/node_modules/playwright-core` |

### 1.3 NPM Scripts & Commands

#### Root (`package.json`)
- `npm test`: Runs Node native test suite (`node --test tests/*.test.mjs tests/*.test.ts`). **Verified: 44/44 tests pass in < 500ms.**
- `npm run verify:room`: Executes live relay contract verification over WebSockets against `wss://georush.losers-lab.workers.dev/api/room`. **Verified: 100% pass.**
- `npm run verify:mapview`: Runs map rendering verification across all packs using Playwright Chromium headless.
- `npm run packs:validate`: Validates all map pack JSON and TopoJSON files against the map contract schema.
- `npm run packs:build`: Rebuilds map packs from raw datasets.
- `npm run install:all`: Runs `npm install` in both `client` and `worker`.
- `npm run dev`: Starts local docker-compose environment.
- `npm run deploy`: Builds client, deploys worker via Wrangler, and posts patch notes.

#### Client (`client/package.json`)
- `npm --prefix client run dev`: Starts Vite dev server.
- `npm --prefix client run build`: Runs `tsc --noEmit && vite build && cp public/*.html dist/`.
- `npm --prefix client run typecheck`: Runs `tsc --noEmit`.

#### Worker (`worker/package.json`)
- `npm --prefix worker run dev`: Starts `wrangler dev --ip 0.0.0.0`.
- `npm --prefix worker run deploy`: Deploys worker to Cloudflare.

---

## 2. Code Structure and Key Modules

### 2.1 Directory Map

```
c:\Users\arham\programs\georush\
├── assets/
│   └── mappacks/               # Pre-built map pack definitions & topojson files
├── client/
│   ├── index.html              # Entry HTML with <div id="app"></div>
│   ├── package.json            # Client dependencies (vite, d3-geo, topojson, playwright-core)
│   └── src/
│       ├── main.ts             # Client entry point: auth, networking setup, screen mounting
│       ├── theme.css           # Global stylesheet: dark theme, Discord palette, HUD, animations
│       ├── audio/
│       │   └── sfx.ts          # Web Audio synth for clicks, ticks, hits, misses, victory
│       ├── game/
│       │   ├── gameClient.ts   # Core client state machine & guess adjudication
│       │   ├── packs.ts        # PackStore: fetches & caches mappacks and TopoJSON
│       │   └── shuffle.ts      # Seeded PRNG (mulberry32) & Fisher-Yates shuffle
│       ├── map/
│       │   ├── mapView.ts      # MapView: SVG viewport, pan/zoom, region click detection, badges
│       │   ├── peerCursors.ts  # Real-time peer pointer interpolation and rendering
│       │   └── svgElement.ts   # Typed SVG DOM element helper
│       ├── net/
│       │   ├── connection.ts   # Connection interface & CloseInfo types
│       │   ├── localConnection.ts # In-memory loopback connection for solo play
│       │   ├── socketConnection.ts# WebSocket connection with auto-ping
│       │   └── openRooms.ts    # 6-character room code generation & normalization
│       └── ui/
│           ├── dom.ts          # Minimal DOM construction utilities: el(), setText(), formatClock()
│           ├── lobbyScreen.ts  # Lobby screen: player list, map card grid, search, vote countdown
│           ├── playScreen.ts   # Play screen HUD: prompt bar, stats, zoom controls, ticker
│           ├── victoryScreen.ts# Victory screen: stat grid, scoreboard, play again, change map
│           ├── carryWheel.ts   # Weighted pie wheel animation celebrating the round carrier
│           ├── confetti.ts     # Canvas confetti explosion on victory
│           └── linkButtons.ts  # Discord & GitHub links
├── shared/
│   ├── answers.ts              # Text normalization utilities
│   ├── mappack.ts              # MapPack and Feature schema definitions
│   ├── pack-manifest.ts        # Manifest of 11 shipped packs (names, blurbs, URLs)
│   ├── protocol.ts             # Wire protocol: Player, Phase, RoomSnapshot, Client/Server messages
│   └── roomCodes.ts            # Room code alphabet & regex validator
├── worker/
│   ├── wrangler.jsonc          # Cloudflare Worker configuration & DO bindings
│   └── src/
│       ├── index.ts            # Worker fetch handler (/api/token, /api/room, static assets)
│       ├── room.ts             # GameRoom Durable Object: state persistence, alarm handling, relay
│       ├── broker.ts           # RoomBroker Durable Object: capacity and room registry
│       ├── roomIds.ts          # Room ID parsing (Discord instance vs open:CODE)
│       ├── ghost-sweep.ts      # Pure ghost seat eviction calculation
│       ├── vote-math.ts        # Weighted random map roll & unanimous vote calculation
│       └── capacity.ts         # KV capacity override lookup
├── tests/                      # Fast unit tests for math, shuffle, answers, contracts, client
└── scripts/                    # Pack build scripts, map verification, and live room verification
```

### 2.2 Wire Protocol (`shared/protocol.ts`)

- **Room Phases**: `"boot"` → `"lobby"` → `"playing"` → `"victory"`.
- **Client Messages (`ClientMessage`)**:
  - `{ t: "hello", name, avatar? }`: Registers player identity.
  - `{ t: "ping" }`: Transport keepalive (answered by DO hibernation auto-responder).
  - `{ t: "start", packId, order, hints? }`: Host starts game with fixed shuffled feature order.
  - `{ t: "guess", featureId }`: Player submits a guess for a region.
  - `{ t: "verdict", outcome }`: Host adjudicates guess (`{ featureId, byPlayer, correct, remaining }`).
  - `{ t: "advance", index }`: Host advances prompt target index.
  - `{ t: "win", seconds, guesses }`: Host broadcasts victory.
  - `{ t: "lobby" }`: Host returns room to lobby.
  - `{ t: "vote-lobby" }`: Player toggles vote to return to lobby (unanimous vote triggers return).
  - `{ t: "pack-vote", packId }`: Player nominates a map in the lobby.
  - `{ t: "pack-vote-resolve" }`: Nudges relay to resolve map nomination after deadline.
  - `{ t: "cursor", x, y }`: Sends peer pointer coordinates in world space.
- **Server Messages (`ServerMessage`)**:
  - `{ t: "welcome", you, snapshot }`: Initial handshake snapshot upon connection.
  - `{ t: "snapshot", snapshot }`: State update broadcast.
  - `{ t: "host", hostId }`: Broadcasts current host ID.
  - `{ t: "guess", featureId, byPlayer }`: Relays a guess to the host.
  - `{ t: "verdict", outcome }`: Broadcasts correct/incorrect result.
  - `{ t: "win", seconds, guesses, wheelSeed? }`: Relays victory event.
  - `{ t: "cursor", byPlayer, x, y }`: Relays peer cursor position.
  - `{ t: "rejected", reason }`: Sent when an action is denied.
  - `{ t: "pong" }`: Keepalive reply.

### 2.3 Shipped Map Packs (`shared/pack-manifest.ts`)

GeoRush ships with 11 distinct packs:
1. `oceans`: 5 features (Pacific, Atlantic, Indian, Arctic, Southern) — **ideal for rapid automated testing**.
2. `continents`: 7 features (Africa, Antarctica, Asia, Europe, North America, Oceania, South America) — **ideal for quick playtests**.
3. `south-america`: 12 countries.
4. `north-america`: 24 countries/territories.
5. `oceania`: 23 island nations.
6. `europe`: 47 countries.
7. `asia`: 49 countries.
8. `us-states`: 51 states + DC.
9. `africa`: 56 countries.
10. `world-landmarks`: 46 landmarks (point/dot pack).
11. `eu4-great-projects`: 70+ historical monuments (point/dot pack).

---

## 3. DOM & UI Selectors for Browser Automation

Automating GeoRush requires interacting with four distinct screen states. Below is the precise DOM selector dictionary:

### 3.1 Mode Choice Screen (Initial Browser Load)

When navigating to `/` without a `?room=` parameter:
- **Container**: `div.panel.boot-panel`
- **Solo Practice Button**:
  - Selector: `button.btn.btn-ghost.full`
  - Text: `"Solo practice"`
  - Playwright: `page.getByRole("button", { name: "Solo practice" })`
- **Create Online Game Button**:
  - Selector: `button.btn.full`
  - Text: `"Create online game"`
  - Playwright: `page.getByRole("button", { name: "Create online game" })`
- **Join with Code Input**:
  - Selector: `div.name-field > input[type="text"][maxlength="8"]`
  - Placeholder: `"6-character code"`
  - Playwright: `page.getByPlaceholder("6-character code")`
- **Join Submit Button**:
  - Selector: `div.name-field > button.btn`
  - Text: `"Join"`
  - Playwright: `page.getByRole("button", { name: "Join" })`

*Note: Navigating directly to `https://georush.losers-lab.workers.dev/?room=ROOMCODE` bypasses this screen entirely and connects straight to the online lobby.*

---

### 3.2 Lobby Screen (`phase === "lobby"`)

- **Panel Container**: `div.panel.lobby-panel`
- **Room Chip**:
  - Solo indicator: `span.chip.solo` (Text: `"Solo room"`)
  - Live indicator: `span.chip.live` (Text: `"Live room"`)
  - Room Code copy chip: `button.chip.code-chip` (Text: `#ABC234 ⧉`)
- **Name Input Field**:
  - Selector: `div.name-field > input[type="text"]`
  - Placeholder: `"What should the room call you?"`
  - Playwright: `page.getByPlaceholder("What should the room call you?")`
  - Action: Fill text and trigger `change` event to rename seat.
- **Player List**:
  - List container: `ul.player-list`
  - Player entry: `li.player-row`
  - Host crown icon: `li.player-row > span.crown` (`"♛"`)
  - Avatar / Initial: `li.player-row > span.player-avatar`
  - Self marker: `li.player-row > span.you-tag` (`"YOU"`)
- **Map Pack Picker & Search**:
  - Search input: `input.pack-search` (Placeholder: `"Search maps…"`)
  - Scroller container: `div.pack-scroller`
  - Group headers: `div.pack-group-label` (`"Countries"`, `"USA"`, `"World"`)
  - Map Pack cards: `button.pack-card`
    - Selected card: `button.pack-card.selected`
    - Title: `button.pack-card > div.pack-name`
    - Count: `button.pack-card > div.pack-count`
    - Playwright click: `page.getByText("Oceans", { exact: true }).first().click()`
- **Map Roll & Countdown Banner**:
  - Countdown element: `p.roll-banner` (displays `🎲 Rolling in Xs — N/M picked`)
  - Slot reveal overlay: `div.roll-overlay`
  - Winner announcement: `div.roll-reveal.visible`
- **Host Controls**:
  - Hints toggle checkbox: `label.hint-toggle > input[type="checkbox"]`
  - Start Game button:
    - Selector: `button.btn.full`
    - Text: `Start` or `Start — <PackName>`
    - Playwright: `page.getByRole("button", { name: /^Start/ }).click()`
  - Random Map button: `button.btn.btn-ghost.full` (Text: `"🎲 Random map"`)
  - Non-Host waiting notice: `p.waiting-note` (`"Pick a map — when everyone has..."`)

---

### 3.3 Active Play Screen (`phase === "playing"`)

- **HUD Container**: `div.hud`
- **Top / Bottom Prompt Bar**: `div.hud-top` (fixed at bottom of screen to avoid mobile iframe headers)
  - Prompt Label: `span.prompt-label` (Text: `"Find"`)
  - **Target Region Name**:
    - Selector: `span.prompt-name`
    - Example content: `"Pacific Ocean"`, `"California"`, `"France"`
    - Extraction: `await page.locator(".prompt-name").textContent()`
- **HUD Statistics**: `div.hud-stats`
  - **Found Count**: `span.stat.found-stat` (e.g. `"0 / 5"`, `"12 / 50"`)
  - **Timer Clock**: `span.stat.time` (e.g. `"00:42"`)
  - **Accuracy Percentage**: `span.stat.bad` or `span.stat.good` (e.g. `"100%"`, `"75%"`)
- **HUD Controls**:
  - Vote to Return to Menu: `button.btn-ghost.menu-btn` (Text: `"Menu"` or `"Menu ✓ 1/2"`)
  - Audio SFX Mute Toggle: `button.btn-ghost.sfx-btn` (Text: `"🔊"` or `"🔇"`)
- **Live Ticker Log**:
  - Container: `div.hud-ticker`
  - Rows: `div.ticker-row.good` (hit) / `div.ticker-row.bad` (miss)
  - Fields: `span.who` (player name), `span.what` (`" found Texas"`, `" missed on Ohio"`)
- **Zoom Controls**: `div.zoom-controls`
  - Zoom In: `button[aria-label="Zoom in"]` (Text: `"+"`)
  - Zoom Out: `button[aria-label="Zoom out"]` (Text: `"−"`)
  - Reset View: `button[aria-label="Reset view"]` (Text: `"⌂"`)
- **Toast Notifications**: `div.toast-holder > div.toast`
- **Interactive Map Canvas (SVG)**:
  - SVG Element: `svg.map-svg` (inside `div.map-holder`)
  - Root viewport group: `svg.map-svg > g`
  - **Clickable Region Path Elements**:
    - Selector: `path.region[data-region-id="<FEATURE_ID>"]`
    - Secondary hit area for tiny islands: `path.hit-area[data-region-id="<FEATURE_ID>"]`
    - Universal Playwright Locator: `page.locator('[data-region-id="' + featureId + '"]').first()`
    - Region status classes:
      - Default: `path.region`
      - Hovered: `path.region.hover`
      - Found: `path.region.found`
      - Heat 1 (1 miss before finding): `path.region.found.heat-clean` (green)
      - Heat 2 (2 misses before finding): `path.region.found.heat-warm` (yellow/gold)
      - Heat 3 (3+ misses before finding): `path.region.found.heat-hard` (red)
  - Peer Cursors: `g.cursor-layer > g.peer-cursor`
  - Finder Badges: `g.badge-layer > g` (contains clipped player avatar over found region)

---

### 3.4 Victory Screen (`phase === "victory"`)

- **Panel Container**: `div.panel.victory-panel`
- **Victory Title**: `h2.victory-title` (`"Map cleared!"`)
- **Subtitle**: `p.victory-sub` (e.g. `"Solo run complete. Try beating this time."` or `"Alice, Bob cleared it together."`)
- **Headline Stat Grid**: `div.stat-grid`
  - Time: `div.stat-cell:has(.label:text("Time")) > .value`
  - Guesses: `div.stat-cell:has(.label:text("Guesses")) > .value`
  - Accuracy: `div.stat-cell:has(.label:text("Accuracy")) > .value`
- **Personal Best**: `p.victory-best` (e.g. `"⚡ New personal best — 01:23!"`)
- **Multiplayer Scoreboard**:
  - Label: `div.section-label` (`"Who carried"`)
  - List: `ul.score-list`
  - Row: `li.score-row` (contains `.score-avatar`, `.score-name`, `.score-stats`)
- **Carry Wheel (Multiplayer only)**:
  - Container: `div.carry-wheel`
  - SVG Pie: `div.carry-wheel svg`
  - Result Banner: `div.carry-result.visible` (e.g. `"👑 Alice carried the team!"`)
- **Action Buttons**:
  - Play Again (Host only): `button.btn.full` (Text: `"Play again"`)
  - Change Map (Host only): `button.btn.btn-ghost.full` (Text: `"Change map"`)
  - Vote for Menu (Non-host): `button.btn.btn-ghost.full` (Text: `"Vote for the menu"`)
  - Waiting Note (Non-host): `p.waiting-note` (`"Ask the host to run it back."`)

---

## 4. Testing & Tooling Readiness on Windows

### 4.1 Local Tooling Status

| Tool | Status | Notes |
| :--- | :--- | :--- |
| **Node.js** | `v26.13.0` | Pre-installed and operational |
| **NPM** | `11.20.0` | Pre-installed and operational |
| **playwright-core** | Installed (`client/node_modules/playwright-core`) | Loaded and tested successfully |
| **Google Chrome** | `C:\Program Files\Google\Chrome\Application\chrome.exe` (v157) | Verified functional via Playwright `channel: 'chrome'` |
| **Microsoft Edge** | `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe` | Verified available |
| **Playwright Chromium Cache** | `C:\Users\arham\AppData\Local\ms-playwright\chromium-1254` | Pre-installed and available |
| **Deployed Target** | `https://georush.losers-lab.workers.dev/` | Live, healthy, open rooms enabled |

### 4.2 Script Gotcha on Windows: `scripts/verify-mapview.mjs`
`scripts/verify-mapview.mjs` has a hardcoded helper `findChrome()` that invokes `sh -c command -v google-chrome` and checks Linux cache path `~/.cache/ms-playwright`. On native Windows PowerShell:
- It fails PATH lookup because `sh` does not exist.
- **Fix / Workaround**: Either set the environment variable `$env:MAPVIEW_CHROME = 'C:\Program Files\Google\Chrome\Application\chrome.exe'` before running, or in custom automation scripts instantiate Playwright directly via:
  ```js
  const { chromium } = require('./client/node_modules/playwright-core');
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  ```

---

## 5. Playtesting Automation Blueprint

A complete automated playtesting script can execute both single-player and multiplayer matches against the live deployment with no local server required.

### 5.1 Solo Playtest Flow
1. Launch browser context with viewport `{ width: 1280, height: 800 }`.
2. Navigate to `https://georush.losers-lab.workers.dev/`.
3. Click `getByRole("button", { name: "Solo practice" })`.
4. Click target pack (e.g., `getByText("Oceans", { exact: true }).first().click()`).
5. Click `getByRole("button", { name: /^Start/ }).click()`.
6. Enter game loop:
   - Read `.prompt-name` text.
   - Look up feature in `assets/mappacks/oceans.mappack.json` matching `name`.
   - Click `page.locator('[data-region-id=' + feature.id + ']').first().click({ force: true })`.
   - For bug/miss testing: deliberately click wrong region to test miss flashes, streaks, and hint displays.
7. Wait for `.victory-panel` to appear; extract final time, accuracy, and guess count.

### 5.2 Multiplayer Playtest Flow (2 Bots)
1. Pick a random 6-character room code (e.g., `ROOM = "TEST" + Math.floor(10 + Math.random() * 89)`).
2. Open Player 1 (Host) and Player 2 (Guest) in separate browser contexts:
   ```js
   const hostPage = await browser.newPage();
   const guestPage = await browser.newPage();
   await Promise.all([
     hostPage.goto(`https://georush.losers-lab.workers.dev/?room=${ROOM}`),
     guestPage.goto(`https://georush.losers-lab.workers.dev/?room=${ROOM}`)
   ]);
   ```
3. Host and Guest rename themselves via `.name-field input`.
4. Verify both players appear in `.player-list` on both screens.
5. Exercise democratic voting:
   - Guest nominates `Continents`.
   - Host nominates `Oceans`.
   - Verify countdown banner appears (`.roll-banner`).
   - Host clicks `Start` or waits for roll reveal (`.roll-reveal`).
6. In-game coordination:
   - Both players receive prompt.
   - Host clicks correct region; verify Guest sees finder badge, scoreboard update, and ticker notice (`.ticker-row.good`).
   - Move mouse on Host; verify Guest sees peer cursor (`g.peer-cursor`).
   - Complete round; verify victory screen shows both players in scoreboard and carry wheel (`.carry-wheel`) spins and crowns winner.
   - Test vote to menu (`.menu-btn` / `.btn-ghost`).

---

## 6. Synthesis and Key Findings

1. **Architecture is exceptionally clean**: Decoupled state machine (`GameClient`) with pure wire contract (`shared/protocol.ts`) allows zero-dependency unit tests and deterministic simulation.
2. **Zero framework bloat**: The absence of React or heavy UI frameworks results in instant DOM updates, fast startup times, and deterministic element hierarchies for Playwright automation.
3. **Multiplayer ready out-of-the-box**: Open browser rooms (`?room=CODE`) allow automated multiplayer bots to join the production Cloudflare Worker directly without Discord credentials or mock server setups.
4. **SVG Click Precision**: All region targets carry explicit `data-region-id` attributes on both normal paths (`path.region`) and hit-halo paths (`path.hit-area`), enabling direct CSS selector targeting (`[data-region-id="..."]`) without requiring manual pixel-coordinate clicks.
