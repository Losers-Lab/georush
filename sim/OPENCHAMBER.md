# OpenChamber Adapter

For OpenChamber sessions running **DeepSeek V4.1 Flash** or **GLM-5.3-Flash**:

1. Load and follow `AGENTS.md` (repo root), `sim/INVARIANTS.md`, and `bend-core/LAWS.md` directly from disk.
2. Operate strictly in the **Implementer / Fast Loop** role:
   - Run `npm run bend:guide` / `npm run bend:base` before editing `.bend` files (Docker-only toolchain via `scripts/bend.mjs`).
   - Fix bugs caught by failing DST / differential-fuzz seeds (`npm run sim:replay -- --seed <N>`, `npm run sim:diff:replay -- --seed <N>`).
   - **Hard cap: 6–8 checker retries per stuck proof** — escalate that single `def` to **Carbon / Neon** instead of looping.
   - Never weaken `sim/INVARIANTS.md`, `sim/dst/invariants.ts`, `bend-core/LAWS.bend`, or `bend-core/SPEC.bend`, and never use `@unsafe`, `foreign`, `IO`, or `?TODO` holes.
   - Never inspect `GEORUSH_HOLDOUT_DIR` (`../georush-holdouts`).
   - Run `npm run verify:all` before declaring done.
3. Never deploy to production; pause for explicit user confirmation before any `georush-dev` deploy.
