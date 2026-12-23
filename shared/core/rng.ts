/**
 * Pure, deterministic RNG and vote-math primitives for the GeoRush core.
 * Zero host I/O, zero Math.random, zero crypto.
 */

export interface Rng {
  /** Uniform float in [0, 1). */
  nextFloat(): number;
  /** Uniform unsigned 32-bit integer in [0, 0xffffffff]. */
  nextUint32(): number;
}

/** Shared seeded PRNG — mulberry32 algorithm matching client/src/game/shuffle.ts. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createRng(seed: number): Rng {
  const next = mulberry32(seed);
  return {
    nextFloat: () => next(),
    nextUint32: () => (next() * 4294967296) >>> 0,
  };
}

export function seededShuffle<T>(items: readonly T[], rng: Rng): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng.nextFloat() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * One ticket per nomination: repeated entries carry the weight, so a pack
 * three players picked is three times as likely as a single pick. The caller
 * supplies randomness (unit interval), keeping this deterministic to test.
 */
export function pickTicket<T>(tickets: readonly T[], random: () => number): T {
  if (tickets.length === 0) {
    throw new Error("pickTicket needs at least one ticket");
  }
  const index = Math.min(tickets.length - 1, Math.floor(random() * tickets.length));
  return tickets[index]!;
}

/** Unanimous consent: every present seat has voted. Empty rooms never pass. */
export function isUnanimous(votes: ReadonlySet<string>, playerIds: readonly string[]): boolean {
  return playerIds.length > 0 && playerIds.every((id) => votes.has(id));
}
