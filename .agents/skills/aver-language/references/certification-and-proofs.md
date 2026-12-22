# `aver-cert` & Lean 4.35 Behavioral Certification Guide

## 1. Admitted Subset (`source-plan-v1`)
To ensure exported GeoRush functions are **CERTIFIED** (not declined) by `aver-cert verify` + `leanchecker --fresh`:
- Keep functions **pure** (`effects []`).
- Prefer **`Int` fixed-point arithmetic** (basis points `0..10000`, milliseconds, 32-bit `Bits` masks) over `Float` arithmetic (`Float` arithmetic is declined by the Lean byte wall and omits source-bridges).
- Use records with **2 or more fields**, user sum types (`type ...`), `Option`, `Result`, tuples, `String` (`+`, `==`, `!=`, interpolation), `Bool` (`Bool.and`, `Bool.or`, `Bool.not`, `==`, `!=`), and `List` (`[]`, `[h, ..t]`, `List.prepend`, `List.len`, `List.reverse`, `List.concat`, `List.take`, `List.drop`, `List.contains` over `Int`/`String`/`Bool`).
- Avoid `Vector.*` / `Map.*` operations inside functions intended for `aver-cert` byte certification: represent small room rosters/votes/tallies (max 30 seats in GeoRush!) as typed `List<Record>` or association lists `(key, value)` in certified core functions. That gives fast O(N<=30) execution AND full Lean 4.35 `CERTIFIED` byte proofs + `source-bridges` + `law-claims`!
- Avoid standalone unary integer negation `-x` outside arithmetic trees if declined; write `0 - x`.
- Use syntactic nonzero literal divisors in `Int.div(x, 10000)` / `Int.mod(x, 10000)`, or wrap dynamic divisors in `Result.withDefault(Int.div(a, b), 0)`.

## 2. Verification Commands
- **Source & law proofs:** `docker compose run --rm aver aver proof aver-core/src/georush.av -o /tmp/aver-proof --module-root aver-core/src --verify-mode auto --check`
- **Byte-level preflight:** `docker compose run --rm aver aver-cert check aver-core/dist/georush.wasm aver-core/dist/cert` -> `CHECKED`
- **Byte-level full kernel certification:** `docker compose run --rm aver aver-cert verify aver-core/dist/georush.wasm aver-core/dist/cert` -> `CERTIFIED` (runs `leanchecker --fresh` under `leanprover/lean4:v4.35.0`).
