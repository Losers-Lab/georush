#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";
import { runSoloPlaytest } from "./playtest-solo.mjs";
import { runMultiplayerPlaytest } from "./playtest-multi.mjs";

const ARTIFACTS_DIR = path.resolve("c:/Users/arham/programs/georush/.agents/teamwork/worker_playtest_m1");
const LOG_FILE = path.join(ARTIFACTS_DIR, "playtest.log");

async function main() {
  const logLines = [];
  function logger(...args) {
    const timestamp = new Date().toISOString();
    const line = `[${timestamp}] ${args.map((a) => (typeof a === "object" ? JSON.stringify(a) : a)).join(" ")}`;
    console.log(line);
    logLines.push(line);
  }

  logger("================================================================================");
  logger("GEORUSH COMPREHENSIVE AUTOMATED PLAYTEST SUITE — MILESTONE 1");
  logger("Target Environment: https://georush.losers-lab.workers.dev/");
  logger("Test Runner: Playwright Core with Google Chrome (Channel: 'chrome')");
  logger("Host OS: Windows 11 Pro (x64)");
  logger("================================================================================\n");

  const startTime = Date.now();

  logger(">>> PHASE 1: EXECUTING SINGLE-PLAYER PLAYTEST <<<");
  const soloResult = await runSoloPlaytest(logger);

  logger("\n>>> PHASE 2: EXECUTING 2-PLAYER MULTIPLAYER PLAYTEST <<<");
  const multiResult = await runMultiplayerPlaytest(logger);

  const durationSec = ((Date.now() - startTime) / 1000).toFixed(1);

  logger("\n================================================================================");
  logger(`PLAYTEST SUITE FINISHED IN ${durationSec}s`);
  logger(`Single-Player Result: ${soloResult.success ? "PASS ✔" : "FAIL ✖"}`);
  logger(`Multiplayer Result:   ${multiResult.success ? "PASS ✔" : "FAIL ✖"}`);
  logger("================================================================================");

  // Write playtest.log
  await fs.writeFile(LOG_FILE, logLines.join("\n"), "utf8");
  logger(`Full execution log written to: ${LOG_FILE}`);

  if (!soloResult.success || !multiResult.success) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("FATAL SUITE ERROR:", err);
  process.exit(1);
});
