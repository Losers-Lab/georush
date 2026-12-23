/**
 * Negative-space invariant checker matching sim/INVARIANTS.md (INV-1..INV-6).
 * Every invariant here is a "law of physics" — never weakened to hide a bug.
 */
import { deepStrictEqual } from "node:assert";
import {
  tsGameCore,
  type RoomCommand,
  type RoomState,
  type TimerId,
} from "../../shared/core/index.ts";
import { PACK_IDS } from "../../shared/pack-manifest.ts";

export type InvariantViolation = {
  invariant: "INV-1" | "INV-2" | "INV-3" | "INV-4" | "INV-5" | "INV-6";
  message: string;
};

export type InvariantContext = {
  nowMs: number;
  command: RoomCommand;
  scheduledTimers: ReadonlySet<TimerId>;
  packFeatureIds: Readonly<Record<string, readonly string[]>>;
  validPackIds?: readonly string[];
};

const VALID_TRANSITIONS: Record<RoomState["phase"], ReadonlySet<RoomState["phase"]>> = {
  lobby: new Set(["lobby", "playing"]),
  playing: new Set(["playing", "victory", "lobby"]),
  victory: new Set(["victory", "lobby", "playing"]),
};

function isDeepEqual(a: unknown, b: unknown): string | null {
  try {
    deepStrictEqual(a, b);
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

export function checkInvariants(
  prev: RoomState,
  next: RoomState,
  ctx: InvariantContext,
): InvariantViolation | null {
  const validPacks = ctx.validPackIds ?? PACK_IDS;
  const playerIds = next.players.map((p) => p.id);
  const playerSet = new Set(playerIds);

  // --- INV-6: Phase transition sanity ---
  if (!VALID_TRANSITIONS[prev.phase].has(next.phase)) {
    return {
      invariant: "INV-6",
      message: `invalid phase transition ${prev.phase} -> ${next.phase}`,
    };
  }

  // --- INV-6: Empty room cleanup ---
  if (next.players.length === 0) {
    if (
      next.hostId !== null ||
      next.phase !== "lobby" ||
      next.found.length !== 0 ||
      next.lobbyVotes.length !== 0 ||
      Object.keys(next.packVotes).length !== 0 ||
      Object.keys(next.teams).length !== 0
    ) {
      return {
        invariant: "INV-6",
        message: `empty room not cleanly reset: hostId=${String(next.hostId)}, phase=${next.phase}, found=${next.found.length}, lobbyVotes=${next.lobbyVotes.length}, packVotes=${Object.keys(next.packVotes).length}, teams=${Object.keys(next.teams).length}`,
      };
    }
  } else {
    // --- INV-1: Non-empty room always has an active host ---
    if (next.hostId === null || !playerSet.has(next.hostId)) {
      return {
        invariant: "INV-1",
        message: `non-empty room has invalid hostId=${String(next.hostId)} (players=${playerIds.join(",")})`,
      };
    }
  }

  // --- INV-1: Pack-vote window hygiene & timer presence ---
  if (next.phase === "lobby" && next.packVoteDeadline !== null) {
    if (next.chosenPackId !== null) {
      return {
        invariant: "INV-1",
        message: `packVoteDeadline=${next.packVoteDeadline} still set after chosenPackId=${next.chosenPackId}`,
      };
    }
    if (next.players.length < 2) {
      return {
        invariant: "INV-1",
        message: `packVoteDeadline=${next.packVoteDeadline} active with ${next.players.length} player(s)`,
      };
    }
    if (Object.keys(next.packVotes).length === 0) {
      return {
        invariant: "INV-1",
        message: `packVoteDeadline=${next.packVoteDeadline} active with 0 packVotes`,
      };
    }
    if (ctx.nowMs < next.packVoteDeadline && !ctx.scheduledTimers.has("pack-vote")) {
      return {
        invariant: "INV-1",
        message: `packVoteDeadline=${next.packVoteDeadline} active at nowMs=${ctx.nowMs} with no pack-vote timer scheduled`,
      };
    }
  }

  // --- INV-1: Blitz deadline & timer presence ---
  if (next.phase === "playing" && next.config.timer === "blitz") {
    if (next.deadlineAt === null) {
      return {
        invariant: "INV-1",
        message: "blitz playing room missing deadlineAt",
      };
    }
    if (ctx.nowMs < next.deadlineAt && !ctx.scheduledTimers.has("blitz-timeout")) {
      return {
        invariant: "INV-1",
        message: `blitz deadlineAt=${next.deadlineAt} active at nowMs=${ctx.nowMs} with no blitz-timeout timer scheduled`,
      };
    }
  }

  // --- INV-2: Vote bounds & hygiene ---
  if (next.lobbyVotes.length > next.players.length) {
    return {
      invariant: "INV-2",
      message: `lobbyVotes.length (${next.lobbyVotes.length}) > players.length (${next.players.length})`,
    };
  }
  const lobbyVoteSet = new Set(next.lobbyVotes);
  if (lobbyVoteSet.size !== next.lobbyVotes.length) {
    return {
      invariant: "INV-2",
      message: `duplicate entries in lobbyVotes: ${JSON.stringify(next.lobbyVotes)}`,
    };
  }
  for (const id of next.lobbyVotes) {
    if (!playerSet.has(id)) {
      return {
        invariant: "INV-2",
        message: `lobbyVotes contains non-active player "${id}"`,
      };
    }
  }
  for (const id of Object.keys(next.packVotes)) {
    if (!playerSet.has(id)) {
      return {
        invariant: "INV-2",
        message: `packVotes contains non-active player "${id}"`,
      };
    }
  }
  for (const id of Object.keys(next.teams)) {
    if (!playerSet.has(id)) {
      return {
        invariant: "INV-2",
        message: `teams contains non-active player "${id}"`,
      };
    }
  }
  if (next.phase !== "lobby" && next.players.length > 0 && next.lobbyVotes.length >= next.players.length) {
    return {
      invariant: "INV-2",
      message: `unanimous lobbyVotes (${next.lobbyVotes.length}/${next.players.length}) did not resolve out of ${next.phase}`,
    };
  }
  for (const [pid, packId] of Object.entries(next.packVotes)) {
    if (!validPacks.includes(packId)) {
      return {
        invariant: "INV-2",
        message: `packVotes[${pid}] references unknown pack "${packId}"`,
      };
    }
  }
  if (next.chosenPackId !== null && !validPacks.includes(next.chosenPackId)) {
    return {
      invariant: "INV-2",
      message: `chosenPackId references unknown pack "${next.chosenPackId}"`,
    };
  }

  // --- INV-3: Single-score guarantee ---
  if (new Set(next.found).size !== next.found.length) {
    return {
      invariant: "INV-3",
      message: `duplicate entries in found: ${JSON.stringify(next.found)}`,
    };
  }
  if (next.found.length > next.order.length) {
    return {
      invariant: "INV-3",
      message: `found.length (${next.found.length}) > order.length (${next.order.length})`,
    };
  }
  const foundByKeys = Object.keys(next.foundBy);
  if (foundByKeys.length !== next.found.length) {
    return {
      invariant: "INV-3",
      message: `foundBy key count (${foundByKeys.length}) !== found.length (${next.found.length})`,
    };
  }
  for (const fid of next.found) {
    if (!(fid in next.foundBy)) {
      return {
        invariant: "INV-3",
        message: `found feature "${fid}" missing from foundBy`,
      };
    }
  }
  let tallyCorrectSum = 0;
  for (const [pid, t] of Object.entries(next.tallies)) {
    if (!Number.isInteger(t.correct) || t.correct < 0 || !Number.isInteger(t.misses) || t.misses < 0) {
      return {
        invariant: "INV-6",
        message: `invalid tally for ${pid}: ${JSON.stringify(t)}`,
      };
    }
    tallyCorrectSum += t.correct;
  }
  if (tallyCorrectSum !== next.found.length) {
    return {
      invariant: "INV-3",
      message: `sum(tallies.correct)=${tallyCorrectSum} !== found.length=${next.found.length}`,
    };
  }

  // --- INV-4: Map-pack integrity ---
  if (next.phase === "playing" || next.phase === "victory") {
    if (next.packId === null || !validPacks.includes(next.packId)) {
      return {
        invariant: "INV-4",
        message: `phase=${next.phase} has invalid packId=${String(next.packId)}`,
      };
    }
    const packFeatures = ctx.packFeatureIds[next.packId];
    if (!packFeatures) {
      return {
        invariant: "INV-4",
        message: `phase=${next.phase} references packId="${next.packId}" missing from loaded packs`,
      };
    }
    const packFeatureSet = new Set(packFeatures);
    if (new Set(next.order).size !== next.order.length) {
      return {
        invariant: "INV-4",
        message: `order contains duplicates: ${JSON.stringify(next.order)}`,
      };
    }
    for (const fid of next.order) {
      if (!packFeatureSet.has(fid)) {
        return {
          invariant: "INV-4",
          message: `order contains feature "${fid}" not in pack "${next.packId}"`,
        };
      }
    }
  }
  const orderSet = new Set(next.order);
  for (const fid of next.found) {
    if (!orderSet.has(fid)) {
      return {
        invariant: "INV-4",
        message: `found contains feature "${fid}" not in order`,
      };
    }
  }
  if (next.phase === "playing") {
    if (next.orderIndex === null || next.orderIndex < 0 || next.orderIndex >= next.order.length) {
      return {
        invariant: "INV-4",
        message: `playing room has invalid orderIndex=${String(next.orderIndex)} (order.length=${next.order.length})`,
      };
    }
    if (
      ctx.command.type === "Advance" &&
      next.orderIndex !== prev.orderIndex &&
      next.found.includes(next.order[next.orderIndex]!)
    ) {
      return {
        invariant: "INV-4",
        message: `Advance moved orderIndex=${next.orderIndex} onto already-found feature "${next.order[next.orderIndex]}"`,
      };
    }
  }

  // --- INV-6: Phase field invariants ---
  const snap = tsGameCore.encodeSnapshot(next, ctx.nowMs, true);
  if (next.phase !== "playing") {
    if (next.orderIndex !== null || snap.target !== null || next.deadlineAt !== null) {
      return {
        invariant: "INV-6",
        message: `phase=${next.phase} must have null orderIndex/target/deadlineAt (got ${String(next.orderIndex)}/${String(snap.target)}/${String(next.deadlineAt)})`,
      };
    }
  }
  if (next.phase === "lobby") {
    if (
      next.found.length !== 0 ||
      next.startedAt !== null ||
      next.targetStartedAt !== null ||
      next.wheelSeed !== null ||
      next.endReason !== null ||
      next.lobbyVotes.length !== 0
    ) {
      return {
        invariant: "INV-6",
        message: `lobby room has stale round fields: found=${next.found.length}, startedAt=${String(next.startedAt)}, targetStartedAt=${String(next.targetStartedAt)}, wheelSeed=${String(next.wheelSeed)}, endReason=${String(next.endReason)}, lobbyVotes=${next.lobbyVotes.length}`,
      };
    }
  }
  if (next.phase === "victory") {
    if (next.endReason !== "cleared" && next.endReason !== "timeout") {
      return {
        invariant: "INV-6",
        message: `victory room has invalid endReason=${String(next.endReason)}`,
      };
    }
    if (next.wheelSeed === null) {
      return {
        invariant: "INV-6",
        message: "victory room missing wheelSeed",
      };
    }
  }
  for (const [fid, h] of Object.entries(next.heat)) {
    if (!Number.isInteger(h) || h < 0) {
      return {
        invariant: "INV-6",
        message: `invalid heat[${fid}]=${String(h)}`,
      };
    }
  }

  // --- INV-6: Pure view projection bounds ---
  const ui = tsGameCore.view(next, next.hostId, ctx.nowMs);
  if (!Number.isInteger(ui.stats.accuracyBps) || ui.stats.accuracyBps < 0 || ui.stats.accuracyBps > 10_000) {
    return {
      invariant: "INV-6",
      message: `stats.accuracyBps out of bounds: ${ui.stats.accuracyBps}`,
    };
  }
  for (const row of ui.scoreboard) {
    if (!Number.isInteger(row.accuracyBps) || row.accuracyBps < 0 || row.accuracyBps > 10_000) {
      return {
        invariant: "INV-6",
        message: `scoreboard[${row.id}].accuracyBps out of bounds: ${row.accuracyBps}`,
      };
    }
  }

  // --- INV-5: Snapshot & persistence round-trip ---
  const persistedRoundTrip = tsGameCore.decodePersistedState(
    tsGameCore.encodePersistedState(next),
    next.rngState,
  );
  const persistedDiff = isDeepEqual(persistedRoundTrip, next);
  if (persistedDiff !== null) {
    return {
      invariant: "INV-5",
      message: `persisted state round-trip mismatch: ${persistedDiff}`,
    };
  }
  const snapRoundTrip = tsGameCore.encodeSnapshot(
    tsGameCore.decodeSnapshot(snap, [], next.rngState),
    ctx.nowMs,
    true,
  );
  const snapDiff = isDeepEqual(snapRoundTrip, snap);
  if (snapDiff !== null) {
    return {
      invariant: "INV-5",
      message: `snapshot round-trip mismatch: ${snapDiff}`,
    };
  }

  return null;
}

/**
 * INV-1 Bounded liveness probe: from any non-empty state, advancing timers and
 * issuing valid host/player actions must reach victory or lobby in bounded steps.
 */
export function checkLiveness(
  initialState: RoomState,
  nowMs: number,
  packFeatureIds: Readonly<Record<string, readonly string[]>>,
): InvariantViolation | null {
  if (initialState.players.length === 0) {
    return null;
  }
  let state = initialState;
  let t = nowMs;
  const maxSteps = state.order.length * 2 + 12;

  if (state.phase === "lobby" && state.packVoteDeadline !== null && state.chosenPackId === null) {
    t = Math.max(t, state.packVoteDeadline);
    const res = tsGameCore.reduce(
      state,
      {
        type: "TimerFired",
        timerId: "pack-vote",
        livePlayerIds: state.players.map((p) => p.id),
        roomId: null,
      },
      { nowMs: t, validPackIds: PACK_IDS, packFeatureIds },
    );
    state = res.state;
    if (state.chosenPackId === null) {
      return {
        invariant: "INV-1",
        message: "liveness: pack-vote deadline expired without resolving chosenPackId",
      };
    }
    return null;
  }

  if (state.phase === "playing") {
    for (let step = 0; step < maxSteps && state.phase === "playing"; step++) {
      const hostId = state.hostId;
      if (!hostId || !state.players.some((p) => p.id === hostId)) {
        return {
          invariant: "INV-1",
          message: "liveness: playing room lost valid hostId",
        };
      }
      if (state.found.length >= state.order.length) {
        state = tsGameCore.reduce(
          state,
          { type: "Win", senderId: hostId, seconds: 10, guesses: state.order.length, roomId: null },
          { nowMs: t + 100, validPackIds: PACK_IDS, packFeatureIds },
        ).state;
        t += 100;
        continue;
      }
      const unfoundIdx = state.order.findIndex((fid) => !state.found.includes(fid));
      if (unfoundIdx === -1) {
        return {
          invariant: "INV-1",
          message: "liveness: no unfound features yet found.length < order.length",
        };
      }
      const fid = state.order[unfoundIdx]!;
      t += 100;
      state = tsGameCore.reduce(
        state,
        {
          type: "Verdict",
          senderId: hostId,
          outcome: {
            featureId: fid,
            byPlayer: hostId,
            correct: true,
            remaining: state.order.length - state.found.length - 1,
            lockoutMs: null,
          },
        },
        { nowMs: t, validPackIds: PACK_IDS, packFeatureIds },
      ).state;
      if (state.phase === "playing" && state.found.length < state.order.length) {
        const nextIdx = state.order.findIndex((f) => !state.found.includes(f));
        if (nextIdx > (state.orderIndex ?? -1)) {
          state = tsGameCore.reduce(
            state,
            { type: "Advance", senderId: hostId, index: nextIdx },
            { nowMs: t + 10, validPackIds: PACK_IDS, packFeatureIds },
          ).state;
          t += 10;
        }
      }
    }
    if (state.phase !== "victory" && state.phase !== "lobby") {
      return {
        invariant: "INV-1",
        message: `liveness: playing room could not finish within ${maxSteps} steps (found=${state.found.length}/${state.order.length})`,
      };
    }
  }
  return null;
}
