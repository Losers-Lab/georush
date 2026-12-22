# Aver 0.40 Surface Syntax, Types & Idioms

## Module Layout
```aver
module Rules
    intent = "Pure deterministic click adjudication, tinting, hints, and scoring for GeoRush."
    effects []
    depends [Rng]
    exposes [HeatTier, accuracyBps, heatTier]
```
- `depends [Foo]` resolves `foo.av` relative to `--module-root` (`aver-core/src`).
- Qualified calls across modules: `Rng.rollBps(seed)`. Exposed types may be written bare if unambiguous.
- Avoid `unused-expose`: in library modules, expose only symbols imported by `georush.av` (or sibling modules); in the entry module `georush.av`, `exposes [...]` controls which functions are emitted as WebAssembly exports and certified by `aver-cert`.

## Data Declarations
```aver
type GameMode
    Coop
    Versus

record VerdictPlan
    correct: Bool
    remaining: Int
    nextHeat: Int
    lockoutMs: Int
```
- Record construction uses named fields in declared order: `VerdictPlan(correct = true, remaining = 4, nextHeat = 0, lockoutMs = 0)`.
- Record updates: `VerdictPlan.update(plan, remaining = 3)`.
- No shadowing: parameter names, local bindings, and pattern variables must never collide with any top-level function name in the same module.

## Pattern Matching & Tail Recursion
- Every `match` arm body must begin on the **same line** after `->`. Move multi-step logic into a small helper function.
- Wrap `match` in parentheses or bind to a local before applying binary operators.
- Lists match `[]` and `[head, ..tail]`:
  ```aver
  fn sumIntsAcc(xs: List<Int>, acc: Int) -> Int
      ? "Tail-recursive list sum."
      match xs
          [] -> acc
          [h, ..t] -> sumIntsAcc(t, acc + h)
  ```
- String interpolation `"{x}"` accepts primitives (`Int`, `Float`, `Bool`, `String`) only.

## Verify Examples & Laws
```aver
verify heatTier
    heatTier(0) => 0
    heatTier(1) => 1
    heatTier(2) => 2
    heatTier(5) => 3

verify heatTier law bounded
    given misses: Int = -2..6
    Bool.and(heatTier(misses) >= 0, heatTier(misses) <= 3) holds
```
