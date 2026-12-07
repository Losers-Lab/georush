import fs from "node:fs";
let n = fs.readFileSync("client/src/main.ts", "utf8").replace(/\r\n/g, "\n");
function must(label, o, nn) {
  o = o.replace(/\r\n/g, "\n"); nn = nn.replace(/\r\n/g, "\n");
  if (!n.includes(o)) { console.error("MISS " + label); process.exit(1); }
  n = n.replace(o, nn);
  console.log("ok " + label);
}
must("import",
`import { createLobbyScreen } from "./ui/lobbyScreen";
import { createPlayScreen } from "./ui/playScreen";
import { createVictoryScreen } from "./ui/victoryScreen";`,
`import { createLobbyScreen } from "./ui/lobbyScreen";
import { createPlayScreen, type PlayScreen } from "./ui/playScreen";
import { createVictoryScreen } from "./ui/victoryScreen";
import { DEFAULT_ROUND_CONFIG } from "../../shared/roundConfig";`);
must("stateOf",
`      packVotes: {},
      packVoteDeadline: null,
      chosenPackId: null,
      clockOffsetMs: null,
      hintsEnabled: true,
      wheelSeed: null,
      streak: 0,
      bestStreak: 0,
      hintActive: false,
      ticker: [],
      win: null,
      scoreboard: [],
      notice: null,`,
`      packVotes: {},
      packVoteDeadline: null,
      chosenPackId: null,
      clockOffsetMs: null,
      hintsEnabled: true,
      wheelSeed: null,
      streak: 0,
      bestStreak: 0,
      hintActive: false,
      ticker: [],
      win: null,
      scoreboard: [],
      notice: null,
      config: { ...DEFAULT_ROUND_CONFIG },
      teams: {},
      yourTeam: null,
      teamScores: { red: 0, blue: 0 },
      deadlineAt: null,
      remainingSeconds: null,
      endReason: null,
      foundCountAtEnd: null,`);
must("restart",
`  async function restartGame(): Promise<void> {
    const packId = lastState?.packId;
    if (!packId) {
      return;
    }
    try {
      const loaded = await store.load(packId);
      client.startGame(loaded.pack, lastState?.hintsEnabled ?? true);
    } catch {`,
`  async function restartGame(): Promise<void> {
    const packId = lastState?.packId;
    if (!packId) {
      return;
    }
    try {
      const loaded = await store.load(packId);
      const cfg = lastState?.config;
      if (cfg) {
        client.startGame(loaded.pack, { mode: cfg.mode, timer: cfg.timer, timeLimitSec: cfg.timeLimitSec, hints: lastState?.hintsEnabled ?? cfg.hints });
      } else {
        client.startGame(loaded.pack, lastState?.hintsEnabled ?? true);
      }
    } catch {`);
must("onVerdict",
`  const onVerdict = (outcome: GuessOutcome, meta?: { streak: number; brokenStreak: number; fast: boolean }): void => {
    if (outcome.correct) {`,
`  const onVerdict = (outcome: GuessOutcome, meta?: { streak: number; brokenStreak: number; fast: boolean; timeDeltaMs?: number }): void => {
    if (lastState?.config.timer === "blitz" && meta?.timeDeltaMs !== undefined && meta.timeDeltaMs !== 0) {
      const scr = currentScreen as PlayScreen | null;
      (scr as { showTimeDelta?: (d: number) => void } | null)?.showTimeDelta?.(meta.timeDeltaMs);
    }
    if (outcome.correct) {`);
must("setFound",
`    mapView.setFound(state.foundIds, state.missesByRegion, state.foundBy, playersById);`,
`    mapView.setFound(state.foundIds, state.missesByRegion, state.foundBy, playersById, state.config.mode, state.teams);`);
must("peerCursor",
`    onPeerCursor: (playerId, x, y) => {
      const player = lastState?.players.find((candidate) => candidate.id === playerId);
      if (player) {
        mapView.updatePeerCursor(playerId, player.name, player.avatar, x, y);
      }
    },`,
`    onPeerCursor: (playerId, x, y) => {
      const player = lastState?.players.find((candidate) => candidate.id === playerId);
      if (player) {
        mapView.updatePeerCursor(playerId, player.name, player.avatar, x, y, (lastState?.teams as Record<string, string> | undefined)?.[playerId] ?? (player as { team?: string | null }).team ?? null);
      }
    },`);
fs.writeFileSync("client/src/main.ts", n.replace(/\n/g, "\r\n"));
console.log("main ok");
