---
trigger: glob
globs: "aver-core/**/*.av, aver-core/**/*.toml, aver-core/**/*.md"
description: "Thin Antigravity glob adapter for Aver modules, contracts, and WASM-GC certification in aver-core/."
---

# Antigravity Adapter — GeoRush Aver Core

Do not maintain separate rules here. Read and follow the single repo-rooted source of truth:

1. **Global routing, safety & boot sequence:** [AGENTS.md](../../AGENTS.md)
2. **State-machine invariants, 3-bucket split & `verify` laws:** [aver-core/CONTRACTS.md](../../aver-core/CONTRACTS.md)
3. **Pinned Dockerized toolchain & CLI reference:** [aver-core/TOOLCHAIN.md](../../aver-core/TOOLCHAIN.md) and the workspace skill `.agents/skills/aver-language/SKILL.md`.

Quick reminders when touching `aver-core/**`:
- Run all `aver` / `aver-cert` commands through Docker (`docker compose run --rm aver ...`), never truncate diagnostics with `head`/`tail`, keep modules pure (`effects []`, no `Time.sleep`/blocking I/O), and re-run `node aver-core/scripts/verify-manifest.mjs` after any `.av` or `.wasm` edit.
- If running as an implementer model (**Helium / DeepSeek V4.1 Flash / GLM-5.3-Flash**), scope context via `aver context` / `aver-core/scripts/focus-context.mjs` and escalate any `verify ... law` or Lean 4.35 / `aver-cert` failure to **Carbon / Neon** rather than altering laws.
