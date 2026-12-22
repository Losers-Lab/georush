#!/usr/bin/env node
// Phase 2 dedicated 2-bot scenario: Team Versus + Blitz Countdown.
// Host switches lobby to Team Versus + Blitz 60s, balances/swaps teams;
// both bots race claims (Red/Blue fills, tug-of-war, suppressed enemy
// cursors, +/-s blitz deltas); mobile overlap check; play-again persistence;
// co-op blitz timeout to "Time's up!".
//
// Usage: PLAYTEST_URL=http://localhost:8787/ node scripts/playtest-phase2.mjs
// Exits 0 only when every assertion holds.
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import fs from "node:fs/promises";

const require = createRequire(import.meta.url);
const { chromium } = require("../client/node_modules/playwright-core");

const BASE_URL = process.env.PLAYTEST_URL || "http://localhost:8787/";
const SHOTS = path.join(os.tmpdir(), "phase2-shots");
await fs.mkdir(SHOTS, { recursive: true });

let failures = 0;
function check(label, ok, detail = "") {
  console.log(`${ok ? "✔" : "✖"} ${label}${detail ? ` (${detail})` : ""}`);
  if (!ok) failures += 1;
}

async function clickCentroid(page, feat) {
  const coord = await page.evaluate((ch) => {
    const svg = document.querySelector("svg.map-svg");
    const g = document.querySelector("svg.map-svg > g");
    const pt = svg.createSVGPoint();
    pt.x = ch.x;
    pt.y = ch.y;
    const sp = pt.matrixTransform(g.getScreenCTM());
    return { x: sp.x, y: sp.y };
  }, feat.centroidHint);
  await page.mouse.click(coord.x, coord.y);
}

async function lobbyTeams(page) {
  return page.evaluate(() => {
    return Array.from(document.querySelectorAll(".player-list .player-row")).map((row) => ({
      text: row.textContent,
      red: !!row.querySelector(".team-pill.red"),
      blue: !!row.querySelector(".team-pill.blue"),
    }));
  });
}

async function versusScores(page) {
  return page.evaluate(() => {
    const bar = document.querySelector(".versus-bar");
    const red = document.querySelector(".versus-fill.red")?.style.width ?? "";
    const blue = document.querySelector(".versus-fill.blue")?.style.width ?? "";
    return { visible: !!bar && !bar.classList.contains("hidden"), red, blue, text: bar?.textContent ?? "" };
  });
}

async function foundFills(page) {
  return page.evaluate(() => ({
    red: document.querySelectorAll("path.region.found.team-red").length,
    blue: document.querySelectorAll("path.region.found.team-blue").length,
    coop: document.querySelectorAll("path.region.found.heat-clean, path.region.found.heat-warm, path.region.found.heat-hard").length,
  }));
}

function rectsOverlap(a, b) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

const browser = await chromium.launch({ channel: "chrome", headless: true });
const pageA = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const pageB = await browser.newPage({ viewport: { width: 1280, height: 720 } });
for (const [i, p] of [pageA, pageB].entries()) {
  p.on("pageerror", (e) => console.log(`[page${i} error] ${e.message}`));
}

try {
  // --- Lobby: create + join ---
  await pageA.goto(BASE_URL, { waitUntil: "networkidle" });
  await pageA.getByRole("button", { name: "Create online game" }).click();
  await pageA.waitForSelector(".lobby-panel", { timeout: 8000 });
  const roomUrl = pageA.url();
  await pageB.goto(roomUrl, { waitUntil: "networkidle" });
  await pageB.waitForSelector(".lobby-panel", { timeout: 8000 });
  await pageA.waitForFunction(
    () => document.querySelectorAll(".player-list .player-row").length === 2,
    { timeout: 8000 },
  );

  // --- Switch to Versus + Blitz 60s ---
  await pageA.getByRole("button", { name: /Team Versus/ }).click();
  await pageA.getByRole("button", { name: /Blitz 60s/ }).click();
  await pageB.waitForFunction(
    () => document.querySelector(".config-summary")?.textContent?.includes("Team Versus"),
    { timeout: 8000 },
  );
  const summaryB = await pageB.textContent(".config-summary");
  check("guest sees versus+blitz summary", !!summaryB?.includes("Team Versus") && !!summaryB?.includes("Blitz 60s"), summaryB?.trim());
  const hintsDefault = await pageA.evaluate(
    () => document.querySelector(".hint-toggle input")?.checked,
  );
  check("versus defaults hints off", hintsDefault === false, String(hintsDefault));
  const teamsA = await lobbyTeams(pageA);
  check("team pills render on both seats", teamsA.length === 2 && teamsA.every((t) => t.red || t.blue));

  // --- Balance + swap, then re-balance for a deterministic split ---
  await pageA.getByRole("button", { name: /Balance teams/ }).click();
  await pageA.waitForTimeout(600);
  const balanced = await lobbyTeams(pageA);
  const reds = balanced.filter((t) => t.red).length;
  const blues = balanced.filter((t) => t.blue).length;
  check("balance populates both sides", reds === 1 && blues === 1, JSON.stringify(balanced.map((t) => t.text)));
  const before = (await lobbyTeams(pageB)).map((t) => (t.red ? "red" : "blue")).join(",");
  await pageB.locator(".player-list .player-row", { hasText: "YOU" }).locator(".team-pill").click();
  await pageB.waitForTimeout(600);
  const after = (await lobbyTeams(pageB)).map((t) => (t.red ? "red" : "blue")).join(",");
  check("guest swaps own team live", before !== after, `${before} -> ${after}`);
  await pageA.getByRole("button", { name: /Balance teams/ }).click();
  await pageA.waitForTimeout(600);

  // --- Nominate + roll + autostart ---
  const packId = "continents";
  const pack = await (await fetch(`${BASE_URL}mappacks/${packId}.mappack.json`)).json();
  const byName = Object.fromEntries(pack.features.map((f) => [f.name, f]));
  await pageB.getByText(pack.displayName, { exact: true }).first().click();
  await pageA.getByText(pack.displayName, { exact: true }).first().click();
  await pageA.waitForSelector(".hud", { timeout: 15000 });
  await pageB.waitForSelector(".hud", { timeout: 15000 });
  await pageA.waitForTimeout(600);
  const clockA = await pageA.textContent(".stat.time");
  const clockB = await pageB.textContent(".stat.time");
  check("blitz clock starts at/under 60s on both", clockA?.trim() === clockB?.trim() && (clockA?.trim() ?? "") <= "01:00", `${clockA} / ${clockB}`);
  const barA = await versusScores(pageA);
  check("tug-of-war bar visible at 0-0", barA.visible && barA.red === "50%" && barA.blue === "50%");

  // --- Alternate claims Red/Blue ---
  const claimed = new Set();
  for (let i = 0; i < 2; i++) {
    const target = (await pageA.textContent(".prompt-name"))?.trim();
    const feat = byName[target];
    if (!feat) { check("claim target resolves", false, String(target)); break; }
    await clickCentroid(i % 2 === 0 ? pageA : pageB, feat);
    claimed.add(target);
    await pageA.waitForTimeout(700);
  }
  const fillsA = await foundFills(pageA);
  const fillsB = await foundFills(pageB);
  check("red+blue fills agree on both screens", fillsA.red + fillsA.blue === 2 && fillsB.red === fillsA.red && fillsB.blue === fillsA.blue, JSON.stringify(fillsA));
  check("no coop heat fills in versus", fillsA.coop === 0);
  const tug = await versusScores(pageA);
  const tugB = await versusScores(pageB);
  const total = fillsA.red + fillsA.blue;
  const expectRed = `${Math.round((fillsA.red / total) * 100)}%`;
  check(
    "tug-of-war tracks score ratio identically",
    tug.red === expectRed && tug.red === tugB.red && tug.blue === tugB.blue,
    `${tug.red}/${tug.blue} vs ${tugB.red}/${tugB.blue} (expect red ${expectRed})`,
  );

  // --- Enemy cursor suppressed both directions ---
  async function moves(page) {
    const box = await page.locator("svg.map-svg").boundingBox();
    for (let i = 0; i < 5; i++) {
      await page.mouse.move(box.x + 250 + i * 30, box.y + 200 + i * 20);
      await page.waitForTimeout(220);
    }
  }
  await moves(pageB);
  const chipsOnA = await pageA.evaluate(() => document.querySelectorAll("g.cursor-chip").length);
  check("enemy cursor hidden from red screen", chipsOnA === 0, `${chipsOnA} chips`);
  await moves(pageA);
  const chipsOnB = await pageB.evaluate(() => document.querySelectorAll("g.cursor-chip").length);
  check("enemy cursor hidden from blue screen", chipsOnB === 0, `${chipsOnB} chips`);

  // --- Blitz deltas: miss -2s, hit +3s/+5s (pre-armed waiters win the 780ms race) ---
  const targetNow = (await pageA.textContent(".prompt-name"))?.trim();
  const wrong = pack.features.find((f) => f.name !== targetNow && !claimed.has(f.name));
  check("miss target is still unclaimed", !!wrong, wrong?.name ?? "none left");
  const missWait = pageB.waitForSelector(".time-delta", { timeout: 6000 }).catch(() => null);
  await clickCentroid(pageB, wrong);
  const missPill = await missWait;
  const delta = missPill ? await missPill.textContent() : null;
  check("miss pops -2s floater", delta?.trim() === "-2s", String(delta));
  const t2 = (await pageA.textContent(".prompt-name"))?.trim();
  // Drain the stale miss pill first so the waiter can only catch the new one.
  await pageA.waitForFunction(() => !document.querySelector(".time-delta"), { timeout: 6000 }).catch(() => {});
  const hitWait = pageA.waitForSelector(".time-delta", { timeout: 6000 }).catch(() => null);
  await clickCentroid(pageA, byName[t2]);
  claimed.add(t2);
  const hitPill = await hitWait;
  const delta2 = hitPill ? await hitPill.textContent() : null;
  check("hit pops +3s/+5s floater", delta2?.trim() === "+3s" || delta2?.trim() === "+5s", String(delta2));
  const cA = await pageA.textContent(".stat.time");
  const cB = await pageB.textContent(".stat.time");
  const secs = (s) => { const [m, x] = (s?.trim() ?? "0:0").split(":").map(Number); return m * 60 + x; };
  check("blitz clocks agree on both clients", Math.abs(secs(cA) - secs(cB)) <= 1, `${cA} / ${cB}`);

  // --- Versus penalty box: escalating lockout, no miss-hints ---
  async function lockBadge(page) {
    return page.evaluate(() => {
      const badge = document.querySelector(".stat.lock:not(.hidden)");
      return badge ? badge.textContent?.trim() ?? "" : null;
    });
  }
  function lockSecs(text) {
    const n = parseFloat((text ?? "").match(/[\d.]+s/)?.[0] ?? "");
    return Number.isFinite(n) ? n : -1;
  }
  async function hintShown(page) {
    return page.evaluate(() => !document.querySelector(".hud-hint")?.classList.contains("hidden"));
  }
  async function hintTimerShown(page) {
    return page.evaluate(() => {
      const t = document.querySelector(".hint-timer");
      return !!t && !t.classList.contains("hidden");
    });
  }
  // First box: 1.5s. Badge on the misser only, hint stays hidden everywhere.
  const targetNow2 = (await pageA.textContent(".prompt-name"))?.trim();
  const wrong2 = pack.features.find((f) => f.name !== targetNow2 && !claimed.has(f.name) && f.name !== wrong?.name);
  check("lockout miss target is still unclaimed", !!wrong2, wrong2?.name ?? "none left");
  await clickCentroid(pageB, wrong2);
  await pageB.waitForFunction(() => !!document.querySelector(".stat.lock:not(.hidden)"), { timeout: 6000 });
  const badgeB1 = await lockBadge(pageB);
  check("first miss locks the misser ~1.5s", badgeB1 !== null && lockSecs(badgeB1) <= 1.6, String(badgeB1));
  check("no lock badge on the other seat", (await lockBadge(pageA)) === null, String(await lockBadge(pageA)));
  check("no miss-hint after first lockout", !(await hintShown(pageA)) && !(await hintShown(pageB)));
  check(
    "hints off means no stalemate countdown either",
    !(await hintTimerShown(pageA)) && !(await hintTimerShown(pageB)),
  );
  // A capture attempt inside the box is swallowed: no find, no verdict.
  const fillsBefore = await foundFills(pageA);
  await clickCentroid(pageB, byName[targetNow2]);
  await pageA.waitForTimeout(900);
  const fillsSwallowed = await foundFills(pageA);
  check(
    "locked capture attempt is swallowed",
    fillsSwallowed.red + fillsSwallowed.blue === fillsBefore.red + fillsBefore.blue,
    JSON.stringify(fillsSwallowed),
  );
  // Second box escalates to ~3s; still no hint from misses.
  await pageB.waitForTimeout(2000);
  const targetNow3 = (await pageA.textContent(".prompt-name"))?.trim();
  const wrong3 = pack.features.find((f) => f.name !== targetNow3 && !claimed.has(f.name) && f.name !== wrong?.name && f.name !== wrong2?.name);
  await clickCentroid(pageB, wrong3);
  await pageB.waitForFunction(() => !!document.querySelector(".stat.lock:not(.hidden)"), { timeout: 6000 });
  const badgeB2 = await lockBadge(pageB);
  check("second miss escalates lockout ~3s", badgeB2 !== null && lockSecs(badgeB2) > 2.0, String(badgeB2));
  check("no miss-hint after escalated lockout", !(await hintShown(pageA)) && !(await hintShown(pageB)));
  // Once the box expires the same capture lands and the clock still agrees.
  await pageB.waitForTimeout(3600);
  await clickCentroid(pageB, byName[targetNow3]);
  claimed.add(targetNow3);
  await pageB.waitForFunction(() => !document.querySelector(".stat.lock:not(.hidden)"), { timeout: 6000 }).catch(() => {});
  async function clockPair() {
    const a = await pageA.textContent(".stat.time");
    const b = await pageB.textContent(".stat.time");
    return [secs(a), secs(b), `${a} / ${b}`];
  }
  let [rA, rB, rLabel] = await clockPair();
  if (Math.abs(rA - rB) > 1) {
    // A verdict landing mid-read tears the pair; resample once before calling it.
    await pageA.waitForTimeout(1200);
    [rA, rB, rLabel] = await clockPair();
  }
  check("blitz clocks agree after lockout recovery", Math.abs(rA - rB) <= 1, rLabel);

  // --- Mobile 390x844 overlap ---
  await pageA.setViewportSize({ width: 390, height: 844 });
  await pageA.waitForTimeout(600);
  const boxes = await pageA.evaluate(() => {
    const r = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { x: b.x, y: b.y, width: b.width, height: b.height };
    };
    return { bar: r(".versus-bar"), ticker: r(".hud-ticker"), top: r(".hud-top"), zoom: r(".zoom-controls") };
  });
  const pairs = [["bar", "ticker"], ["bar", "top"], ["ticker", "top"], ["zoom", "top"]];
  const overlap = pairs.some(([a, b]) => boxes[a] && boxes[b] && rectsOverlap(boxes[a], boxes[b]));
  check("mobile versus HUD has zero overlap", !overlap, JSON.stringify(boxes));
  await pageA.screenshot({ path: path.join(SHOTS, "phase2-mobile-versus.png") });
  await pageA.setViewportSize({ width: 1280, height: 720 });
  await pageA.waitForTimeout(400);

  // --- Finish round, versus victory, play again keeps config ---
  for (let i = 0; i < 3; i++) {
    if ((await pageA.locator(".prompt-name").count()) === 0) break;
    const t = (await pageA.textContent(".prompt-name"))?.trim();
    if (!t || !byName[t]) break;
    await clickCentroid(pageA, byName[t]);
    claimed.add(t);
    await pageA.waitForTimeout(700);
    if ((await pageA.locator(".victory-panel").count()) > 0) break;
  }
  await pageA.waitForSelector(".victory-panel", { timeout: 15000 });
  await pageB.waitForSelector(".victory-panel", { timeout: 15000 });
  const titleA = await pageA.textContent(".victory-title");
  const subA = await pageA.textContent(".victory-sub");
  const scoreIs = (s) => (s?.match(/(\d+) — (\d+)/) ?? []).slice(1, 3).map(Number);
  const [r, b] = scoreIs(subA);
  const expectTitle = r > b ? "🔴 Red Team Wins!" : b > r ? "🔵 Blue Team Wins!" : "🤝 Tie Game!";
  check("versus victory crowns score leader", titleA?.trim() === expectTitle, `${titleA} / ${subA}`);
  await pageA.screenshot({ path: path.join(SHOTS, "phase2-versus-victory.png") });
  await pageA.getByRole("button", { name: "Play again", exact: true }).click();
  await pageA.waitForSelector(".hud", { timeout: 15000 });
  await pageB.waitForSelector(".hud", { timeout: 15000 });
  const clockAgain = await pageA.textContent(".stat.time");
  const barAgain = await versusScores(pageA);
  check("play again preserves versus+blitz", barAgain.visible && (clockAgain?.trim() ?? "") <= "01:00", clockAgain?.trim());

  // --- Back to lobby, then prove the hint countdown when hints ARE on ---
  await pageA.getByRole("button", { name: /Menu/ }).click().catch(() => {});
  await pageB.getByRole("button", { name: /Menu/ }).click().catch(() => {});
  await pageA.getByRole("button", { name: /Vote for the menu/ }).click().catch(() => {});
  await pageB.getByRole("button", { name: /Vote for the menu/ }).click().catch(() => {});
  await pageA.waitForSelector(".lobby-panel", { timeout: 15000 });
  await pageB.waitForSelector(".lobby-panel", { timeout: 15000 });
  // Labelled for versus, and off unless the host opts in.
  const hintsLabel = await pageA.textContent(".hint-toggle");
  check("versus hint label names the stalemate", /stalemate/i.test(hintsLabel ?? ""), hintsLabel?.trim());
  await pageA.locator(".hint-toggle").first().click();
  await pageA.waitForTimeout(600);
  await pageB.getByText(pack.displayName, { exact: true }).first().click();
  await pageA.getByText(pack.displayName, { exact: true }).first().click();
  await pageA.waitForSelector(".hud", { timeout: 15000 });
  await pageB.waitForSelector(".hud", { timeout: 15000 });
  await pageA.waitForTimeout(1200);
  check(
    "hints on: stalemate countdown is announced",
    (await hintTimerShown(pageA)) && (await hintTimerShown(pageB)),
    await pageA.textContent(".hint-timer"),
  );
  await pageA.getByRole("button", { name: /Menu/ }).click().catch(() => {});
  await pageB.getByRole("button", { name: /Menu/ }).click().catch(() => {});
  await pageA.waitForSelector(".lobby-panel", { timeout: 15000 });
  await pageB.waitForSelector(".lobby-panel", { timeout: 15000 });

  // --- Co-op blitz, idle to timeout ---
  await pageA.getByRole("button", { name: /Co-op/ }).click();
  await pageA.waitForTimeout(500);
  await pageB.getByText(pack.displayName, { exact: true }).first().click();
  await pageA.getByText(pack.displayName, { exact: true }).first().click();
  await pageA.waitForSelector(".hud", { timeout: 15000 });
  await pageB.waitForSelector(".hud", { timeout: 15000 });
  await pageA.waitForSelector(".victory-panel", { timeout: 95000 });
  await pageB.waitForSelector(".victory-panel", { timeout: 15000 });
  const subT = await pageA.textContent(".victory-sub");
  const clearedCell = await pageA.evaluate(() => document.querySelectorAll(".stat-cell .value")[0]?.textContent);
  check("blitz timeout ends with Time's up", !!subT?.includes("Time's up") && clearedCell?.trim() === "0/7", `${subT} / ${clearedCell}`);
  await pageA.screenshot({ path: path.join(SHOTS, "phase2-blitz-timeout.png") });
} finally {
  await browser.close();
}

if (failures > 0) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nphase 2 bot scenario verified");
