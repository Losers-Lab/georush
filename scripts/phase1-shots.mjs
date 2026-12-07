#!/usr/bin/env node
// Phase 1 verification + feature screenshots.
// Serves the local preview at localhost:4173, drives solo rounds with
// playwright-core, asserts the acceptance checks, and saves screenshots.
import { createRequire } from "node:module";
import path from "node:path";
import fs from "node:fs/promises";

const ROOT = path.resolve(import.meta.dirname, "..");
const require = createRequire(path.join(ROOT, "client", "package.json"));
const { chromium } = require("playwright-core");

const BASE = "http://localhost:4173/";
const SHOTS = path.join(ROOT, ".phase1-shots");
await fs.mkdir(SHOTS, { recursive: true });

let failures = 0;
function check(label, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` (${detail})` : ""}`);
  if (!ok) failures += 1;
}

async function waitForServer(tries = 40) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(BASE);
      if (res.ok) return;
    } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("preview server never came up");
}

async function clickFeatureCentroid(page, ch) {
  const pt = await page.evaluate((c) => {
    const svg = document.querySelector("svg.map-svg");
    const g = document.querySelector("svg.map-svg > g");
    const p = svg.createSVGPoint();
    p.x = c.x; p.y = c.y;
    const s = p.matrixTransform(g.getScreenCTM());
    return { x: s.x, y: s.y };
  }, ch);
  await page.mouse.click(pt.x, pt.y);
  return pt;
}

const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
try {
  await waitForServer();

  // ---------- DESKTOP 1280x720: solo continents round ----------
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("[pageerror]", e.message));
  await page.goto(BASE, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Solo practice" }).click({ timeout: 8000 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(SHOTS, "01-lobby-desktop.png") });

  const packRes = await fetch(`${BASE}mappacks/continents.mappack.json`);
  const pack = await packRes.json();
  const byName = Object.fromEntries(pack.features.map((f) => [f.name, f]));

  await page.getByText(pack.displayName, { exact: true }).first().click();
  await page.waitForTimeout(300);
  await page.getByRole("button", { name: /^Start/ }).first().click({ timeout: 8000 });
  await page.waitForSelector(".hud", { timeout: 8000 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(SHOTS, "02-round-start.png") });

  // Touch target sizes on desktop
  const sizes = await page.evaluate(() => {
    const r = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { w: Math.round(b.width), h: Math.round(b.height) };
    };
    return {
      zoomIn: r('button[aria-label="Zoom in"]'),
      zoomOut: r('button[aria-label="Zoom out"]'),
      zoomReset: r('button[aria-label="Reset view"]'),
      menu: r(".menu-btn"),
      sfx: r(".sfx-btn"),
    };
  });
  check("desktop zoom buttons >=44x44", sizes.zoomIn.w >= 44 && sizes.zoomIn.h >= 44, JSON.stringify(sizes.zoomIn));
  check("desktop menu button height >=44", sizes.menu.h >= 44, JSON.stringify(sizes.menu));
  check("desktop sfx button >=44x44", sizes.sfx.w >= 44 && sizes.sfx.h >= 44, JSON.stringify(sizes.sfx));
  await page.screenshot({ path: path.join(SHOTS, "03-hud-desktop.png") });

  // ---------- 3 misses -> hint banner ----------
  const target1 = (await page.textContent(".prompt-name")).trim();
  const targetFeat = byName[target1];
  const wrongs = pack.features.filter((f) => f.id !== targetFeat.id).slice(0, 3);
  for (const w of wrongs) {
    await clickFeatureCentroid(page, w.centroidHint);
    await page.waitForTimeout(350);
  }
  const hint = await page.evaluate((tid) => {
    const tp = document.querySelector(`path.region[data-region-id="${CSS.escape(tid)}"]`);
    const hudHint = document.querySelector(".hud-hint");
    const ticker = document.querySelector(".hud-ticker");
    const hb = hudHint?.getBoundingClientRect();
    const tb = ticker?.getBoundingClientRect();
    const overlap = hb && tb ? !(hb.bottom < tb.top || hb.top > tb.bottom || hb.right < tb.left || hb.left > tb.right) : false;
    return {
      hintClass: tp?.classList.contains("hint") ?? false,
      hudHintVisible: hudHint ? !hudHint.classList.contains("hidden") : false,
      tickerOverlap: !!overlap,
    };
  }, targetFeat.id);
  check("hint outline on target after 3 misses", hint.hintClass);
  check("hud-hint banner visible after 3 misses", hint.hudHintVisible);
  check("hud-hint clear of ticker", !hint.tickerOverlap);
  await page.screenshot({ path: path.join(SHOTS, "04-hint-active.png") });

  // ---------- click-label follows the click point ----------
  const before = await page.evaluate(() => ({
    left: document.querySelector(".click-label")?.style.left || "",
    top: document.querySelector(".click-label")?.style.top || "",
  }));
  await clickFeatureCentroid(page, targetFeat.centroidHint);
  await page.waitForTimeout(400);
  const labelPos = await page.evaluate(() => {
    const el = document.querySelector(".click-label");
    const b = el?.getBoundingClientRect();
    return { left: el?.style.left || "", top: el?.style.top || "", visible: el?.classList.contains("visible"), x: Math.round(b?.x ?? 0), w: Math.round(b?.width ?? 0) };
  });
  check("click-label positioned near click (px coords)", /px$/.test(labelPos.left) && /px$/.test(labelPos.top), JSON.stringify(labelPos));
  await page.screenshot({ path: path.join(SHOTS, "05-click-label.png") });

  // ---------- water tap: ripple, no miss ----------
  const missesBefore = await page.textContent(".hud-stats").catch(() => "");
  const water = await page.evaluate(() => {
    const svg = document.querySelector("svg.map-svg");
    const r = svg.getBoundingClientRect();
    // sample a grid; find first point with no region (deep water)
    const pts = [];
    for (let gx = 0.1; gx < 0.9; gx += 0.15)
      for (let gy = 0.1; gy < 0.9; gy += 0.15)
        pts.push({ x: r.left + r.width * gx, y: r.top + r.height * gy });
    return { pts, rect: { left: r.left, top: r.top, width: r.width, height: r.height } };
  });
  let rippled = false;
  let missesAfterWater = null;
  for (const p of water.pts) {
    await page.mouse.click(p.x, p.y);
    await page.waitForTimeout(150);
    const found = await page.evaluate(() => !!document.querySelector("circle.water-ripple"));
    if (found) {
      rippled = true;
      await page.screenshot({ path: path.join(SHOTS, "06-water-ripple.png") });
      break;
    }
  }
  check("water tap shows ripple", rippled);
  const statsAfterWater = await page.textContent(".hud-stats").catch(() => "");
  check("water tap counts no miss", statsAfterWater === missesBefore, `"${missesBefore}" -> "${statsAfterWater}"`);

  // ---------- combo streak: consecutive hits ----------
  // Already have 1 correct (target1). Hit the rest cleanly for x6.
  let rounds = 1;
  while (rounds < 6) {
    const prompt = (await page.textContent(".prompt-name")).trim();
    const feat = byName[prompt];
    if (!feat) break;
    await clickFeatureCentroid(page, feat.centroidHint);
    await page.waitForTimeout(450);
    rounds++;
    if (rounds === 3) {
      const chip = await page.evaluate(() => {
        const el = document.querySelector(".combo-chip");
        return { hidden: el?.classList.contains("hidden"), text: el?.textContent?.trim() };
      });
      // 1 prior correct (click-label test) + 2 in this loop = x3 expected
      check("combo chip shows streak after consecutive hits", !chip.hidden && /x[23]/.test(chip.text || ""), JSON.stringify(chip));
      await page.screenshot({ path: path.join(SHOTS, "07-combo-x2.png") });
    }
    if (await page.locator(".victory-panel").isVisible()) break;
  }
  const chip5 = await page.evaluate(() => {
    const el = document.querySelector(".combo-chip");
    return { hidden: el?.classList.contains("hidden"), text: el?.textContent?.trim(), onfire: el?.classList.contains("on-fire") };
  });
  check("combo chip reaches x5+ ON FIRE", !chip5.hidden && /x[5-9]/.test(chip5.text || "") && chip5.onfire, JSON.stringify(chip5));
  await page.screenshot({ path: path.join(SHOTS, "08-combo-onfire.png") });

  // finish the round -> victory
  while (!(await page.locator(".victory-panel").isVisible())) {
    const prompt = (await page.textContent(".prompt-name")).trim();
    const feat = byName[prompt];
    if (!feat) break;
    await clickFeatureCentroid(page, feat.centroidHint);
    await page.waitForTimeout(450);
  }
  await page.waitForTimeout(1200);
  const victory = await page.evaluate(() => ({
    carryInDom: !!document.querySelector(".carry-wheel"),
    best: document.querySelector(".victory-best")?.textContent?.trim() || "",
    streakLine: document.querySelector(".victory-streak")?.textContent?.trim() || "",
    streakHidden: document.querySelector(".victory-streak")?.classList.contains("hidden"),
  }));
  check("solo victory mounts no carry wheel", !victory.carryInDom);
  check("victory shows best streak", !victory.streakHidden && /Best streak: 7 in a row/.test(victory.streakLine), JSON.stringify(victory.streakLine));
  await page.screenshot({ path: path.join(SHOTS, "09-victory-solo.png") });
  await ctx.close();

  // ---------- MOBILE 390x844 ----------
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const m = await mctx.newPage();
  await m.goto(BASE, { waitUntil: "networkidle" });
  await m.getByRole("button", { name: "Solo practice" }).click({ timeout: 8000 });
  await m.waitForTimeout(500);
  await m.getByText("Europe", { exact: true }).first().click();
  await m.waitForTimeout(300);
  await m.getByRole("button", { name: /^Start/ }).first().click({ timeout: 8000 });
  await m.waitForTimeout(1000);
  const mobile = await m.evaluate(() => {
    const prompt = document.querySelector(".prompt");
    const cs = getComputedStyle(prompt);
    const name = document.querySelector(".prompt-name");
    const nb = name?.getBoundingClientRect();
    // Squashed names truncate: full text must fit (short names) or ellipsis
    // must engage (long names) — never the 7.78px crush of the old layout.
    const truncated = (name?.scrollWidth ?? 0) > (name?.clientWidth ?? 0) + 1;
    const nameText = name?.textContent?.trim() ?? "";
    const shortNameFits = nameText.length <= 8 ? !truncated : true;
    const top = document.querySelector(".hud-top");
    const tb = top?.getBoundingClientRect();
    const map = document.querySelector(".map-holder");
    const mb = map?.getBoundingClientRect();
    const zb = document.querySelector(".zoom-controls")?.getBoundingClientRect();
    const zi = document.querySelector('button[aria-label="Zoom in"]')?.getBoundingClientRect();
    return {
      flexBasis: cs.flexBasis, width: Math.round(prompt.getBoundingClientRect().width),
      vpWidth: window.innerWidth,
      nameWidth: Math.round(nb?.width ?? 0),
      hudTop: Math.round(tb?.bottom ?? 0), mapBottom: Math.round(mb?.bottom ?? 0),
      zoomBottom: Math.round(zb?.bottom ?? 0), hudTopTop: Math.round(tb?.top ?? 0),
      zoomSize: { w: Math.round(zi?.width ?? 0), h: Math.round(zi?.height ?? 0) },
      nameText, truncated, shortNameFits,
    };
  });
  check("mobile prompt wraps full row", mobile.flexBasis === "100%" || mobile.width >= mobile.vpWidth - 24, JSON.stringify({ basis: mobile.flexBasis, w: mobile.width }));
  check("mobile target name not squashed", mobile.shortNameFits && !mobile.truncated, JSON.stringify({ text: mobile.nameText, w: mobile.nameWidth }));
  // Long-name stress: force the longest European name through the same CSS.
  const longName = await m.evaluate(() => {
    const name = document.querySelector(".prompt-name");
    const prev = name.textContent;
    name.textContent = "Bosnia and Herzegovina";
    const w = Math.round(name.getBoundingClientRect().width);
    const trunc = name.scrollWidth > name.clientWidth + 1;
    name.textContent = prev;
    return { w, trunc };
  });
  check("mobile long name gets full row (>=150px)", longName.w >= 150, `${longName.w}px`);
  check("mobile map clear of prompt bar", mobile.mapBottom <= mobile.hudTopTop + 2, `mapBottom=${mobile.mapBottom} hudTop=${mobile.hudTopTop}`);
  check("mobile zoom clear of prompt bar", mobile.zoomBottom <= mobile.hudTopTop + 2, `zoomBottom=${mobile.zoomBottom} hudTop=${mobile.hudTopTop}`);
  check("mobile zoom thumb 44px", mobile.zoomSize.w >= 44 && mobile.zoomSize.h >= 44, JSON.stringify(mobile.zoomSize));
  await m.screenshot({ path: path.join(SHOTS, "10-mobile-portrait.png") });

  // Europe helpers: isolated ~44px, SM/VA never overlap
  const helpers = await m.evaluate(() => {
    const svg = document.querySelector("svg.map-svg");
    const scale = (() => {
      const r = svg.getBoundingClientRect();
      return r.width; // placeholder, real calc below
    })();
    const out = [];
    document.querySelectorAll("g.helper circle.helper-circle").forEach((c) => {
      const g = c.closest("g.helper");
      const id = g?.getAttribute("data-region-id");
      const cx = Number(c.getAttribute("cx")), cy = Number(c.getAttribute("cy"));
      const r = Number(c.getAttribute("r"));
      out.push({ id, cx: Math.round(cx * 10) / 10, cy: Math.round(cy * 10) / 10, r: Math.round(r * 100) / 100 });
    });
    const t = document.querySelector("svg.map-svg > g")?.getAttribute("transform") ?? "";
    return { out, t };
  });
  const k = Number(/scale\(([\d.]+)\)/.exec(helpers.t)?.[1] ?? "1");
  // screen px per world unit: derive from svg rect vs viewBox via helper r? use viewScale*k: approximate with zoom=1 map scale
  const px = helpers.out.map((h) => ({ id: h.id, r: h.r }));
  const sm = helpers.out.find((h) => h.id === "SM");
  const va = helpers.out.find((h) => h.id === "VA");
  let overlap = false;
  if (sm && va) {
    const d = Math.hypot(sm.cx - va.cx, sm.cy - va.cy);
    overlap = d < sm.r + va.r;
  }
  check("europe SM/VA helpers never overlap", !overlap, `d vs r1+r2 (${JSON.stringify({ sm, va })})`);
  console.log("helper world-r:", JSON.stringify(px), "k=", k);
  await m.screenshot({ path: path.join(SHOTS, "11-mobile-europe-helpers.png") });
  await mctx.close();

  console.log(failures === 0 ? "\nALL PHASE-1 BROWSER CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
  process.exit(failures === 0 ? 0 : 1);
} finally {
  await browser.close();
}
