import fs from "node:fs";
let s = fs.readFileSync("worker/src/room.ts", "utf8");
const norm = (x) => x.replace(/\r\n/g, "\n");
let n = norm(s);
function mustReplace(oldStr, newStr, label) {
  const o = norm(oldStr);
  if (!n.includes(o)) { console.error("MISS " + label); process.exit(1); }
  n = n.replace(o, norm(newStr));
  console.log("ok " + label);
}

mustReplace(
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
} from "../../shared/roundConfig";`,
"imports");

mustReplace(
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
  blitzStreak: number;`,
"persisted");

mustReplace(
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
      await this.persist();`,
"init");

mustReplace(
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
        break;`,
"switch");

mustReplace(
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
      }`,
"ensureReady");

// cursor team filter (if not already)
if (!n.includes("versusActive")) {
  const re = /for \(const ws of this\.ctx\.getWebSockets\(\)\) \{\n      if \(ws !== sender && ws\.readyState === WebSocket\.READY_STATE_OPEN\) \{\n        ws\.send\(encoded\);\n      \}\n    \}/;
  if (!re.test(n)) { console.error("MISS cursor"); process.exit(1); }
  n = n.replace(re, `const versusActive = this.room?.phase === "playing" && this.room?.config.mode === "versus";
    const senderTeam = versusActive ? this.room?.teams[playerId] : undefined;
    for (const ws of this.ctx.getWebSockets()) {
      if (ws !== sender && ws.readyState === WebSocket.READY_STATE_OPEN) {
        if (versusActive && senderTeam) {
          const attached = ws.deserializeAttachment() as { playerId?: string } | null;
          const peerId = attached?.playerId ?? null;
          if (peerId && this.room && this.room.teams[peerId] !== senderTeam) continue;
        }
        ws.send(encoded);
      }
    }`);
  console.log("ok cursor");
}
if (!n.includes("delete room.teams[playerId];")) {
  n = n.replace("delete room.packVotes[playerId];", "delete room.packVotes[playerId];\n    delete room.teams[playerId];");
  console.log("ok removeseat");
}
if (!n.includes("resolveTimeoutIfDue")) {
  n = n.replace("await this.resolvePackVotesIfDue();\n    await this.reconcileGhosts();", "await this.resolvePackVotesIfDue();\n    await this.resolveTimeoutIfDue();\n    await this.reconcileGhosts();");
  console.log("ok alarm");
}

fs.writeFileSync("worker/src/room.ts", n.replace(/\n/g, "\r\n"));
console.log("phase1 done");
