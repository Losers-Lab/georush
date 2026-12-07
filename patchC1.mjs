import fs from "node:fs";
let n = fs.readFileSync("client/src/game/gameClient.ts", "utf8").replace(/\r\n/g, "\n");
function must(label, oldStr, newStr) {
  const o = oldStr.replace(/\r\n/g, "\n");
  if (!n.includes(o)) { console.error("MISS " + label); process.exit(1); }
  n = n.replace(o, newStr.replace(/\r\n/g, "\n"));
  console.log("ok " + label);
}

must("imports",
`import type { GuessOutcome, RoomSnapshot, ServerMessage } from "../../../shared/protocol";
import type { MapPack } from "../../../shared/mappack";`,
`import type { GuessOutcome, RoomSnapshot, ServerMessage } from "../../../shared/protocol";
import {
  DEFAULT_ROUND_CONFIG,
  computeTeamScores,
  type RoundConfig,
  type TeamId,
} from "../../../shared/roundConfig";
import type { MapPack } from "../../../shared/mappack";`);

must("consts",
`const HINT_AFTER_MISSES = 3;
const TICK_MS = 500;`,
`const HINT_AFTER_MISSES = 3;
const TICK_MS = 250;`);

must("verdictmeta",
`export type VerdictMeta = {
  streak: number;
  brokenStreak: number;
  fast: boolean;
};`,
`export type VerdictMeta = {
  streak: number;
  brokenStreak: number;
  fast: boolean;
  timeDeltaMs?: number;
};`);

must("scorerow",
`export type ScoreRow = {
  id: string;
  name: string;
  avatar: string | null;
  isYou: boolean;
  correct: number;
  misses: number;
};`,
`export type ScoreRow = {
  id: string;
  name: string;
  avatar: string | null;
  isYou: boolean;
  correct: number;
  misses: number;
  team: TeamId | null;
};`);

must("gamestate",
`export type GameState = {
  phase: "boot" | "lobby" | "playing" | "victory";
  connectionKind: Connection["kind"] | null;
  you: string | null;
  name: string;
  players: { id: string; name: string; avatar: string | null; isHost: boolean; isYou: boolean }[];
  isHost: boolean;
  packId: string | null;
  orderLength: number;
  foundIds: string[];
  target: string | null;
  elapsedSeconds: number;
  correct: number;
  misses: number;`,
`export type GameState = {
  phase: "boot" | "lobby" | "playing" | "victory";
  connectionKind: Connection["kind"] | null;
  you: string | null;
  name: string;
  players: { id: string; name: string; avatar: string | null; isHost: boolean; isYou: boolean; team: TeamId | null }[];
  isHost: boolean;
  packId: string | null;
  orderLength: number;
  foundIds: string[];
  target: string | null;
  elapsedSeconds: number;
  remainingSeconds: number | null;
  correct: number;
  misses: number;
  config: RoundConfig;
  teams: Record<string, TeamId>;
  yourTeam: TeamId | null;
  teamScores: { red: number; blue: number };
  deadlineAt: number | null;
  endReason: "cleared" | "timeout" | null;
  foundCountAtEnd: number | null;`);

must("gamestate2",
`  ticker: TickerEntry[];
  win: { seconds: number; guesses: number; wheelSeed?: number } | null;
  scoreboard: ScoreRow[];`,
`  ticker: TickerEntry[];
  win: { seconds: number; guesses: number; wheelSeed?: number; reason?: "cleared" | "timeout"; foundCount?: number } | null;
  scoreboard: ScoreRow[];`);

fs.writeFileSync("client/src/game/gameClient.ts", n.replace(/\n/g, "\r\n"));
console.log("part1 done");
