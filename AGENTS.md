---
description: "Harness-neutral source of truth for the GeoRush Aver WASM-GC port on exp/aver: model routing, proof/cert integrity, Dockerized workflow, and georush-dev safety rails."
---

# AGENTS.md — GeoRush (`exp/aver`) Source of Truth

This repository branch (`exp/aver`) runs **Aver** (`averlang.dev`) compiled to **WASM-GC** inside Cloudflare Workers (`workerd`) and the browser, wrapped by a minimal JS/TS shell. All rules below apply identically across **Antigravity**, **OpenChamber**, **OpenCode**, and CLI sessions. Do not duplicate or fork these rules in chat prompts; thin harness adapters must point here and to `aver-core/CONTRACTS.md`.

---

## 1. Mandatory Fresh Chat Boot Sequence

Before reading or editing any application code in a new session, run:

```sh
git rev-parse --abbrev-ref HEAD && git status --short
node aver-core/scripts/verify-manifest.mjs
docker compose run --rm aver aver audit src --module-root aver-core/src
```

1. Confirm the active branch is `exp/aver` (never `main`).
2. Read `aver-core/CONTRACTS.md` and `aver-core/TOOLCHAIN.md`.
3. Verify `aver-core/proof-manifest.json` and deterministic trace fixtures pass before making changes.

---

## 2. Split Planner / Implementer Model-Routing Discipline

- **Planner / Spec & Proof Escalation (`Carbon` or `Neon`):**
  - Owns module boundaries, `aver-core/CONTRACTS.md`, data/record/sum schemas, `verify ... law` blocks, state-machine invariants, `aver-cert` / Lean 4.35 (`leanprover/lean4:v4.35.0`) policy, and `plans [...]` / Lean lemma escalations.
  - Locks contracts and `verify` laws **before** implementer edits begin.
- **Implementer / Fast Loop (`Helium`, `DeepSeek V4.1 Flash`, or `GLM-5.3-Flash`):**
  - Scoped strictly to pure Aver function bodies, colocated concrete `verify <fn>` example cases, WASM-GC host bridge glue, and thin JS/TS shell wiring.
  - Must inspect a budgeted slice first via `docker compose run --rm aver aver context <file.av> --module-root aver-core/src --budget 10kb` (or `node aver-core/scripts/focus-context.mjs <file.av> --focus <fn>`) rather than loading whole multi-module trees blindly.
  - **Hard escalation rule:** Cheap/fast implementers must **never** edit, weaken, comment out, or delete `verify ... law` assertions, `aver-core/CONTRACTS.md`, or Lean/certificate checks to turn a failing build green. Any law or `aver-cert` failure that does not close after fixing the pure function body must be escalated to **Carbon/Neon** with an explicit escalation entry in `aver-core/proof-manifest.json`.

---

## 3. Non-Negotiable Guardrails

1. **Branch & deploy safety:**
   - Never commit to, reset, or push `main`.
   - Never deploy to production (`georush.losers-lab.workers.dev` / default `wrangler deploy`).
   - Any remote staging test or deploy must target **`georush-dev`** (`npx --prefix worker wrangler deploy --config worker/wrangler.jsonc --env dev`), and agents must **pause for explicit user confirmation** before running any deploy command.
2. **Docker-first execution & `aver-core/` quarantine:**
   - Keep the entire Aver + `aver-cert` + Elan/Lean 4.35 toolchain Dockerized (`aver-core/Dockerfile` via `docker compose run --rm aver ...`) alongside GeoRush's existing Docker app service (`Dockerfile` / `docker-compose.yml`).
   - Keep all `.av` sources, `aver.toml`, compiled `.wasm` + `cert/` artifacts, deterministic replay traces (`aver-core/traces/`), `proof-manifest.json`, and Aver scripts inside `aver-core/`.
   - Keep `WIT`/`WAC`/`jco` and Nix/Bazel out unless a genuine multi-language Component Model seam is explicitly introduced.
3. **No `Time.sleep` / `IO.sleep` / blocking I/O inside Aver:**
   - Every GeoRush Aver module compiled for `workerd` and the browser must declare `effects []` (pure, deterministic).
   - Never use busy-wait sleeps or blocking host calls in Aver. Keep `setTimeout`, `setInterval`, `requestAnimationFrame`, WebSockets, `fetch`, Discord OAuth, Durable Object storage/alarms, `LIMITS_KV`, live `(x, y)` cursor relays, and SVG pan/zoom/DOM mutations in the thin JS/TS shell.
4. **Anti-proof-hacking & full diagnostics:**
   - Never delete failing `verify` cases, weaken `when` guards/assertions, add `[[check.suppress]]` to hide logic defects, or pass `--trust-laws`.
   - Never pipe `aver`, `aver-cert`, or `lean` compiler/verifier diagnostics through `head` or `tail` when diagnosing errors; inspect full untruncated output.
5. **Wire & manifest drift gates:**
   - Every change to `aver-core/src/*.av` must recompile the `--target wasm-gc --certify` artifact, re-verify `aver-cert`, re-run deterministic trace fixtures (`aver-core/traces/`), update `aver-core/proof-manifest.json`, and pass `node aver-core/scripts/verify-manifest.mjs` + `node scripts/verify-room.mjs` against local dev.
