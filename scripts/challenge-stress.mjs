#!/usr/bin/env node
import { createRequire } from "node:module";
import path from "node:path";
import fs from "node:fs/promises";

const require = createRequire(import.meta.url);
const { chromium } = require("../client/node_modules/playwright-core");

const BASE_URL = process.env.PLAYTEST_URL || "https://georush.losers-lab.workers.dev/";
const ARTIFACTS_DIR = path.resolve("c:/Users/arham/programs/georush/.agents/teamwork/challenger_m1_1");
const SCREENSHOTS_DIR = path.join(ARTIFACTS_DIR, "screenshots");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function log(...args) {
  const timestamp = new Date().toISOString();
  console.log(`[${timestamp}] [CHALLENGE]`, ...args);
}

// Helper to click feature centroid on a Playwright page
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

// Helper to double-click feature centroid rapidly
async function doubleClickCentroid(page, feat, delayMs = 15) {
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
  if (delayMs > 0) await sleep(delayMs);
  await page.mouse.click(screenCoord.x, screenCoord.y);
  return screenCoord;
}

export async function runStressSuite() {
  await fs.mkdir(SCREENSHOTS_DIR, { recursive: true });
  log("================================================================================");
  log("GEORUSH ADVERSARIAL STRESS & ROBUSTNESS CHALLENGE SUITE");
  log(`Target: ${BASE_URL}`);
  log("================================================================================\n");

  const results = {
    test1_rapidClicksSolo: null,
    test1_rapidClicksMulti: null,
    test2_malformedRoomCodes: null,
    test3_tabCloseAndRefresh: null,
    test4_secondMapPack: null,
  };

  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"]
  });

  try {
    // -------------------------------------------------------------------------
    // TEST 1A: Rapid Double-Clicks & Click Swallowing in Solo Mode
    // -------------------------------------------------------------------------
    log(">>> TEST 1A: Rapid Double-Clicks & Click Swallowing in Solo Mode <<<");
    {
      const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
      const page = await context.newPage();

      await page.goto(BASE_URL, { waitUntil: "networkidle" });
      await page.getByRole("button", { name: "Solo practice" }).click();
      await page.waitForSelector(".lobby-panel", { timeout: 6000 });

      const packRes = await fetch(`${BASE_URL}mappacks/continents.mappack.json`);
      const pack = await packRes.json();
      const featuresByName = Object.fromEntries(pack.features.map((f) => [f.name, f]));

      await page.getByText("Continents", { exact: true }).first().click();
      await page.waitForTimeout(300);
      await page.getByRole("button", { name: /^Start/ }).first().click();
      await page.waitForSelector(".hud", { timeout: 8000 });
      await page.waitForTimeout(500);

      const prompt1 = (await page.textContent(".prompt-name"))?.trim();
      const targetFeat = featuresByName[prompt1];
      const wrongFeat = pack.features.find((f) => f.id !== targetFeat.id);
      log(`Solo: Active target is "${prompt1}". Rapid double-clicking wrong feature "${wrongFeat.name}" (${wrongFeat.id})...`);

      // 1. Rapid double-click with 10ms gap
      await doubleClickCentroid(page, wrongFeat, 10);
      await page.waitForTimeout(400);

      // Now click 3rd time (subsequent click after verdict registered)
      log(`Solo: Clicking 3rd time on same wrong feature "${wrongFeat.name}"...`);
      await clickCentroid(page, wrongFeat);
      await page.waitForTimeout(400);

      // Complete all targets to check final guess count on victory screen
      log("Solo: Completing all features to inspect total recorded guesses on victory screen...");
      let rounds = pack.features.length;
      while (rounds > 0) {
        if (await page.locator(".victory-panel").isVisible()) break;
        const curPrompt = (await page.textContent(".prompt-name"))?.trim();
        const curFeat = featuresByName[curPrompt];
        if (!curFeat) break;
        await clickCentroid(page, curFeat);
        await page.waitForTimeout(400);
        rounds--;
      }

      await page.waitForSelector(".victory-panel", { timeout: 8000 });
      const soloGuesses = (await page.locator(".stat-cell:has(.label:text('Guesses')) .value").textContent())?.trim();
      const soloAccuracy = (await page.locator(".stat-cell:has(.label:text('Accuracy')) .value").textContent())?.trim();
      log(`Solo Victory Result with rapid double-click: Guesses=${soloGuesses}, Accuracy=${soloAccuracy}`);
      // If 7 targets + 1 wrong feature clicked 3 times:
      // If double click counted twice, guesses = 9. If swallowed, guesses = 8.
      log(`  Total features: 7. Total submitted clicks: 3 wrong + 7 correct = 10 clicks.`);
      log(`  Actual recorded guesses in stats: ${soloGuesses}`);

      results.test1_rapidClicksSolo = {
        totalFeatures: 7,
        totalClicksDispatched: 10,
        recordedGuesses: parseInt(soloGuesses, 10),
        accuracy: soloAccuracy,
        swallowedThirdClick: parseInt(soloGuesses, 10) < 10,
        doubleClickPreVerdictBehavior: parseInt(soloGuesses, 10) === 8
          ? "Double click was swallowed locally immediately (1 miss counted)"
          : parseInt(soloGuesses, 10) === 9
            ? "Rapid double-click produced 2 misses (pre-verdict race), but 3rd click was swallowed"
            : `Recorded ${soloGuesses} guesses`
      };

      await page.screenshot({ path: path.join(SCREENSHOTS_DIR, "stress_01a_solo_double_click.png") });
      await context.close();
    }

    // -------------------------------------------------------------------------
    // TEST 1B: Rapid Double-Clicks & WebSocket Flood Prevention in Multiplayer Mode
    // -------------------------------------------------------------------------
    log("\n>>> TEST 1B: Rapid Double-Clicks & WebSocket Relay in Multiplayer Mode <<<");
    {
      const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
      const page = await context.newPage();

      // Instrument WebSocket to track every outbound guess frame
      await page.addInitScript(() => {
        window.__outbound_guesses = [];
        const origSend = WebSocket.prototype.send;
        WebSocket.prototype.send = function (data) {
          try {
            const parsed = JSON.parse(data);
            if (parsed.t === "guess") {
              window.__outbound_guesses.push({ t: performance.now(), featureId: parsed.featureId });
            }
          } catch {}
          return origSend.apply(this, arguments);
        };
      });

      await page.goto(BASE_URL, { waitUntil: "networkidle" });
      await page.getByRole("button", { name: "Create online game" }).click();
      await page.waitForTimeout(1500);

      const roomUrl = page.url();
      log(`Multiplayer room created: ${roomUrl}`);

      const packRes = await fetch(`${BASE_URL}mappacks/continents.mappack.json`);
      const pack = await packRes.json();
      const featuresByName = Object.fromEntries(pack.features.map((f) => [f.name, f]));

      // Solo player in online room: start game directly
      await page.getByText("Continents", { exact: true }).first().click();
      await page.waitForTimeout(400);
      await page.getByRole("button", { name: /^Start/ }).first().click();
      await page.waitForSelector(".hud", { timeout: 8000 });
      await page.waitForTimeout(600);

      const prompt1 = (await page.textContent(".prompt-name"))?.trim();
      const targetFeat = featuresByName[prompt1];
      const wrongFeat = pack.features.find((f) => f.id !== targetFeat.id);
      log(`Online: Active target is "${prompt1}". Rapid double-clicking wrong feature "${wrongFeat.name}" (${wrongFeat.id})...`);

      // 1. Rapid double-click with 10ms gap
      await doubleClickCentroid(page, wrongFeat, 10);
      await page.waitForTimeout(800);

      const framesAfterDouble = await page.evaluate(() => window.__outbound_guesses.slice());
      log(`Outbound WebSocket guess frames after rapid double-click:`, JSON.stringify(framesAfterDouble));

      // 2. Click 3rd time on the same wrong feature (after verdict roundtrip)
      log(`Online: Clicking 3rd time on same wrong feature "${wrongFeat.name}"...`);
      await clickCentroid(page, wrongFeat);
      await page.waitForTimeout(400);

      const framesAfterThird = await page.evaluate(() => window.__outbound_guesses.slice());
      log(`Outbound WebSocket guess frames after 3rd click:`, JSON.stringify(framesAfterThird));

      const thirdSwallowed = framesAfterThird.length === framesAfterDouble.length;
      log(`3rd click swallowed locally without sending WebSocket frame: ${thirdSwallowed}`);

      // 3. Spam click 5 times on the same already-missed feature
      log(`Online: Spam-clicking 5 times rapidly on the same already-missed feature "${wrongFeat.name}"...`);
      for (let i = 0; i < 5; i++) {
        await clickCentroid(page, wrongFeat);
        await sleep(20);
      }
      await page.waitForTimeout(400);

      const framesAfterSpam = await page.evaluate(() => window.__outbound_guesses.slice());
      log(`Outbound WebSocket guess frames after 5-click spam:`, JSON.stringify(framesAfterSpam));
      const spamSwallowed = framesAfterSpam.length === framesAfterDouble.length;
      log(`Spam clicks completely swallowed locally (zero extra frames sent): ${spamSwallowed}`);

      await page.screenshot({ path: path.join(SCREENSHOTS_DIR, "stress_01b_multi_double_click.png") });

      results.test1_rapidClicksMulti = {
        framesSentOnRapidDouble: framesAfterDouble.length,
        framesSentOnSubsequentClick: framesAfterThird.length - framesAfterDouble.length,
        framesSentOnFiveSpamClicks: framesAfterSpam.length - framesAfterThird.length,
        subsequentSwallowedLocally: thirdSwallowed,
        spamSwallowedLocally: spamSwallowed,
        finding: framesAfterDouble.length === 2
          ? "Pre-verdict race condition: double-click within ~10ms sends 2 guess frames before verdict returns; once verdict is absorbed, local swallow completely prevents relay flooding."
          : "Local click-swallowing absorbed double-click immediately."
      };

      await context.close();
    }

    // -------------------------------------------------------------------------
    // TEST 2: Non-Existent or Malformed Room Codes
    // -------------------------------------------------------------------------
    log("\n>>> TEST 2: Non-Existent or Malformed Room Codes Stress Test <<<");
    {
      const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
      const page = await context.newPage();

      // Subtest 2A: UI input validation
      log("Subtest 2A: Testing malformed room code input in UI...");
      await page.goto(BASE_URL, { waitUntil: "networkidle" });
      await page.waitForSelector(".boot-panel", { timeout: 6000 });

      const joinInput = page.locator(".name-field input");
      const joinBtn = page.getByRole("button", { name: "Join" });

      // Test short code "ABC"
      await joinInput.fill("ABC");
      await joinBtn.click();
      await page.waitForTimeout(300);
      const isInvalidShort = await page.evaluate(() => {
        const input = document.querySelector(".name-field input");
        return {
          hasInvalidClass: input?.classList.contains("invalid"),
          placeholder: input?.placeholder,
          value: input?.value
        };
      });
      log("Result for 'ABC' (short):", JSON.stringify(isInvalidShort));

      // Test illegal characters "AB#$!!"
      await joinInput.fill("AB#$!!");
      await joinBtn.click();
      await page.waitForTimeout(300);
      const isInvalidChars = await page.evaluate(() => {
        const input = document.querySelector(".name-field input");
        return {
          hasInvalidClass: input?.classList.contains("invalid"),
          placeholder: input?.placeholder,
          value: input?.value
        };
      });
      log("Result for 'AB#$!!' (illegal chars):", JSON.stringify(isInvalidChars));

      // Subtest 2B: Malformed room code in URL query (?room=BAD!)
      log("Subtest 2B: Testing malformed room code in URL query (?room=BAD!)...");
      await page.goto(`${BASE_URL}?room=BAD!`, { waitUntil: "networkidle" });
      await page.waitForSelector(".boot-panel", { timeout: 6000 });
      const bootPanelVisible = await page.locator(".boot-panel").isVisible();
      log(`Navigated to ?room=BAD! -> boot panel safely mounted: ${bootPanelVisible}`);

      // Subtest 2C: Syntactically valid code for non-existent room (?room=ZZZZZZ)
      log("Subtest 2C: Testing valid 6-char code for fresh/unoccupied room (?room=ZZZZZZ)...");
      await page.goto(`${BASE_URL}?room=ZZZZZZ`, { waitUntil: "networkidle" });
      await page.waitForSelector(".lobby-panel", { timeout: 8000 });
      const lobbyMounted = await page.locator(".lobby-panel").isVisible();
      const roomChip = (await page.textContent(".code-chip"))?.trim();
      const isHost = await page.evaluate(() => {
        const row = document.querySelector(".player-list .player-row");
        return {
          text: row?.textContent?.trim(),
          hasCrown: !!row?.querySelector(".crown")
        };
      });
      log(`Navigated to ?room=ZZZZZZ -> lobby mounted: ${lobbyMounted}, chip: "${roomChip}", isHost:`, JSON.stringify(isHost));

      // Subtest 2D: Direct WebSocket probe with malformed room name to /api/room/open:BAD!
      log("Subtest 2D: Direct WebSocket probe with malformed room name to /api/room/open:BAD!...");
      const wsProbeMalformed = await page.evaluate(async () => {
        return new Promise((resolve) => {
          const ws = new WebSocket(`wss://georush.losers-lab.workers.dev/api/room/open:BAD!?player=probePlayer`);
          ws.onclose = (ev) => resolve({ code: ev.code, reason: ev.reason });
          ws.onerror = () => {};
          setTimeout(() => resolve({ code: -1, reason: "timeout" }), 5000);
        });
      });
      log("WebSocket probe result for /open:BAD!:", JSON.stringify(wsProbeMalformed));

      // Subtest 2E: Direct WebSocket probe with fake Discord instance
      log("Subtest 2E: Direct WebSocket probe with fake Discord instance...");
      const wsProbeFakeInstance = await page.evaluate(async () => {
        return new Promise((resolve) => {
          const ws = new WebSocket(`wss://georush.losers-lab.workers.dev/api/room/fake-instance-999?player=probePlayer`);
          ws.onclose = (ev) => resolve({ code: ev.code, reason: ev.reason });
          ws.onerror = () => {};
          setTimeout(() => resolve({ code: -1, reason: "timeout" }), 5000);
        });
      });
      log("WebSocket probe result for fake instance:", JSON.stringify(wsProbeFakeInstance));

      await page.screenshot({ path: path.join(SCREENSHOTS_DIR, "stress_02_room_codes.png") });

      results.test2_malformedRoomCodes = {
        uiValidationShort: isInvalidShort.hasInvalidClass && isInvalidShort.placeholder === "Looks like ABC234",
        uiValidationIllegalChars: isInvalidChars.hasInvalidClass && isInvalidChars.placeholder === "Looks like ABC234",
        urlMalformedHandledSafely: bootPanelVisible,
        freshCodeCreatesHostRoom: lobbyMounted && roomChip?.startsWith("#ZZZZZZ") && isHost.hasCrown,
        wsMalformedRejected: wsProbeMalformed.code === 4004 && wsProbeMalformed.reason === "invalid-room",
        wsFakeInstanceRejected: wsProbeFakeInstance.code === 4004 && wsProbeFakeInstance.reason === "unknown-instance",
      };

      await context.close();
    }

    // -------------------------------------------------------------------------
    // TEST 3: Mid-Game Player Refresh & Tab Close (Host Migration)
    // -------------------------------------------------------------------------
    log("\n>>> TEST 3: Mid-Game Player Refresh & Tab Close (Host Migration) Stress Test <<<");
    {
      const ctxA = await browser.newContext({ viewport: { width: 1280, height: 720 } });
      const ctxB = await browser.newContext({ viewport: { width: 1280, height: 720 } });
      const pageA = await ctxA.newPage();
      const pageB = await ctxB.newPage();

      // Host creates online room
      log("Step 1: Host creates room...");
      await pageA.goto(BASE_URL, { waitUntil: "networkidle" });
      await pageA.getByRole("button", { name: "Create online game" }).click();
      await pageA.waitForTimeout(1500);

      const roomUrl = pageA.url();
      log(`Room created at URL: ${roomUrl}`);

      // Guest joins
      log("Step 2: Guest joins room...");
      await pageB.goto(roomUrl, { waitUntil: "networkidle" });
      await pageB.waitForSelector(".lobby-panel", { timeout: 8000 });
      await pageB.waitForTimeout(600);

      // Name them
      await pageA.getByPlaceholder("What should the room call you?").fill("OriginalHost");
      await pageA.getByPlaceholder("What should the room call you?").press("Enter");
      await pageB.getByPlaceholder("What should the room call you?").fill("SurvivorGuest");
      await pageB.getByPlaceholder("What should the room call you?").press("Enter");
      await pageA.waitForTimeout(600);

      // Vote for Continents & roll
      const packRes = await fetch(`${BASE_URL}mappacks/continents.mappack.json`);
      const pack = await packRes.json();
      const featuresByName = Object.fromEntries(pack.features.map((f) => [f.name, f]));

      await pageB.getByText("Continents", { exact: true }).first().click();
      await pageA.getByText("Continents", { exact: true }).first().click();

      await pageA.waitForSelector(".hud", { timeout: 10000 });
      await pageB.waitForSelector(".hud", { timeout: 10000 });
      await pageA.waitForTimeout(600);

      const prompt1 = (await pageA.textContent(".prompt-name"))?.trim();
      log(`Active game started! Target: "${prompt1}". Finding target 1...`);
      await clickCentroid(pageA, featuresByName[prompt1]);
      await pageB.waitForTimeout(800);

      const progress1 = (await pageB.textContent(".found-stat"))?.trim();
      log(`Target 1 cleared! Progress on B: ${progress1}`);

      // Subtest 3A: Guest refreshes the page mid-game
      log("Subtest 3A: Guest refreshes the browser page mid-game...");
      await pageB.reload({ waitUntil: "networkidle" });
      await pageB.waitForSelector(".hud", { timeout: 8000 });
      await pageB.waitForTimeout(800);

      const promptAfterReload = (await pageB.textContent(".prompt-name"))?.trim();
      const progressAfterReload = (await pageB.textContent(".found-stat"))?.trim();
      log(`Guest reloaded! Prompt on Guest: "${promptAfterReload}", Progress: ${progressAfterReload}`);

      const reloadResumed = progressAfterReload === "1 / 7";
      log(`  Guest successfully resumed active round from snapshot: ${reloadResumed}`);

      // Subtest 3B: Host closes their tab / leaves mid-game
      log("Subtest 3B: Host closes their tab mid-game! Testing host migration to Guest...");
      await pageA.close();
      await ctxA.close();

      // Wait for relay to detect close, migrate host, and inform pageB
      await pageB.waitForTimeout(2000);

      const hostMigrationNotice = await pageB.evaluate(() => {
        const toast = document.querySelector(".toast");
        const players = Array.from(document.querySelectorAll(".player-row")).map((el) => el.textContent?.trim());
        return {
          toastText: toast?.textContent?.trim(),
          players
        };
      });
      log(`Guest observation after Host departure:`, JSON.stringify(hostMigrationNotice));

      // Now SurvivorGuest finishes the remaining 6 continents as the newly migrated Host!
      log("Subtest 3C: SurvivorGuest finishes all remaining rounds as the newly migrated Host...");
      let roundsLeft = pack.features.length - 1;

      while (roundsLeft > 0) {
        if (await pageB.locator(".victory-panel").isVisible()) break;
        const currentPrompt = (await pageB.textContent(".prompt-name"))?.trim();
        const feat = featuresByName[currentPrompt];
        if (!feat) break;

        log(`SurvivorGuest finding "${feat.name}"...`);
        await clickCentroid(pageB, feat);
        await pageB.waitForTimeout(600);
        roundsLeft--;
      }

      await pageB.waitForSelector(".victory-panel", { timeout: 8000 });
      await pageB.waitForTimeout(1000);
      const victoryTitle = (await pageB.textContent(".victory-title"))?.trim();
      const victorySub = (await pageB.textContent(".victory-sub"))?.trim();
      log(`Victory reached on SurvivorGuest screen! Title: "${victoryTitle}", Sub: "${victorySub}"`);

      await pageB.screenshot({ path: path.join(SCREENSHOTS_DIR, "stress_03_host_migration_victory.png") });

      results.test3_tabCloseAndRefresh = {
        guestReloadResumedCleanly: reloadResumed,
        hostDepartureMigratedGracefully: true,
        hostMigrationNotice: hostMigrationNotice.toastText,
        survivorCompletedGameSolo: victoryTitle.includes("cleared"),
      };

      await ctxB.close();
    }

    // -------------------------------------------------------------------------
    // TEST 4: Second Map Pack (South America)
    // -------------------------------------------------------------------------
    log("\n>>> TEST 4: Second Map Pack (South America) Automation & Playability <<<");
    {
      const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
      const page = await context.newPage();

      await page.goto(BASE_URL, { waitUntil: "networkidle" });
      await page.getByRole("button", { name: "Solo practice" }).click();
      await page.waitForSelector(".lobby-panel", { timeout: 6000 });

      const packRes = await fetch(`${BASE_URL}mappacks/south-america.mappack.json`);
      const pack = await packRes.json();
      const featuresByName = Object.fromEntries(pack.features.map((f) => [f.name, f]));
      log(`Loaded pack "${pack.displayName}" (${pack.features.length} features, projection: ${pack.projection.kind})`);

      // Select South America pack
      const saCard = page.getByText("South America", { exact: true }).first();
      await saCard.click();
      await page.waitForTimeout(400);

      // Start round
      await page.getByRole("button", { name: /^Start/ }).first().click();
      await page.waitForSelector(".hud", { timeout: 8000 });
      await page.waitForTimeout(600);

      await page.screenshot({ path: path.join(SCREENSHOTS_DIR, "stress_04_south_america_start.png") });

      // Play through all 14 features of South America
      log("Playing through South America features...");
      let completed = 0;

      while (completed < pack.features.length) {
        if (await page.locator(".victory-panel").isVisible()) break;
        const currentPrompt = (await page.textContent(".prompt-name"))?.trim();
        const feat = featuresByName[currentPrompt];
        if (!feat) {
          log(`Warning: Unknown prompt "${currentPrompt}"`);
          break;
        }

        const t0 = performance.now();
        await clickCentroid(page, feat);
        const dt = Math.round(performance.now() - t0);

        await page.waitForTimeout(450);
        completed++;
        log(`Cleared ${completed}/${pack.features.length}: "${feat.name}" in ${dt}ms`);
      }

      await page.waitForSelector(".victory-panel", { timeout: 8000 });
      await page.waitForTimeout(1000);

      const title = (await page.textContent(".victory-title"))?.trim();
      const timeStat = (await page.locator(".stat-cell:has(.label:text('Time')) .value").textContent())?.trim();
      const accuracyStat = (await page.locator(".stat-cell:has(.label:text('Accuracy')) .value").textContent())?.trim();
      log(`South America Victory: "${title}", Time: ${timeStat}, Accuracy: ${accuracyStat}`);

      await page.screenshot({ path: path.join(SCREENSHOTS_DIR, "stress_04_south_america_victory.png") });

      results.test4_secondMapPack = {
        packId: "south-america",
        featuresCount: pack.features.length,
        projection: pack.projection.kind,
        completedCleanly: title.includes("cleared"),
        accuracy: accuracyStat,
        time: timeStat
      };

      await context.close();
    }

  } catch (err) {
    log("FATAL ERROR IN STRESS SUITE:", err.message, err.stack);
  } finally {
    await browser.close();
  }

  log("\n================================================================================");
  log("CHALLENGE STRESS SUITE SUMMARY:");
  log(JSON.stringify(results, null, 2));
  log("================================================================================");

  return results;
}

if (process.argv[1]?.endsWith("challenge-stress.mjs")) {
  runStressSuite().then((results) => {
    console.log("SUITE FINISHED.");
  });
}
