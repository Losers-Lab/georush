export type Player = {
  id: string;
  name: string;
  /** Discord avatar hash when the seat is authenticated; absent for guests. */
  avatar?: string | null;
};

export type Phase = "lobby" | "playing" | "victory";

export type { GameMode, TeamId, TimerMode, MapModifier, RoundConfig } from "./roundConfig";

/** Spoiler-free race telemetry for one team board. */
export type TeamRaceStatus = {
  foundCount: number;
  total: number;
  streak: number;
  misses: number;
  skips: number;
  /** Relay-clock ms of most recent miss; clients animate an opponent whiff. */
  lastMissAt: number | null;
};

export type RaceProgress = {
  red: TeamRaceStatus;
  blue: TeamRaceStatus;
  /** True when both teams hunt the exact same region (never leaks which). */
  sameTarget: boolean;
};

export type RacePulseEvent = {
  team: import("./roundConfig").TeamId;
  kind: "hit" | "miss" | "skip";
  streak: number;
};

export type RoomSnapshot = {
  hostId: string | null;
  players: Player[];
  phase: Phase;
  packId: string | null;
  /**
   * Full shuffled feature order fixed at start; identical on every client.
   * Present only in the welcome and starting snapshots — every seat already
   * holds it, so routine snapshots omit it to keep fan-out light.
   */
  order?: string[];
  /** Index into `order` of the shared prompt; null while not playing. */
  orderIndex: number | null;
  found: string[];
  /** Wrong attempts it took to find each found region, by feature id. */
  heat?: Record<string, number>;
  /** Per-player round tallies, by player id — survives rejoin. */
  tallies?: Record<string, { correct: number; misses: number }>;
  /** Who found each found region, by feature id — drives the finder badge. */
  foundBy?: Record<string, string>;
  /** Seats that voted to return to the lobby; unanimous consent ends the round. */
  lobbyVotes?: string[];
  /** Lobby map nominations, by player id — feeds the democratic random pick. */
  packVotes?: Record<string, string>;
  /** Relay-clock ms when the open nominations roll into a random choice. */
  packVoteDeadline?: number;
  /** The rolled winner; clients play the reveal, then the host starts it. */
  chosenPackId?: string | null;
  /** Whether the round grants the miss-streak hint; host's choice at start. */
  hintsEnabled?: boolean;
  /** Victory-only: relay-rolled carry-wheel seed, so refreshes crown the same player. */
  wheelSeed?: number;
  /** Derived convenience: order[orderIndex], null when out of game. */
  target: string | null;
  startedAt: number | null;
  /**
   * Relay-clock epoch ms when the current target was presented (start or
   * advance). Absent on legacy relays; clients fall back to local timing.
   */
  targetStartedAt?: number | null;
  /**
   * Relay clock at snapshot time. startedAt lives on the relay's clock, so
   * clients anchor an offset against this instead of assuming NTP-perfect
   * devices; absent on pre-serverNow relays, which falls back to local time.
   */
  serverNow?: number;
  /** Authoritative room match settings; defaults to co-op stopwatch when absent. */
  config?: import("./roundConfig").RoundConfig;
  /** Team assignments by player id (used in versus mode; persists across lobby rounds). */
  teams?: Record<string, import("./roundConfig").TeamId>;
  /** Relay-clock epoch ms when a blitz round expires; null/absent in stopwatch mode. */
  deadlineAt?: number | null;
  /** Victory-only: why the round ended (absent on legacy relays -> "cleared"). */
  endReason?: "cleared" | "timeout" | "forfeit";
  /** Versus: spoiler-free live race telemetry for both boards. */
  raceProgress?: RaceProgress;
  /** Versus victory-only: the winning team; null is a dead heat. */
  winnerTeam?: import("./roundConfig").TeamId | null;
  /** Versus: relay-clock ms when your team's skip cooldown clears. */
  skipAvailableAt?: number | null;
};

export type GuessOutcome = {
  featureId: string;
  byPlayer: string;
  /** False broadcasts a miss so every client renders it and accuracy stays computable. */
  correct: boolean;
  remaining: number;
  /** Updated relay-clock deadline after applying blitz hit/miss time delta. */
  deadlineAt?: number | null;
  /** Applied blitz clock adjustment in ms (+3000, +5000, -2000) for HUD floaters. */
  timeDeltaMs?: number;
  /** Versus penalty-box lockout for the misser in ms; absent when not locked. */
  lockoutMs?: number;
};

/**
 * Exact wire frames of the browser keepalive. GameRoom registers its
 * hibernation auto-responder against these literal bytes — build both sides
 * from these constants so the pair can never drift apart.
 */
export const PING_MESSAGE: ClientMessage = { t: "ping" };
export const PONG_MESSAGE: ServerMessage = { t: "pong" };

export type ClientMessage =
  | { t: "hello"; name: string; avatar?: string | null }
  | { t: "ping" }
  | { t: "start"; packId: string; order: string[]; hints?: boolean; config?: Partial<import("./roundConfig").RoundConfig> }
  | { t: "guess"; featureId: string }
  | { t: "verdict"; outcome: GuessOutcome }
  | { t: "advance"; index: number }
  | { t: "win"; seconds: number; guesses: number }
  /** Host-only: leave victory (or abort a round) and reopen the map picker. */
  | { t: "lobby" }
  /** Any player: toggle a vote to send everyone back to the map picker. */
  | { t: "vote-lobby" }
  /** Lobby: nominate a map for the democratic random roll. */
  | { t: "pack-vote"; packId: string }
  /** Lobby: nudge the relay to roll nominations whose deadline has passed. */
  | { t: "pack-vote-resolve" }
  /** Pointer position in pack coordinates; relayed live, never stored. */
  | { t: "cursor"; x: number; y: number }
  | { t: "set-config"; config: Partial<import("./roundConfig").RoundConfig> }
  | { t: "set-team"; team: import("./roundConfig").TeamId; targetPlayerId?: string }
  | { t: "balance-teams" }
  /** Versus race: move your current target to the back of your team's queue. */
  | { t: "skip" }
  | { t: "blitz-timeout" };

export type ServerMessage =
  | { t: "welcome"; you: string; snapshot: RoomSnapshot }
  | { t: "snapshot"; snapshot: RoomSnapshot }
  | { t: "host"; hostId: string }
  | { t: "guess"; featureId: string; byPlayer: string }
  | { t: "verdict"; outcome: GuessOutcome }
  | { t: "win"; seconds: number; guesses: number; wheelSeed?: number; reason?: "cleared" | "timeout" | "forfeit"; foundCount?: number; winnerTeam?: import("./roundConfig").TeamId | null; raceProgress?: RaceProgress }
  | { t: "race-pulse"; progress: RaceProgress; event: RacePulseEvent }
  | { t: "skipped"; byPlayer: string; featureId: string; nextTarget: string | null; skipAvailableAt: number }
  | { t: "cursor"; byPlayer: string; x: number; y: number }
  | { t: "rejected"; reason: string }
  | { t: "pong" };

/**
 * Close codes used when the server ends a socket. 4002 is referenced by
 * `rejected` above: capacity-rejected rooms accept the socket, deliver the
 * message, then close with this code so both structured and transport-level
 * signals agree.
 */
export const CLOSE_CAPACITY = 4002;
export const CLOSE_ROOM_FULL = 4003;
export const CLOSE_HELLO_TIMEOUT = 4001;
export const CLOSE_UNVERIFIED = 4004;
