import { getAverCore } from "../../../aver-core/bridge/aver-bridge.mjs";

export function seededShuffle<T>(items: readonly T[], seed: number): T[] {
  if (items.length <= 1) {
    return items.slice();
  }
  const indexKeys = items.map((_, i) => String(i));
  const shuffledKeys = getAverCore().seededShuffleStrings(indexKeys, seed);
  return shuffledKeys.map((k) => items[Number(k)]!);
}

export function randomSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0]!;
}

/** Shared seeded PRNG — backed by Aver's deterministic Rng.nextSeed. */
export function mulberry32(seed: number): () => number {
  let state = seed;
  return () => {
    state = getAverCore().nextSeed(state);
    return (state >>> 0) / 4294967296;
  };
}
