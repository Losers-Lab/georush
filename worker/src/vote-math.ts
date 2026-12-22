import { getAverCore } from "../../aver-core/bridge/aver-bridge.mjs";

/**
 * Pure decision math for room votes — delegated to GeoRush's certified Aver
 * WASM-GC core (`Rng.pickTicketBps` and `Votes.isUnanimous`).
 */

export function pickTicket<T>(tickets: readonly T[], random: () => number): T {
  if (tickets.length === 0) {
    throw new Error("pickTicket needs at least one ticket");
  }
  const core = getAverCore();
  const raw = random();
  const rollBps = Math.min(9999, Math.max(0, Math.floor(raw * 10000)));
  const indexKeys = tickets.map((_, i) => String(i));
  const pickedKey = core.pickTicketBps(indexKeys, rollBps);
  const idx = pickedKey === null ? tickets.length - 1 : Number(pickedKey);
  return tickets[Math.min(tickets.length - 1, Math.max(0, idx))];
}

/** Unanimous consent: every present seat has voted. Empty rooms never pass. */
export function isUnanimous(votes: ReadonlySet<string>, playerIds: readonly string[]): boolean {
  return getAverCore().isUnanimous(votes, playerIds);
}
