---
trigger: glob
globs: "shared/core/**/*.ts, sim/**/*.ts, sim/**/*.md, worker/**/*.ts"
---

Follow [`AGENTS.md`](../../AGENTS.md) and [`sim/INVARIANTS.md`](../../sim/INVARIANTS.md) as the single source of truth.
Do not weaken invariants, break `shared/core/` determinism, route live cursor traffic through `reduce()`, or read `GEORUSH_HOLDOUT_DIR`.
