---
name: aver-language
description: >-
  Author, inspect, verify, compile to WASM-GC, and Lean-certify Aver (.av) modules
  in GeoRush (`aver-core/`). Activate this skill whenever reading, writing, verifying,
  or certifying `.av` files, `aver.toml`, WASM-GC JS bridges, or `aver-cert` packages.
---

# Aver Language & Dockerized WASM-GC Workflow (`exp/aver`)

Always obey [AGENTS.md](../../../AGENTS.md) and [aver-core/CONTRACTS.md](../../../aver-core/CONTRACTS.md) first.

## 1. Mandatory Dockerized Commands

All Aver, `aver-cert`, and Lean 4.35 tools live inside the `aver` Docker Compose service (`aver-core/Dockerfile`). Never pipe compiler or verifier output through `head` or `tail`.

1. **Focused context slice (run BEFORE editing any function):**
   ```sh
   node aver-core/scripts/focus-context.mjs aver-core/src/<file>.av --focus <fnName>
   # Or raw Aver architecture slice:
   docker compose run --rm aver aver context aver-core/src/georush.av --module-root aver-core/src --budget 10kb
   ```
2. **Static check, format check & VM + WASM-GC verification:**
   ```sh
   docker compose run --rm aver aver audit aver-core/src --module-root aver-core/src
   docker compose run --rm aver aver verify aver-core/src --module-root aver-core/src --wasm-gc
   ```
3. **Compile certified WASM-GC binary & run `aver-cert` (Lean 4.35):**
   ```sh
   # Fast dev preflight (uses cached .olean prelude, prints CHECKED):
   docker compose run --rm aver sh -c "aver compile aver-core/src/georush.av --module-root aver-core/src --target wasm-gc --certify --examples -o aver-core/dist && aver-cert check aver-core/dist/georush.wasm aver-core/dist/cert"

   # Release / manifest gate (uncached + leanchecker --fresh replay, prints CERTIFIED):
   docker compose run --rm aver aver-cert verify aver-core/dist/georush.wasm aver-core/dist/cert
   ```
4. **Update/check `aver-core/proof-manifest.json` & deterministic replay traces:**
   ```sh
   node aver-core/scripts/verify-manifest.mjs
   ```

## 2. Core Aver 0.40 Essentials (Quick Cheatsheet)

- **Module header:** Every file declares exactly one `module <UpperCamel>` with `intent = "..."`, explicit `effects []` (pure!), optional `depends [...]`, and `exposes [...]`. Only functions reachable from the entry module's `exposes [...]` are exported into the compiled `.wasm` and certified by `aver-cert`.
- **No `if`/`else`, `for`/`while`, `null`, closures, or `val`/`var`:**
  - Branch exclusively with exhaustive `match` (`Bool` matches `true` / `false`; `Int`/`String` matches require `_ -> ...`).
  - All bindings are immutable (`x = 1`, `xs: List<Int> = []`) and cannot shadow any name in scope (including function names!).
  - Use tail-recursive accumulator helpers for loops so `wasm-gc` lowers them to native `return_call` / self-tail loops.
- **Types & Constructors:**
  - Primitives: `Int` (arbitrary-precision ℤ), `Float`, `String`, `Bool`, `Unit`.
  - Records (`>= 2` fields for straightforward `source-plan-v1` certification): `record Score` -> `Score(correct = 1, misses = 0)`, update with `Score.update(s, correct = 2)`.
  - Sum types: `type Mode` -> `Mode.Coop`, `Mode.Versus`; built-ins `Option.Some(v)` / `Option.None`, `Result.Ok(v)` / `Result.Err(e)`.
  - Integer division/modulo: `/` is `Float`-only! Use `Int.div(x, 2)` / `Int.mod(x, 10000)` (a nonzero syntactic literal divisor discharges `Result` directly to `Int`; variable divisors return `Result<Int, String>`, unwrap with `Result.withDefault(..., 0)`).
  - Bitwise ops: `Bits.and(a, b)`, `Bits.or(a, b)`, `Bits.xor(a, b)`, `Bits.shiftRight(x, 15)`, `Bits.low(x, 32)` (non-negative syntactic literal counts discharge directly to `Int`).
- **Docstrings & Verify blocks:**
  - Every non-`main` function needs `? "Prose description."` and a colocated `verify <fnName>` block (`aver check` fails on `missing-verify`).
  - Universal laws use `verify <fnName> law <lawName>` with explicit `given x: T = [...]` domains, optional `when <guard>`, and `<lhs> => <rhs>` (or `<boolExpr> holds`).

## 3. Progressive Disclosure References

Read these on demand when working on syntax details, JS <-> WASM-GC value marshaling, or Lean 4.35 certification:

- **Surface syntax, collections & recursion idioms:** [references/syntax-and-types.md](references/syntax-and-types.md)
- **WASM-GC ABI, JS host bridge (`__rt_string_*`, `__cap_abi_*`) & `workerd` static imports:** [references/wasm-gc-and-bridge.md](references/wasm-gc-and-bridge.md)
- **`aver-cert`, Lean 4.35 (`source-plan-v1` subset), `aver proof`, and law escalation:** [references/certification-and-proofs.md](references/certification-and-proofs.md)
