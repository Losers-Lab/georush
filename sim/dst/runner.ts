/**
 * Deterministic Simulation Testing (DST) runner for GeoRush's opaque GameCore.
 * Enforces deepFreeze() on every returned state and spot-checks plain JSON
 * boundary round-trips on step 1 and every 25th step.
 */
import {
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
import { checkInvariants, checkLiveness, type InvariantViolation } from "./invariants.ts";
import { createSimRng } from "./prng.ts";

export type TraceStep = {
  step: number;
  nowMs: number;
  command: RoomCommand;
  phaseBefore: RoomState["phase"];
  phaseAfter: RoomState["phase"];
  playersCount: number;
  foundCount: number;
  orderLength: number;
  events: string[];
};

export type RunSeedOptions = {
  steps?: number;
  maxPlayers?: number;
  packFeatureIds: Readonly<Record<string, readonly string[]>>;
  recordTrace?: boolean;
};

export type RunSeedResult = {
  seed: number;
  ok: boolean;
  stepsExecuted: number;
  violation: InvariantViolation | null;
  failingStep: number | null;
  failingCommand: RoomCommand | null;
  trace: TraceStep[];
};

function isTimerId(id: string): id is TimerId {
  return id === "pack-vote" || id === "blitz-timeout" || id === "maintenance";
}

function activeTimerIds(clock: VirtualClock<unknown>): Set<TimerId> {
  const out = new Set<TimerId>();
  for (const id of clock.snapshotIds()) {
    if (isTimerId(id)) {
      out.add(id);
    }
  }
  return out;
}

export function runSeed(seed: number, opts: RunSeedOptions): RunSeedResult {
  const maxSteps = opts.steps ?? 160;
  const simRng = createSimRng(seed);
  const clock = new VirtualClock<RoomCommand | "timer">(1_700_000_000_000);
  const chaos = new ChaosGenerator(seed, opts.packFeatureIds, { maxPlayers: opts.maxPlayers });
  const trace: TraceStep[] = [];

  let state = deepFreeze(tsGameCore.initialState(seed));
  let stepsExecuted = 0;

  const execCommand = (command: RoomCommand): InvariantViolation | null => {
    stepsExecuted += 1;
    const prev = state;
    const env: CoreEnv = {
      nowMs: clock.nowMs,
      validPackIds: PACK_IDS,
      packFeatureIds: opts.packFeatureIds,
    };
    const result = tsGameCore.reduce(prev, command, env);
    state = deepFreeze(result.state);

    // Cheap boundary enforcement: deepFreeze runs every step; JSON round-trip spot-checks every 25th step.
    if (stepsExecuted === 1 || stepsExecuted % 25 === 0) {
      assertPlainJsonBoundary(command, `command@${stepsExecuted}`);
      assertPlainJsonBoundary(env, `env@${stepsExecuted}`);
      assertPlainJsonBoundary(result.state, `state@${stepsExecuted}`);
      assertPlainJsonBoundary(result.events, `events@${stepsExecuted}`);
      assertPlainJsonBoundary(result.effects, `effects@${stepsExecuted}`);
      assertPlainJsonBoundary(
        tsGameCore.view(result.state, result.state.hostId, clock.nowMs),
        `uiState@${stepsExecuted}`,
      );
    }

    for (const effect of result.effects) {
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

    if (opts.recordTrace) {
      trace.push({
        step: stepsExecuted,
        nowMs: clock.nowMs,
        command,
        phaseBefore: prev.phase,
        phaseAfter: state.phase,
        playersCount: state.players.length,
        foundCount: state.found.length,
        orderLength: state.order.length,
        events: result.events.map((e) => e.type),
      });
    }

    return checkInvariants(prev, state, {
      nowMs: clock.nowMs,
      command,
      scheduledTimers: activeTimerIds(clock),
      packFeatureIds: opts.packFeatureIds,
    });
  };

  for (let i = 0; i < maxSteps; i++) {
    const action = chaos.nextAction(state);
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
            livePlayerIds: state.players.map((p) => p.id),
            roomId: null,
          }
        : nextEvt.payload;
    const violation = execCommand(cmd);
    if (violation) {
      return {
        seed,
        ok: false,
        stepsExecuted,
        violation,
        failingStep: stepsExecuted,
        failingCommand: cmd,
        trace,
      };
    }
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
            livePlayerIds: state.players.map((p) => p.id),
            roomId: null,
          }
        : nextEvt.payload;
    const violation = execCommand(cmd);
    if (violation) {
      return {
        seed,
        ok: false,
        stepsExecuted,
        violation,
        failingStep: stepsExecuted,
        failingCommand: cmd,
        trace,
      };
    }
    if (nextEvt.id === "maintenance" && state.phase === "lobby" && state.packVoteDeadline === null) {
      break;
    }
  }

  const livenessViolation = checkLiveness(state, clock.nowMs, opts.packFeatureIds);
  if (livenessViolation) {
    return {
      seed,
      ok: false,
      stepsExecuted,
      violation: livenessViolation,
      failingStep: stepsExecuted,
      failingCommand: null,
      trace,
    };
  }

  return {
    seed,
    ok: true,
    stepsExecuted,
    violation: null,
    failingStep: null,
    failingCommand: null,
    trace,
  };
}

export function replayTrace(
  seed: number,
  steps: readonly { nowMs: number; command: RoomCommand }[],
  packFeatureIds: Readonly<Record<string, readonly string[]>>,
): InvariantViolation | null {
  const scheduled = new Set<TimerId>();
  let state = deepFreeze(tsGameCore.initialState(seed));

  for (const s of steps) {
    const prev = state;
    const result = tsGameCore.reduce(prev, s.command, {
      nowMs: s.nowMs,
      validPackIds: PACK_IDS,
      packFeatureIds,
    });
    state = deepFreeze(result.state);
    for (const effect of result.effects) {
      if (effect.type === "ScheduleTimer") {
        scheduled.add(effect.id);
      } else if (effect.type === "CancelTimer") {
        scheduled.delete(effect.id);
      } else if (effect.type === "Teardown") {
        scheduled.clear();
      }
    }
    const violation = checkInvariants(prev, state, {
      nowMs: s.nowMs,
      command: s.command,
      scheduledTimers: scheduled,
      packFeatureIds,
    });
    if (violation) {
      return violation;
    }
  }
  return null;
}
