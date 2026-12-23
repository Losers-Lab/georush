/**
 * Internal snapshot and persistence codecs for RoomState.
 * Canonicalizes all record keys in sorted order and converts cleanly between
 * explicit-null CoreRoundConfig and wire RoundConfig (preserving wire compat).
 */
import type { RoomSnapshot } from "../protocol.ts";
import {
  DEFAULT_ROUND_CONFIG,
  sanitizeRoundConfig,
  type RoundConfig,
  type TeamId,
} from "../roundConfig.ts";
import type { CoreRoundConfig, PlayerTally, RoomState, StoredPlayer } from "./contract.ts";
import { sortedRecord } from "./rng.ts";

function toCoreConfig(raw: unknown, fallbackHints: boolean): CoreRoundConfig {
  const wire = sanitizeRoundConfig(
    raw ?? { mode: "coop", timer: "stopwatch", hints: fallbackHints },
    { ...DEFAULT_ROUND_CONFIG, hints: fallbackHints },
  );
  return {
    mode: wire.mode,
    timer: wire.timer,
    timeLimitSec: typeof wire.timeLimitSec === "number" ? wire.timeLimitSec : null,
    hints: wire.hints,
    strikes: typeof wire.strikes === "number" ? wire.strikes : null,
    modifier: wire.modifier ?? null,
  };
}

function toWireConfig(core: CoreRoundConfig): RoundConfig {
  const out: RoundConfig = {
    mode: core.mode,
    timer: core.timer,
    hints: core.hints,
  };
  if (core.timeLimitSec !== null) out.timeLimitSec = core.timeLimitSec;
  if (core.strikes !== null) out.strikes = core.strikes;
  if (core.modifier !== null) out.modifier = core.modifier;
  return out;
}

function cloneSortedTallies(raw: Readonly<Record<string, PlayerTally>> | undefined): Record<string, PlayerTally> {
  if (!raw) {
    return {};
  }
  const out: Record<string, PlayerTally> = {};
  for (const key of Object.keys(raw).sort()) {
    const t = raw[key]!;
    out[key] = { correct: t.correct, misses: t.misses };
  }
  return out;
}

function cloneSortedTeams(raw: Readonly<Record<string, TeamId>> | undefined): Record<string, TeamId> {
  if (!raw) {
    return {};
  }
  const out: Record<string, TeamId> = {};
  for (const key of Object.keys(raw).sort()) {
    const val = raw[key];
    if (val === "red" || val === "blue") {
      out[key] = val;
    }
  }
  return out;
}

export function encodeSnapshot(state: RoomState, nowMs: number, withOrder: boolean): RoomSnapshot {
  const target = state.orderIndex !== null ? (state.order[state.orderIndex] ?? null) : null;
  const packVotes = sortedRecord(state.packVotes);
  const packVoteKeys = Object.keys(packVotes);

  return {
    hostId: state.hostId,
    players: state.players.map((p) =>
      p.avatar !== null ? { id: p.id, name: p.name, avatar: p.avatar } : { id: p.id, name: p.name },
    ),
    phase: state.phase,
    packId: state.packId,
    ...(withOrder ? { order: [...state.order] } : {}),
    orderIndex: state.orderIndex,
    found: [...state.found],
    heat: sortedRecord(state.heat),
    tallies: cloneSortedTallies(state.tallies),
    foundBy: sortedRecord(state.foundBy),
    ...(state.lobbyVotes.length > 0 ? { lobbyVotes: [...state.lobbyVotes] } : {}),
    ...(packVoteKeys.length > 0 ? { packVotes } : {}),
    ...(state.packVoteDeadline !== null && state.chosenPackId === null
      ? { packVoteDeadline: state.packVoteDeadline }
      : {}),
    ...(state.chosenPackId !== null ? { chosenPackId: state.chosenPackId } : {}),
    hintsEnabled: state.hintsEnabled,
    ...(state.wheelSeed !== null && state.phase === "victory" ? { wheelSeed: state.wheelSeed } : {}),
    target,
    startedAt: state.startedAt,
    targetStartedAt: state.targetStartedAt,
    serverNow: nowMs,
    config: toWireConfig(state.config),
    teams: cloneSortedTeams(state.teams),
    deadlineAt: state.deadlineAt,
    ...(state.endReason !== null ? { endReason: state.endReason } : {}),
  };
}

export function decodeSnapshot(
  snapshot: RoomSnapshot,
  priorOrder: readonly string[],
  rngSeed: number,
): RoomState {
  const hintsEnabled = snapshot.hintsEnabled ?? true;
  const config = toCoreConfig(snapshot.config, hintsEnabled);
  const order = snapshot.order ? [...snapshot.order] : [...priorOrder];

  const players: StoredPlayer[] = snapshot.players.map((p) => ({
    id: p.id,
    name: p.name,
    avatar: typeof p.avatar === "string" ? p.avatar : null,
    joinedAt: 0,
    lastSeenAt: null,
  }));

  return {
    players,
    hostId: snapshot.hostId,
    lastHostId: null,
    roundHostId: null,
    phase: snapshot.phase,
    packId: snapshot.packId,
    order,
    orderIndex: snapshot.orderIndex,
    found: [...snapshot.found],
    heat: snapshot.heat ? sortedRecord(snapshot.heat) : {},
    tallies: cloneSortedTallies(snapshot.tallies),
    foundBy: snapshot.foundBy ? sortedRecord(snapshot.foundBy) : {},
    lobbyVotes: snapshot.lobbyVotes ? [...snapshot.lobbyVotes] : [],
    packVotes: snapshot.packVotes ? sortedRecord(snapshot.packVotes) : {},
    packVoteDeadline: snapshot.packVoteDeadline ?? null,
    chosenPackId: snapshot.chosenPackId ?? null,
    hintsEnabled,
    targetStartedAt: snapshot.targetStartedAt ?? null,
    config,
    teams: cloneSortedTeams(snapshot.teams),
    deadlineAt: snapshot.deadlineAt ?? null,
    endReason: snapshot.endReason ?? null,
    blitzStreak: 0,
    wheelSeed: snapshot.wheelSeed ?? null,
    startedAt: snapshot.startedAt,
    rngState: rngSeed >>> 0,
  };
}

export function encodePersistedState(state: RoomState): string {
  return JSON.stringify(state);
}

export function decodePersistedState(
  raw: string | Record<string, unknown>,
  fallbackRngSeed: number,
): RoomState {
  const parsed = (typeof raw === "string" ? JSON.parse(raw) : raw) as Partial<
    Omit<RoomState, "players" | "config"> & {
      players?: readonly {
        id: string;
        name: string;
        avatar?: string | null;
        joinedAt?: number;
        lastSeenAt?: number | null;
      }[];
      config?: unknown;
    }
  >;
  const hintsEnabled = typeof parsed.hintsEnabled === "boolean" ? parsed.hintsEnabled : true;
  const config = toCoreConfig(parsed.config, hintsEnabled);

  const players: StoredPlayer[] = Array.isArray(parsed.players)
    ? parsed.players.map((p) => ({
        id: p.id,
        name: p.name,
        avatar: typeof p.avatar === "string" ? p.avatar : null,
        joinedAt: typeof p.joinedAt === "number" ? p.joinedAt : 0,
        lastSeenAt: typeof p.lastSeenAt === "number" ? p.lastSeenAt : null,
      }))
    : [];

  return {
    players,
    hostId: parsed.hostId ?? null,
    lastHostId: parsed.lastHostId ?? null,
    roundHostId: parsed.roundHostId ?? null,
    phase: parsed.phase ?? "lobby",
    packId: parsed.packId ?? null,
    order: Array.isArray(parsed.order) ? [...parsed.order] : [],
    orderIndex: parsed.orderIndex ?? null,
    found: Array.isArray(parsed.found) ? [...parsed.found] : [],
    heat: parsed.heat ? sortedRecord(parsed.heat) : {},
    tallies: cloneSortedTallies(parsed.tallies),
    foundBy: parsed.foundBy ? sortedRecord(parsed.foundBy) : {},
    lobbyVotes: Array.isArray(parsed.lobbyVotes) ? [...parsed.lobbyVotes] : [],
    packVotes: parsed.packVotes ? sortedRecord(parsed.packVotes) : {},
    packVoteDeadline: parsed.packVoteDeadline ?? null,
    chosenPackId: parsed.chosenPackId ?? null,
    hintsEnabled,
    targetStartedAt: parsed.targetStartedAt ?? null,
    config,
    teams: cloneSortedTeams(parsed.teams),
    deadlineAt: parsed.deadlineAt ?? null,
    endReason: parsed.endReason ?? null,
    blitzStreak: typeof parsed.blitzStreak === "number" ? parsed.blitzStreak : 0,
    wheelSeed: parsed.wheelSeed ?? null,
    startedAt: parsed.startedAt ?? null,
    rngState: typeof parsed.rngState === "number" ? parsed.rngState >>> 0 : fallbackRngSeed >>> 0,
  };
}
