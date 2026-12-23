---
trigger: glob
globs: "shared/core/**/*.ts, sim/**/*.ts, sim/**/*.md, worker/**/*.ts, bend-core/**/*.bend, bend-core/**/*.md"
---

Follow [`AGENTS.md`](../../AGENTS.md), [`sim/INVARIANTS.md`](../../sim/INVARIANTS.md), and [`bend-core/LAWS.md`](../../bend-core/LAWS.md) as the single source of truth.
Do not weaken invariants/laws, add `@unsafe`/`foreign`/`IO`/proof holes in `bend-core/`, break `shared/core/` determinism, route live cursor traffic through `reduce()`, or read `GEORUSH_HOLDOUT_DIR`.
