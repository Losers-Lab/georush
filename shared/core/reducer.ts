/**
 * Internal pure deterministic GeoRush reducer.
 * Zero I/O, zero clocks, zero callbacks, zero `undefined`, zero mutation of inputs.
 * Deterministic record key ordering everywhere.
 */
import type { GuessOutcome } from "../protocol.ts";
import {
  BLITZ_PRESETS,
  assignNextTeam,
  computeBlitzDeltaMs,
  ensureTeamsPopulated,
  type MapModifier,
  type TeamId,
} from "../roundConfig.ts";
import { encodeSnapshot } from "./codec.ts";
import {
  ALARM_INTERVAL_MS,
  GHOST_GRACE_MS,
  GHOST_STAMP_INTERVAL_MS,
  MAX_AVATAR_LENGTH,
  MAX_GUESS_ID_LENGTH,
  MAX_LOCKOUT_MS,
  MAX_NAME_LENGTH,
  MAX_ORDER_ID_LENGTH,
  MAX_ORDER_LENGTH,
  MAX_PARTICIPANTS,
  PACK_VOTE_WINDOW_MS,
  type CoreEnv,
  type CoreGuessOutcome,
  type CoreRoundConfig,
  type CoreRoundConfigPatch,
  type JsonValue,
  type PlayerTally,
  type ReduceResult,
  type RoomCommand,
  type RoomEffect,
  type RoomEvent,
  type RoomState,
  type StoredPlayer,
} from "./contract.ts";
import { planGhostSweepPure } from "./ghostSweep.ts";
import {
  balanceTeamsPure,
  isUnanimousList,
  pickTicketPure,
  sortedRecord,
  stepRngUint32,
} from "./rng.ts";

type MutableRoom = {
  players: { id: string; name: string; avatar: string | null; joinedAt: number; lastSeenAt: number | null }[];
  hostId: string | null;
  lastHostId: string | null;
  roundHostId: string | null;
  phase: RoomState["phase"];
  packId: string | null;
  order: string[];
  orderIndex: number | null;
  found: string[];
  heat: Record<string, number>;
  tallies: Record<string, { correct: number; misses: number }>;
  foundBy: Record<string, string>;
  lobbyVotes: string[];
  packVotes: Record<string, string>;
  packVoteDeadline: number | null;
  chosenPackId: string | null;
  hintsEnabled: boolean;
  targetStartedAt: number | null;
  config: {
    mode: CoreRoundConfig["mode"];
    timer: CoreRoundConfig["timer"];
    timeLimitSec: number | null;
    hints: boolean;
    strikes: number | null;
    modifier: MapModifier | null;
  };
  teams: Record<string, TeamId>;
  deadlineAt: number | null;
  endReason: "cleared" | "timeout" | null;
  blitzStreak: number;
  wheelSeed: number | null;
  startedAt: number | null;
  rngState: number;
};

const DEFAULT_CORE_CONFIG: CoreRoundConfig = {
  mode: "coop",
  timer: "stopwatch",
  timeLimitSec: null,
  hints: true,
  strikes: null,
  modifier: null,
};

export function initialState(rngSeed: number): RoomState {
  return {
    players: [],
    hostId: null,
    lastHostId: null,
    roundHostId: null,
    phase: "lobby",
    packId: null,
    order: [],
    orderIndex: null,
    found: [],
    heat: {},
    tallies: {},
    foundBy: {},
    lobbyVotes: [],
    packVotes: {},
    packVoteDeadline: null,
    chosenPackId: null,
    hintsEnabled: true,
    targetStartedAt: null,
    config: { ...DEFAULT_CORE_CONFIG },
    teams: {},
    deadlineAt: null,
    endReason: null,
    blitzStreak: 0,
    wheelSeed: null,
    startedAt: null,
    rngState: rngSeed >>> 0,
  };
}

function cloneMutable(state: RoomState): MutableRoom {
  const tallies: Record<string, { correct: number; misses: number }> = {};
  for (const key of Object.keys(state.tallies).sort()) {
    const t = state.tallies[key]!;
    tallies[key] = { correct: t.correct, misses: t.misses };
  }
  return {
    players: state.players.map((p) => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      joinedAt: p.joinedAt,
      lastSeenAt: p.lastSeenAt,
    })),
    hostId: state.hostId,
    lastHostId: state.lastHostId,
    roundHostId: state.roundHostId,
    phase: state.phase,
    packId: state.packId,
    order: [...state.order],
    orderIndex: state.orderIndex,
    found: [...state.found],
    heat: sortedRecord(state.heat),
    tallies,
    foundBy: sortedRecord(state.foundBy),
    lobbyVotes: [...state.lobbyVotes],
    packVotes: sortedRecord(state.packVotes),
    packVoteDeadline: state.packVoteDeadline,
    chosenPackId: state.chosenPackId,
    hintsEnabled: state.hintsEnabled,
    targetStartedAt: state.targetStartedAt,
    config: { ...state.config },
    teams: sortedRecord(state.teams),
    deadlineAt: state.deadlineAt,
    endReason: state.endReason,
    blitzStreak: state.blitzStreak,
    wheelSeed: state.wheelSeed,
    startedAt: state.startedAt,
    rngState: state.rngState >>> 0,
  };
}

function finalizeState(room: MutableRoom): RoomState {
  const tallies: Record<string, PlayerTally> = {};
  for (const key of Object.keys(room.tallies).sort()) {
    const t = room.tallies[key]!;
    tallies[key] = { correct: t.correct, misses: t.misses };
  }
  return {
    players: room.players as StoredPlayer[],
    hostId: room.hostId,
    lastHostId: room.lastHostId,
    roundHostId: room.roundHostId,
    phase: room.phase,
    packId: room.packId,
    order: room.order,
    orderIndex: room.orderIndex,
    found: room.found,
    heat: sortedRecord(room.heat),
    tallies,
    foundBy: sortedRecord(room.foundBy),
    lobbyVotes: room.lobbyVotes,
    packVotes: sortedRecord(room.packVotes),
    packVoteDeadline: room.packVoteDeadline,
    chosenPackId: room.chosenPackId,
    hintsEnabled: room.hintsEnabled,
    targetStartedAt: room.targetStartedAt,
    config: { ...room.config },
    teams: sortedRecord(room.teams),
    deadlineAt: room.deadlineAt,
    endReason: room.endReason,
    blitzStreak: room.blitzStreak,
    wheelSeed: room.wheelSeed,
    startedAt: room.startedAt,
    rngState: room.rngState >>> 0,
  };
}

function applyConfigPatch(current: CoreRoundConfig, patch: CoreRoundConfigPatch): MutableRoom["config"] {
  const nextModeRaw = patch.mode !== null ? patch.mode : current.mode;
  const nextTimerRaw = patch.timer !== null ? patch.timer : current.timer;
  const mode: CoreRoundConfig["mode"] = nextModeRaw === "versus" ? "versus" : "coop";
  const timer: CoreRoundConfig["timer"] = nextTimerRaw === "blitz" ? "blitz" : "stopwatch";

  let timeLimitSec: number | null = null;
  if (timer === "blitz") {
    const rawLimit = patch.timeLimitSec !== null ? patch.timeLimitSec : (current.timeLimitSec ?? 60);
    timeLimitSec = (BLITZ_PRESETS as readonly number[]).includes(rawLimit) ? rawLimit : 60;
  }

  let hints: boolean;
  if (patch.hints !== null) {
    hints = patch.hints;
  } else if (patch.mode === "versus") {
    hints = false;
  } else if (patch.mode === "coop") {
    hints = true;
  } else {
    hints = current.hints;
  }

  let strikes: number | null = current.strikes;
  if (patch.clearStrikes) {
    strikes = null;
  } else if (patch.strikes !== null && Number.isFinite(patch.strikes)) {
    strikes = patch.strikes;
  }

  const rawMod = patch.modifier !== null ? patch.modifier : current.modifier;
  const modifier: MapModifier | null =
    rawMod === "borderless" || rawMod === "fog" || rawMod === "normal" ? rawMod : null;

  return { mode, timer, timeLimitSec, hints, strikes, modifier };
}

function clearBallot(room: MutableRoom): void {
  room.lobbyVotes = [];
  room.packVotes = {};
  room.packVoteDeadline = null;
  room.chosenPackId = null;
}

function hasPlayer(room: MutableRoom, playerId: string): boolean {
  return room.players.some((p) => p.id === playerId);
}

function unanimousLobbyVote(room: MutableRoom): boolean {
  return isUnanimousList(
    room.lobbyVotes,
    room.players.map((p) => p.id),
  );
}

function pushReject(
  events: RoomEvent[],
  effects: RoomEffect[],
  toPlayerId: string,
  reason: string,
): void {
  events.push({ type: "Rejected", toPlayerId, reason });
  effects.push({ type: "Send", toPlayerId, message: { t: "rejected", reason } });
}

function requireHost(
  room: MutableRoom,
  senderId: string,
  events: RoomEvent[],
  effects: RoomEffect[],
): boolean {
  if (room.hostId === senderId) {
    return true;
  }
  pushReject(events, effects, senderId, "not-host");
  return false;
}

function broadcastSnapshot(
  room: MutableRoom,
  nowMs: number,
  effects: RoomEffect[],
  withOrder: boolean,
  exceptPlayerId: string | null,
): void {
  effects.push({
    type: "Broadcast",
    message: { t: "snapshot", snapshot: encodeSnapshot(finalizeState(room), nowMs, withOrder) },
    exceptPlayerId,
  });
}

function resetToLobby(
  room: MutableRoom,
  nowMs: number,
  events: RoomEvent[],
  effects: RoomEffect[],
): void {
  room.phase = "lobby";
  room.orderIndex = null;
  room.found = [];
  room.heat = {};
  room.tallies = {};
  room.foundBy = {};
  room.startedAt = null;
  room.roundHostId = null;
  clearBallot(room);
  room.hintsEnabled = room.config.hints;
  room.wheelSeed = null;
  room.deadlineAt = null;
  room.targetStartedAt = null;
  room.endReason = null;
  room.blitzStreak = 0;
  events.push({ type: "ReturnedToLobby" });
  effects.push({ type: "CancelTimer", id: "blitz-timeout" });
  effects.push({ type: "CancelTimer", id: "pack-vote" });
  effects.push({ type: "Persist" });
  broadcastSnapshot(room, nowMs, effects, false, null);
}

function resolvePackChoice(
  room: MutableRoom,
  env: CoreEnv,
  events: RoomEvent[],
  effects: RoomEffect[],
  roomId: string | null,
): void {
  // Always sort voter IDs before drawing tickets so outcome never depends on JS key insertion order.
  const sortedVoterIds = Object.keys(room.packVotes).sort();
  if (sortedVoterIds.length === 0) {
    room.packVoteDeadline = null;
    effects.push({ type: "CancelTimer", id: "pack-vote" });
    effects.push({ type: "Persist" });
    return;
  }
  const tickets = sortedVoterIds.map((id) => room.packVotes[id]!);
  const [chosen, nextRngState] = pickTicketPure(tickets, room.rngState);
  room.rngState = nextRngState;
  room.chosenPackId = chosen;
  room.packVoteDeadline = null;

  events.push({ type: "PackChosen", packId: chosen, tickets: tickets.length });
  effects.push({ type: "CancelTimer", id: "pack-vote" });
  effects.push({ type: "Persist" });
  const logData: Record<string, JsonValue> = {
    packId: chosen,
    tickets: tickets.length,
  };
  if (roomId !== null) {
    logData.roomId = roomId;
  }
  effects.push({ type: "Log", event: "pack_chosen", data: logData });
  broadcastSnapshot(room, env.nowMs, effects, false, null);
}

function endByTimeout(
  room: MutableRoom,
  env: CoreEnv,
  events: RoomEvent[],
  effects: RoomEffect[],
  roomId: string | null,
): void {
  if (room.phase !== "playing" || room.deadlineAt === null) {
    return;
  }
  room.phase = "victory";
  room.orderIndex = null;
  room.targetStartedAt = null;
  room.endReason = "timeout";
  room.deadlineAt = null;
  const [wheelSeed, nextRngState] = stepRngUint32(room.rngState);
  room.rngState = nextRngState;
  room.wheelSeed = wheelSeed;
  const stampedSeconds =
    room.startedAt !== null ? Math.round((env.nowMs - room.startedAt) / 1000) : 0;
  let totalGuesses = 0;
  for (const key of Object.keys(room.tallies).sort()) {
    const t = room.tallies[key]!;
    totalGuesses += t.correct + t.misses;
  }

  events.push({
    type: "RoundCompleted",
    packId: room.packId,
    seconds: stampedSeconds,
    guesses: totalGuesses,
    reason: "timeout",
    wheelSeed,
    foundCount: room.found.length,
  });
  effects.push({ type: "CancelTimer", id: "blitz-timeout" });
  effects.push({ type: "Persist" });
  const logData: Record<string, JsonValue> = {
    packId: room.packId,
    seconds: stampedSeconds,
    guesses: totalGuesses,
    reason: "timeout",
  };
  if (roomId !== null) {
    logData.roomId = roomId;
  }
  effects.push({ type: "Log", event: "round_complete", data: logData });
  effects.push({
    type: "Broadcast",
    exceptPlayerId: null,
    message: {
      t: "win",
      seconds: stampedSeconds,
      guesses: totalGuesses,
      wheelSeed,
      reason: "timeout",
      foundCount: room.found.length,
    },
  });
}

function removeSeat(
  room: MutableRoom,
  playerId: string,
  env: CoreEnv,
  events: RoomEvent[],
  effects: RoomEffect[],
  roomId: string | null,
): boolean {
  const departed = room.players.find((p) => p.id === playerId);
  room.players = room.players.filter((p) => p.id !== playerId);
  if (departed) {
    const secondsPlayed = Math.round((env.nowMs - departed.joinedAt) / 1000);
    events.push({
      type: "PlayerLeft",
      playerId,
      name: departed.name,
      secondsPlayed,
    });
    const logData: Record<string, JsonValue> = {
      playerId,
      name: departed.name,
      secondsPlayed,
    };
    if (roomId !== null) {
      logData.roomId = roomId;
    }
    effects.push({ type: "Log", event: "player_leave", data: logData });
  }
  if (room.players.length === 0) {
    const empty = cloneMutable(initialState(room.rngState));
    Object.assign(room, empty);
    events.push({ type: "RoomEmptied" });
    effects.push({ type: "CancelTimer", id: "pack-vote" });
    effects.push({ type: "CancelTimer", id: "blitz-timeout" });
    effects.push({ type: "CancelTimer", id: "maintenance" });
    effects.push({ type: "Teardown" });
    return true;
  }
  room.lobbyVotes = room.lobbyVotes.filter((id) => id !== playerId);
  delete room.packVotes[playerId];
  delete room.teams[playerId];
  if (Object.keys(room.packVotes).length === 0) {
    room.packVoteDeadline = null;
    effects.push({ type: "CancelTimer", id: "pack-vote" });
  }
  if (room.players.length <= 1 && room.chosenPackId === null) {
    room.packVoteDeadline = null;
    effects.push({ type: "CancelTimer", id: "pack-vote" });
  }
  if (room.hostId === playerId) {
    room.lastHostId = playerId;
    room.hostId = room.players[0]!.id;
    events.push({ type: "HostChanged", hostId: room.hostId });
    effects.push({
      type: "Broadcast",
      exceptPlayerId: null,
      message: { t: "host", hostId: room.hostId },
    });
  }
  if (room.phase !== "lobby" && unanimousLobbyVote(room)) {
    resetToLobby(room, env.nowMs, events, effects);
    return false;
  }
  if (
    room.phase === "lobby" &&
    room.chosenPackId === null &&
    room.packVoteDeadline !== null &&
    isUnanimousList(
      Object.keys(room.packVotes),
      room.players.map((p) => p.id),
    )
  ) {
    resolvePackChoice(room, env, events, effects, roomId);
    return false;
  }
  effects.push({ type: "Persist" });
  broadcastSnapshot(room, env.nowMs, effects, false, null);
  return false;
}

function resolvePackVotesIfDue(
  room: MutableRoom,
  env: CoreEnv,
  events: RoomEvent[],
  effects: RoomEffect[],
  roomId: string | null,
): void {
  if (
    room.phase !== "lobby" ||
    room.chosenPackId !== null ||
    room.packVoteDeadline === null ||
    env.nowMs < room.packVoteDeadline
  ) {
    return;
  }
  resolvePackChoice(room, env, events, effects, roomId);
}

function resolveTimeoutIfDue(
  room: MutableRoom,
  env: CoreEnv,
  events: RoomEvent[],
  effects: RoomEffect[],
  roomId: string | null,
): void {
  if (room.phase !== "playing" || room.deadlineAt === null) {
    return;
  }
  if (env.nowMs < room.deadlineAt) {
    effects.push({
      type: "ScheduleTimer",
      id: "blitz-timeout",
      atMs: room.deadlineAt,
      soonestOnly: true,
    });
    return;
  }
  endByTimeout(room, env, events, effects, roomId);
}

function reconcileGhosts(
  room: MutableRoom,
  livePlayerIds: readonly string[],
  env: CoreEnv,
  events: RoomEvent[],
  effects: RoomEffect[],
  roomId: string | null,
): void {
  if (room.players.length === 0) {
    return;
  }
  const plan = planGhostSweepPure(
    room.players,
    livePlayerIds,
    env.nowMs,
    GHOST_GRACE_MS,
    GHOST_STAMP_INTERVAL_MS,
  );
  for (const stamp of plan.stamps) {
    const player = room.players.find((p) => p.id === stamp.playerId);
    if (player) {
      player.lastSeenAt = stamp.atMs;
    }
  }
  if (plan.ghosts.length > 0) {
    for (const playerId of plan.ghosts) {
      if (room.players.length === 0) {
        return;
      }
      const emptied = removeSeat(room, playerId, env, events, effects, roomId);
      if (emptied) {
        return;
      }
    }
    return;
  }
  if (plan.stamps.length > 0) {
    effects.push({ type: "Persist" });
  }
}

export function reduce(
  inputState: RoomState,
  command: RoomCommand,
  env: CoreEnv,
): ReduceResult {
  const room = cloneMutable(inputState);
  const events: RoomEvent[] = [];
  const effects: RoomEffect[] = [];

  switch (command.type) {
    case "Join": {
      const name = (command.name || "").trim().slice(0, MAX_NAME_LENGTH) || "Player";
      const avatar =
        command.avatar !== null &&
        command.avatar.startsWith("https://") &&
        command.avatar.length <= MAX_AVATAR_LENGTH
          ? command.avatar
          : null;
      let player = room.players.find((p) => p.id === command.playerId);
      const returning = player !== undefined;
      if (!player) {
        if (room.players.length >= MAX_PARTICIPANTS) {
          pushReject(events, effects, command.playerId, "room-full");
          return { state: finalizeState(room), events, effects };
        }
        player = {
          id: command.playerId,
          name,
          avatar,
          joinedAt: env.nowMs,
          lastSeenAt: env.nowMs,
        };
        room.players.push(player);
        const logData: Record<string, JsonValue> = {
          playerId: command.playerId,
          name,
        };
        if (command.roomId !== null) {
          logData.roomId = command.roomId;
        }
        effects.push({ type: "Log", event: "player_join", data: logData });
      } else {
        player.name = name;
        player.avatar = avatar;
        player.lastSeenAt = env.nowMs;
      }
      events.push({ type: "PlayerJoined", playerId: command.playerId, name, returning });

      if (
        room.config.mode === "versus" &&
        room.teams[command.playerId] !== "red" &&
        room.teams[command.playerId] !== "blue"
      ) {
        room.teams[command.playerId] = assignNextTeam(
          room.teams,
          room.players.map((p) => p.id),
        );
      }

      const electedHost = room.hostId === null;
      const reclaimable =
        !electedHost &&
        room.hostId !== command.playerId &&
        (room.phase === "lobby"
          ? room.lastHostId === command.playerId
          : room.roundHostId === command.playerId);
      if (electedHost || reclaimable) {
        room.hostId = command.playerId;
        events.push({ type: "HostChanged", hostId: command.playerId });
      }

      if (
        room.phase === "lobby" &&
        room.chosenPackId === null &&
        room.packVoteDeadline === null &&
        Object.keys(room.packVotes).length > 0 &&
        room.players.length > 1
      ) {
        room.packVoteDeadline = env.nowMs + PACK_VOTE_WINDOW_MS;
        effects.push({
          type: "ScheduleTimer",
          id: "pack-vote",
          atMs: room.packVoteDeadline,
          soonestOnly: false,
        });
      }

      effects.push({ type: "Persist" });
      effects.push({
        type: "Send",
        toPlayerId: command.playerId,
        message: {
          t: "welcome",
          you: command.playerId,
          snapshot: encodeSnapshot(finalizeState(room), env.nowMs, true),
        },
      });
      if (electedHost || reclaimable) {
        effects.push({
          type: "Broadcast",
          exceptPlayerId: null,
          message: { t: "host", hostId: command.playerId },
        });
      }
      broadcastSnapshot(room, env.nowMs, effects, false, command.playerId);
      return { state: finalizeState(room), events, effects };
    }

    case "Leave": {
      if (!hasPlayer(room, command.playerId)) {
        return { state: finalizeState(room), events, effects };
      }
      removeSeat(room, command.playerId, env, events, effects, command.roomId);
      return { state: finalizeState(room), events, effects };
    }

    case "Guess": {
      if (!hasPlayer(room, command.senderId)) {
        pushReject(events, effects, command.senderId, "hello required");
        return { state: finalizeState(room), events, effects };
      }
      if (!command.featureId || command.featureId.length > MAX_GUESS_ID_LENGTH) {
        pushReject(events, effects, command.senderId, "invalid guess");
        return { state: finalizeState(room), events, effects };
      }
      events.push({
        type: "GuessRelayed",
        byPlayer: command.senderId,
        featureId: command.featureId,
      });
      effects.push({
        type: "Broadcast",
        exceptPlayerId: null,
        message: {
          t: "guess",
          featureId: command.featureId,
          byPlayer: command.senderId,
        },
      });
      return { state: finalizeState(room), events, effects };
    }

    case "Start": {
      if (!requireHost(room, command.senderId, events, effects)) {
        return { state: finalizeState(room), events, effects };
      }
      if (
        !command.packId ||
        command.order.length === 0 ||
        command.order.length > MAX_ORDER_LENGTH ||
        command.order.some((id) => !id || id.length > MAX_ORDER_ID_LENGTH)
      ) {
        pushReject(events, effects, command.senderId, "invalid start");
        return { state: finalizeState(room), events, effects };
      }
      if (!env.validPackIds.includes(command.packId)) {
        pushReject(events, effects, command.senderId, "invalid pack");
        return { state: finalizeState(room), events, effects };
      }
      const seen = new Array<string>();
      for (const id of command.order) {
        if (seen.includes(id)) {
          pushReject(events, effects, command.senderId, "duplicate order entries");
          return { state: finalizeState(room), events, effects };
        }
        seen.push(id);
      }
      const allowedFeatures =
        env.packFeatureIds !== null ? (env.packFeatureIds[command.packId] ?? null) : null;
      if (allowedFeatures !== null && command.order.some((id) => !allowedFeatures.includes(id))) {
        pushReject(events, effects, command.senderId, "unknown feature in order");
        return { state: finalizeState(room), events, effects };
      }

      if (room.chosenPackId !== null && command.packId !== room.chosenPackId) {
        clearBallot(room);
      }

      room.phase = "playing";
      room.packId = command.packId;
      room.order = [...command.order];
      room.orderIndex = 0;
      room.found = [];
      room.heat = {};
      room.tallies = {};
      room.foundBy = {};

      if (command.config !== null) {
        room.config = applyConfigPatch(room.config, command.config);
        room.hintsEnabled = room.config.hints;
      } else {
        room.config.hints = command.hints !== false;
        room.hintsEnabled = room.config.hints;
      }

      if (room.players.length < 2) {
        room.config.mode = "coop";
      }
      if (room.config.mode === "versus") {
        ensureTeamsPopulated(
          room.teams,
          room.players.map((p) => p.id),
        );
        const vals = Object.keys(room.teams)
          .sort()
          .map((k) => room.teams[k]!);
        if (!vals.includes("red") || !vals.includes("blue")) {
          const [balanced, nextRngState] = balanceTeamsPure(
            room.players.map((p) => p.id),
            room.rngState,
          );
          room.rngState = nextRngState;
          room.teams = balanced;
        }
      }

      clearBallot(room);
      effects.push({ type: "CancelTimer", id: "pack-vote" });
      room.startedAt = env.nowMs;
      room.targetStartedAt = env.nowMs;
      room.roundHostId = command.senderId;
      room.endReason = null;
      room.wheelSeed = null;
      room.blitzStreak = 0;

      if (room.config.timer === "blitz") {
        const limitMs = (room.config.timeLimitSec ?? 60) * 1000;
        room.deadlineAt = env.nowMs + limitMs;
        effects.push({ type: "Persist" });
        effects.push({
          type: "ScheduleTimer",
          id: "blitz-timeout",
          atMs: room.deadlineAt,
          soonestOnly: true,
        });
      } else {
        room.deadlineAt = null;
        effects.push({ type: "CancelTimer", id: "blitz-timeout" });
        effects.push({ type: "Persist" });
      }

      events.push({
        type: "RoundStarted",
        packId: room.packId,
        orderLength: room.order.length,
        mode: room.config.mode,
        timer: room.config.timer,
      });
      broadcastSnapshot(room, env.nowMs, effects, true, null);
      return { state: finalizeState(room), events, effects };
    }

    case "Verdict": {
      if (!requireHost(room, command.senderId, events, effects)) {
        return { state: finalizeState(room), events, effects };
      }
      const parsed = command.outcome;
      if (!hasPlayer(room, parsed.byPlayer)) {
        pushReject(events, effects, command.senderId, "unknown player");
        return { state: finalizeState(room), events, effects };
      }
      if (room.phase !== "playing") {
        return { state: finalizeState(room), events, effects };
      }
      if (room.deadlineAt !== null && env.nowMs >= room.deadlineAt) {
        endByTimeout(room, env, events, effects, null);
        return { state: finalizeState(room), events, effects };
      }
      if (parsed.correct && !room.order.includes(parsed.featureId)) {
        pushReject(events, effects, command.senderId, "feature not in order");
        return { state: finalizeState(room), events, effects };
      }
      const remaining = Math.max(0, room.order.length - room.found.length);
      if (parsed.correct && room.found.includes(parsed.featureId)) {
        const coreEcho: CoreGuessOutcome = {
          featureId: parsed.featureId,
          byPlayer: parsed.byPlayer,
          correct: true,
          remaining,
          deadlineAt: null,
          timeDeltaMs: null,
          lockoutMs: null,
        };
        const wireEcho: GuessOutcome = {
          featureId: parsed.featureId,
          byPlayer: parsed.byPlayer,
          correct: true,
          remaining,
        };
        events.push({ type: "VerdictRecorded", outcome: coreEcho, duplicate: true });
        effects.push({ type: "Broadcast", exceptPlayerId: null, message: { t: "verdict", outcome: wireEcho } });
        return { state: finalizeState(room), events, effects };
      }

      const tally = room.tallies[parsed.byPlayer] ?? { correct: 0, misses: 0 };
      if (parsed.correct) {
        if (!room.found.includes(parsed.featureId)) {
          room.found.push(parsed.featureId);
          tally.correct += 1;
          room.foundBy[parsed.featureId] = parsed.byPlayer;
        }
      } else {
        tally.misses += 1;
        const target = room.orderIndex !== null ? (room.order[room.orderIndex] ?? null) : null;
        if (target !== null) {
          room.heat[target] = (room.heat[target] ?? 0) + 1;
        }
      }
      room.tallies[parsed.byPlayer] = tally;

      let timeDeltaMs: number | null = null;
      if (room.config.timer === "blitz" && room.deadlineAt !== null) {
        room.blitzStreak = parsed.correct ? room.blitzStreak + 1 : 0;
        timeDeltaMs = computeBlitzDeltaMs(parsed.correct, room.blitzStreak);
        const limitMs = (room.config.timeLimitSec ?? 60) * 1000;
        const capMs = Math.max(limitMs * 2, 180_000);
        room.deadlineAt = Math.min(env.nowMs + capMs, room.deadlineAt + timeDeltaMs);
      }

      const lockoutMs =
        parsed.lockoutMs !== null &&
        Number.isFinite(parsed.lockoutMs) &&
        parsed.lockoutMs > 0 &&
        parsed.lockoutMs <= MAX_LOCKOUT_MS
          ? Math.round(parsed.lockoutMs)
          : null;

      const finalRemaining = Math.max(0, room.order.length - room.found.length);
      const coreOutcome: CoreGuessOutcome = {
        featureId: parsed.featureId,
        byPlayer: parsed.byPlayer,
        correct: parsed.correct,
        remaining: finalRemaining,
        deadlineAt: timeDeltaMs !== null ? room.deadlineAt : null,
        timeDeltaMs,
        lockoutMs,
      };
      const wireOutcome: GuessOutcome = {
        featureId: parsed.featureId,
        byPlayer: parsed.byPlayer,
        correct: parsed.correct,
        remaining: finalRemaining,
        ...(timeDeltaMs !== null ? { deadlineAt: room.deadlineAt, timeDeltaMs } : {}),
        ...(lockoutMs !== null ? { lockoutMs } : {}),
      };

      events.push({ type: "VerdictRecorded", outcome: coreOutcome, duplicate: false });
      effects.push({ type: "Persist" });
      effects.push({ type: "Broadcast", exceptPlayerId: null, message: { t: "verdict", outcome: wireOutcome } });

      if (room.config.timer === "blitz" && room.deadlineAt !== null) {
        if (room.deadlineAt <= env.nowMs) {
          endByTimeout(room, env, events, effects, null);
          return { state: finalizeState(room), events, effects };
        }
        effects.push({
          type: "ScheduleTimer",
          id: "blitz-timeout",
          atMs: Math.max(env.nowMs + 100, room.deadlineAt),
          soonestOnly: true,
        });
      }
      return { state: finalizeState(room), events, effects };
    }

    case "Advance": {
      if (!requireHost(room, command.senderId, events, effects)) {
        return { state: finalizeState(room), events, effects };
      }
      if (room.phase !== "playing") {
        return { state: finalizeState(room), events, effects };
      }
      const current = room.orderIndex ?? -1;
      if (!Number.isInteger(command.index)) {
        pushReject(events, effects, command.senderId, "invalid advance");
        return { state: finalizeState(room), events, effects };
      }
      if (command.index <= current) {
        return { state: finalizeState(room), events, effects };
      }
      if (command.index >= room.order.length) {
        pushReject(events, effects, command.senderId, "invalid advance");
        return { state: finalizeState(room), events, effects };
      }
      if (room.found.includes(room.order[command.index]!)) {
        pushReject(events, effects, command.senderId, "target already found");
        return { state: finalizeState(room), events, effects };
      }
      room.orderIndex = command.index;
      room.targetStartedAt = env.nowMs;
      events.push({ type: "TargetAdvanced", index: command.index });
      effects.push({ type: "Persist" });
      broadcastSnapshot(room, env.nowMs, effects, false, null);
      return { state: finalizeState(room), events, effects };
    }

    case "Win": {
      if (!requireHost(room, command.senderId, events, effects)) {
        return { state: finalizeState(room), events, effects };
      }
      if (room.phase !== "playing" || room.found.length < room.order.length) {
        pushReject(events, effects, command.senderId, "win not earned");
        return { state: finalizeState(room), events, effects };
      }
      const stampedSeconds =
        room.startedAt !== null
          ? Math.round((env.nowMs - room.startedAt) / 1000)
          : command.seconds;
      room.phase = "victory";
      room.orderIndex = null;
      room.targetStartedAt = null;
      room.endReason = "cleared";
      room.deadlineAt = null;
      const [wheelSeed, nextRngState] = stepRngUint32(room.rngState);
      room.rngState = nextRngState;
      room.wheelSeed = wheelSeed;

      events.push({
        type: "RoundCompleted",
        packId: room.packId,
        seconds: stampedSeconds,
        guesses: command.guesses,
        reason: "cleared",
        wheelSeed,
        foundCount: room.found.length,
      });
      effects.push({ type: "CancelTimer", id: "blitz-timeout" });
      effects.push({ type: "Persist" });
      const logData: Record<string, JsonValue> = {
        packId: room.packId,
        seconds: stampedSeconds,
        guesses: command.guesses,
        players: room.players.map((p) => ({
          name: p.name,
          correct: room.tallies[p.id]?.correct ?? 0,
          misses: room.tallies[p.id]?.misses ?? 0,
        })),
      };
      if (command.roomId !== null) {
        logData.roomId = command.roomId;
      }
      effects.push({ type: "Log", event: "round_complete", data: logData });
      effects.push({
        type: "Broadcast",
        exceptPlayerId: null,
        message: {
          t: "win",
          seconds: stampedSeconds,
          guesses: command.guesses,
          wheelSeed,
          reason: "cleared",
          foundCount: room.found.length,
        },
      });
      return { state: finalizeState(room), events, effects };
    }

    case "Lobby": {
      if (!requireHost(room, command.senderId, events, effects)) {
        return { state: finalizeState(room), events, effects };
      }
      if (room.phase === "lobby") {
        return { state: finalizeState(room), events, effects };
      }
      resetToLobby(room, env.nowMs, events, effects);
      return { state: finalizeState(room), events, effects };
    }

    case "VoteLobby": {
      if (!hasPlayer(room, command.senderId)) {
        pushReject(events, effects, command.senderId, "hello required");
        return { state: finalizeState(room), events, effects };
      }
      if (room.phase === "lobby") {
        return { state: finalizeState(room), events, effects };
      }
      const alreadyVoted = room.lobbyVotes.includes(command.senderId);
      const nextVotes = alreadyVoted
        ? room.lobbyVotes.filter((id) => id !== command.senderId)
        : [...room.lobbyVotes, command.senderId];
      room.lobbyVotes = room.players.filter((p) => nextVotes.includes(p.id)).map((p) => p.id);
      if (unanimousLobbyVote(room)) {
        resetToLobby(room, env.nowMs, events, effects);
        return { state: finalizeState(room), events, effects };
      }
      effects.push({ type: "Persist" });
      broadcastSnapshot(room, env.nowMs, effects, false, null);
      return { state: finalizeState(room), events, effects };
    }

    case "PackVote": {
      if (!hasPlayer(room, command.senderId)) {
        pushReject(events, effects, command.senderId, "hello required");
        return { state: finalizeState(room), events, effects };
      }
      if (room.phase !== "lobby" || room.chosenPackId !== null) {
        return { state: finalizeState(room), events, effects };
      }
      if (!env.validPackIds.includes(command.packId)) {
        pushReject(events, effects, command.senderId, "invalid pack vote");
        return { state: finalizeState(room), events, effects };
      }
      if (room.packVotes[command.senderId] === command.packId && room.packVoteDeadline !== null) {
        return { state: finalizeState(room), events, effects };
      }
      room.packVotes[command.senderId] = command.packId;
      if (room.players.length <= 1) {
        effects.push({ type: "Persist" });
        broadcastSnapshot(room, env.nowMs, effects, false, null);
        return { state: finalizeState(room), events, effects };
      }
      if (room.packVoteDeadline === null) {
        room.packVoteDeadline = env.nowMs + PACK_VOTE_WINDOW_MS;
        effects.push({
          type: "ScheduleTimer",
          id: "pack-vote",
          atMs: room.packVoteDeadline,
          soonestOnly: false,
        });
      }
      if (
        isUnanimousList(
          Object.keys(room.packVotes),
          room.players.map((p) => p.id),
        )
      ) {
        resolvePackChoice(room, env, events, effects, command.roomId);
        return { state: finalizeState(room), events, effects };
      }
      effects.push({ type: "Persist" });
      broadcastSnapshot(room, env.nowMs, effects, false, null);
      return { state: finalizeState(room), events, effects };
    }

    case "PackVoteResolve": {
      resolvePackVotesIfDue(room, env, events, effects, command.roomId);
      return { state: finalizeState(room), events, effects };
    }

    case "SetConfig": {
      if (!requireHost(room, command.senderId, events, effects)) {
        return { state: finalizeState(room), events, effects };
      }
      if (room.phase !== "lobby") {
        return { state: finalizeState(room), events, effects };
      }
      room.config = applyConfigPatch(room.config, command.config);
      room.hintsEnabled = room.config.hints;
      if (room.config.mode === "versus") {
        ensureTeamsPopulated(
          room.teams,
          room.players.map((p) => p.id),
        );
      }
      events.push({ type: "ConfigUpdated", config: { ...room.config } });
      effects.push({ type: "Persist" });
      broadcastSnapshot(room, env.nowMs, effects, false, null);
      return { state: finalizeState(room), events, effects };
    }

    case "SetTeam": {
      if (room.phase !== "lobby") {
        return { state: finalizeState(room), events, effects };
      }
      if (command.team !== "red" && command.team !== "blue") {
        pushReject(events, effects, command.senderId, "invalid team");
        return { state: finalizeState(room), events, effects };
      }
      const target = command.targetPlayerId !== null ? command.targetPlayerId : command.senderId;
      if (!hasPlayer(room, target)) {
        pushReject(events, effects, command.senderId, "unknown player");
        return { state: finalizeState(room), events, effects };
      }
      if (target !== command.senderId && room.hostId !== command.senderId) {
        pushReject(events, effects, command.senderId, "not-host");
        return { state: finalizeState(room), events, effects };
      }
      room.teams[target] = command.team;
      events.push({ type: "TeamsUpdated", teams: sortedRecord(room.teams) });
      effects.push({ type: "Persist" });
      broadcastSnapshot(room, env.nowMs, effects, false, null);
      return { state: finalizeState(room), events, effects };
    }

    case "BalanceTeams": {
      if (!requireHost(room, command.senderId, events, effects)) {
        return { state: finalizeState(room), events, effects };
      }
      if (room.phase !== "lobby") {
        return { state: finalizeState(room), events, effects };
      }
      const [balanced, nextRngState] = balanceTeamsPure(
        room.players.map((p) => p.id),
        room.rngState,
      );
      room.rngState = nextRngState;
      room.teams = balanced;
      events.push({ type: "TeamsUpdated", teams: sortedRecord(room.teams) });
      effects.push({ type: "Persist" });
      broadcastSnapshot(room, env.nowMs, effects, false, null);
      return { state: finalizeState(room), events, effects };
    }

    case "BlitzTimeout": {
      resolveTimeoutIfDue(room, env, events, effects, command.roomId);
      return { state: finalizeState(room), events, effects };
    }

    case "ReconcileGhosts": {
      reconcileGhosts(room, command.livePlayerIds, env, events, effects, command.roomId);
      return { state: finalizeState(room), events, effects };
    }

    case "TimerFired": {
      if (room.players.length === 0) {
        effects.push({ type: "Teardown" });
        return { state: initialState(room.rngState), events, effects };
      }
      resolvePackVotesIfDue(room, env, events, effects, command.roomId);
      resolveTimeoutIfDue(room, env, events, effects, command.roomId);
      if (command.livePlayerIds !== null) {
        reconcileGhosts(room, command.livePlayerIds, env, events, effects, command.roomId);
      }
      if (room.players.length > 0) {
        effects.push({
          type: "ScheduleTimer",
          id: "maintenance",
          atMs: env.nowMs + ALARM_INTERVAL_MS,
          soonestOnly: true,
        });
      }
      return { state: finalizeState(room), events, effects };
    }
  }
}
