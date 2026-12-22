# Aver WASM-GC Target & JS / `workerd` Bridge Reference

## 1. Instantiating in Cloudflare `workerd` and Browser Vite
- Cloudflare Workers forbid runtime `WebAssembly.compile(bytes)` from arbitrary buffers, so import the precompiled `.wasm` statically (`import georushWasm from "../../aver-core/dist/georush.wasm"`), which `wrangler` / `workerd` provides as a precompiled `WebAssembly.Module`, and pass it to `new WebAssembly.Instance(georushWasm, imports)` or `await WebAssembly.instantiate(georushWasm, imports)`.
- In Vite (`client/`), load the identical `aver-core/dist/georush.wasm` via `WebAssembly.instantiateStreaming` or `?init` / `new URL(..., import.meta.url)` in a shared thin loader, with Node `fs.readFile` fallback for `node --test` unit tests.
- Always ship the exact `.wasm` emitted by `--target wasm-gc --certify`: `aver-cert verify` binds the SHA-256 of those exact bytes.

## 2. Host Imports & Boundary Value Marshaling
- Pure modules (`effects []`) only need minimal `aver` host stubs if standard helpers reference `provider_contract_violation` or `console_*` (inspect actual imports via `WebAssembly.Module.imports(mod)` and provide exact stubs).
- **Primitive boundary types (`--target wasm-gc`):**
  - `Bool` <-> `i32` (`0` = `false`, `1` = `true`).
  - `Float` <-> `f64`.
  - `Int` <-> `$AverInt` GC ref (`__cap_abi_...` or `Int` helpers if exported, OR keep JS<->WASM boundary functions taking/returning `String` / `Bool` / flat compact frames via `__rt_string_from_lm` and `__rt_string_to_lm`, or inspect actual exported WASM signatures with `wasm-tools` / `WebAssembly` during the Phase 1 spike!).
  - `String` <-> linear-memory transport:
    1. Encode UTF-8 bytes into `exports.memory.buffer` (growing via `exports.__rt_memory_grow` when needed).
    2. Call `exports.__rt_string_from_lm(byteLen)` to obtain the WASM-GC string ref.
    3. Convert a returned WASM-GC string ref via `const len = exports.__rt_string_to_lm(ref)` and `TextDecoder.decode(u8.subarray(0, len))`.
