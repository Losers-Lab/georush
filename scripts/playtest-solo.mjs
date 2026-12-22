#!/usr/bin/env node
import { createRequire } from "node:module";
import path from "node:path";
import fs from "node:fs/promises";

const require = createRequire(import.meta.url);
const { chromium } = require("../client/node_modules/playwright-core");

const BASE_URL = process.env.PLAYTEST_URL || "https://georush.losers-lab.workers.dev/";
const ARTIFACTS_DIR = path.resolve("c:/Users/arham/programs/georush/.agents/teamwork/worker_playtest_m1");
const SCREENSHOTS_DIR = path.join(ARTIFACTS_DIR, "screenshots");

export async function runSoloPlaytest(logger) {
  const log = logger || ((...args) => console.log("[SOLO]", ...args));
  log("==================================================");
  log("STARTING SINGLE-PLAYER PLAYTEST");
  log(`Target URL: ${BASE_URL}`);
  log("==================================================");

  await fs.mkdir(SCREENSHOTS_DIR, { recursive: true });

  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"]
  });

  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36"
  });

  const page = await context.newPage();

  const consoleLogs = [];
  const pageErrors = [];
  const networkErrors = [];

  page.on("console", (msg) => {
    const entry = `[CONSOLE ${msg.type().toUpperCase()}] ${msg.text()}`;
    consoleLogs.push(entry);
    if (msg.type() === "error") {
      log("Browser console error:", msg.text());
    }
  });

  page.on("pageerror", (err) => {
    const entry = `[PAGE ERROR] ${err.message}\n${err.stack}`;
    pageErrors.push(entry);
    log("PAGE ERROR:", err.message);
  });

  page.on("requestfailed", (req) => {
    const entry = `[REQ FAILED] ${req.method()} ${req.url()} - ${req.failure()?.errorText}`;
    networkErrors.push(entry);
    log("NETWORK ERROR:", entry);
  });

  const findings = [];
  const uxNotes = [];

  try {
    // 1. Boot Screen
    log("Step 1: Navigating to base URL...");
    const navStart = performance.now();
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    const navDuration = Math.round(performance.now() - navStart);
    log(`Boot page loaded in ${navDuration}ms`);

    await page.waitForSelector(".boot-panel", { timeout: 8000 });
    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, "01_solo_boot.png") });
    log("Boot screen rendered. Saved 01_solo_boot.png");

    const soloBtn = page.getByRole("button", { name: "Solo practice" });
    const createBtn = page.getByRole("button", { name: "Create online game" });
    const codeInput = page.getByPlaceholder("6-character code");
    const joinBtn = page.getByRole("button", { name: "Join" });

    if (!(await soloBtn.isVisible()) || !(await createBtn.isVisible())) {
      throw new Error("Boot screen buttons missing or not visible");
    }

    // 2. Click "Solo practice"
    log("Step 2: Entering Solo Practice...");
    await soloBtn.click();
    await page.waitForSelector(".lobby-panel", { timeout: 5000 });
    await page.waitForTimeout(400);

    const soloChip = await page.textContent(".chip.solo");
    log(`Lobby mounted with chip: "${soloChip?.trim()}"`);

    // Fetch Continents pack metadata to get feature coordinates
    const packId = "continents";
    const packRes = await fetch(`${BASE_URL}mappacks/${packId}.mappack.json`);
    const pack = await packRes.json();
    const featuresByName = Object.fromEntries(pack.features.map((f) => [f.name, f]));
    log(`Loaded pack manifest for '${pack.displayName}' with ${pack.features.length} features`);

    // Select Continents pack
    const packCard = page.getByText(pack.displayName, { exact: true }).first();
    await packCard.click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, "02_solo_lobby.png") });
    log("Selected Continents pack. Saved 02_solo_lobby.png");

    // Start round
    log("Step 3: Starting round...");
    const startBtn = page.getByRole("button", { name: /^Start/ }).first();
    await startBtn.click();
    await page.waitForSelector(".hud", { timeout: 8000 });
    await page.waitForTimeout(600);

    const initialPrompt = (await page.textContent(".prompt-name"))?.trim();
    const initialFound = (await page.textContent(".found-stat"))?.trim();
    log(`Active HUD displayed. Initial target: "${initialPrompt}", Progress: "${initialFound}"`);

    // 3. Test Zoom & Pan Controls
    log("Step 4: Testing Zoom and Pan controls...");
    const initialTransform = await page.evaluate(() => {
      const g = document.querySelector("svg.map-svg > g");
      return g?.getAttribute("transform") || "";
    });
    log(`Initial SVG transform: "${initialTransform}"`);

    // Zoom in button (+)
    const zoomInBtn = page.locator('button[aria-label="Zoom in"]');
    await zoomInBtn.click();
    await page.waitForTimeout(300);
    const transformAfterZoomIn = await page.evaluate(() => {
      const g = document.querySelector("svg.map-svg > g");
      return g?.getAttribute("transform") || "";
    });
    log(`Transform after Zoom In button: "${transformAfterZoomIn}"`);

    const scaleAfterZoomIn = parseFloat(/scale\(([^)]+)\)/.exec(transformAfterZoomIn)?.[1] || "1");
    if (scaleAfterZoomIn <= 1.0) {
      findings.push({
        type: "BUG",
        id: "BUG-ZOOM-IN",
        desc: `Zoom in button did not increase scale. Current: ${scaleAfterZoomIn}`,
        severity: "Major"
      });
    }

    // Zoom out button (-)
    const zoomOutBtn = page.locator('button[aria-label="Zoom out"]');
    await zoomOutBtn.click();
    await page.waitForTimeout(300);
    const transformAfterZoomOut = await page.evaluate(() => {
      const g = document.querySelector("svg.map-svg > g");
      return g?.getAttribute("transform") || "";
    });
    log(`Transform after Zoom Out button: "${transformAfterZoomOut}"`);

    // Reset view button (⌂)
    const resetBtn = page.locator('button[aria-label="Reset view"]');
    await resetBtn.click();
    await page.waitForTimeout(300);
    const transformAfterReset = await page.evaluate(() => {
      const g = document.querySelector("svg.map-svg > g");
      return g?.getAttribute("transform") || "";
    });
    log(`Transform after Reset View button: "${transformAfterReset}"`);

    // Mouse wheel zoom test
    const mapBox = await page.locator("svg.map-svg").boundingBox();
    if (mapBox) {
      await page.mouse.move(mapBox.x + mapBox.width / 2, mapBox.y + mapBox.height / 2);
      await page.mouse.wheel(0, -300); // wheel zoom in
      await page.waitForTimeout(300);
      const transformAfterWheel = await page.evaluate(() => {
        const g = document.querySelector("svg.map-svg > g");
        return g?.getAttribute("transform") || "";
      });
      log(`Transform after mouse wheel: "${transformAfterWheel}"`);

      // Mouse drag pan test
      await page.mouse.down();
      await page.mouse.move(mapBox.x + mapBox.width / 2 + 100, mapBox.y + mapBox.height / 2 + 80, { steps: 5 });
      await page.mouse.up();
      await page.waitForTimeout(300);
      const transformAfterPan = await page.evaluate(() => {
        const g = document.querySelector("svg.map-svg > g");
        return g?.getAttribute("transform") || "";
      });
      log(`Transform after mouse drag pan: "${transformAfterPan}"`);
    }

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, "03_solo_zoom_pan.png") });
    log("Zoom & Pan interactions tested. Saved 03_solo_zoom_pan.png");

    // Reset view for clean coordinate projection
    await resetBtn.click();
    await page.waitForTimeout(400);

    // 4. Intentional Misses & Adaptive Hint Testing
    log("Step 5: Testing intentional misses, error states, and adaptive hint ring...");
    const target1 = (await page.textContent(".prompt-name"))?.trim();
    log(`Target for miss test: "${target1}"`);
    const targetFeat = featuresByName[target1];

    // Pick 3 distinct wrong features (different from target)
    const wrongFeats = pack.features.filter((f) => f.id !== targetFeat.id).slice(0, 3);
    log(`Selected 3 distinct wrong features for miss test:`, wrongFeats.map(f => f.name));

    // Helper for centroid click
    async function clickFeatureCentroid(feat) {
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

    // Miss 1
    log(`Miss 1: Clicking "${wrongFeats[0].name}"...`);
    await clickFeatureCentroid(wrongFeats[0]);
    await page.waitForTimeout(300);
    const missClasses = await page.evaluate((id) => {
      const el = document.querySelector(`path.region[data-region-id="${id}"]`);
      return el?.getAttribute("class") || "";
    }, wrongFeats[0].id);
    log(`Miss 1 click executed. Wrong region classes: "${missClasses}"`);
    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, "04_solo_miss_flash.png") });
    log("Saved 04_solo_miss_flash.png");

    // Miss 2
    log(`Miss 2: Clicking "${wrongFeats[1].name}"...`);
    await clickFeatureCentroid(wrongFeats[1]);
    await page.waitForTimeout(400);

    // Miss 3 (triggers adaptive hint!)
    log(`Miss 3: Clicking "${wrongFeats[2].name}"...`);
    await clickFeatureCentroid(wrongFeats[2]);
    await page.waitForTimeout(600);

    // Check hint state on target
    const hintCheck = await page.evaluate((tid) => {
      const targetPath = document.querySelector(`path.region[data-region-id="${tid}"]`);
      const hasHintClass = targetPath?.classList.contains("hint");
      const hintRing = document.querySelector("circle.hint-ring");
      const hudHint = document.querySelector(".hud-hint");
      const hudHintVisible = hudHint ? !hudHint.classList.contains("hidden") : false;
      const accuracyText = document.querySelector(".stat.bad, .stat.good")?.textContent || "";
      return {
        hasHintClass,
        hasHintRing: !!hintRing,
        hudHintExists: !!hudHint,
        hudHintVisible,
        hudHintClass: hudHint?.getAttribute("class") || "",
        accuracyText
      };
    }, targetFeat.id);

    log(`Adaptive Hint Check after 3 misses:`, JSON.stringify(hintCheck));
    if (!hintCheck.hasHintClass && !hintCheck.hasHintRing) {
      findings.push({
        type: "BUG",
        id: "BUG-HINT-TRIGGER",
        desc: `3 misses did not trigger .hint outline on target '${targetFeat.name}'`,
        severity: "Major"
      });
    }

    if (hintCheck.hudHintExists && !hintCheck.hudHintVisible) {
      findings.push({
        type: "BUG",
        id: "BUG-HUD-HINT-DORMANT",
        desc: `.hud-hint banner element exists in DOM ("Tough one? The answer is outlined on the map.") but retains .hidden permanently even when 3-miss hint is active.`,
        severity: "Minor"
      });
      log("Identified potential UX/DOM issue: .hud-hint remains .hidden after 3 misses");
    }

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, "05_solo_hint_active.png") });
    log("Saved 05_solo_hint_active.png");

    // Now correctly find target 1
    log(`Now clicking correct target: "${targetFeat.name}"`);
    await clickFeatureCentroid(targetFeat);
    await page.waitForTimeout(600);

    const foundAfterHit = (await page.textContent(".found-stat"))?.trim();
    log(`Target 1 cleared! Progress: ${foundAfterHit}`);

    // 5. Complete all remaining features
    log("Step 6: Playing through all remaining rounds to 100% completion...");
    let remainingRounds = pack.features.length - 1;
    let roundNum = 2;

    while (remainingRounds > 0) {
      const currentPrompt = (await page.textContent(".prompt-name"))?.trim();
      const currentFeat = featuresByName[currentPrompt];
      if (!currentFeat) {
        log(`Warning: Current prompt "${currentPrompt}" not in manifest. Checking if victory panel appeared...`);
        if (await page.locator(".victory-panel").isVisible()) break;
        throw new Error(`Unknown prompt: ${currentPrompt}`);
      }

      const t0 = performance.now();
      await clickFeatureCentroid(currentFeat);
      const clickDuration = Math.round(performance.now() - t0);

      await page.waitForTimeout(500);

      if (roundNum === Math.floor(pack.features.length / 2)) {
        await page.screenshot({ path: path.join(SCREENSHOTS_DIR, "06_solo_midgame.png") });
        log("Saved 06_solo_midgame.png");
      }

      remainingRounds--;
      roundNum++;

      if (await page.locator(".victory-panel").isVisible()) {
        log("Victory panel appeared!");
        break;
      }
    }

    // 6. Victory Screen
    log("Step 7: Verifying Victory Screen...");
    await page.waitForSelector(".victory-panel", { timeout: 6000 });
    await page.waitForTimeout(1000); // allow confetti and stats to settle

    const victoryTitle = (await page.textContent(".victory-title"))?.trim();
    const victorySub = (await page.textContent(".victory-sub"))?.trim();
    const timeStat = (await page.locator(".stat-cell:has(.label:text('Time')) .value").textContent())?.trim();
    const guessStat = (await page.locator(".stat-cell:has(.label:text('Guesses')) .value").textContent())?.trim();
    const accuracyStat = (await page.locator(".stat-cell:has(.label:text('Accuracy')) .value").textContent())?.trim();
    const bestText = (await page.locator(".victory-best").textContent())?.trim();

    log(`Victory Screen Confirmed:`);
    log(`  Title: "${victoryTitle}"`);
    log(`  Subtitle: "${victorySub}"`);
    log(`  Time: ${timeStat}, Guesses: ${guessStat}, Accuracy: ${accuracyStat}`);
    log(`  Personal Best Line: "${bestText}"`);

    const carryWheelHidden = await page.evaluate(() => {
      const el = document.querySelector(".carry-wheel");
      return el?.classList.contains("hidden") ?? true;
    });
    log(`Carry Wheel in Solo Mode is properly hidden: ${carryWheelHidden}`);

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, "07_solo_victory.png") });
    log("Saved 07_solo_victory.png");

    // 7. Viewport Ergonomics Testing
    log("Step 8: Testing Responsive Viewports across Discord form factors...");

    // Form factor A: Desktop Discord Activity (1280x720)
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, "08_ergonomics_desktop_1280x720.png") });
    log("Captured Desktop Discord Activity (1280x720). Saved 08_ergonomics_desktop_1280x720.png");

    // Form factor B: Compact Voice Panel (800x600)
    await page.setViewportSize({ width: 800, height: 600 });
    await page.waitForTimeout(400);
    const compactStatsOverflow = await page.evaluate(() => {
      const panel = document.querySelector(".victory-panel");
      return panel ? panel.scrollHeight > panel.clientHeight : false;
    });
    log(`Compact (800x600) panel scroll overflow: ${compactStatsOverflow}`);
    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, "09_ergonomics_compact_800x600.png") });
    log("Captured Compact Voice Panel (800x600). Saved 09_ergonomics_compact_800x600.png");

    // Form factor C: Mobile Webview (390x844 - iPhone 13/14 portrait Discord Activity)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    const mobileMetrics = await page.evaluate(() => {
      const panel = document.querySelector(".victory-panel");
      const title = document.querySelector(".victory-title");
      const btn = document.querySelector(".victory-panel .btn");
      return {
        panelScrollHeight: panel?.scrollHeight,
        panelClientHeight: panel?.clientHeight,
        hasVerticalScroll: panel ? panel.scrollHeight > panel.clientHeight : false,
        btnWidth: btn?.clientWidth,
        btnHeight: btn?.clientHeight
      };
    });
    log(`Mobile Webview (390x844) metrics:`, JSON.stringify(mobileMetrics));
    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, "10_ergonomics_mobile_390x844.png") });
    log("Captured Mobile Webview (390x844). Saved 10_ergonomics_mobile_390x844.png");

    uxNotes.push({
      viewport: "390x844",
      observation: mobileMetrics.hasVerticalScroll
        ? "Victory panel content exceeds compact mobile height requiring scroll"
        : "Victory panel fits cleanly within mobile viewport"
    });

    log("Single-player playtest completed successfully!");
    return {
      success: true,
      stats: { timeStat, guessStat, accuracyStat, bestText },
      findings,
      uxNotes,
      consoleLogs,
      pageErrors,
      networkErrors
    };
  } catch (err) {
    log("ERROR in Solo Playtest:", err.message, err.stack);
    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, "solo_failure.png") }).catch(() => {});
    return {
      success: false,
      error: err.message,
      findings,
      uxNotes,
      consoleLogs,
      pageErrors,
      networkErrors
    };
  } finally {
    await browser.close();
  }
}

if (process.argv[1]?.endsWith("playtest-solo.mjs")) {
  runSoloPlaytest().then((res) => {
    console.log("FINAL RESULT:", res.success ? "SUCCESS" : "FAILED");
    if (!res.success) process.exit(1);
  });
}
