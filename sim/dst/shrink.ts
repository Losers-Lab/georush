/**
 * Deterministic reproducer shrinker for failing DST traces.
 * Applies prefix minimization followed by greedy single-event deletion.
 */
import type { RoomCommand } from "../../shared/core/index.ts";
import { replayTrace, type TraceStep } from "./runner.ts";

export type ShrunkStep = {
  nowMs: number;
  command: RoomCommand;
};

export function shrinkTrace(
  seed: number,
  trace: readonly TraceStep[],
  targetInvariant: string,
  packFeatureIds: Readonly<Record<string, readonly string[]>>,
): ShrunkStep[] {
  let steps: ShrunkStep[] = trace.map((t) => ({ nowMs: t.nowMs, command: t.command }));
  if (steps.length === 0) {
    return [];
  }

  const fails = (candidate: readonly ShrunkStep[]): boolean => {
    const v = replayTrace(seed, candidate, packFeatureIds);
    return v !== null && v.invariant === targetInvariant;
  };

  if (!fails(steps)) {
    // Liveness-only failure or timer-dependent trace: return original prefix.
    return steps;
  }

  // 1. Binary search prefix length.
  let lo = 1;
  let hi = steps.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (fails(steps.slice(0, mid))) {
      hi = mid;
    } else {
      lo = mid + 1;
    }
  }
  steps = steps.slice(0, lo);

  // 2. Greedy backward deletion (keep last step since it triggers failure).
  for (let i = steps.length - 2; i >= 0; i--) {
    const candidate = [...steps.slice(0, i), ...steps.slice(i + 1)];
    if (fails(candidate)) {
      steps = candidate;
    }
  }

  return steps;
}
