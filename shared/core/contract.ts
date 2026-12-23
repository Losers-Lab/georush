/**
 * Standalone, language-neutral boundary contract for the GeoRush game core.
 * Designed so the TypeScript core (`tsGameCore`) can be swapped for a compiled
 * Bend 2, Effekt, Gleam, or MoonBit implementation (and differentially fuzzed)
 * without refactoring any caller in `worker/`, `client/`, or `sim/`.
 *
 * Boundary invariants:
 * - Plain JSON-serializable values only (boolean, finite number, string, null,
 *   plain arrays, plain objects). Zero classes, Map, Set, Date, callbacks.
 * - No `undefined` ambiguity: absent values use explicit `null`.
 * - Every union variant uses an explicit string-literal `type` tag.
 * - Data-only RNG: `rngState` (uint32) lives inside `RoomState`.
 * - Deterministic key ordering: all record maps are key-sorted.
 */
import type { Phase, RoomSnapshot, ServerMessage } from "../protocol.ts";
import type { GameMode, MapModifier, TeamId, TimerMode } from "../roundConfig.ts";

export type JsonValue =
  | boolean
  | number
  | string
  | null
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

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

export const CORE_CONSTANTS = {
  MAX_PARTICIPANTS,
  MAX_NAME_LENGTH,
  MAX_AVATAR_LENGTH,
  MAX_ORDER_LENGTH,
  MAX_ORDER_ID_LENGTH,
  PACK_VOTE_WINDOW_MS,
  GHOST_GRACE_MS,
  GHOST_STAMP_INTERVAL_MS,
  ALARM_INTERVAL_MS,
  MAX_LOCKOUT_MS,
  MAX_GUESS_ID_LENGTH,
} as const;

export type CoreEnv = {
  readonly nowMs: number;
  readonly validPackIds: readonly string[];
  readonly packFeatureIds: Readonly<Record<string, readonly string[]>> | null;
};

export type StoredPlayer = {
  readonly id: string;
  readonly name: string;
  readonly avatar: string | null;
  readonly joinedAt: number;
  readonly lastSeenAt: number | null;
};

export type PlayerTally = {
  readonly correct: number;
  readonly misses: number;
};

export type CoreRoundConfig = {
  readonly mode: GameMode;
  readonly timer: TimerMode;
  readonly timeLimitSec: number | null;
  readonly hints: boolean;
  readonly strikes: number | null;
  readonly modifier: MapModifier | null;
};

export type CoreRoundConfigPatch = {
  readonly mode: string | null;
  readonly timer: string | null;
  readonly timeLimitSec: number | null;
  readonly hints: boolean | null;
  readonly strikes: number | null;
  readonly clearStrikes: boolean;
  readonly modifier: string | null;
};

export type CoreGuessOutcomeInput = {
  readonly featureId: string;
  readonly byPlayer: string;
  readonly correct: boolean;
  readonly remaining: number;
  readonly lockoutMs: number | null;
};

export type CoreGuessOutcome = {
  readonly featureId: string;
  readonly byPlayer: string;
  readonly correct: boolean;
  readonly remaining: number;
  readonly deadlineAt: number | null;
  readonly timeDeltaMs: number | null;
  readonly lockoutMs: number | null;
};

export type RoomState = {
  readonly players: readonly StoredPlayer[];
  readonly hostId: string | null;
  readonly lastHostId: string | null;
  readonly roundHostId: string | null;
  readonly phase: Phase;
  readonly packId: string | null;
  readonly order: readonly string[];
  readonly orderIndex: number | null;
  readonly found: readonly string[];
  readonly heat: Readonly<Record<string, number>>;
  readonly tallies: Readonly<Record<string, PlayerTally>>;
  readonly foundBy: Readonly<Record<string, string>>;
  readonly lobbyVotes: readonly string[];
  readonly packVotes: Readonly<Record<string, string>>;
  readonly packVoteDeadline: number | null;
  readonly chosenPackId: string | null;
  readonly hintsEnabled: boolean;
  readonly targetStartedAt: number | null;
  readonly config: CoreRoundConfig;
  readonly teams: Readonly<Record<string, TeamId>>;
  readonly deadlineAt: number | null;
  readonly endReason: "cleared" | "timeout" | null;
  readonly blitzStreak: number;
  readonly wheelSeed: number | null;
  readonly startedAt: number | null;
  /** Plain uint32 PRNG state advanced purely inside the core. */
  readonly rngState: number;
};

export type TimerId = "pack-vote" | "blitz-timeout" | "maintenance";

export type RoomCommand =
  | {
      readonly type: "Join";
      readonly playerId: string;
      readonly name: string;
      readonly avatar: string | null;
      readonly roomId: string | null;
    }
  | {
      readonly type: "Leave";
      readonly playerId: string;
      readonly roomId: string | null;
    }
  | {
      readonly type: "Start";
      readonly senderId: string;
      readonly packId: string;
      readonly order: readonly string[];
      readonly hints: boolean | null;
      readonly config: CoreRoundConfigPatch | null;
    }
  | {
      readonly type: "Guess";
      readonly senderId: string;
      readonly featureId: string;
    }
  | {
      readonly type: "Verdict";
      readonly senderId: string;
      readonly outcome: CoreGuessOutcomeInput;
    }
  | {
      readonly type: "Advance";
      readonly senderId: string;
      readonly index: number;
    }
  | {
      readonly type: "Win";
      readonly senderId: string;
      readonly seconds: number;
      readonly guesses: number;
      readonly roomId: string | null;
    }
  | {
      readonly type: "Lobby";
      readonly senderId: string;
    }
  | {
      readonly type: "VoteLobby";
      readonly senderId: string;
    }
  | {
      readonly type: "PackVote";
      readonly senderId: string;
      readonly packId: string;
      readonly roomId: string | null;
    }
  | {
      readonly type: "PackVoteResolve";
      readonly roomId: string | null;
    }
  | {
      readonly type: "SetConfig";
      readonly senderId: string;
      readonly config: CoreRoundConfigPatch;
    }
  | {
      readonly type: "SetTeam";
      readonly senderId: string;
      readonly team: string;
      readonly targetPlayerId: string | null;
    }
  | {
      readonly type: "BalanceTeams";
      readonly senderId: string;
    }
  | {
      readonly type: "BlitzTimeout";
      readonly roomId: string | null;
    }
  | {
      readonly type: "ReconcileGhosts";
      readonly livePlayerIds: readonly string[];
      readonly roomId: string | null;
    }
  | {
      readonly type: "TimerFired";
      readonly timerId: TimerId | null;
      readonly livePlayerIds: readonly string[] | null;
      readonly roomId: string | null;
    };

export type RoomEvent =
  | { readonly type: "PlayerJoined"; readonly playerId: string; readonly name: string; readonly returning: boolean }
  | { readonly type: "PlayerLeft"; readonly playerId: string; readonly name: string; readonly secondsPlayed: number }
  | { readonly type: "HostChanged"; readonly hostId: string | null }
  | { readonly type: "PackChosen"; readonly packId: string; readonly tickets: number }
  | {
      readonly type: "RoundStarted";
      readonly packId: string;
      readonly orderLength: number;
      readonly mode: GameMode;
      readonly timer: TimerMode;
    }
  | { readonly type: "GuessRelayed"; readonly byPlayer: string; readonly featureId: string }
  | { readonly type: "VerdictRecorded"; readonly outcome: CoreGuessOutcome; readonly duplicate: boolean }
  | { readonly type: "TargetAdvanced"; readonly index: number }
  | {
      readonly type: "RoundCompleted";
      readonly packId: string | null;
      readonly seconds: number;
      readonly guesses: number;
      readonly reason: "cleared" | "timeout";
      readonly wheelSeed: number;
      readonly foundCount: number;
    }
  | { readonly type: "ReturnedToLobby" }
  | { readonly type: "ConfigUpdated"; readonly config: CoreRoundConfig }
  | { readonly type: "TeamsUpdated"; readonly teams: Readonly<Record<string, TeamId>> }
  | { readonly type: "RoomEmptied" }
  | { readonly type: "Rejected"; readonly toPlayerId: string; readonly reason: string };

export type RoomEffect =
  | { readonly type: "Send"; readonly toPlayerId: string; readonly message: ServerMessage }
  | { readonly type: "Broadcast"; readonly message: ServerMessage; readonly exceptPlayerId: string | null }
  | { readonly type: "Persist" }
  | { readonly type: "Teardown" }
  | { readonly type: "ScheduleTimer"; readonly id: TimerId; readonly atMs: number; readonly soonestOnly: boolean }
  | { readonly type: "CancelTimer"; readonly id: TimerId }
  | { readonly type: "Log"; readonly event: string; readonly data: Readonly<Record<string, JsonValue>> };

export type ReduceResult = {
  readonly state: RoomState;
  readonly events: readonly RoomEvent[];
  readonly effects: readonly RoomEffect[];
};

export type UIPlayerRow = {
  readonly id: string;
  readonly name: string;
  readonly avatar: string | null;
  readonly isHost: boolean;
  readonly isYou: boolean;
  readonly team: TeamId | null;
  readonly correct: number;
  readonly misses: number;
  readonly accuracyBps: number;
};

export type UIState = {
  readonly phase: Phase;
  readonly you: string | null;
  readonly isHost: boolean;
  readonly hostId: string | null;
  readonly players: readonly UIPlayerRow[];
  readonly lobby: {
    readonly packVotes: Readonly<Record<string, string>>;
    readonly packVoteDeadline: number | null;
    readonly chosenPackId: string | null;
    readonly config: CoreRoundConfig;
    readonly teams: Readonly<Record<string, TeamId>>;
  };
  readonly hud: {
    readonly packId: string | null;
    readonly target: string | null;
    readonly foundCount: number;
    readonly orderLength: number;
    readonly elapsedSeconds: number;
    readonly remainingSeconds: number | null;
    readonly hintsEnabled: boolean;
    readonly lobbyVotes: readonly string[];
    readonly deadlineAt: number | null;
    readonly endReason: "cleared" | "timeout" | null;
    readonly wheelSeed: number | null;
  };
  readonly scoreboard: readonly UIPlayerRow[];
  readonly teamScores: { readonly red: number; readonly blue: number };
  readonly banner: string | null;
  readonly mapPatch: {
    readonly found: readonly string[];
    readonly heat: Readonly<Record<string, number>>;
    readonly foundBy: Readonly<Record<string, string>>;
    readonly target: string | null;
    readonly mode: GameMode;
    readonly teams: Readonly<Record<string, TeamId>>;
  };
  readonly stats: {
    readonly totalCorrect: number;
    readonly totalMisses: number;
    readonly accuracyBps: number;
  };
};

/**
 * Single opaque entrypoint for the GeoRush game core.
 * Alternate implementations (Bend 2, Effekt, Gleam, MoonBit) implement this
 * exact interface for drop-in swapping and differential fuzzing.
 */
export interface GameCore {
  initialState(rngSeed: number): RoomState;
  reduce(state: RoomState, command: RoomCommand, env: CoreEnv): ReduceResult;
  view(state: RoomState, playerId: string | null, nowMs: number): UIState;
  encodeSnapshot(state: RoomState, nowMs: number, withOrder: boolean): RoomSnapshot;
  decodeSnapshot(snapshot: RoomSnapshot, priorOrder: readonly string[], rngSeed: number): RoomState;
  encodePersistedState(state: RoomState): string;
  decodePersistedState(raw: string | Record<string, unknown>, fallbackRngSeed: number): RoomState;
}
