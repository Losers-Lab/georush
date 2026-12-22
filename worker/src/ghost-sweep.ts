import { getAverCore } from "../../aver-core/bridge/aver-bridge.mjs";

/**
 * Ghost-seat sweep decision core — delegated to GeoRush's certified Aver
 * WASM-GC core (`Votes.planGhostSweep`). Eviction runs strictly before
 * restamping so dead seats never postpone their own eviction.
 */
export type SweepPlayer = { id: string; lastSeenAt?: number };

export type GhostSweepPlan = {
  /** Seats to evict, in roster order. */
  ghosts: string[];
  /** Fresh liveness stamps (playerId → timestamp) to apply. */
  stamps: Map<string, number>;
};

export function planGhostSweep(
  players: readonly SweepPlayer[],
  liveIds: ReadonlySet<string>,
  now: number,
  graceMs: number,
  stampIntervalMs: number,
): GhostSweepPlan {
  const plan = getAverCore().planGhostSweep(players, liveIds, now, graceMs, stampIntervalMs);
  const stamps = new Map<string, number>();
  for (const id of plan.restampIds) {
    stamps.set(id, now);
  }
  return { ghosts: plan.ghosts, stamps };
}
