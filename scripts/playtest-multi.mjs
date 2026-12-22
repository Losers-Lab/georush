#!/usr/bin/env node
import { createRequire } from "node:module";
import path from "node:path";
import fs from "node:fs/promises";

const require = createRequire(import.meta.url);
const { chromium } = require("../client/node_modules/playwright-core");

const BASE_URL = process.env.PLAYTEST_URL || "https://georush.losers-lab.workers.dev/";
const ARTIFACTS_DIR = path.resolve("c:/Users/arham/programs/georush/.agents/teamwork/worker_playtest_m1");
const SCREENSHOTS_DIR = path.join(ARTIFACTS_DIR, "screenshots");

export async function runMultiplayerPlaytest(logger) {
  const log = logger || ((...args) => console.log("[MULTI]", ...args));
  log("==================================================");
  log("STARTING 2-PLAYER MULTIPLAYER PLAYTEST");
  log(`Target URL: ${BASE_URL}`);
  log("==================================================");

  await fs.mkdir(SCREENSHOTS_DIR, { recursive: true });

  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"]
  });

  // Isolated browser contexts (distinct localStorage, cookies, session)
  const ctxA = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/157.0.0.0 HostBot"
  });
  const ctxB = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/157.0.0.0 GuestBot"
  });

  const pageA = await ctxA.newPage();
  const pageB = await ctxB.newPage();

  const logsA = [];
  const logsB = [];
  const pageErrors = [];
  const networkErrors = [];

  pageA.on("console", (m) => logsA.push(`[A:${m.type()}] ${m.text()}`));
  pageB.on("console", (m) => logsB.push(`[B:${m.type()}] ${m.text()}`));
  pageA.on("pageerror", (e) => pageErrors.push(`[A ERROR] ${e.message}`));
  pageB.on("pageerror", (e) => pageErrors.push(`[B ERROR] ${e.message}`));
  pageA.on("requestfailed", (r) => networkErrors.push(`[A REQ] ${r.url()} ${r.failure()?.errorText}`));
  pageB.on("requestfailed", (r) => networkErrors.push(`[B REQ] ${r.url()} ${r.failure()?.errorText}`));

  const findings = [];
  const uxNotes = [];

  try {
    // 1. Host creates room
    log("Step 1: Player 1 (Host) creating online game...");
    await pageA.goto(BASE_URL, { waitUntil: "networkidle" });
    await pageA.waitForSelector(".boot-panel", { timeout: 8000 });

    const createBtn = pageA.getByRole("button", { name: "Create online game" });
    await createBtn.click();
    await pageA.waitForTimeout(1500);

    const roomUrl = pageA.url();
    const roomCodeMatch = /[?&]room=([A-Z0-9]+)/i.exec(roomUrl);
    const roomCode = roomCodeMatch ? roomCodeMatch[1].toUpperCase() : null;
    if (!roomCode) {
      throw new Error(`Failed to capture room code from URL: ${roomUrl}`);
    }
    log(`Player 1 created room! Code: ${roomCode}, URL: ${roomUrl}`);

    await pageA.screenshot({ path: path.join(SCREENSHOTS_DIR, "11_multi_p1_created_room.png") });
    log("Saved 11_multi_p1_created_room.png");

    // 2. Guest joins room
    log(`Step 2: Player 2 (Guest) joining room via URL ${roomUrl}...`);
    await pageB.goto(roomUrl, { waitUntil: "networkidle" });
    await pageB.waitForSelector(".lobby-panel", { timeout: 8000 });
    await pageB.waitForTimeout(1000);

    await pageB.screenshot({ path: path.join(SCREENSHOTS_DIR, "12_multi_p2_joined.png") });
    log("Player 2 joined. Saved 12_multi_p2_joined.png");

    // 3. Rename players and verify roster sync
    log("Step 3: Setting player names and verifying roster synchronization...");
    // Rename Player 1
    const nameInputA = pageA.getByPlaceholder("What should the room call you?");
    await nameInputA.fill("HostBot");
    await nameInputA.press("Enter");
    await pageA.waitForTimeout(400);

    // Rename Player 2
    const nameInputB = pageB.getByPlaceholder("What should the room call you?");
    await nameInputB.fill("GuestBot");
    await nameInputB.press("Enter");
    await pageB.waitForTimeout(800);

    // Verify rosters on both screens
    const rosterA = await pageA.evaluate(() => {
      return Array.from(document.querySelectorAll(".player-list .player-row")).map((el) => {
        return {
          text: el.textContent?.trim(),
          hasCrown: !!el.querySelector(".crown"),
          isYou: !!el.querySelector(".you-tag")
        };
      });
    });

    const rosterB = await pageB.evaluate(() => {
      return Array.from(document.querySelectorAll(".player-list .player-row")).map((el) => {
        return {
          text: el.textContent?.trim(),
          hasCrown: !!el.querySelector(".crown"),
          isYou: !!el.querySelector(".you-tag")
        };
      });
    });

    log("Roster seen by Player 1 (Host):", JSON.stringify(rosterA));
    log("Roster seen by Player 2 (Guest):", JSON.stringify(rosterB));

    if (rosterA.length < 2 || rosterB.length < 2) {
      throw new Error(`Roster sync failure: Player 1 sees ${rosterA.length} players, Player 2 sees ${rosterB.length} players`);
    }

    const hostCrownOnA = rosterA.some((p) => p.text?.includes("HostBot") && p.hasCrown);
    const hostCrownOnB = rosterB.some((p) => p.text?.includes("HostBot") && p.hasCrown);
    log(`Host crown verified on Player 1 screen: ${hostCrownOnA}, on Player 2 screen: ${hostCrownOnB}`);

    await pageA.screenshot({ path: path.join(SCREENSHOTS_DIR, "13_multi_lobby_roster_sync.png") });
    log("Saved 13_multi_lobby_roster_sync.png");

    // 4. Democratic Pack Nomination & Roll
    log("Step 4: Democratic Pack Nomination and Instant Unanimous Roll...");
    const packId = "continents";
    const packRes = await fetch(`${BASE_URL}mappacks/${packId}.mappack.json`);
    const pack = await packRes.json();
    const featuresByName = Object.fromEntries(pack.features.map((f) => [f.name, f]));

    // Player 2 nominates Continents
    log("Player 2 voting for Continents...");
    await pageB.getByText(pack.displayName, { exact: true }).first().click();
    await pageB.waitForTimeout(400);

    // Player 1 also nominates Continents (triggers 100% unanimous instant roll!)
    log("Player 1 voting for Continents (unanimous vote)...");
    await pageA.getByText(pack.displayName, { exact: true }).first().click();

    // Check for roll banner / reveal animation
    await pageA.waitForSelector(".roll-overlay, .roll-reveal, .hud", { timeout: 10000 });
    await pageB.waitForSelector(".roll-overlay, .roll-reveal, .hud", { timeout: 10000 });

    await pageA.screenshot({ path: path.join(SCREENSHOTS_DIR, "14_multi_map_roll.png") });
    log("Map roll triggered! Saved 14_multi_map_roll.png");

    // 5. Enter Active Round
    log("Step 5: Waiting for both players to enter active round HUD...");
    await pageA.waitForSelector(".hud", { timeout: 10000 });
    await pageB.waitForSelector(".hud", { timeout: 10000 });
    await pageA.waitForTimeout(600);

    const promptA1 = (await pageA.textContent(".prompt-name"))?.trim();
    const promptB1 = (await pageB.textContent(".prompt-name"))?.trim();
    log(`Active Round synchronized! Target on A: "${promptA1}", Target on B: "${promptB1}"`);
    if (promptA1 !== promptB1) {
      findings.push({
        type: "BUG",
        id: "BUG-PROMPT-DESYNC",
        desc: `Initial target prompt desynchronization: Player 1 has '${promptA1}', Player 2 has '${promptB1}'`,
        severity: "Critical"
      });
    }

    // Helper to click feature centroid on a specific page
    async function clickCentroid(page, feat) {
      const screenCoord = await page.evaluate((ch) => {
        const svg = document.querySelector("svg.map-svg");
        const g = document.querySelector("svg.map-svg > g");
        const pt = svg.createSVGPoint();
        pt.x = ch.x;
        pt.y = ch.y;
        const screenPt = pt.matrixTransform(g.getScreenCTM());
        return { x: screenPt.x, y: screenPt.y };
      }, feat.centroidHint);
      await page.mouse.click(screenCoord.x, screenCoord.y);
      return screenCoord;
    }

    // 6. Test Peer Cursor Relaying
    log("Step 6: Testing Peer Cursor transmission (Player 1 -> Player 2)...");
    const mapBoxA = await pageA.locator("svg.map-svg").boundingBox();
    if (mapBoxA) {
      // Move cursor across multiple points on Player 1's screen with small intervals
      for (let i = 0; i < 5; i++) {
        await pageA.mouse.move(mapBoxA.x + 250 + i * 30, mapBoxA.y + 200 + i * 20);
        await pageA.waitForTimeout(160);
      }

      // Check if Player 2 renders peer cursor chip
      const peerCursorRendered = await pageB.evaluate(() => {
        const cursor = document.querySelector("g.cursor-layer g.cursor-chip");
        const initial = cursor?.querySelector(".cursor-initial")?.textContent;
        const playerId = cursor?.getAttribute("data-player-id");
        return { rendered: !!cursor, initial, playerId };
      });
      log("Peer cursor check on Player 2 screen:", JSON.stringify(peerCursorRendered));

      await pageB.screenshot({ path: path.join(SCREENSHOTS_DIR, "15_multi_peer_cursor.png") });
      log("Saved 15_multi_peer_cursor.png");
    }

    // 7. Test Shared Miss Tracking
    log("Step 7: Testing Shared Miss Tracking (GuestBot intentionally misses)...");
    const currentPrompt = (await pageA.textContent(".prompt-name"))?.trim();
    const targetFeat1 = featuresByName[currentPrompt];
    const wrongFeat = pack.features.find((f) => f.id !== targetFeat1.id);

    log(`Current target is "${targetFeat1.name}". GuestBot clicking wrong feature "${wrongFeat.name}"...`);
    await clickCentroid(pageB, wrongFeat);
    await pageA.waitForTimeout(600);

    // Verify Player 1's ticker records GuestBot's miss
    const tickerOnA = await pageA.evaluate(() => {
      const topRow = document.querySelector(".hud-ticker .ticker-row");
      return {
        className: topRow?.className,
        who: topRow?.querySelector(".who")?.textContent,
        what: topRow?.querySelector(".what")?.textContent
      };
    });
    log("Player 1 Ticker after GuestBot miss:", JSON.stringify(tickerOnA));

    await pageA.screenshot({ path: path.join(SCREENSHOTS_DIR, "16_multi_shared_miss.png") });
    log("Saved 16_multi_shared_miss.png");

    // 8. Alternating Guesses through all rounds
    log("Step 8: Executing alternating cooperative guesses through all features...");
    let roundIndex = 0;

    while (roundIndex < pack.features.length) {
      const promptA = (await pageA.textContent(".prompt-name"))?.trim();
      const promptB = (await pageB.textContent(".prompt-name"))?.trim();

      if (promptA !== promptB) {
        log(`WARNING: Desync detected! Prompt A: "${promptA}", Prompt B: "${promptB}"`);
      }

      if (await pageA.locator(".victory-panel").isVisible()) {
        log("Victory panel reached!");
        break;
      }

      const activeFeat = featuresByName[promptA];
      if (!activeFeat) {
        if (await pageA.locator(".victory-panel").isVisible()) break;
        throw new Error(`Unknown prompt in active game: ${promptA}`);
      }

      const isHostTurn = roundIndex % 2 === 0;
      const actingPage = isHostTurn ? pageA : pageB;
      const actingName = isHostTurn ? "HostBot" : "GuestBot";
      const passivePage = isHostTurn ? pageB : pageA;

      log(`Round ${roundIndex + 1}/${pack.features.length}: ${actingName} finding "${activeFeat.name}"...`);
      await clickCentroid(actingPage, activeFeat);

      // Wait for attribution and verdict
      await passivePage.waitForTimeout(600);

      // Check finder badge and heat classes on passive page
      if (roundIndex === 0) {
        const badgeCheck = await passivePage.evaluate((fid) => {
          const region = document.querySelector(`path.region[data-region-id="${fid}"]`);
          const badges = document.querySelectorAll("g.badge-layer g");
          return {
            regionClass: region?.getAttribute("class"),
            badgeCount: badges.length
          };
        }, activeFeat.id);
        log(`Attribution verification on passive screen:`, JSON.stringify(badgeCheck));
        await passivePage.screenshot({ path: path.join(SCREENSHOTS_DIR, "17_multi_badges_and_heat.png") });
        log("Saved 17_multi_badges_and_heat.png");
      }

      roundIndex++;
      await pageA.waitForTimeout(300);
    }

    // 9. Victory Screen & Deterministic Carry Wheel
    log("Step 9: Verifying Synchronized Victory Screen & Carry Wheel...");
    await pageA.waitForSelector(".victory-panel", { timeout: 8000 });
    await pageB.waitForSelector(".victory-panel", { timeout: 8000 });
    await pageA.waitForTimeout(1000);

    const titleA = (await pageA.textContent(".victory-title"))?.trim();
    const titleB = (await pageB.textContent(".victory-title"))?.trim();
    const subA = (await pageA.textContent(".victory-sub"))?.trim();
    const subB = (await pageB.textContent(".victory-sub"))?.trim();
    log(`Victory Title A: "${titleA}", B: "${titleB}"`);
    log(`Victory Subtitle A: "${subA}", B: "${subB}"`);

    // Scoreboard verification
    const scoreboardA = await pageA.evaluate(() => {
      return Array.from(document.querySelectorAll(".score-list .score-row")).map((el) => ({
        name: el.querySelector(".score-name")?.textContent?.trim(),
        stats: el.querySelector(".score-stats")?.textContent?.trim()
      }));
    });
    const scoreboardB = await pageB.evaluate(() => {
      return Array.from(document.querySelectorAll(".score-list .score-row")).map((el) => ({
        name: el.querySelector(".score-name")?.textContent?.trim(),
        stats: el.querySelector(".score-stats")?.textContent?.trim()
      }));
    });
    log("Scoreboard on Player 1:", JSON.stringify(scoreboardA));
    log("Scoreboard on Player 2:", JSON.stringify(scoreboardB));

    // Wait for Carry Wheel spin animation (3800ms)
    log("Waiting for Carry Wheel spin animation to complete...");
    await pageA.waitForTimeout(4500);

    const carryResultA = (await pageA.textContent(".carry-result"))?.trim();
    const carryResultB = (await pageB.textContent(".carry-result"))?.trim();
    log(`Carry Result on Player 1: "${carryResultA}"`);
    log(`Carry Result on Player 2: "${carryResultB}"`);

    if (carryResultA !== carryResultB) {
      findings.push({
        type: "BUG",
        id: "BUG-CARRY-WHEEL-DESYNC",
        desc: `Carry Wheel outcome desync: Player 1 saw '${carryResultA}', Player 2 saw '${carryResultB}'`,
        severity: "Critical"
      });
    } else {
      log("✔ Carry Wheel crowned the identical winner on both screens!");
    }

    await pageA.screenshot({ path: path.join(SCREENSHOTS_DIR, "18_multi_p1_victory_wheel.png") });
    await pageB.screenshot({ path: path.join(SCREENSHOTS_DIR, "19_multi_p2_victory_wheel.png") });
    log("Saved 18_multi_p1_victory_wheel.png and 19_multi_p2_victory_wheel.png");

    // 10. Test Return to Menu / Lobby
    log("Step 10: Testing Return to Lobby (Democratic Menu Vote)...");
    // Non-host (Player 2) votes for menu
    const guestVoteBtn = pageB.locator(".victory-panel button:has-text('Vote for the menu')");
    if (await guestVoteBtn.isVisible()) {
      await guestVoteBtn.click();
      await pageB.waitForTimeout(400);
      const guestBtnTextAfter = await guestVoteBtn.textContent();
      log(`Guest vote button updated: "${guestBtnTextAfter?.trim()}"`);
    }

    // Host (Player 1) clicks "Change map"
    const changeMapBtn = pageA.locator(".victory-panel button:has-text('Change map')");
    await changeMapBtn.click();
    await pageA.waitForSelector(".lobby-panel", { timeout: 6000 });
    await pageB.waitForSelector(".lobby-panel", { timeout: 6000 });
    await pageA.waitForTimeout(500);

    const returnedLobbyA = await pageA.locator(".lobby-panel").isVisible();
    const returnedLobbyB = await pageB.locator(".lobby-panel").isVisible();
    log(`Both players returned to lobby: Player 1 = ${returnedLobbyA}, Player 2 = ${returnedLobbyB}`);

    await pageA.screenshot({ path: path.join(SCREENSHOTS_DIR, "20_multi_returned_lobby.png") });
    log("Saved 20_multi_returned_lobby.png");

    log("Multiplayer playtest completed successfully!");
    return {
      success: true,
      roomCode,
      scoreboardA,
      carryResultA,
      carryResultB,
      findings,
      uxNotes,
      logsA,
      logsB,
      pageErrors,
      networkErrors
    };
  } catch (err) {
    log("ERROR in Multiplayer Playtest:", err.message, err.stack);
    await pageA.screenshot({ path: path.join(SCREENSHOTS_DIR, "multi_p1_failure.png") }).catch(() => {});
    await pageB.screenshot({ path: path.join(SCREENSHOTS_DIR, "multi_p2_failure.png") }).catch(() => {});
    return {
      success: false,
      error: err.message,
      findings,
      uxNotes,
      logsA,
      logsB,
      pageErrors,
      networkErrors
    };
  } finally {
    await browser.close();
  }
}

if (process.argv[1]?.endsWith("playtest-multi.mjs")) {
  runMultiplayerPlaytest().then((res) => {
    console.log("FINAL RESULT:", res.success ? "SUCCESS" : "FAILED");
    if (!res.success) process.exit(1);
  });
}
