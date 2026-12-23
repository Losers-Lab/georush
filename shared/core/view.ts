/**
 * Pure logical UI projection from RoomState.
 * Returns lobby, HUD, scoreboard, banner, and map-tint patch state — zero DOM or SVG strings.
 */
import { computeTeamScores } from "../roundConfig.ts";
import type { RoomState, UIPlayerRow, UIState } from "./types.ts";

export function computeAccuracyBps(correct: number, misses: number): number {
  const safeCorrect = Math.max(0, correct);
  const safeMisses = Math.max(0, misses);
  const total = safeCorrect + safeMisses;
  if (total === 0) {
    return 10_000;
  }
  return Math.max(0, Math.min(10_000, Math.round((safeCorrect * 10_000) / total)));
}

export function view(
  state: RoomState,
  playerId: string | null,
  nowMs: number,
): UIState {
  const target =
    state.orderIndex !== null ? (state.order[state.orderIndex] ?? null) : null;
  let totalCorrect = 0;
  let totalMisses = 0;
  const players: UIPlayerRow[] = state.players.map((player) => {
    const tally = state.tallies[player.id] ?? { correct: 0, misses: 0 };
    totalCorrect += tally.correct;
    totalMisses += tally.misses;
    return {
      id: player.id,
      name: player.name,
      avatar: player.avatar ?? null,
      isHost: state.hostId === player.id,
      isYou: playerId !== null && player.id === playerId,
      team: state.teams[player.id] ?? null,
      correct: tally.correct,
      misses: tally.misses,
      accuracyBps: computeAccuracyBps(tally.correct, tally.misses),
    };
  });

  const elapsedSeconds =
    state.startedAt !== null ? Math.max(0, Math.round((nowMs - state.startedAt) / 1000)) : 0;
  const remainingSeconds =
    state.config.timer === "blitz" && state.deadlineAt !== null
      ? Math.max(0, Math.ceil((state.deadlineAt - nowMs) / 1000))
      : null;

  let banner: string | null = null;
  if (state.phase === "lobby" && state.chosenPackId !== null) {
    banner = `pack-chosen:${state.chosenPackId}`;
  } else if (state.phase === "victory") {
    banner = state.endReason === "timeout" ? "timeout" : "cleared";
  } else if (state.phase === "playing" && state.lobbyVotes.length > 0) {
    banner = `lobby-vote:${state.lobbyVotes.length}/${state.players.length}`;
  }

  return {
    phase: state.phase,
    you: playerId,
    isHost: playerId !== null && state.hostId === playerId,
    hostId: state.hostId,
    players,
    lobby: {
      packVotes: { ...state.packVotes },
      packVoteDeadline: state.packVoteDeadline,
      chosenPackId: state.chosenPackId,
      config: { ...state.config },
      teams: { ...state.teams },
    },
    hud: {
      packId: state.packId,
      target,
      foundCount: state.found.length,
      orderLength: state.order.length,
      elapsedSeconds,
      remainingSeconds,
      hintsEnabled: state.hintsEnabled,
      lobbyVotes: [...state.lobbyVotes],
      deadlineAt: state.deadlineAt,
      endReason: state.endReason,
      wheelSeed: state.wheelSeed,
    },
    scoreboard: players,
    teamScores: computeTeamScores(state.found, state.foundBy, state.teams),
    banner,
    mapPatch: {
      found: [...state.found],
      heat: { ...state.heat },
      foundBy: { ...state.foundBy },
      target,
      mode: state.config.mode,
      teams: { ...state.teams },
    },
    stats: {
      totalCorrect,
      totalMisses,
      accuracyBps: computeAccuracyBps(totalCorrect, totalMisses),
    },
  };
}
