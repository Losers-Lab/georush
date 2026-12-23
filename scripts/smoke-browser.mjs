#!/usr/bin/env node
/**
 * Minimal 3-check Playwright visual smoke shell for GeoRush.
 *
 * IMPORTANT — SELECTORS ARE A DISPOSABLE CACHE:
 * Do NOT add exhaustive game-rule assertions here. All game logic, concurrency,
 * chaos faults, DO alarms, KV limits, and Discord OAuth flows are verified by
 * `sim:dst`, `sim:twins`, and `sim:holdouts`. When UI layout or class names
 * change, update the cached selectors below (or re-discover them with
 * Playwright MCP / vision fallback) instead of weakening invariants.
 *
 * Checks:
 *   1. App boots cleanly against the local dev server (zero pageerrors).
 *   2. Client WebSocket connects to GameRoom and receives a `welcome` snapshot.
 *   3. Clicking a real SVG region path emits a `guess` command on the WebSocket.
 */
import { spawn } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { chromium } = require("../client/node_modules/playwright-core");

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.SMOKE_PORT ?? 8787);
const SMOKE_URL = process.env.SMOKE_URL || `http://127.0.0.1:${PORT}/`;
const HEALTH_URL = new URL("/api/health", SMOKE_URL).href;

// Disposable selector cache (update freely when UI markup changes)
const SELECTORS = {
  createOnlineButton: 'button:has-text("Create online game")',
  continentsCard: 'text="Continents"',
  startButton: 'button:has-text("Start")',
  regionPath: "svg.map-svg path.region[data-region-id]",
};

function checkPortFree(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.once("listening", () => server.close(() => resolve(true)));
    server.listen(port, "127.0.0.1");
  });
}

async function waitForHealth(timeoutMs = 30_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(HEALTH_URL);
      if (res.ok) return true;
    } catch {
      // keep polling
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

function killTree(child) {
  if (!child || child.exitCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    if (process.platform === "win32") {
      const killer = spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
        stdio: "ignore",
      });
      killer.once("exit", () => resolve());
      killer.once("error", () => resolve());
    } else {
      child.once("exit", () => resolve());
      child.kill("SIGTERM");
      setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          // ignore
        }
        resolve();
      }, 3000);
    }
  });
}

async function launchBrowser() {
  try {
    return await chromium.launch({
      channel: "chrome",
      headless: true,
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    });
  } catch {
    return await chromium.launch({
      headless: true,
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    });
  }
}

async function main() {
  let serverChild = null;
  if (!process.env.SMOKE_URL) {
    const alreadyUp = await waitForHealth(1000);
    if (!alreadyUp) {
      const free = await checkPortFree(PORT);
      if (!free) {
        console.error(`Port ${PORT} is busy and ${HEALTH_URL} did not respond ok`);
        process.exit(1);
      }
      const wranglerBin = path.join(ROOT, "worker", "node_modules", "wrangler", "bin", "wrangler.js");
      serverChild = spawn(
        process.execPath,
        [
          wranglerBin,
          "dev",
          "--config",
          path.join(ROOT, "worker", "wrangler.jsonc"),
          "--var",
          "OPEN_ROOMS:true",
          "--ip",
          "127.0.0.1",
          "--port",
          String(PORT),
        ],
        { cwd: path.join(ROOT, "worker"), stdio: ["ignore", "pipe", "pipe"] },
      );
      let logs = "";
      serverChild.stdout.on("data", (d) => (logs += d.toString()));
      serverChild.stderr.on("data", (d) => (logs += d.toString()));
      if (!(await waitForHealth(35_000))) {
        console.error("Timed out starting local wrangler dev:\n" + logs);
        await killTree(serverChild);
        process.exit(1);
      }
    }
  }

  let browser = null;
  try {
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await context.newPage();

    const pageErrors = [];
    const sentFrames = [];
    const receivedFrames = [];
    let roomWsUrl = null;

    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("websocket", (ws) => {
      if (ws.url().includes("/api/room/")) {
        roomWsUrl = ws.url();
        ws.on("framesent", (ev) => {
          if (typeof ev.payload === "string") {
            try {
              sentFrames.push(JSON.parse(ev.payload));
            } catch {
              // ignore non-JSON
            }
          }
        });
        ws.on("framereceived", (ev) => {
          if (typeof ev.payload === "string") {
            try {
              receivedFrames.push(JSON.parse(ev.payload));
            } catch {
              // ignore non-JSON
            }
          }
        });
      }
    });

    // Check 1: App boots cleanly
    await page.goto(SMOKE_URL, { waitUntil: "networkidle" });
    await page.waitForSelector(SELECTORS.createOnlineButton, { timeout: 10_000 });
    if (pageErrors.length > 0) {
      throw new Error(`pageerror on boot: ${pageErrors.join("; ")}`);
    }
    console.log("✔ smoke 1/3: app boots cleanly with zero pageerrors");

    // Check 2: WebSocket connects to GameRoom and receives initial welcome snapshot
    await page.click(SELECTORS.createOnlineButton);
    await page.waitForTimeout(1500);
    const gotWelcome = receivedFrames.some((f) => f && f.t === "welcome");
    if (!roomWsUrl || !gotWelcome) {
      throw new Error(`expected GameRoom welcome frame (ws=${String(roomWsUrl)}, frames=${receivedFrames.length})`);
    }
    console.log(`✔ smoke 2/3: WebSocket connected to GameRoom and received welcome snapshot`);

    // Check 3: Clicking a real SVG region path emits a guess command
    await page.locator(SELECTORS.continentsCard).first().click();
    await page.locator(SELECTORS.startButton).first().click();
    await page.waitForSelector(SELECTORS.regionPath, { timeout: 10_000 });
    await page.waitForTimeout(400);

    // Click the first visible region with a non-empty bounding box.
    const clickedRegion = await page.evaluate((selector) => {
      const paths = [...document.querySelectorAll(selector)];
      for (const p of paths) {
        const rect = p.getBoundingClientRect();
        if (rect.width > 20 && rect.height > 20) {
          return {
            id: p.getAttribute("data-region-id"),
            x: rect.left + rect.width / 2,
            y: rect.top + rect.height / 2,
          };
        }
      }
      return null;
    }, SELECTORS.regionPath);
    if (!clickedRegion) {
      throw new Error("no clickable SVG region path found");
    }

    await page.mouse.click(clickedRegion.x, clickedRegion.y);
    await page.waitForTimeout(600);
    const guessSent = sentFrames.some((f) => f && f.t === "guess");
    if (!guessSent) {
      throw new Error(`expected guess frame after clicking region ${clickedRegion.id}; sent=${JSON.stringify(sentFrames)}`);
    }
    console.log(`✔ smoke 3/3: clicking SVG region "${clickedRegion.id}" emitted WebSocket guess command`);

    if (pageErrors.length > 0) {
      throw new Error(`pageerror during smoke: ${pageErrors.join("; ")}`);
    }
    console.log("\nsmoke:browser PASSED (3/3)");
  } finally {
    await browser?.close();
    await killTree(serverChild);
  }
}

main().catch((err) => {
  console.error("smoke:browser FAILED:", err);
  process.exit(1);
});
