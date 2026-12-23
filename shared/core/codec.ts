/**
 * Pure snapshot and persistence codecs for RoomState.
 * Keeps wire compatibility byte-for-byte with GameRoom.snapshot().
 */
import type { RoomSnapshot } from "../protocol.ts";
import { DEFAULT_ROUND_CONFIG, sanitizeRoundConfig } from "../roundConfig.ts";
import type { RoomState } from "./types.ts";

export function encodeSnapshot(state: RoomState, nowMs: number, withOrder = false): RoomSnapshot {
  const target =
    state.orderIndex !== null ? (state.order[state.orderIndex] ?? null) : null;
  return {
    hostId: state.hostId,
    players: state.players.map(({ id, name, avatar }) => ({
      id,
      name,
      ...(avatar ? { avatar } : {}),
    })),
    phase: state.phase,
    packId: state.packId,
    ...(withOrder ? { order: [...state.order] } : {}),
    orderIndex: state.orderIndex,
    found: [...state.found],
    heat: { ...state.heat },
    tallies: Object.fromEntries(
      Object.entries(state.tallies).map(([id, tally]) => [id, { correct: tally.correct, misses: tally.misses }]),
    ),
    foundBy: { ...state.foundBy },
    ...(state.lobbyVotes.length > 0 ? { lobbyVotes: [...state.lobbyVotes] } : {}),
    ...(Object.keys(state.packVotes).length > 0 ? { packVotes: { ...state.packVotes } } : {}),
    ...(state.packVoteDeadline !== null && state.chosenPackId === null
      ? { packVoteDeadline: state.packVoteDeadline }
      : {}),
    ...(state.chosenPackId !== null ? { chosenPackId: state.chosenPackId } : {}),
    hintsEnabled: state.hintsEnabled,
    ...(state.wheelSeed !== null && state.phase === "victory"
      ? { wheelSeed: state.wheelSeed }
      : {}),
    target,
    startedAt: state.startedAt,
    targetStartedAt: state.targetStartedAt,
    serverNow: nowMs,
    config: { ...state.config },
    teams: { ...state.teams },
    deadlineAt: state.deadlineAt,
    ...(state.endReason !== null ? { endReason: state.endReason } : {}),
  };
}

export function decodeSnapshot(snapshot: RoomSnapshot, priorOrder?: readonly string[]): RoomState {
  const hintsEnabled = snapshot.hintsEnabled ?? true;
  const config = sanitizeRoundConfig(
    snapshot.config ?? {
      mode: "coop",
      timer: "stopwatch",
      hints: hintsEnabled,
    },
    DEFAULT_ROUND_CONFIG,
  );
  const order = snapshot.order
    ? [...snapshot.order]
    : priorOrder
      ? [...priorOrder]
      : [];
  return {
    players: snapshot.players.map((player) => ({
      id: player.id,
      name: player.name,
      ...(player.avatar ? { avatar: player.avatar } : {}),
      joinedAt: 0,
    })),
    hostId: snapshot.hostId,
    lastHostId: null,
    roundHostId: null,
    phase: snapshot.phase,
    packId: snapshot.packId,
    order,
    orderIndex: snapshot.orderIndex,
    found: [...snapshot.found],
    heat: snapshot.heat ? { ...snapshot.heat } : {},
    tallies: snapshot.tallies
      ? Object.fromEntries(
          Object.entries(snapshot.tallies).map(([id, t]) => [id, { correct: t.correct, misses: t.misses }]),
        )
      : {},
    foundBy: snapshot.foundBy ? { ...snapshot.foundBy } : {},
    lobbyVotes: snapshot.lobbyVotes ? [...snapshot.lobbyVotes] : [],
    packVotes: snapshot.packVotes ? { ...snapshot.packVotes } : {},
    packVoteDeadline: snapshot.packVoteDeadline ?? null,
    chosenPackId: snapshot.chosenPackId ?? null,
    hintsEnabled,
    targetStartedAt: snapshot.targetStartedAt ?? null,
    config,
    teams: snapshot.teams ? { ...snapshot.teams } : {},
    deadlineAt: snapshot.deadlineAt ?? null,
    endReason: snapshot.endReason ?? null,
    blitzStreak: 0,
    wheelSeed: snapshot.wheelSeed ?? null,
    startedAt: snapshot.startedAt,
  };
}

export function encodePersistedState(state: RoomState): string {
  return JSON.stringify(state);
}

export function decodePersistedState(raw: string | Record<string, unknown>): RoomState {
  const parsed = (typeof raw === "string" ? JSON.parse(raw) : raw) as Partial<RoomState>;
  const hintsEnabled = parsed.hintsEnabled ?? true;
  const config = sanitizeRoundConfig(
    parsed.config ?? {
      mode: "coop",
      timer: "stopwatch",
      hints: hintsEnabled,
    },
    DEFAULT_ROUND_CONFIG,
  );
  config.hints = config.hints ?? hintsEnabled;
  return {
    players: Array.isArray(parsed.players)
      ? parsed.players.map((p) => {
          const player: RoomState["players"][number] = {
            id: p.id,
            name: p.name,
            joinedAt: typeof p.joinedAt === "number" ? p.joinedAt : 0,
          };
          if (p.avatar !== undefined) player.avatar = p.avatar;
          if (p.lastSeenAt !== undefined) player.lastSeenAt = p.lastSeenAt;
          return player;
        })
      : [],
    hostId: parsed.hostId ?? null,
    lastHostId: parsed.lastHostId ?? null,
    roundHostId: parsed.roundHostId ?? null,
    phase: parsed.phase ?? "lobby",
    packId: parsed.packId ?? null,
    order: Array.isArray(parsed.order) ? [...parsed.order] : [],
    orderIndex: parsed.orderIndex ?? null,
    found: Array.isArray(parsed.found) ? [...parsed.found] : [],
    heat: parsed.heat ? { ...parsed.heat } : {},
    tallies: parsed.tallies
      ? Object.fromEntries(
          Object.entries(parsed.tallies).map(([id, t]) => [id, { correct: t.correct, misses: t.misses }]),
        )
      : {},
    foundBy: parsed.foundBy ? { ...parsed.foundBy } : {},
    lobbyVotes: Array.isArray(parsed.lobbyVotes) ? [...parsed.lobbyVotes] : [],
    packVotes: parsed.packVotes ? { ...parsed.packVotes } : {},
    packVoteDeadline: parsed.packVoteDeadline ?? null,
    chosenPackId: parsed.chosenPackId ?? null,
    hintsEnabled,
    targetStartedAt: parsed.targetStartedAt ?? null,
    config,
    teams: parsed.teams ? { ...parsed.teams } : {},
    deadlineAt: parsed.deadlineAt ?? null,
    endReason: parsed.endReason ?? null,
    blitzStreak: typeof parsed.blitzStreak === "number" ? parsed.blitzStreak : 0,
    wheelSeed: parsed.wheelSeed ?? null,
    startedAt: parsed.startedAt ?? null,
  };
}
