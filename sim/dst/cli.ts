#!/usr/bin/env node
/**
 * CLI for GeoRush Deterministic Simulation Testing (DST).
 * Usage:
 *   npm run sim:dst -- --seeds 10000
 *   npm run sim:replay -- --seed 42
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadPackFeatureIds } from "./packs.ts";
import { runSeed } from "./runner.ts";
import { shrinkTrace } from "./shrink.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const FAILURES_DIR = path.join(ROOT, "sim", "failures");

function parseArgs(argv: string[]) {
  let seeds = 5000;
  let startSeed = 1;
  let steps = 160;
  let replay = false;
  let singleSeed: number | null = null;
  let noShrink = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--seeds" && argv[i + 1]) {
      seeds = Number(argv[++i]);
    } else if (arg === "--start-seed" && argv[i + 1]) {
      startSeed = Number(argv[++i]);
    } else if (arg === "--steps" && argv[i + 1]) {
      steps = Number(argv[++i]);
    } else if (arg === "--seed" && argv[i + 1]) {
      singleSeed = Number(argv[++i]);
    } else if (arg === "--replay") {
      replay = true;
    } else if (arg === "--no-shrink") {
      noShrink = true;
    }
  }
  return { seeds, startSeed, steps, replay, singleSeed, noShrink };
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  const packFeatureIds = loadPackFeatureIds();

  if (args.replay || args.singleSeed !== null) {
    const seed = args.singleSeed ?? 1;
    const t0 = performance.now();
    const res = runSeed(seed, { steps: args.steps, packFeatureIds, recordTrace: true });
    const elapsedMs = performance.now() - t0;
    if (res.ok) {
      console.log(
        `sim:replay seed=${seed} PASSED (${res.stepsExecuted} steps in ${elapsedMs.toFixed(1)}ms)`,
      );
      process.exit(0);
    }
    reportFailure(seed, res, packFeatureIds, args.noShrink);
    process.exit(1);
  }

  const t0 = performance.now();
  let totalSteps = 0;
  for (let i = 0; i < args.seeds; i++) {
    const seed = args.startSeed + i;
    const res = runSeed(seed, { steps: args.steps, packFeatureIds, recordTrace: false });
    totalSteps += res.stepsExecuted;
    if (!res.ok) {
      // Re-run failing seed with full trace capture for reproduction artifact.
      const traced = runSeed(seed, { steps: args.steps, packFeatureIds, recordTrace: true });
      reportFailure(seed, traced, packFeatureIds, args.noShrink);
      process.exit(1);
    }
  }

  const elapsedSec = Math.max(0.001, (performance.now() - t0) / 1000);
  const seedsPerSec = Math.round(args.seeds / elapsedSec);
  const stepsPerSec = Math.round(totalSteps / elapsedSec);
  console.log(
    `sim:dst PASSED: ${args.seeds} seeds, ${totalSteps} simulated steps in ${(elapsedSec * 1000).toFixed(0)}ms (${seedsPerSec} seeds/sec, ${stepsPerSec} steps/sec)`,
  );
}

function reportFailure(
  seed: number,
  res: ReturnType<typeof runSeed>,
  packFeatureIds: Readonly<Record<string, readonly string[]>>,
  noShrink: boolean,
): void {
  const violation = res.violation!;
  const shrunk = noShrink
    ? []
    : shrinkTrace(seed, res.trace, violation.invariant, packFeatureIds);

  fs.mkdirSync(FAILURES_DIR, { recursive: true });
  const outPath = path.join(FAILURES_DIR, `seed-${seed}.json`);
  fs.writeFileSync(
    outPath,
    JSON.stringify(
      {
        seed,
        invariant: violation.invariant,
        message: violation.message,
        failingStep: res.failingStep,
        failingCommand: res.failingCommand,
        replayCommand: `npm run sim:replay -- --seed ${seed}`,
        shrunkTraceLength: shrunk.length,
        shrunkTrace: shrunk,
        trace: res.trace,
      },
      null,
      2,
    ),
    "utf8",
  );

  console.error(`\n✖ DST INVARIANT VIOLATION`);
  console.error(`  Seed:      ${seed}`);
  console.error(`  Invariant: ${violation.invariant}`);
  console.error(`  Step:      ${res.failingStep}`);
  console.error(`  Detail:    ${violation.message}`);
  console.error(`  Replay:    npm run sim:replay -- --seed ${seed}`);
  console.error(`  Artifact:  ${path.relative(ROOT, outPath).replaceAll("\\", "/")}`);
  if (shrunk.length > 0) {
    console.error(`  Shrunk:    ${shrunk.length} minimal step(s) (from ${res.trace.length}):`);
    for (const s of shrunk) {
      console.error(`    - @${s.nowMs} ${JSON.stringify(s.command)}`);
    }
  }
}

main();
