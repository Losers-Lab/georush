import fs from "node:fs";
const path = "worker/src/room.ts";
let s = fs.readFileSync(path, "utf8");

// 1. imports
s = s.replace(
`import {
  CLOSE_HELLO_TIMEOUT,
  CLOSE_ROOM_FULL,
  PING_MESSAGE,
  PONG_MESSAGE,
  type ClientMessage,
  type GuessOutcome,
  type Phase,
  type RoomSnapshot,
  type ServerMessage,
} from "../../shared/protocol";`,
`import {
  CLOSE_HELLO_TIMEOUT,
  CLOSE_ROOM_FULL,
  PING_MESSAGE,
  PONG_MESSAGE,
  type ClientMessage,
  type GuessOutcome,
  type Phase,
  type RoomSnapshot,
  type ServerMessage,
} from "../../shared/protocol";
import {
  DEFAULT_ROUND_CONFIG,
  assignNextTeam,
  balanceTeams,
  computeBlitzDeltaMs,
  ensureTeamsPopulated,
  sanitizeRoundConfig,
  type RoundConfig,
  type TeamId,
} from "../../shared/roundConfig";`
);

// 2. PersistedRoom extension
s = s.replace(
`  /** Host's choice at start: does this round grant miss-streak hints. */
  hintsEnabled: boolean;`,
`  /** Host's choice at start: does this round grant miss-streak hints. */
  hintsEnabled: boolean;
  /** Authoritative match settings; lobby-persisted across rematches. */
  config: RoundConfig;
  /** Team seats for versus mode; persists across lobby rounds. */
  teams: Record<string, TeamId>;
  /** Relay-clock ms when a blitz round expires; null in stopwatch mode. */
  deadlineAt: number | null;
  /** Why the round ended; null until victory. */
  endReason: "cleared" | "timeout" | null;
  /** Consecutive correct verdicts in blitz mode; drives +5s combo bonus. */
  blitzStreak: number;`
);

// 3. fetch init defaults
s = s.replace(
`        hintsEnabled: true,
        wheelSeed: null,
        startedAt: null,
      };
      await this.persist();`,
`        hintsEnabled: true,
        wheelSeed: null,
        startedAt: null,
        config: { ...DEFAULT_ROUND_CONFIG },
        teams: {},
        deadlineAt: null,
        endReason: null,
        blitzStreak: 0,
      };
      await this.persist();`
);

// 4. ensureReady hydration
s = s.replace(
`      this.room =
        stored === null
          ? null
          : { ...emptyBallot(), ...stored, hintsEnabled: stored.hintsEnabled ?? true };`,
`      this.room =
        stored === null
          ? null
          : {
              ...emptyBallot(),
              ...stored,
              hintsEnabled: stored.hintsEnabled ?? true,
              config: sanitizeRoundConfig(
                (stored as Partial<PersistedRoom>).config ?? {
                  mode: "coop",
                  timer: "stopwatch",
                  hints: stored.hintsEnabled ?? true,
                },
                DEFAULT_ROUND_CONFIG,
              ),
              teams: (stored as Partial<PersistedRoom>).teams ?? {},
              deadlineAt: (stored as Partial<PersistedRoom>).deadlineAt ?? null,
              endReason: (stored as Partial<PersistedRoom>).endReason ?? null,
              blitzStreak: (stored as Partial<PersistedRoom>).blitzStreak ?? 0,
            };
      if (this.room) {
        this.room.config.hints = this.room.config.hints ?? this.room.hintsEnabled;
      }`
);

// 5. message switch: add new cases
s = s.replace(
`      case "start":
        await this.start(playerId, message.packId, message.order, message.hints);
        break;`,
`      case "start":
        await this.start(
          playerId,
          message.packId,
          message.order,
          message.hints,
          (message as { config?: Partial<RoundConfig> }).config,
        );
        break;
      case "set-config":
        await this.setConfig(playerId, (message as { config: Partial<RoundConfig> }).config);
        break;
      case "set-team":
        await this.setTeam(
          playerId,
          (message as { team: TeamId }).team,
          (message as { targetPlayerId?: string }).targetPlayerId,
        );
        break;
      case "balance-teams":
        await this.balanceRoster(playerId);
        break;
      case "blitz-timeout":
        await this.resolveTimeoutIfDue();
        break;`
);

fs.writeFileSync(path, s);
console.log("phase1 patched");
