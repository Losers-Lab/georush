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
  const mode: GameMode = src.mode === "versus" ? "versus" : "coop";
  const timer: TimerMode = src.timer === "blitz" ? "blitz" : "stopwatch";
  let timeLimitSec: number | undefined;
  if (timer === "blitz") {
    const v = typeof src.timeLimitSec === "number" ? src.timeLimitSec : 60;
    timeLimitSec = (BLITZ_PRESETS as readonly number[]).includes(v) ? v : 60;
  }
  // Versus never grants hints, whatever a client payload claims: the split
  // race has no farmable outline at all.
  const hints =
    mode === "versus"
      ? false
      : typeof src.hints === "boolean"
        ? src.hints
        : (fallback.hints ?? true);
  const config: RoundConfig = { mode, timer, hints };
  if (timeLimitSec !== undefined) config.timeLimitSec = timeLimitSec;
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
  return red <= blue ? "red" : "blue";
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
  if (!correct) return BLITZ_MISS_MS;
  return nextStreak >= 2 ? BLITZ_COMBO_HIT_MS : BLITZ_HIT_MS;
}

/**
 * Escalating Versus "penalty box": consecutive misses on the current target
 * by the same player lock them out longer each time (1.5s -> 3s -> 5s cap).
 * Only the misser is locked — teammates and opponents keep playing.
 */
export function versusLockoutMs(missCount: number): number {
  if (missCount <= 1) return 1_500;
  if (missCount === 2) return 3_000;
  return 5_000;
}

/** Minimum gap between skips, so a 2v2 pair cannot double-skip one target. */
export const SKIP_COOLDOWN_MS = 1_500;

/**
 * How close to the end counts as the "home stretch" panic alert. Scales with
 * pack size so a 7-region pack warns at 2 left and a 50-region pack at 3.
 */
export function finalStretchThreshold(total: number): number {
  if (!Number.isFinite(total) || total <= 0) return 1;
  return Math.min(3, Math.max(1, Math.ceil(total * 0.2)));
}

/**
 * Versus timeout/dead-heat resolution: most cleared wins, then better team
 * accuracy (misses included), otherwise a true dead heat (`null`).
 */
export function decideVersusWinner(
  red: { foundCount: number; misses: number },
  blue: { foundCount: number; misses: number },
): TeamId | null {
  if (red.foundCount !== blue.foundCount) {
    return red.foundCount > blue.foundCount ? "red" : "blue";
  }
  const accuracy = (r: { foundCount: number; misses: number }): number =>
    r.foundCount + r.misses === 0 ? 0 : r.foundCount / (r.foundCount + r.misses);
  const redAccuracy = accuracy(red);
  const blueAccuracy = accuracy(blue);
  if (redAccuracy === blueAccuracy) {
    return null;
  }
  return redAccuracy > blueAccuracy ? "red" : "blue";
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
