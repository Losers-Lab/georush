import { getAverCore } from "../aver-core/bridge/aver-bridge.mjs";

export type GameMode = "coop" | "versus";
export type TeamId = "red" | "blue";
export type TimerMode = "stopwatch" | "blitz";
/** Reserved for Phase 3 so RoundConfig stays wire-compatible. */
export type MapModifier = "normal" | "borderless" | "fog";

export type RoundConfig = {
  mode: GameMode;
  timer: TimerMode;
  timeLimitSec?: number;
  hints: boolean;
  strikes?: number | null;
  modifier?: MapModifier;
};

export const BLITZ_PRESETS = [60, 90] as const;
export const BLITZ_HIT_MS = 3_000;
export const BLITZ_COMBO_HIT_MS = 5_000;
export const BLITZ_MISS_MS = -2_000;

export const DEFAULT_ROUND_CONFIG: RoundConfig = {
  mode: "coop",
  timer: "stopwatch",
  hints: true,
};

export function sanitizeRoundConfig(raw: unknown, fallback: RoundConfig = DEFAULT_ROUND_CONFIG): RoundConfig {
  const src = (raw ?? {}) as Partial<RoundConfig>;
  const hasExplicitHints = typeof src.hints === "boolean";
  const clean = getAverCore().sanitizeRoundConfig({
    modeIn: typeof src.mode === "string" ? src.mode : "",
    timerIn: typeof src.timer === "string" ? src.timer : "",
    timeLimitIn: typeof src.timeLimitSec === "number" ? src.timeLimitSec : 60,
    hasExplicitHints,
    hintsIn: hasExplicitHints ? Boolean(src.hints) : false,
    fallbackHints: fallback.hints ?? true,
    modeChangedToVersus: false,
    modeChangedToCoop: false,
  });
  const config: RoundConfig = { mode: clean.mode, timer: clean.timer, hints: clean.hints };
  if (clean.timer === "blitz") config.timeLimitSec = clean.timeLimitSec;
  if (typeof src.strikes === "number") config.strikes = src.strikes;
  else if (src.strikes === null) config.strikes = null;
  if (src.modifier === "borderless" || src.modifier === "fog" || src.modifier === "normal") {
    config.modifier = src.modifier;
  }
  return config;
}

export function assignNextTeam(
  teams: Record<string, TeamId>,
  playerIds: readonly string[],
): TeamId {
  let red = 0;
  let blue = 0;
  for (const id of playerIds) {
    if (teams[id] === "red") red += 1;
    else if (teams[id] === "blue") blue += 1;
  }
  return getAverCore().assignNextTeam(red, blue);
}

export function ensureTeamsPopulated(
  teams: Record<string, TeamId>,
  playerIds: readonly string[],
): Record<string, TeamId> {
  const active = new Set(playerIds);
  for (const key of Object.keys(teams)) {
    if (!active.has(key)) delete teams[key];
  }
  for (const id of playerIds) {
    if (teams[id] !== "red" && teams[id] !== "blue") {
      teams[id] = assignNextTeam(teams, playerIds.filter((p) => teams[p] === "red" || teams[p] === "blue" || p === id));
    }
  }
  return teams;
}

export function balanceTeams(
  playerIds: readonly string[],
  random: () => number = Math.random,
): Record<string, TeamId> {
  const shuffled = [...playerIds];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const out: Record<string, TeamId> = {};
  const redCount = Math.ceil(shuffled.length / 2);
  shuffled.forEach((id, idx) => {
    out[id] = idx < redCount ? "red" : "blue";
  });
  return out;
}

export function computeBlitzDeltaMs(correct: boolean, nextStreak: number): number {
  return getAverCore().computeBlitzDeltaMs(correct, nextStreak);
}

/**
 * Escalating Versus "penalty box": consecutive misses on the current target
 * by the same player lock them out longer each time (1.5s -> 3s -> 5s cap).
 * Only the misser is locked — teammates and opponents keep playing.
 */
export function versusLockoutMs(missCount: number): number {
  return getAverCore().versusLockoutMs(missCount);
}

export function computeTeamScores(
  foundIds: readonly string[],
  foundBy: Record<string, string>,
  teams: Record<string, TeamId>,
): { red: number; blue: number } {
  let red = 0;
  let blue = 0;
  for (const id of foundIds) {
    const team = teams[foundBy[id]];
    if (team === "red") red += 1;
    else if (team === "blue") blue += 1;
  }
  return { red, blue };
}
