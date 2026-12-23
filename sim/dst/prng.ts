/**
 * Local deterministic PRNG for sim/ chaos generation and scenario seeding.
 * Kept separate from shared/core/ so callers never import internal core modules.
 */
export interface SimRng {
  nextFloat(): number;
  nextUint32(): number;
}

export function createSimRng(seed: number): SimRng {
  let a = seed >>> 0;
  const nextUint32 = (): number => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
  return {
    nextUint32,
    nextFloat: () => nextUint32() / 4294967296,
  };
}

export function shuffleSim<T>(items: readonly T[], rng: SimRng): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng.nextFloat() * (i + 1));
    const tmp = out[i]!;
    out[i] = out[j]!;
    out[j] = tmp;
  }
  return out;
}
