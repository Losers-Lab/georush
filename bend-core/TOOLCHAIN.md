# Bend 2 Toolchain (`bend-core/TOOLCHAIN.md`)

All Bend 2 and Lean 4 `--verdict` tooling runs strictly inside Docker via `scripts/bend.mjs` and opt-in `docker-compose.yml` profiles (`bend` and `bend-verdict`). No host or manual WSL installation is used.

## Pinned Versions

| Component | Value |
|---|---|
| Bend 2 | `bend 2.0.41` (official `https://bend-lang.com/install.sh`) |
| Lean 4 (`--verdict`) | `Lean (version 4.34.0, x86_64-unknown-linux-gnu, commit 293d5d0c0c3f3dded4688b3ccd6a33939ac5102b, Release)` |
| Container Arch | `x86_64` (`linux/amd64`, `debian:bookworm-slim`) |
| Prebuilt BendTT Kernel | `/root/.bend/bendtt/6691443555349822/bendtt` (5.5 MB; copy to `/opt/bend/bendtt` + `BENDTT` for non-root CI) |
| Stage 1 Image (`georush-bend:latest`) | `256MB` |
| Stage 2 Image (`georush-bend-verdict:latest`) | `4.66GB` |

## Commands

```sh
npm run bend:guide     # Print Bend 2.0.41 language guide from container
npm run bend:base      # Print Bend 2.0.41 Base library from container
npm run bend:check     # bend bend-core/PROOF.bend (Stage 1)
npm run bend:verdict   # bend bend-core/PROOF.bend --verdict (Stage 2 / Lean kernel)
npm run bend:build     # bend bend-core/exports.bend -o bend-core/dist/core.mjs (Stage 1)
```

## JS ESM Calling Convention (Verified)

- `bend bend-core/exports.bend -o bend-core/dist/core.mjs` emits a single `export default { ... }` object containing every non-`IO` `def` declared directly in `exports.bend`.
- `Bool` compiles to JS `true` / `false`.
- `Nat` compiles to JS safe integer `number` (`0..2^53`).
- `U32` arguments are automatically truncated with `>>> 0`.
- Constructors compile to `{$: "Name", field: value}` objects.
- Timestamps use `Ts{hi: U32, lo: U32}` (JS converts `hi = Math.floor(ms / 4294967296) >>> 0`, `lo = ms >>> 0`).
