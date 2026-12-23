/**
 * Internal plain-data ghost-seat sweep planner for shared/core/.
 * Uses only plain arrays and objects (zero Map, Set, or undefined).
 */
import type { StoredPlayer } from "./contract.ts";

export type GhostStamp = {
  readonly playerId: string;
  readonly atMs: number;
};

export type GhostSweepPlan = {
  readonly ghosts: readonly string[];
  readonly stamps: readonly GhostStamp[];
};

export function planGhostSweepPure(
  players: readonly StoredPlayer[],
  liveIds: readonly string[],
  nowMs: number,
  graceMs: number,
  stampIntervalMs: number,
): GhostSweepPlan {
  const ghosts: string[] = [];
  const stamps: GhostStamp[] = [];
  for (const player of players) {
    const isLive = liveIds.includes(player.id);
    const lastSeen = player.lastSeenAt !== null ? player.lastSeenAt : nowMs;
    // Decided BEFORE any restamp: refreshing a dead seat's clock must never
    // postpone its own eviction past the threshold.
    if (!isLive && nowMs - lastSeen > graceMs) {
      ghosts.push(player.id);
      continue;
    }
    if (
      (isLive || player.lastSeenAt === null) &&
      (player.lastSeenAt === null || nowMs - player.lastSeenAt > stampIntervalMs)
    ) {
      stamps.push({ playerId: player.id, atMs: nowMs });
    }
  }
  return { ghosts, stamps };
}
