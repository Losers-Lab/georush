export type AverPackVoteOutcome = {
  openDeadline: boolean;
  rollNow: boolean;
  noop: boolean;
  votes: Record<string, string>;
};

export type AverDepartureOutcome = {
  hostChanged: boolean;
  teardown: boolean;
  clearDeadline: boolean;
  resetToLobby: boolean;
  rollPackNow: boolean;
  remainingPlayers: string[];
  lobbyVotes: string[];
  packVotes: Record<string, string>;
  hostId: string | null;
  lastHostId: string | null;
};

export type AverSweepPlan = {
  ghosts: string[];
  restampIds: string[];
};

export type AverBlitzUpdate = {
  nextStreak: number;
  timeDeltaMs: number;
  nextDeadlineMs: number;
};

export type AverAdjudicationResult = {
  emitVerdict: boolean;
  correct: boolean;
  alreadyFound: boolean;
  remaining: number;
  lockoutMs: number;
  nextPlayerMisses: number;
  missKey: string;
};

export type AverCleanRoundConfig = {
  mode: "coop" | "versus";
  timer: "stopwatch" | "blitz";
  timeLimitSec: number;
  hints: boolean;
};

export type AverHudView = {
  clockText: string;
  accuracyText: string;
  foundText: string;
  comboText: string;
  menuLabel: string;
  lockoutText: string;
  stalemateText: string;
  redPct: number;
  bluePct: number;
};

export type AverRegionTintEntry = {
  featureId: string;
  misses: number;
  team: string;
};

export type AverRegionPatch = {
  featureId: string;
  found: boolean;
  heatTier: number;
  team: string;
  isTarget: boolean;
  showHint: boolean;
};

export type AverCore = {
  readonly initMs: number;
  pingBanner(roomCode: string): string;
  nextSeed(seed: number): number;
  rollBps(seed: number): number;
  seededShuffleStrings(items: readonly string[], seed: number): string[];
  pickTicketBps(tickets: readonly string[], rollValueBps: number): string | null;
  isUnanimous(votes: ReadonlySet<string> | readonly string[], playerIds: readonly string[]): boolean;
  toggleLobbyVote(votes: readonly string[], voterId: string, playerIds: readonly string[]): string[];
  applyPackVote(
    packVotes: Record<string, string>,
    voterId: string,
    packId: string,
    playerIds: readonly string[],
    hasDeadline: boolean,
  ): AverPackVoteOutcome;
  shouldOpenDeadlineOnJoin(
    phase: string,
    hasChosenPack: boolean,
    hasDeadline: boolean,
    voteCount: number,
    playerCount: number,
  ): boolean;
  settleSeatDeparture(input: {
    playerIds: readonly string[];
    departedId: string;
    hostId: string | null;
    lastHostId: string | null;
    phase: string;
    lobbyVotes: readonly string[];
    packVotes: Record<string, string>;
    hasChosenPack: boolean;
    hasDeadline: boolean;
  }): AverDepartureOutcome;
  planGhostSweep(
    players: readonly { id: string; lastSeenAt?: number }[],
    liveIds: ReadonlySet<string> | readonly string[],
    nowMs: number,
    graceMs: number,
    stampIntervalMs: number,
  ): AverSweepPlan;
  heatTier(missesOnRegion: number): number;
  accuracyBps(correct: number, misses: number): number;
  accuracyPercentInt(correct: number, misses: number): number;
  versusLockoutMs(missCount: number): number;
  sanitizeLockoutMs(rawMs: unknown): number | null;
  computeHintActive(
    mode: string,
    hintsEnabled: boolean,
    hasTarget: boolean,
    targetMisses: number,
    targetElapsedMs: number,
  ): boolean;
  stalemateHintSeconds(
    mode: string,
    hintsEnabled: boolean,
    hasTarget: boolean,
    targetElapsedMs: number,
  ): number | null;
  computeBlitzDeltaMs(correct: boolean, nextStreak: number): number;
  applyBlitzDeadline(
    nowMs: number,
    currentDeadlineMs: number,
    timeLimitSec: number,
    correct: boolean,
    currentStreak: number,
  ): AverBlitzUpdate;
  canDispatchGuess(
    phase: string,
    isLockedOut: boolean,
    alreadyFound: boolean,
    alreadyMissed: boolean,
    alreadyPending: boolean,
  ): boolean;
  adjudicateGuess(input: {
    featureId: string;
    targetId: string;
    byPlayer: string;
    orderLen: number;
    foundIds: readonly string[];
    adjudicatedMissKeys: readonly string[];
    mode: string;
    playerTargetMisses: number;
    isPlayerLockedOut: boolean;
  }): AverAdjudicationResult;
  sanitizeRoundConfig(input: {
    modeIn: string;
    timerIn: string;
    timeLimitIn: number;
    hasExplicitHints: boolean;
    hintsIn: boolean;
    fallbackHints: boolean;
    modeChangedToVersus: boolean;
    modeChangedToCoop: boolean;
  }): AverCleanRoundConfig;
  assignNextTeam(redCount: number, blueCount: number): "red" | "blue";
  computeCarrySharesBps(correctCounts: readonly number[]): number[];
  pickCarryWinnerIndex(correctCounts: readonly number[], wheelSeed: number): number;
  formatClock(seconds: number): string;
  formatAccuracy(correct: number, misses: number): string;
  buildHudView(input: {
    isBlitz: boolean;
    elapsedSec: number;
    remainingSec: number;
    foundCount: number;
    totalCount: number;
    correct: number;
    misses: number;
    streak: number;
    lockoutRemainingMs: number;
    stalemateSec: number;
    lobbyVoteCount: number;
    playerCount: number;
    redScore: number;
    blueScore: number;
  }): AverHudView;
  diffRegionPatches(
    prevPatches: readonly AverRegionPatch[],
    currentEntries: readonly AverRegionTintEntry[],
    targetId: string | null,
    hintActive: boolean,
  ): AverRegionPatch[];
};

export function initAverCoreSync(wasmModule: WebAssembly.Module): AverCore;
export function initAverCore(source: WebAssembly.Module | URL | string | ArrayBuffer | ArrayBufferView): Promise<AverCore>;
export function getAverCore(): AverCore;
export function loadAverCore(): Promise<AverCore>;
