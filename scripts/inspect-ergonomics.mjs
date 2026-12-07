import { createRequire } from "node:module";
import path from "node:path";
import fs from "node:fs/promises";

const require = createRequire(import.meta.url);
const { chromium } = require("../client/node_modules/playwright-core");

const BASE_URL = process.env.PLAYTEST_URL || "https://georush.losers-lab.workers.dev/";
const OUT_DIR = path.resolve("c:/Users/arham/programs/georush/.agents/teamwork/reviewer_m1_2");

async function main() {
  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"]
  });

  const results = {};

  // Viewport A: Desktop 1280x720
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Solo practice" }).click();
    await page.waitForTimeout(500);
    await page.getByRole("button", { name: /^Start/ }).click();
    await page.waitForSelector(".hud", { timeout: 8000 });
    await page.waitForTimeout(600);

    // Measure tap targets and geometry
    const desktopMetrics = await page.evaluate(() => {
      const zoomIn = document.querySelector('button[aria-label="Zoom in"]')?.getBoundingClientRect();
      const zoomOut = document.querySelector('button[aria-label="Zoom out"]')?.getBoundingClientRect();
      const zoomReset = document.querySelector('button[aria-label="Reset view"]')?.getBoundingClientRect();
      const menuBtn = document.querySelector('.menu-btn')?.getBoundingClientRect();
      const sfxBtn = document.querySelector('.sfx-btn')?.getBoundingClientRect();
      const promptBar = document.querySelector('.hud-top')?.getBoundingClientRect();
      const mapHolder = document.querySelector('.map-holder')?.getBoundingClientRect();
      const zoomControls = document.querySelector('.zoom-controls')?.getBoundingClientRect();

      return {
        zoomIn: { width: zoomIn?.width, height: zoomIn?.height },
        zoomOut: { width: zoomOut?.width, height: zoomOut?.height },
        zoomReset: { width: zoomReset?.width, height: zoomReset?.height },
        menuBtn: { width: menuBtn?.width, height: menuBtn?.height },
        sfxBtn: { width: sfxBtn?.width, height: sfxBtn?.height },
        promptBar: { top: promptBar?.top, bottom: promptBar?.bottom, height: promptBar?.height },
        mapHolder: { top: mapHolder?.top, bottom: mapHolder?.bottom, height: mapHolder?.height },
        zoomControls: { bottom: zoomControls?.bottom, top: zoomControls?.top, height: zoomControls?.height }
      };
    });

    results.desktop1280x720 = desktopMetrics;
    await page.screenshot({ path: path.join(OUT_DIR, "active_desktop_1280x720.png") });
    await page.close();
  }

  // Viewport B: Compact 800x600
  {
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Solo practice" }).click();
    await page.waitForTimeout(500);
    await page.getByRole("button", { name: /^Start/ }).click();
    await page.waitForSelector(".hud", { timeout: 8000 });
    await page.waitForTimeout(600);

    const compactMetrics = await page.evaluate(() => {
      const promptBar = document.querySelector('.hud-top')?.getBoundingClientRect();
      const promptName = document.querySelector('.prompt-name')?.getBoundingClientRect();
      const promptContainer = document.querySelector('.prompt')?.getBoundingClientRect();
      const stats = document.querySelector('.hud-stats')?.getBoundingClientRect();
      const menuBtn = document.querySelector('.menu-btn')?.getBoundingClientRect();
      const sfxBtn = document.querySelector('.sfx-btn')?.getBoundingClientRect();
      const zoomControls = document.querySelector('.zoom-controls')?.getBoundingClientRect();
      const svg = document.querySelector('svg.map-svg')?.getBoundingClientRect();

      return {
        promptBar: { height: promptBar?.height, top: promptBar?.top, bottom: promptBar?.bottom },
        promptName: { width: promptName?.width, height: promptName?.height },
        stats: { width: stats?.width, height: stats?.height },
        menuBtn: { width: menuBtn?.width, height: menuBtn?.height },
        sfxBtn: { width: sfxBtn?.width, height: sfxBtn?.height },
        zoomControls: { top: zoomControls?.top, bottom: zoomControls?.bottom },
        svg: { width: svg?.width, height: svg?.height }
      };
    });

    results.compact800x600 = compactMetrics;
    await page.screenshot({ path: path.join(OUT_DIR, "active_compact_800x600.png") });
    await page.close();
  }

  // Viewport C: Mobile 390x844
  {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Solo practice" }).click();
    await page.waitForTimeout(500);
    await page.getByRole("button", { name: /^Start/ }).click();
    await page.waitForSelector(".hud", { timeout: 8000 });
    await page.waitForTimeout(600);

    const mobileMetrics = await page.evaluate(() => {
      const promptBar = document.querySelector('.hud-top')?.getBoundingClientRect();
      const promptName = document.querySelector('.prompt-name')?.getBoundingClientRect();
      const stats = document.querySelector('.hud-stats')?.getBoundingClientRect();
      const menuBtn = document.querySelector('.menu-btn')?.getBoundingClientRect();
      const sfxBtn = document.querySelector('.sfx-btn')?.getBoundingClientRect();
      const zoomControls = document.querySelector('.zoom-controls')?.getBoundingClientRect();
      const mapHolder = document.querySelector('.map-holder')?.getBoundingClientRect();
      const transform = document.querySelector('svg.map-svg > g')?.getAttribute('transform');

      return {
        promptBar: {
          height: promptBar?.height,
          top: promptBar?.top,
          bottom: promptBar?.bottom,
          wrapped: promptBar ? promptBar.height > 60 : false
        },
        promptName: { width: promptName?.width, height: promptName?.height, text: promptName?.textContent },
        stats: { top: stats?.top, left: stats?.left, width: stats?.width, height: stats?.height },
        menuBtn: { top: menuBtn?.top, left: menuBtn?.left, width: menuBtn?.width, height: menuBtn?.height },
        sfxBtn: { top: sfxBtn?.top, left: sfxBtn?.left, width: sfxBtn?.width, height: sfxBtn?.height },
        zoomControls: {
          top: zoomControls?.top,
          bottom: zoomControls?.bottom,
          overlapPromptBar: zoomControls && promptBar ? zoomControls.bottom > promptBar.top : false
        },
        mapHolder: {
          bottom: mapHolder?.bottom,
          overlapPromptBar: mapHolder && promptBar ? mapHolder.bottom > promptBar.top : false
        },
        transform
      };
    });

    results.mobile390x844 = mobileMetrics;
    await page.screenshot({ path: path.join(OUT_DIR, "active_mobile_390x844.png") });
    await page.close();
  }

  // Pack with helper circles (e.g. Europe) to measure helper circle tap target
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Solo practice" }).click();
    await page.waitForTimeout(500);

    // Pick Europe pack
    const europeCard = page.getByText("Europe", { exact: true }).first();
    if (await europeCard.isVisible()) {
      await europeCard.click();
      await page.waitForTimeout(400);
      await page.getByRole("button", { name: /^Start/ }).click();
      await page.waitForSelector(".hud", { timeout: 8000 });
      await page.waitForTimeout(800);

      const helperMetrics = await page.evaluate(() => {
        const circles = Array.from(document.querySelectorAll('circle.helper-circle'));
        const firstCircle = circles[0]?.getBoundingClientRect();
        return {
          count: circles.length,
          firstCircle: {
            width: firstCircle?.width,
            height: firstCircle?.height
          }
        };
      });
      results.helpersEurope = helperMetrics;
      await page.screenshot({ path: path.join(OUT_DIR, "active_europe_helpers.png") });
    }
    await page.close();
  }

  await browser.close();
  console.log("INSPECTION_RESULTS:" + JSON.stringify(results, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
