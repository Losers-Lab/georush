# GeoRush Aver WASM-GC Toolchain (`aver-core/TOOLCHAIN.md`)

All Aver, `aver-cert`, and Lean 4.35 verification runs inside the Dockerized `aver` Compose service defined in `aver-core/Dockerfile` and `docker-compose.yml` (profile `tools`, invoked automatically by `docker compose run --rm -T aver ...`). No host Rust/Cargo/Elan/Lean installation is required.

## Pinned Versions

| Tool | Exact Version / Build | Location in Container |
| --- | --- | --- |
| `aver` (`aver-lang`) | `0.40.0` (`cargo install aver-lang --version 0.40.0 --features wasm`) | `/usr/local/bin/aver` |
| `aver-cert` | `0.1.9` (`cargo install aver-cert --version 0.1.9`) | `/usr/local/bin/aver-cert` |
| `elan` toolchain | `leanprover/lean4:v4.35.0` | `$ELAN_HOME=/usr/local/elan` |
| `lean` | `Lean (version 4.35.0, x86_64-unknown-linux-gnu, commit eb6cafb7290e8bd5f2937522d8d804f58f02bafc, Release)` | `/usr/local/elan/toolchains/leanprover--lean4---v4.35.0/bin/lean` |
| `leanchecker` | Present (`59656` bytes) | `/usr/local/elan/toolchains/leanprover--lean4---v4.35.0/bin/leanchecker` |
| `node` | `v22.24.0` | `/usr/local/bin/node` (base image `node:22-slim`) |
| Project config | `aver-core/src/aver.toml` (co-located at `--module-root aver-core/src`) | `/app/aver-core/src/aver.toml` |

## Dockerized Command Reference

Never pipe `aver`, `aver-cert`, or `lean` diagnostics through `head` or `tail`.

```sh
# Rebuild image after version bumps
docker compose build aver

# Static check, verify, and format-check (single CI gate)
docker compose run --rm -T aver aver audit aver-core/src --module-root aver-core/src

# Individual checks
docker compose run --rm -T aver aver check aver-core/src --module-root aver-core/src
docker compose run --rm -T aver aver verify aver-core/src --module-root aver-core/src
docker compose run --rm -T aver aver verify aver-core/src --module-root aver-core/src --wasm-gc
docker compose run --rm -T aver aver format aver-core/src --check

# Focused context slice for fast-loop implementers
node aver-core/scripts/focus-context.mjs aver-core/src/<file>.av --focus <fnName>
docker compose run --rm -T aver aver context aver-core/src/georush.av --module-root aver-core/src --budget 10kb

# Bundled language guide (read-only; does not touch AGENTS.md)
docker compose run --rm -T aver aver agent-connect --print

# Lean proof export & check
docker compose run --rm -T aver aver proof aver-core/src/georush.av -o /tmp/aver-proof --module-root aver-core/src --verify-mode auto --check

# Compile certified WASM-GC artifact (cert/ binds exact .wasm bytes)
docker compose run --rm -T aver aver compile aver-core/src/georush.av --module-root aver-core/src --target wasm-gc --certify --examples -o aver-core/dist

# Fast dev preflight (uses cached .olean closure; prints CHECKED)
docker compose run --rm -T aver aver-cert check aver-core/dist/georush.wasm aver-core/dist/cert

# Full uncached kernel certification (runs lake build + witness + leanchecker --fresh; prints CERTIFIED)
docker compose run --rm -T aver aver-cert verify aver-core/dist/georush.wasm aver-core/dist/cert
docker compose run --rm -T aver aver-cert explain aver-core/dist/georush.wasm aver-core/dist/cert
```

## Persistent Cache Volumes

- `aver_cert_cache` Docker volume is mounted at `/var/cache/aver-cert` with:
  - `AVER_CERT_PRELUDE_CACHE=/var/cache/aver-cert/prelude`
  - `AVER_CERT_DATA_CACHE=/var/cache/aver-cert/data`
- Note: `aver-cert check` uses these caches; `aver-cert verify` intentionally ignores caches and verifies from staged sources with `leanchecker --fresh`.
- Default Lean step timeout is `900s` (override via `AVER_CERT_PHASE_TIMEOUT_SECS`).
