#!/usr/bin/env node
/**
 * Differential fuzzing harness: runs `tsGameCore` and `bendGameCore` side-by-side
 * on the exact same virtual clock, seeded PRNG, and chaos workload (including
 * simultaneous final-region races).
 *
 * Usage:
 *   npm run sim:diff -- --seeds 10000
 *   npm run sim:diff:replay -- --seed 42
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  bendGameCore,
  tsGameCore,
  type CoreEnv,
  type RoomCommand,
  type RoomState,
  type TimerId,
} from "../../shared/core/index.ts";
import { PACK_IDS } from "../../shared/pack-manifest.ts";
import { assertPlainJsonBoundary, deepFreeze } from "./boundary.ts";
import { ChaosGenerator } from "./chaos.ts";
import { VirtualClock } from "./clock.ts";
import { loadPackFeatureIds } from "./packs.ts";
import { createSimRng } from "./prng.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const FAILURES_DIR = path.join(ROOT, "sim", "failures");

function isTimerId(id: string): id is TimerId {
  return id === "pack-vote" || id === "blitz-timeout" || id === "maintenance";
}

function assertKeyOrderEqual(a: unknown, b: unknown, loc: string): void {
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") {
    return;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    const arrA = a as unknown[];
    const arrB = b as unknown[];
    const len = Math.min(arrA.length, arrB.length);
    for (let i = 0; i < len; i++) {
      assertKeyOrderEqual(arrA[i], arrB[i], `${loc}[${i}]`);
    }
    return;
  }
  const objA = a as Record<string, unknown>;
  const objB = b as Record<string, unknown>;
  const keysA = Object.keys(objA);
  const keysB = Object.keys(objB);
  // In tsGameCore, Broadcast effect literals alternate {message, exceptPlayerId}
  // vs {exceptPlayerId, message}; all Record maps and state/view/snapshot fields
  // must match exact key ordering.
  if (loc.startsWith("effects[") && objA.type === "Broadcast" && objB.type === "Broadcast") {
    assert.deepStrictEqual([...keysA].sort(), [...keysB].sort(), `Key set mismatch at ${loc}`);
  } else {
    assert.deepStrictEqual(keysA, keysB, `Key order mismatch at ${loc}`);
  }
  for (const k of keysA) {
    assertKeyOrderEqual(objA[k], objB[k], `${loc}.${k}`);
  }
}

function commandSender(cmd: RoomCommand): string | null {
  switch (cmd.type) {
    case "Join":
    case "Leave":
      return cmd.playerId;
    case "Start":
    case "Guess":
    case "Verdict":
    case "Advance":
    case "Win":
    case "Lobby":
    case "VoteLobby":
    case "PackVote":
    case "SetConfig":
    case "SetTeam":
    case "BalanceTeams":
      return cmd.senderId;
    case "PackVoteResolve":
    case "BlitzTimeout":
    case "ReconcileGhosts":
    case "TimerFired":
      return null;
  }
}

type DiffFailure = {
  seed: number;
  step: number;
  kind: string;
  nowMs: number;
  command: RoomCommand;
  error: string;
  tsValue: unknown;
  bendValue: unknown;
};

type DiffSeedResult = {
  ok: boolean;
  stepsExecuted: number;
  failure: DiffFailure | null;
};

function comparePair(
  seed: number,
  step: number,
  nowMs: number,
  command: RoomCommand,
  kind: string,
  tsVal: unknown,
  bendVal: unknown,
): DiffFailure | null {
  try {
    assert.deepStrictEqual(bendVal, tsVal);
    assertKeyOrderEqual(tsVal, bendVal, kind);
    return null;
  } catch (err) {
    return {
      seed,
      step,
      kind,
      nowMs,
      command,
      error: err instanceof Error ? err.message : String(err),
      tsValue: tsVal,
      bendValue: bendVal,
    };
  }
}

function runDiffSeed(
  seed: number,
  steps: number,
  packFeatureIds: Readonly<Record<string, readonly string[]>>,
): DiffSeedResult {
  const simRng = createSimRng(seed);
  const clock = new VirtualClock<RoomCommand | "timer">(1_700_000_000_000);
  const chaos = new ChaosGenerator(seed, packFeatureIds);

  let tsState: RoomState = deepFreeze(tsGameCore.initialState(seed));
  let bendState: RoomState = deepFreeze(bendGameCore.initialState(seed));

  const initCheck = comparePair(seed, 0, clock.nowMs, { type: "TimerFired", timerId: null, livePlayerIds: null, roomId: null }, "initialState", tsState, bendState);
  if (initCheck) {
    return { ok: false, stepsExecuted: 0, failure: initCheck };
  }

  let stepsExecuted = 0;

  const execCommand = (command: RoomCommand): DiffFailure | null => {
    stepsExecuted += 1;
    const env: CoreEnv = {
      nowMs: clock.nowMs,
      validPackIds: PACK_IDS,
      packFeatureIds,
    };

    const tsRes = tsGameCore.reduce(tsState, command, env);
    const bendRes = bendGameCore.reduce(bendState, command, env);
    tsState = deepFreeze(tsRes.state);
    bendState = deepFreeze(bendRes.state);

    if (stepsExecuted === 1 || stepsExecuted % 25 === 0) {
      assertPlainJsonBoundary(bendRes.state, `bend.state@${stepsExecuted}`);
      assertPlainJsonBoundary(bendRes.events, `bend.events@${stepsExecuted}`);
      assertPlainJsonBoundary(bendRes.effects, `bend.effects@${stepsExecuted}`);
      assertPlainJsonBoundary(
        bendGameCore.view(bendRes.state, bendRes.state.hostId, clock.nowMs),
        `bend.view@${stepsExecuted}`,
      );
    }

    const stateFail = comparePair(seed, stepsExecuted, clock.nowMs, command, "state", tsRes.state, bendRes.state);
    if (stateFail) return stateFail;

    const eventsFail = comparePair(seed, stepsExecuted, clock.nowMs, command, "events", tsRes.events, bendRes.events);
    if (eventsFail) return eventsFail;

    const effectsFail = comparePair(seed, stepsExecuted, clock.nowMs, command, "effects", tsRes.effects, bendRes.effects);
    if (effectsFail) return effectsFail;

    const hostViewFail = comparePair(
      seed,
      stepsExecuted,
      clock.nowMs,
      command,
      "view(host)",
      tsGameCore.view(tsRes.state, tsRes.state.hostId, clock.nowMs),
      bendGameCore.view(bendRes.state, bendRes.state.hostId, clock.nowMs),
    );
    if (hostViewFail) return hostViewFail;

    const sender = commandSender(command);
    if (sender !== null && sender !== tsRes.state.hostId) {
      const senderViewFail = comparePair(
        seed,
        stepsExecuted,
        clock.nowMs,
        command,
        `view(${sender})`,
        tsGameCore.view(tsRes.state, sender, clock.nowMs),
        bendGameCore.view(bendRes.state, sender, clock.nowMs),
      );
      if (senderViewFail) return senderViewFail;
    }

    const tsSnap = tsGameCore.encodeSnapshot(tsRes.state, clock.nowMs, true);
    const bendSnap = bendGameCore.encodeSnapshot(bendRes.state, clock.nowMs, true);
    const snapFail = comparePair(seed, stepsExecuted, clock.nowMs, command, "encodeSnapshot", tsSnap, bendSnap);
    if (snapFail) return snapFail;

    const decSnapFail = comparePair(
      seed,
      stepsExecuted,
      clock.nowMs,
      command,
      "decodeSnapshot",
      tsGameCore.decodeSnapshot(tsSnap, tsRes.state.order, tsRes.state.rngState),
      bendGameCore.decodeSnapshot(bendSnap, bendRes.state.order, bendRes.state.rngState),
    );
    if (decSnapFail) return decSnapFail;

    const tsPersisted = tsGameCore.encodePersistedState(tsRes.state);
    const bendPersisted = bendGameCore.encodePersistedState(bendRes.state);
    const encPersFail = comparePair(seed, stepsExecuted, clock.nowMs, command, "encodePersistedState", tsPersisted, bendPersisted);
    if (encPersFail) return encPersFail;

    const decPersFail = comparePair(
      seed,
      stepsExecuted,
      clock.nowMs,
      command,
      "decodePersistedState",
      tsGameCore.decodePersistedState(tsPersisted, tsRes.state.rngState),
      bendGameCore.decodePersistedState(bendPersisted, bendRes.state.rngState),
    );
    if (decPersFail) return decPersFail;

    for (const effect of tsRes.effects) {
      if (effect.type === "ScheduleTimer") {
        clock.schedule(effect.id, effect.atMs, "timer", effect.soonestOnly);
      } else if (effect.type === "CancelTimer") {
        clock.cancel(effect.id);
      } else if (effect.type === "Teardown") {
        clock.cancel("pack-vote");
        clock.cancel("blitz-timeout");
        clock.cancel("maintenance");
      }
    }
    return null;
  };

  for (let i = 0; i < steps; i++) {
    const action = chaos.nextAction(tsState);
    if (!action.drop) {
      const targetAt =
        action.exactAtMs !== undefined
          ? Math.max(clock.nowMs, action.exactAtMs)
          : clock.nowMs + action.delayMs;
      clock.enqueue(targetAt, action.command, "cmd");
      if (action.burst) {
        for (const extra of action.burst) {
          clock.enqueue(targetAt, extra, "race");
        }
      }
      if (action.duplicate) {
        const dupOffset = 1 + Math.floor(simRng.nextFloat() * 50);
        clock.enqueue(targetAt + dupOffset, action.command, "dup");
      }
    }

    const nextEvt = clock.next();
    if (!nextEvt) {
      continue;
    }
    const cmd: RoomCommand =
      nextEvt.payload === "timer"
        ? {
            type: "TimerFired",
            timerId: isTimerId(nextEvt.id) ? nextEvt.id : null,
            livePlayerIds: tsState.players.map((p) => p.id),
            roomId: null,
          }
        : nextEvt.payload;
    const fail = execCommand(cmd);
    if (fail) return { ok: false, stepsExecuted, failure: fail };
  }

  let drainGuard = 0;
  while (clock.size > 0 && drainGuard < 64) {
    drainGuard += 1;
    const nextEvt = clock.next();
    if (!nextEvt) break;
    if (nextEvt.id === "maintenance" && nextEvt.atMs > clock.nowMs + 2 * 60 * 60_000) {
      break;
    }
    const cmd: RoomCommand =
      nextEvt.payload === "timer"
        ? {
            type: "TimerFired",
            timerId: isTimerId(nextEvt.id) ? nextEvt.id : null,
            livePlayerIds: tsState.players.map((p) => p.id),
            roomId: null,
          }
        : nextEvt.payload;
    const fail = execCommand(cmd);
    if (fail) return { ok: false, stepsExecuted, failure: fail };
    if (nextEvt.id === "maintenance" && tsState.phase === "lobby" && tsState.packVoteDeadline === null) {
      break;
    }
  }

  return { ok: true, stepsExecuted, failure: null };
}

function parseArgs(argv: string[]) {
  let seeds = 10000;
  let startSeed = 1;
  let steps = 160;
  let replay = false;
  let singleSeed: number | null = null;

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
    }
  }
  return { seeds, startSeed, steps, replay, singleSeed };
}

function reportFailure(failure: DiffFailure): void {
  fs.mkdirSync(FAILURES_DIR, { recursive: true });
  const outPath = path.join(FAILURES_DIR, `diff-seed-${failure.seed}.json`);
  fs.writeFileSync(
    outPath,
    JSON.stringify(
      {
        ...failure,
        replayCommand: `npm run sim:diff:replay -- --seed ${failure.seed}`,
      },
      null,
      2,
    ),
    "utf8",
  );
  console.error(`\n✖ DIFFERENTIAL DIVERGENCE (tsGameCore vs bendGameCore)`);
  console.error(`  Seed:     ${failure.seed}`);
  console.error(`  Step:     ${failure.step}`);
  console.error(`  Kind:     ${failure.kind}`);
  console.error(`  Command:  ${JSON.stringify(failure.command)}`);
  console.error(`  Error:    ${failure.error}`);
  console.error(`  Replay:   npm run sim:diff:replay -- --seed ${failure.seed}`);
  console.error(`  Artifact: ${path.relative(ROOT, outPath).replaceAll("\\", "/")}`);
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  const packFeatureIds = loadPackFeatureIds();

  if (args.replay || args.singleSeed !== null) {
    const seed = args.singleSeed ?? 1;
    const t0 = performance.now();
    const res = runDiffSeed(seed, args.steps, packFeatureIds);
    const elapsedMs = performance.now() - t0;
    if (res.ok) {
      console.log(
        `sim:diff:replay seed=${seed} PASSED (${res.stepsExecuted} steps in ${elapsedMs.toFixed(1)}ms)`,
      );
      process.exit(0);
    }
    reportFailure(res.failure!);
    process.exit(1);
  }

  const t0 = performance.now();
  let totalSteps = 0;
  for (let i = 0; i < args.seeds; i++) {
    const seed = args.startSeed + i;
    const res = runDiffSeed(seed, args.steps, packFeatureIds);
    totalSteps += res.stepsExecuted;
    if (!res.ok) {
      reportFailure(res.failure!);
      process.exit(1);
    }
  }
  const elapsedSec = Math.max(0.001, (performance.now() - t0) / 1000);
  const seedsPerSec = Math.round(args.seeds / elapsedSec);
  const stepsPerSec = Math.round(totalSteps / elapsedSec);
  console.log(
    `sim:diff PASSED: ${args.seeds} seeds, ${totalSteps} steps in ${(elapsedSec * 1000).toFixed(0)}ms (${seedsPerSec} seeds/sec, ${stepsPerSec} steps/sec)`,
  );
}

main();
