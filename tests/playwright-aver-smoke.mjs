#!/usr/bin/env node
/**
 * Compact 3-test Playwright smoke suite for the GeoRush Aver WASM-GC port.
 * Runs inside Docker (`mcr.microsoft.com/playwright:v1.65.0-noble`) against
 * the local Dockerized `workerd` server (`http://host.docker.internal:8787`).
 *
 * Tests:
 *   1. Browser boot & WASM-GC load (`georush.wasm` 200, zero uncaught errors).
 *   2. WebSocket connects to `GameRoom` DO (`?room=SMK234`, `#SMK234` chip visible).
 *   3. SVG region click dispatches Aver WASM-GC adjudication (HUD stats update).
 */
import assert from "node:assert/strict";
import { readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { chromium } from "../client/node_modules/playwright-core/index.mjs";

const BASE = process.env.GEORUSH_URL ?? "http://host.docker.internal:8787";

function findChromiumExecutable() {
  const root = "/ms-playwright";
  if (!existsSync(root)) return undefined;
  for (const dir of readdirSync(root).filter((d) => d.startsWith("chromium-")).sort().reverse()) {
    for (const rel of ["chrome-linux64/chrome", "chrome-linux/chrome"]) {
      const candidate = path.join(root, dir, rel);
      if (existsSync(candidate)) return candidate;
    }
  }
  return undefined;
}

const executablePath = findChromiumExecutable();

async function withPage(fn) {
  const browser = await chromium.launch({ headless: true, executablePath });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      errors.push(`console.error: ${msg.text()}`);
    }
  });
  try {
    await fn(page, errors);
  } finally {
    await browser.close();
  }
}

let passed = 0;

// Test 1: Browser boot & WASM-GC artifact load
await withPage(async (page, errors) => {
  const wasmResponses = [];
  page.on("response", (res) => {
    if (res.url().endsWith(".wasm")) {
      wasmResponses.push({ url: res.url(), status: res.status() });
    }
  });
  await page.goto(BASE, { waitUntil: "networkidle" });
  const bodyText = await page.evaluate(() => document.body.innerText);
  try {
    await page.getByRole("button", { name: "Solo practice" }).waitFor({ timeout: 10_000 });
  } catch (err) {
    console.error("BODY TEXT:", bodyText);
    console.error("WASM RESPONSES:", JSON.stringify(wasmResponses));
    console.error("PAGE ERRORS:", errors);
    throw err;
  }
  assert.ok(
    wasmResponses.some((r) => r.status === 200 && r.url.includes("georush")),
    `Expected georush*.wasm HTTP 200, got: ${JSON.stringify(wasmResponses)}`,
  );
  assert.deepEqual(errors, [], `Unexpected errors on boot: ${errors.join(" | ")}`);
  console.log("✔ Test 1: Browser boot & georush.wasm load (HTTP 200, zero errors)");
  passed += 1;
});

// Test 2: WebSocket connects to GameRoom Durable Object
await withPage(async (page, errors) => {
  let wsConnected = false;
  page.on("websocket", (ws) => {
    if (decodeURIComponent(ws.url()).includes("/api/room/open:SMK234")) {
      wsConnected = true;
    }
  });
  await page.goto(`${BASE}/?room=SMK234`, { waitUntil: "networkidle" });
  await page.locator(".code-chip", { hasText: "#SMK234" }).waitFor({ timeout: 15_000 });
  assert.equal(wsConnected, true, "Expected WebSocket upgrade to /api/room/open:SMK234");
  assert.deepEqual(errors, [], `Unexpected errors in online lobby: ${errors.join(" | ")}`);
  console.log("✔ Test 2: WebSocket connected to GameRoom DO (/api/room/open:SMK234)");
  passed += 1;
});

// Test 3: SVG click dispatches Aver WASM-GC adjudication and updates HUD
await withPage(async (page, errors) => {
  await page.goto(BASE, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Solo practice" }).click();
  await page.locator(".lobby-panel").waitFor({ timeout: 10_000 });

  // Pick a compact pack (Continents = 7 large regions) so clicking hits reliably.
  await page.locator(".pack-card", { hasText: "Continents" }).click();
  await page.locator(".lobby-panel button.btn.full").first().click();

  await page.locator(".hud-top").waitFor({ timeout: 15_000 });
  await page.locator("svg.map-svg [data-region-id]").first().waitFor({ timeout: 15_000 });

  const initialAccuracy = (await page.locator(".hud-stats .stat.bad, .hud-stats .stat.good").first().textContent())?.trim();
  assert.equal(initialAccuracy, "—", `Expected initial Aver accuracy em-dash, got "${initialAccuracy}"`);

  // Click rendered SVG regions until Aver adjudicates a hit or miss (updates accuracy away from em-dash).
  const regions = page.locator("svg.map-svg path[data-region-id]");
  const count = await regions.count();
  assert.ok(count > 0, "Expected rendered SVG map region paths");

  let adjudicated = false;
  for (let i = 0; i < Math.min(count, 4); i += 1) {
    const box = await regions.nth(i).boundingBox();
    if (!box || box.width < 10 || box.height < 10) continue;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(300);
    const accText = (await page.locator(".hud-stats .stat").nth(2).textContent())?.trim();
    if (accText && accText !== "—" && accText.endsWith("%")) {
      adjudicated = true;
      break;
    }
  }
  assert.equal(adjudicated, true, "Expected SVG click to dispatch Aver adjudication and update HUD accuracy");
  assert.deepEqual(errors, [], `Unexpected errors during play click: ${errors.join(" | ")}`);
  console.log("✔ Test 3: SVG click dispatched Aver adjudication & updated HUD via WASM-GC");
  passed += 1;
});

console.log(`\nPlaywright Aver smoke suite passed: ${passed}/3`);
