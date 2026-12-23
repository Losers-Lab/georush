/**
 * Pure, deterministic GeoRush game room reducer.
 * Zero I/O, zero clocks, zero host RNG, zero mutation of input state.
 */
import { PACK_IDS } from "../pack-manifest.ts";
import type { GuessOutcome } from "../protocol.ts";
import {
  DEFAULT_ROUND_CONFIG,
  assignNextTeam,
  balanceTeams,
  computeBlitzDeltaMs,
  ensureTeamsPopulated,
  sanitizeRoundConfig,
  type RoundConfig,
  type TeamId,
} from "../roundConfig.ts";
import { encodeSnapshot } from "./codec.ts";
import { planGhostSweep } from "./ghostSweep.ts";
import { isUnanimous, pickTicket } from "./rng.ts";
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
  type ReduceResult,
  type RoomCommand,
  type RoomEffect,
  type RoomEvent,
  type RoomState,
} from "./types.ts";

export function createInitialRoomState(): RoomState {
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
    config: { ...DEFAULT_ROUND_CONFIG },
    teams: {},
    deadlineAt: null,
    endReason: null,
    blitzStreak: 0,
    wheelSeed: null,
    startedAt: null,
  };
}

export function cloneRoomState(state: RoomState): RoomState {
  return {
    ...state,
    players: state.players.map((p) => ({ ...p })),
    order: [...state.order],
    found: [...state.found],
    heat: { ...state.heat },
    tallies: Object.fromEntries(
      Object.entries(state.tallies).map(([id, t]) => [id, { correct: t.correct, misses: t.misses }]),
    ),
    foundBy: { ...state.foundBy },
    lobbyVotes: [...state.lobbyVotes],
    packVotes: { ...state.packVotes },
    config: { ...state.config },
    teams: { ...state.teams },
  };
}

function clearBallot(room: RoomState): void {
  room.lobbyVotes = [];
  room.packVotes = {};
  room.packVoteDeadline = null;
  room.chosenPackId = null;
}

function hasPlayer(room: RoomState, playerId: string): boolean {
  return room.players.some((p) => p.id === playerId);
}

function unanimousLobbyVote(room: RoomState): boolean {
  return isUnanimous(new Set(room.lobbyVotes), room.players.map((p) => p.id));
}

function pushReject(
  events: RoomEvent[],
  effects: RoomEffect[],
  toPlayerId: string,
  reason: string,
): void {
  events.push({ type: "rejected", toPlayerId, reason });
  effects.push({ type: "send", toPlayerId, message: { t: "rejected", reason } });
}

function requireHost(
  room: RoomState,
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
  room: RoomState,
  nowMs: number,
  effects: RoomEffect[],
  withOrder = false,
  exceptPlayerId?: string,
): void {
  const effect: RoomEffect = {
    type: "broadcast",
    message: { t: "snapshot", snapshot: encodeSnapshot(room, nowMs, withOrder) },
  };
  if (exceptPlayerId !== undefined) {
    effect.exceptPlayerId = exceptPlayerId;
  }
  effects.push(effect);
}

function resetToLobby(
  room: RoomState,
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
  events.push({ type: "returned-to-lobby" });
  effects.push({ type: "cancel-timer", id: "blitz-timeout" });
  effects.push({ type: "cancel-timer", id: "pack-vote" });
  effects.push({ type: "persist" });
  broadcastSnapshot(room, nowMs, effects);
}

function resolvePackChoice(
  room: RoomState,
  env: CoreEnv,
  events: RoomEvent[],
  effects: RoomEffect[],
  roomId?: string,
): void {
  const tickets = Object.values(room.packVotes);
  if (tickets.length === 0) {
    room.packVoteDeadline = null;
    effects.push({ type: "cancel-timer", id: "pack-vote" });
    effects.push({ type: "persist" });
    return;
  }
  room.chosenPackId = pickTicket(tickets, () => env.rng.nextFloat());
  room.packVoteDeadline = null;
  events.push({ type: "pack-chosen", packId: room.chosenPackId, tickets: tickets.length });
  effects.push({ type: "cancel-timer", id: "pack-vote" });
  effects.push({ type: "persist" });
  effects.push({
    type: "log",
    event: "pack_chosen",
    data: {
      ...(roomId ? { roomId } : {}),
      packId: room.chosenPackId,
      tickets: tickets.length,
    },
  });
  broadcastSnapshot(room, env.nowMs, effects);
}

function endByTimeout(
  room: RoomState,
  env: CoreEnv,
  events: RoomEvent[],
  effects: RoomEffect[],
  roomId?: string,
): void {
  if (room.phase !== "playing" || room.deadlineAt === null) {
    return;
  }
  room.phase = "victory";
  room.orderIndex = null;
  room.targetStartedAt = null;
  room.endReason = "timeout";
  room.deadlineAt = null;
  room.wheelSeed = env.rng.nextUint32();
  const stampedSeconds =
    room.startedAt !== null ? Math.round((env.nowMs - room.startedAt) / 1000) : 0;
  const totalGuesses = Object.values(room.tallies).reduce(
    (sum, t) => sum + t.correct + t.misses,
    0,
  );
  events.push({
    type: "round-completed",
    packId: room.packId,
    seconds: stampedSeconds,
    guesses: totalGuesses,
    reason: "timeout",
    wheelSeed: room.wheelSeed,
    foundCount: room.found.length,
  });
  effects.push({ type: "cancel-timer", id: "blitz-timeout" });
  effects.push({ type: "persist" });
  effects.push({
    type: "log",
    event: "round_complete",
    data: {
      ...(roomId ? { roomId } : {}),
      packId: room.packId,
      seconds: stampedSeconds,
      guesses: totalGuesses,
      reason: "timeout",
    },
  });
  effects.push({
    type: "broadcast",
    message: {
      t: "win",
      seconds: stampedSeconds,
      guesses: totalGuesses,
      wheelSeed: room.wheelSeed,
      reason: "timeout",
      foundCount: room.found.length,
    },
  });
}

function removeSeat(
  room: RoomState,
  playerId: string,
  env: CoreEnv,
  events: RoomEvent[],
  effects: RoomEffect[],
  roomId?: string,
): boolean {
  const departed = room.players.find((p) => p.id === playerId);
  room.players = room.players.filter((p) => p.id !== playerId);
  if (departed) {
    const secondsPlayed = Math.round((env.nowMs - departed.joinedAt) / 1000);
    events.push({
      type: "player-left",
      playerId,
      name: departed.name,
      secondsPlayed,
    });
    effects.push({
      type: "log",
      event: "player_leave",
      data: {
        ...(roomId ? { roomId } : {}),
        playerId,
        name: departed.name,
        secondsPlayed,
      },
    });
  }
  if (room.players.length === 0) {
    const empty = createInitialRoomState();
    Object.assign(room, empty);
    events.push({ type: "room-emptied" });
    effects.push({ type: "cancel-timer", id: "pack-vote" });
    effects.push({ type: "cancel-timer", id: "blitz-timeout" });
    effects.push({ type: "cancel-timer", id: "maintenance" });
    effects.push({ type: "teardown" });
    return true;
  }
  room.lobbyVotes = room.lobbyVotes.filter((id) => id !== playerId);
  delete room.packVotes[playerId];
  delete room.teams[playerId];
  if (Object.keys(room.packVotes).length === 0) {
    room.packVoteDeadline = null;
    effects.push({ type: "cancel-timer", id: "pack-vote" });
  }
  if (room.players.length <= 1 && room.chosenPackId === null) {
    room.packVoteDeadline = null;
    effects.push({ type: "cancel-timer", id: "pack-vote" });
  }
  if (room.hostId === playerId) {
    room.lastHostId = playerId;
    room.hostId = room.players[0]!.id;
    events.push({ type: "host-changed", hostId: room.hostId });
    effects.push({ type: "broadcast", message: { t: "host", hostId: room.hostId } });
  }
  if (room.phase !== "lobby" && unanimousLobbyVote(room)) {
    resetToLobby(room, env.nowMs, events, effects);
    return false;
  }
  if (
    room.phase === "lobby" &&
    room.chosenPackId === null &&
    room.packVoteDeadline !== null &&
    isUnanimous(new Set(Object.keys(room.packVotes)), room.players.map((p) => p.id))
  ) {
    resolvePackChoice(room, env, events, effects, roomId);
    return false;
  }
  effects.push({ type: "persist" });
  broadcastSnapshot(room, env.nowMs, effects);
  return false;
}

function resolvePackVotesIfDue(
  room: RoomState,
  env: CoreEnv,
  events: RoomEvent[],
  effects: RoomEffect[],
  roomId?: string,
): boolean {
  if (
    room.phase !== "lobby" ||
    room.chosenPackId !== null ||
    room.packVoteDeadline === null ||
    env.nowMs < room.packVoteDeadline
  ) {
    return false;
  }
  resolvePackChoice(room, env, events, effects, roomId);
  return true;
}

function resolveTimeoutIfDue(
  room: RoomState,
  env: CoreEnv,
  events: RoomEvent[],
  effects: RoomEffect[],
  roomId?: string,
): boolean {
  if (room.phase !== "playing" || room.deadlineAt === null) {
    return false;
  }
  if (env.nowMs < room.deadlineAt) {
    effects.push({
      type: "schedule-timer",
      id: "blitz-timeout",
      atMs: room.deadlineAt,
      soonestOnly: true,
    });
    return false;
  }
  endByTimeout(room, env, events, effects, roomId);
  return true;
}

function reconcileGhosts(
  room: RoomState,
  livePlayerIds: readonly string[],
  env: CoreEnv,
  events: RoomEvent[],
  effects: RoomEffect[],
  roomId?: string,
): void {
  if (room.players.length === 0) {
    return;
  }
  const live = new Set(livePlayerIds);
  const plan = planGhostSweep(
    room.players,
    live,
    env.nowMs,
    GHOST_GRACE_MS,
    GHOST_STAMP_INTERVAL_MS,
  );
  const touched = plan.stamps.size > 0;
  for (const [playerId, at] of plan.stamps) {
    const player = room.players.find((p) => p.id === playerId);
    if (player) {
      player.lastSeenAt = at;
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
  if (touched) {
    effects.push({ type: "persist" });
  }
}

export function reduce(
  inputState: RoomState,
  command: RoomCommand,
  env: CoreEnv,
): ReduceResult {
  const room = cloneRoomState(inputState);
  const events: RoomEvent[] = [];
  const effects: RoomEffect[] = [];
  const validPackIds = env.validPackIds ?? PACK_IDS;

  switch (command.type) {
    case "join": {
      const name = (command.name || "").trim().slice(0, MAX_NAME_LENGTH) || "Player";
      const avatar =
        typeof command.avatar === "string" &&
        command.avatar.startsWith("https://") &&
        command.avatar.length <= MAX_AVATAR_LENGTH
          ? command.avatar
          : null;
      let player = room.players.find((p) => p.id === command.playerId);
      const returning = Boolean(player);
      if (!player) {
        if (room.players.length >= MAX_PARTICIPANTS) {
          pushReject(events, effects, command.playerId, "room-full");
          return { state: room, events, effects };
        }
        player = {
          id: command.playerId,
          name,
          joinedAt: env.nowMs,
          lastSeenAt: env.nowMs,
        };
        room.players.push(player);
        effects.push({
          type: "log",
          event: "player_join",
          data: {
            ...(command.roomId ? { roomId: command.roomId } : {}),
            playerId: command.playerId,
            name,
          },
        });
      } else {
        player.name = name;
        player.lastSeenAt = env.nowMs;
      }
      player.avatar = avatar;
      events.push({ type: "player-joined", playerId: command.playerId, name, returning });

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
        events.push({ type: "host-changed", hostId: command.playerId });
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
          type: "schedule-timer",
          id: "pack-vote",
          atMs: room.packVoteDeadline,
        });
      }

      effects.push({ type: "persist" });
      effects.push({
        type: "send",
        toPlayerId: command.playerId,
        message: {
          t: "welcome",
          you: command.playerId,
          snapshot: encodeSnapshot(room, env.nowMs, true),
        },
      });
      if (electedHost || reclaimable) {
        effects.push({
          type: "broadcast",
          message: { t: "host", hostId: command.playerId },
        });
      }
      broadcastSnapshot(room, env.nowMs, effects, false, command.playerId);
      return { state: room, events, effects };
    }

    case "leave": {
      if (!hasPlayer(room, command.playerId)) {
        return { state: room, events, effects };
      }
      removeSeat(room, command.playerId, env, events, effects, command.roomId);
      return { state: room, events, effects };
    }

    case "guess": {
      if (!hasPlayer(room, command.senderId)) {
        pushReject(events, effects, command.senderId, "hello required");
        return { state: room, events, effects };
      }
      if (
        typeof command.featureId !== "string" ||
        !command.featureId ||
        command.featureId.length > MAX_GUESS_ID_LENGTH
      ) {
        pushReject(events, effects, command.senderId, "invalid guess");
        return { state: room, events, effects };
      }
      events.push({
        type: "guess-relayed",
        byPlayer: command.senderId,
        featureId: command.featureId,
      });
      effects.push({
        type: "broadcast",
        message: {
          t: "guess",
          featureId: command.featureId,
          byPlayer: command.senderId,
        },
      });
      return { state: room, events, effects };
    }

    case "start": {
      if (!requireHost(room, command.senderId, events, effects)) {
        return { state: room, events, effects };
      }
      if (
        typeof command.packId !== "string" ||
        !command.packId ||
        !Array.isArray(command.order) ||
        command.order.length === 0 ||
        command.order.length > MAX_ORDER_LENGTH ||
        command.order.some(
          (id) => typeof id !== "string" || !id || id.length > MAX_ORDER_ID_LENGTH,
        )
      ) {
        pushReject(events, effects, command.senderId, "invalid start");
        return { state: room, events, effects };
      }
      const sequence = command.order as string[];
      if (!validPackIds.includes(command.packId)) {
        pushReject(events, effects, command.senderId, "invalid pack");
        return { state: room, events, effects };
      }
      if (new Set(sequence).size !== sequence.length) {
        pushReject(events, effects, command.senderId, "duplicate order entries");
        return { state: room, events, effects };
      }
      const allowedFeatures = env.packFeatureIds?.[command.packId];
      if (allowedFeatures) {
        const featureSet = new Set(allowedFeatures);
        if (sequence.some((id) => !featureSet.has(id))) {
          pushReject(events, effects, command.senderId, "unknown feature in order");
          return { state: room, events, effects };
        }
      }
      if (
        command.config !== undefined &&
        (typeof command.config !== "object" || command.config === null)
      ) {
        pushReject(events, effects, command.senderId, "invalid config");
        return { state: room, events, effects };
      }

      if (room.chosenPackId !== null && command.packId !== room.chosenPackId) {
        clearBallot(room);
      }

      room.phase = "playing";
      room.packId = command.packId;
      room.order = [...sequence];
      room.orderIndex = 0;
      room.found = [];
      room.heat = {};
      room.tallies = {};
      room.foundBy = {};

      if (command.config !== undefined) {
        const partial = command.config as Partial<RoundConfig>;
        room.config = sanitizeRoundConfig({ ...room.config, ...partial }, room.config);
        if (partial.mode === "versus" && typeof partial.hints !== "boolean") {
          room.config.hints = false;
        } else if (partial.mode === "coop" && typeof partial.hints !== "boolean") {
          room.config.hints = true;
        }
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
        const vals = Object.values(room.teams);
        if (!vals.includes("red") || !vals.includes("blue")) {
          Object.assign(
            room.teams,
            balanceTeams(
              room.players.map((p) => p.id),
              () => env.rng.nextFloat(),
            ),
          );
        }
      }

      clearBallot(room);
      effects.push({ type: "cancel-timer", id: "pack-vote" });
      room.startedAt = env.nowMs;
      room.targetStartedAt = env.nowMs;
      room.roundHostId = command.senderId;
      room.endReason = null;
      room.wheelSeed = null;
      room.blitzStreak = 0;

      if (room.config.timer === "blitz") {
        const limitMs = (room.config.timeLimitSec ?? 60) * 1000;
        room.deadlineAt = env.nowMs + limitMs;
        effects.push({ type: "persist" });
        effects.push({
          type: "schedule-timer",
          id: "blitz-timeout",
          atMs: room.deadlineAt,
          soonestOnly: true,
        });
      } else {
        room.deadlineAt = null;
        effects.push({ type: "cancel-timer", id: "blitz-timeout" });
        effects.push({ type: "persist" });
      }

      events.push({
        type: "round-started",
        packId: room.packId,
        orderLength: room.order.length,
        mode: room.config.mode,
        timer: room.config.timer,
      });
      broadcastSnapshot(room, env.nowMs, effects, true);
      return { state: room, events, effects };
    }

    case "verdict": {
      if (!requireHost(room, command.senderId, events, effects)) {
        return { state: room, events, effects };
      }
      const parsed = command.outcome as Partial<GuessOutcome> | null;
      if (
        !parsed ||
        typeof parsed.featureId !== "string" ||
        typeof parsed.byPlayer !== "string" ||
        typeof parsed.correct !== "boolean"
      ) {
        pushReject(events, effects, command.senderId, "invalid verdict");
        return { state: room, events, effects };
      }
      if (!hasPlayer(room, parsed.byPlayer)) {
        pushReject(events, effects, command.senderId, "unknown player");
        return { state: room, events, effects };
      }
      if (room.phase !== "playing") {
        return { state: room, events, effects };
      }
      if (room.deadlineAt !== null && env.nowMs >= room.deadlineAt) {
        endByTimeout(room, env, events, effects);
        return { state: room, events, effects };
      }
      if (parsed.correct && !room.order.includes(parsed.featureId)) {
        pushReject(events, effects, command.senderId, "feature not in order");
        return { state: room, events, effects };
      }
      const remaining = Math.max(0, room.order.length - room.found.length);
      if (parsed.correct && room.found.includes(parsed.featureId)) {
        const echo: GuessOutcome = {
          featureId: parsed.featureId,
          byPlayer: parsed.byPlayer,
          correct: true,
          remaining,
        };
        events.push({ type: "verdict-recorded", outcome: echo, duplicate: true });
        effects.push({ type: "broadcast", message: { t: "verdict", outcome: echo } });
        return { state: room, events, effects };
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
        const target = room.orderIndex !== null ? room.order[room.orderIndex] : null;
        if (target !== null && target !== undefined) {
          room.heat[target] = (room.heat[target] ?? 0) + 1;
        }
      }
      room.tallies[parsed.byPlayer] = tally;

      let timeDeltaMs: number | undefined;
      if (room.config.timer === "blitz" && room.deadlineAt !== null) {
        room.blitzStreak = parsed.correct ? room.blitzStreak + 1 : 0;
        timeDeltaMs = computeBlitzDeltaMs(parsed.correct, room.blitzStreak);
        const limitMs = (room.config.timeLimitSec ?? 60) * 1000;
        const capMs = Math.max(limitMs * 2, 180_000);
        room.deadlineAt = Math.min(env.nowMs + capMs, room.deadlineAt + timeDeltaMs);
      }

      const lockoutMs =
        typeof parsed.lockoutMs === "number" &&
        Number.isFinite(parsed.lockoutMs) &&
        parsed.lockoutMs > 0 &&
        parsed.lockoutMs <= MAX_LOCKOUT_MS
          ? Math.round(parsed.lockoutMs)
          : undefined;

      const stamped: GuessOutcome = {
        featureId: parsed.featureId,
        byPlayer: parsed.byPlayer,
        correct: parsed.correct,
        remaining: Math.max(0, room.order.length - room.found.length),
        ...(timeDeltaMs !== undefined ? { deadlineAt: room.deadlineAt, timeDeltaMs } : {}),
        ...(lockoutMs !== undefined ? { lockoutMs } : {}),
      };

      events.push({ type: "verdict-recorded", outcome: stamped, duplicate: false });
      effects.push({ type: "persist" });
      effects.push({ type: "broadcast", message: { t: "verdict", outcome: stamped } });

      if (room.config.timer === "blitz" && room.deadlineAt !== null) {
        if (room.deadlineAt <= env.nowMs) {
          endByTimeout(room, env, events, effects);
          return { state: room, events, effects };
        }
        effects.push({
          type: "schedule-timer",
          id: "blitz-timeout",
          atMs: Math.max(env.nowMs + 100, room.deadlineAt),
          soonestOnly: true,
        });
      }
      return { state: room, events, effects };
    }

    case "advance": {
      if (!requireHost(room, command.senderId, events, effects)) {
        return { state: room, events, effects };
      }
      if (room.phase !== "playing") {
        return { state: room, events, effects };
      }
      const current = room.orderIndex ?? -1;
      if (typeof command.index !== "number" || !Number.isInteger(command.index)) {
        pushReject(events, effects, command.senderId, "invalid advance");
        return { state: room, events, effects };
      }
      if (command.index <= current) {
        return { state: room, events, effects };
      }
      if (command.index >= room.order.length) {
        pushReject(events, effects, command.senderId, "invalid advance");
        return { state: room, events, effects };
      }
      if (room.found.includes(room.order[command.index]!)) {
        pushReject(events, effects, command.senderId, "target already found");
        return { state: room, events, effects };
      }
      room.orderIndex = command.index;
      room.targetStartedAt = env.nowMs;
      events.push({ type: "target-advanced", index: command.index });
      effects.push({ type: "persist" });
      broadcastSnapshot(room, env.nowMs, effects);
      return { state: room, events, effects };
    }

    case "win": {
      if (!requireHost(room, command.senderId, events, effects)) {
        return { state: room, events, effects };
      }
      if (room.phase !== "playing" || room.found.length < room.order.length) {
        pushReject(events, effects, command.senderId, "win not earned");
        return { state: room, events, effects };
      }
      if (typeof command.seconds !== "number" || typeof command.guesses !== "number") {
        pushReject(events, effects, command.senderId, "invalid win");
        return { state: room, events, effects };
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
      room.wheelSeed = env.rng.nextUint32();
      events.push({
        type: "round-completed",
        packId: room.packId,
        seconds: stampedSeconds,
        guesses: command.guesses,
        reason: "cleared",
        wheelSeed: room.wheelSeed,
        foundCount: room.found.length,
      });
      effects.push({ type: "cancel-timer", id: "blitz-timeout" });
      effects.push({ type: "persist" });
      effects.push({
        type: "log",
        event: "round_complete",
        data: {
          ...(command.roomId ? { roomId: command.roomId } : {}),
          packId: room.packId,
          seconds: stampedSeconds,
          guesses: command.guesses,
          players: room.players.map((p) => ({
            name: p.name,
            correct: room.tallies[p.id]?.correct ?? 0,
            misses: room.tallies[p.id]?.misses ?? 0,
          })),
        },
      });
      effects.push({
        type: "broadcast",
        message: {
          t: "win",
          seconds: stampedSeconds,
          guesses: command.guesses,
          wheelSeed: room.wheelSeed,
          reason: "cleared",
          foundCount: room.found.length,
        },
      });
      return { state: room, events, effects };
    }

    case "lobby": {
      if (!requireHost(room, command.senderId, events, effects)) {
        return { state: room, events, effects };
      }
      if (room.phase === "lobby") {
        return { state: room, events, effects };
      }
      resetToLobby(room, env.nowMs, events, effects);
      return { state: room, events, effects };
    }

    case "vote-lobby": {
      if (!hasPlayer(room, command.senderId)) {
        pushReject(events, effects, command.senderId, "hello required");
        return { state: room, events, effects };
      }
      if (room.phase === "lobby") {
        return { state: room, events, effects };
      }
      const votes = new Set(room.lobbyVotes);
      if (!votes.delete(command.senderId)) {
        votes.add(command.senderId);
      }
      room.lobbyVotes = room.players.filter((p) => votes.has(p.id)).map((p) => p.id);
      if (unanimousLobbyVote(room)) {
        resetToLobby(room, env.nowMs, events, effects);
        return { state: room, events, effects };
      }
      effects.push({ type: "persist" });
      broadcastSnapshot(room, env.nowMs, effects);
      return { state: room, events, effects };
    }

    case "pack-vote": {
      if (!hasPlayer(room, command.senderId)) {
        pushReject(events, effects, command.senderId, "hello required");
        return { state: room, events, effects };
      }
      if (room.phase !== "lobby" || room.chosenPackId !== null) {
        return { state: room, events, effects };
      }
      if (typeof command.packId !== "string" || !validPackIds.includes(command.packId)) {
        pushReject(events, effects, command.senderId, "invalid pack vote");
        return { state: room, events, effects };
      }
      if (room.packVotes[command.senderId] === command.packId && room.packVoteDeadline !== null) {
        return { state: room, events, effects };
      }
      room.packVotes[command.senderId] = command.packId;
      if (room.players.length <= 1) {
        effects.push({ type: "persist" });
        broadcastSnapshot(room, env.nowMs, effects);
        return { state: room, events, effects };
      }
      if (room.packVoteDeadline === null) {
        room.packVoteDeadline = env.nowMs + PACK_VOTE_WINDOW_MS;
        effects.push({
          type: "schedule-timer",
          id: "pack-vote",
          atMs: room.packVoteDeadline,
        });
      }
      if (isUnanimous(new Set(Object.keys(room.packVotes)), room.players.map((p) => p.id))) {
        resolvePackChoice(room, env, events, effects, command.roomId);
        return { state: room, events, effects };
      }
      effects.push({ type: "persist" });
      broadcastSnapshot(room, env.nowMs, effects);
      return { state: room, events, effects };
    }

    case "pack-vote-resolve": {
      resolvePackVotesIfDue(room, env, events, effects, command.roomId);
      return { state: room, events, effects };
    }

    case "set-config": {
      if (!requireHost(room, command.senderId, events, effects)) {
        return { state: room, events, effects };
      }
      if (room.phase !== "lobby") {
        return { state: room, events, effects };
      }
      if (typeof command.config !== "object" || command.config === null) {
        pushReject(events, effects, command.senderId, "invalid config");
        return { state: room, events, effects };
      }
      const partial = command.config as Partial<RoundConfig>;
      room.config = sanitizeRoundConfig({ ...room.config, ...partial }, room.config);
      if (partial.mode === "versus" && typeof partial.hints !== "boolean") {
        room.config.hints = false;
      } else if (partial.mode === "coop" && typeof partial.hints !== "boolean") {
        room.config.hints = true;
      }
      room.hintsEnabled = room.config.hints;
      if (room.config.mode === "versus") {
        ensureTeamsPopulated(
          room.teams,
          room.players.map((p) => p.id),
        );
      }
      events.push({ type: "config-updated", config: { ...room.config } });
      effects.push({ type: "persist" });
      broadcastSnapshot(room, env.nowMs, effects);
      return { state: room, events, effects };
    }

    case "set-team": {
      if (room.phase !== "lobby") {
        return { state: room, events, effects };
      }
      if (command.team !== "red" && command.team !== "blue") {
        pushReject(events, effects, command.senderId, "invalid team");
        return { state: room, events, effects };
      }
      const target =
        typeof command.targetPlayerId === "string" ? command.targetPlayerId : command.senderId;
      if (!hasPlayer(room, target)) {
        pushReject(events, effects, command.senderId, "unknown player");
        return { state: room, events, effects };
      }
      if (target !== command.senderId && room.hostId !== command.senderId) {
        pushReject(events, effects, command.senderId, "not-host");
        return { state: room, events, effects };
      }
      room.teams[target] = command.team;
      events.push({ type: "teams-updated", teams: { ...room.teams } });
      effects.push({ type: "persist" });
      broadcastSnapshot(room, env.nowMs, effects);
      return { state: room, events, effects };
    }

    case "balance-teams": {
      if (!requireHost(room, command.senderId, events, effects)) {
        return { state: room, events, effects };
      }
      if (room.phase !== "lobby") {
        return { state: room, events, effects };
      }
      Object.assign(
        room.teams,
        balanceTeams(
          room.players.map((p) => p.id),
          () => env.rng.nextFloat(),
        ),
      );
      events.push({ type: "teams-updated", teams: { ...room.teams } });
      effects.push({ type: "persist" });
      broadcastSnapshot(room, env.nowMs, effects);
      return { state: room, events, effects };
    }

    case "blitz-timeout": {
      resolveTimeoutIfDue(room, env, events, effects, command.roomId);
      return { state: room, events, effects };
    }

    case "reconcile-ghosts": {
      reconcileGhosts(room, command.livePlayerIds, env, events, effects, command.roomId);
      return { state: room, events, effects };
    }

    case "timer-fired": {
      if (room.players.length === 0) {
        effects.push({ type: "teardown" });
        return { state: createInitialRoomState(), events, effects };
      }
      resolvePackVotesIfDue(room, env, events, effects, command.roomId);
      resolveTimeoutIfDue(room, env, events, effects, command.roomId);
      if (command.livePlayerIds) {
        reconcileGhosts(room, command.livePlayerIds, env, events, effects, command.roomId);
      }
      if (room.players.length > 0) {
        effects.push({
          type: "schedule-timer",
          id: "maintenance",
          atMs: env.nowMs + ALARM_INTERVAL_MS,
          soonestOnly: true,
        });
      }
      return { state: room, events, effects };
    }
  }
}
