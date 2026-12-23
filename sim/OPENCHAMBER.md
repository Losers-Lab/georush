# OpenChamber Adapter

For OpenChamber sessions running **DeepSeek V4.1 Flash** or **GLM-5.3-Flash**:

1. Load and follow `AGENTS.md` (repo root) and `sim/INVARIANTS.md` directly from disk.
2. Operate strictly in the **Implementer / Fast Loop** role:
   - Fix bugs caught by failing DST seeds (`npm run sim:replay -- --seed <N>`).
   - Never weaken `sim/INVARIANTS.md` or `sim/dst/invariants.ts` — escalate disputes to **Carbon / Neon**.
   - Never inspect `GEORUSH_HOLDOUT_DIR` (`../georush-holdouts`).
   - Run `npm run verify:all` before declaring done.
3. Never deploy to production; pause for explicit user confirmation before any `georush-dev` deploy.
