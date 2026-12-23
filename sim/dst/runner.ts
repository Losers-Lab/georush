/**
 * Deterministic Simulation Testing (DST) runner for GeoRush's pure core.
 * Executes a single seed deterministically against VirtualClock + reduce(),
 * checking every invariant after every single step.
 */
import {
  createInitialRoomState,
  createRng,
  reduce,
  type RoomCommand,
  type RoomState,
  type TimerId,
} from "../../shared/core/index.ts";
import { ChaosGenerator } from "./chaos.ts";
import { VirtualClock } from "./clock.ts";
import { checkInvariants, checkLiveness, type InvariantViolation } from "./invariants.ts";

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
  const rng = createRng(seed);
  const clock = new VirtualClock<RoomCommand | "timer">(1_700_000_000_000);
  const chaos = new ChaosGenerator(seed, opts.packFeatureIds, { maxPlayers: opts.maxPlayers });
  const trace: TraceStep[] = [];

  let state = createInitialRoomState();
  let stepsExecuted = 0;

  const execCommand = (command: RoomCommand): InvariantViolation | null => {
    stepsExecuted += 1;
    const prev = state;
    const result = reduce(prev, command, {
      nowMs: clock.nowMs,
      rng,
      packFeatureIds: opts.packFeatureIds,
    });
    state = result.state;

    for (const effect of result.effects) {
      if (effect.type === "schedule-timer") {
        clock.schedule(effect.id, effect.atMs, "timer", effect.soonestOnly ?? false);
      } else if (effect.type === "cancel-timer") {
        clock.cancel(effect.id);
      } else if (effect.type === "teardown") {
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
      const targetAt = clock.nowMs + action.delayMs;
      clock.enqueue(targetAt, action.command, "cmd");
      if (action.duplicate) {
        const dupOffset = 1 + Math.floor(rng.nextFloat() * 50);
        clock.enqueue(targetAt + dupOffset, action.command, "dup");
      }
    }

    // Deliver the next scheduled event (either a timer or a command, whichever is earliest).
    const nextEvt = clock.next();
    if (!nextEvt) {
      continue;
    }
    const cmd: RoomCommand =
      nextEvt.payload === "timer"
        ? {
            type: "timer-fired",
            livePlayerIds: state.players.map((p) => p.id),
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

  // Drain any remaining queued messages/timers so pending deadlines settle.
  let drainGuard = 0;
  while (clock.size > 0 && drainGuard < 64) {
    drainGuard += 1;
    const nextEvt = clock.next();
    if (!nextEvt) break;
    // Skip endlessly repeating maintenance alarms once idle.
    if (nextEvt.id === "maintenance" && nextEvt.atMs > clock.nowMs + 2 * 60 * 60_000) {
      break;
    }
    const cmd: RoomCommand =
      nextEvt.payload === "timer"
        ? {
            type: "timer-fired",
            livePlayerIds: state.players.map((p) => p.id),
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

  const livenessViolation = checkLiveness(state, clock.nowMs, seed, opts.packFeatureIds);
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

/**
 * Replays an explicit command trace deterministically (used by the shrinker).
 */
export function replayTrace(
  seed: number,
  steps: readonly { nowMs: number; command: RoomCommand }[],
  packFeatureIds: Readonly<Record<string, readonly string[]>>,
): InvariantViolation | null {
  const rng = createRng(seed);
  const scheduled = new Set<TimerId>();
  let state = createInitialRoomState();

  for (const s of steps) {
    const prev = state;
    const result = reduce(prev, s.command, {
      nowMs: s.nowMs,
      rng,
      packFeatureIds,
    });
    state = result.state;
    for (const effect of result.effects) {
      if (effect.type === "schedule-timer") {
        scheduled.add(effect.id);
      } else if (effect.type === "cancel-timer") {
        scheduled.delete(effect.id);
      } else if (effect.type === "teardown") {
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
