/**
 * Internal pure, data-only RNG and vote-math helpers for shared/core/.
 * Advances an explicit uint32 `rngState` value — zero callbacks, zero I/O.
 */
import type { TeamId } from "../roundConfig.ts";

/** Returns a deterministic sorted shallow copy of a plain record. */
export function sortedRecord<V>(record: Readonly<Record<string, V>>): Record<string, V> {
  const out: Record<string, V> = {};
  for (const key of Object.keys(record).sort()) {
    out[key] = record[key]!;
  }
  return out;
}

/** Pure mulberry32 step: returns [outputUint32, nextRngState]. */
export function stepRngUint32(rngState: number): readonly [number, number] {
  const nextState = ((rngState >>> 0) + 0x6d2b79f5) >>> 0;
  let t = Math.imul(nextState ^ (nextState >>> 15), 1 | nextState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  const output = (t ^ (t >>> 14)) >>> 0;
  return [output, nextState];
}

/** Pure float step in [0, 1): returns [outputFloat, nextRngState]. */
export function stepRngFloat(rngState: number): readonly [number, number] {
  const [output, nextState] = stepRngUint32(rngState);
  return [output / 4294967296, nextState];
}

/** Pure weighted ticket pick: returns [chosenTicket, nextRngState]. */
export function pickTicketPure<T>(tickets: readonly T[], rngState: number): readonly [T, number] {
  if (tickets.length === 0) {
    throw new Error("pickTicketPure needs at least one ticket");
  }
  const [f, nextState] = stepRngFloat(rngState);
  const index = Math.min(tickets.length - 1, Math.floor(f * tickets.length));
  return [tickets[index]!, nextState];
}

/** Pure team balancer: sorts playerIds first so output is order-independent. */
export function balanceTeamsPure(
  playerIds: readonly string[],
  rngState: number,
): readonly [Record<string, TeamId>, number] {
  const shuffled = [...playerIds].sort();
  let state = rngState >>> 0;
  for (let i = shuffled.length - 1; i > 0; i--) {
    const [f, nextState] = stepRngFloat(state);
    state = nextState;
    const j = Math.floor(f * (i + 1));
    const tmp = shuffled[i]!;
    shuffled[i] = shuffled[j]!;
    shuffled[j] = tmp;
  }
  const unsorted: Record<string, TeamId> = {};
  const redCount = Math.ceil(shuffled.length / 2);
  for (let idx = 0; idx < shuffled.length; idx++) {
    unsorted[shuffled[idx]!] = idx < redCount ? "red" : "blue";
  }
  return [sortedRecord(unsorted), state];
}

/** Unanimous consent over plain arrays (zero Set allocation). */
export function isUnanimousList(votes: readonly string[], playerIds: readonly string[]): boolean {
  if (playerIds.length === 0) {
    return false;
  }
  for (const id of playerIds) {
    if (!votes.includes(id)) {
      return false;
    }
  }
  return true;
}
