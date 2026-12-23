/**
 * Pure, runtime-agnostic contracts for the GeoRush deterministic game core.
 * No host globals, no DOM, no SVG strings, no live 60fps cursor traffic.
 */
import type { GuessOutcome, Phase, ServerMessage } from "../protocol.ts";
import type { RoundConfig, TeamId } from "../roundConfig.ts";
import type { Rng } from "./rng.ts";

export const MAX_PARTICIPANTS = 30;
export const MAX_NAME_LENGTH = 32;
export const MAX_AVATAR_LENGTH = 512;
export const MAX_ORDER_LENGTH = 1000;
export const MAX_ORDER_ID_LENGTH = 64;
export const PACK_VOTE_WINDOW_MS = 15_000;
export const GHOST_GRACE_MS = 20 * 60_000;
export const GHOST_STAMP_INTERVAL_MS = 10 * 60_000;
export const ALARM_INTERVAL_MS = 10 * 60_000;
export const MAX_LOCKOUT_MS = 5_000;
export const MAX_GUESS_ID_LENGTH = 64;

export interface CoreEnv {
  readonly nowMs: number;
  readonly rng: Rng;
  readonly validPackIds?: readonly string[];
  readonly packFeatureIds?: Readonly<Record<string, readonly string[]>>;
}

export type StoredPlayer = {
  id: string;
  name: string;
  avatar?: string | null;
  joinedAt: number;
  lastSeenAt?: number;
};

export type PlayerTally = {
  correct: number;
  misses: number;
};

export type RoomState = {
  players: StoredPlayer[];
  hostId: string | null;
  lastHostId: string | null;
  roundHostId: string | null;
  phase: Phase;
  packId: string | null;
  order: string[];
  orderIndex: number | null;
  found: string[];
  heat: Record<string, number>;
  tallies: Record<string, PlayerTally>;
  foundBy: Record<string, string>;
  lobbyVotes: string[];
  packVotes: Record<string, string>;
  packVoteDeadline: number | null;
  chosenPackId: string | null;
  hintsEnabled: boolean;
  targetStartedAt: number | null;
  config: RoundConfig;
  teams: Record<string, TeamId>;
  deadlineAt: number | null;
  endReason: "cleared" | "timeout" | null;
  blitzStreak: number;
  wheelSeed: number | null;
  startedAt: number | null;
};

export type TimerId = "pack-vote" | "blitz-timeout" | "maintenance";

export type RoomCommand =
  | { type: "join"; playerId: string; name: string; avatar?: string | null; roomId?: string }
  | { type: "leave"; playerId: string; roomId?: string }
  | {
      type: "start";
      senderId: string;
      packId: unknown;
      order: unknown;
      hints?: unknown;
      config?: unknown;
    }
  | { type: "guess"; senderId: string; featureId: unknown }
  | { type: "verdict"; senderId: string; outcome: unknown }
  | { type: "advance"; senderId: string; index: unknown }
  | { type: "win"; senderId: string; seconds: unknown; guesses: unknown; roomId?: string }
  | { type: "lobby"; senderId: string }
  | { type: "vote-lobby"; senderId: string }
  | { type: "pack-vote"; senderId: string; packId: unknown; roomId?: string }
  | { type: "pack-vote-resolve"; roomId?: string }
  | { type: "set-config"; senderId: string; config: unknown }
  | { type: "set-team"; senderId: string; team: unknown; targetPlayerId?: unknown }
  | { type: "balance-teams"; senderId: string }
  | { type: "blitz-timeout"; roomId?: string }
  | { type: "reconcile-ghosts"; livePlayerIds: readonly string[]; roomId?: string }
  | { type: "timer-fired"; timerId?: TimerId; livePlayerIds?: readonly string[]; roomId?: string };

export type RoomEvent =
  | { type: "player-joined"; playerId: string; name: string; returning: boolean }
  | { type: "player-left"; playerId: string; name: string; secondsPlayed: number }
  | { type: "host-changed"; hostId: string | null }
  | { type: "pack-chosen"; packId: string; tickets: number }
  | { type: "round-started"; packId: string; orderLength: number; mode: RoundConfig["mode"]; timer: RoundConfig["timer"] }
  | { type: "guess-relayed"; byPlayer: string; featureId: string }
  | { type: "verdict-recorded"; outcome: GuessOutcome; duplicate: boolean }
  | { type: "target-advanced"; index: number }
  | { type: "round-completed"; packId: string | null; seconds: number; guesses: number; reason: "cleared" | "timeout"; wheelSeed: number; foundCount: number }
  | { type: "returned-to-lobby" }
  | { type: "config-updated"; config: RoundConfig }
  | { type: "teams-updated"; teams: Record<string, TeamId> }
  | { type: "room-emptied" }
  | { type: "rejected"; toPlayerId: string; reason: string };

export type RoomEffect =
  | { type: "send"; toPlayerId: string; message: ServerMessage }
  | { type: "broadcast"; message: ServerMessage; exceptPlayerId?: string }
  | { type: "persist" }
  | { type: "teardown" }
  | { type: "schedule-timer"; id: TimerId; atMs: number; soonestOnly?: boolean }
  | { type: "cancel-timer"; id: TimerId }
  | { type: "log"; event: string; data: Record<string, unknown> };

export type ReduceResult = {
  state: RoomState;
  events: RoomEvent[];
  effects: RoomEffect[];
};

export type UIPlayerRow = {
  id: string;
  name: string;
  avatar: string | null;
  isHost: boolean;
  isYou: boolean;
  team: TeamId | null;
  correct: number;
  misses: number;
  accuracyBps: number;
};

export type UIState = {
  phase: Phase;
  you: string | null;
  isHost: boolean;
  hostId: string | null;
  players: UIPlayerRow[];
  lobby: {
    packVotes: Record<string, string>;
    packVoteDeadline: number | null;
    chosenPackId: string | null;
    config: RoundConfig;
    teams: Record<string, TeamId>;
  };
  hud: {
    packId: string | null;
    target: string | null;
    foundCount: number;
    orderLength: number;
    elapsedSeconds: number;
    remainingSeconds: number | null;
    hintsEnabled: boolean;
    lobbyVotes: string[];
    deadlineAt: number | null;
    endReason: "cleared" | "timeout" | null;
    wheelSeed: number | null;
  };
  scoreboard: UIPlayerRow[];
  teamScores: { red: number; blue: number };
  banner: string | null;
  mapPatch: {
    found: string[];
    heat: Record<string, number>;
    foundBy: Record<string, string>;
    target: string | null;
    mode: RoundConfig["mode"];
    teams: Record<string, TeamId>;
  };
  stats: {
    totalCorrect: number;
    totalMisses: number;
    accuracyBps: number;
  };
};
