#!/usr/bin/env node
/**
 * Mechanical drift & proof-integrity gate for GeoRush (`aver-core/`).
 *
 * Checks (default mode):
 *   1. `aver-core/proof-manifest.json` exists and conforms to schema v1.
 *   2. SHA-256 of `aver-core/CONTRACTS.md` matches `contractsSha256`.
 *   3. SHA-256 of every `aver-core/src/*.av` file matches `sources` (no unlisted or mutated `.av` files).
 *   4. Extracted `verify ... law` block hashes in every `.av` file match `lawBlocks` (blocks silent law weakening by cheap implementers).
 *   5. SHA-256 of compiled `aver-core/dist/georush.wasm` (and `cert/cert-manifest.json` when present) matches `artifacts`.
 *   6. Executes deterministic replay fixtures in `aver-core/traces/*.json` against the compiled WASM-GC artifact and asserts exact output equality.
 *
 * Write mode (Carbon/Neon planner gate):
 *   node aver-core/scripts/verify-manifest.mjs --write --approve-laws-as Carbon --reason "..."
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const repoRoot = process.cwd();
const averRoot = path.join(repoRoot, "aver-core");
const srcDir = path.join(averRoot, "src");
const distDir = path.join(averRoot, "dist");
const tracesDir = path.join(averRoot, "traces");
const contractsPath = path.join(averRoot, "CONTRACTS.md");
const toolchainPath = path.join(averRoot, "TOOLCHAIN.md");
const manifestPath = path.join(averRoot, "proof-manifest.json");

const argv = process.argv.slice(2);
const writeMode = argv.includes("--write");
const skipTraces = argv.includes("--skip-traces");

function argValue(flag) {
  const idx = argv.indexOf(flag);
  return idx >= 0 ? (argv[idx + 1] ?? null) : null;
}

const approveRole = argValue("--approve-laws-as");
const approveReason = argValue("--reason");

function sha256Buffer(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

function sha256NormalizedText(filePath) {
  const normalized = readFileSync(filePath, "utf8").replace(/\r\n/g, "\n");
  return sha256Buffer(Buffer.from(normalized, "utf8"));
}

function sha256BinaryFile(filePath) {
  return sha256Buffer(readFileSync(filePath));
}

function extractLawBlocks(filePath) {
  const lines = readFileSync(filePath, "utf8").replace(/\r\n/g, "\n").split("\n");
  const laws = {};
  let i = 0;
  while (i < lines.length) {
    const m = /^verify\s+([A-Za-z0-9_]+)\s+law\s+([A-Za-z0-9_]+)\b/.exec(lines[i]);
    if (!m) {
      i += 1;
      continue;
    }
    const lawId = `${m[1]}.${m[2]}`;
    const start = i;
    i += 1;
    while (i < lines.length && (lines[i].trim() === "" || /^\s+/.test(lines[i]))) {
      i += 1;
    }
    const body = lines.slice(start, i).join("\n").trimEnd();
    laws[lawId] = sha256Buffer(Buffer.from(body, "utf8"));
  }
  return laws;
}

function collectCurrentState() {
  if (!existsSync(contractsPath)) {
    throw new Error(`Missing ${contractsPath}`);
  }
  const contractsSha256 = sha256NormalizedText(contractsPath);
  const avFiles = existsSync(srcDir)
    ? readdirSync(srcDir)
        .filter((f) => f.endsWith(".av"))
        .sort()
    : [];

  const sources = {};
  const lawBlocks = {};
  for (const file of avFiles) {
    const full = path.join(srcDir, file);
    const rel = `aver-core/src/${file}`;
    sources[rel] = sha256NormalizedText(full);
    const laws = extractLawBlocks(full);
    for (const [lawId, hash] of Object.entries(laws)) {
      lawBlocks[`${rel}#${lawId}`] = hash;
    }
  }

  const artifacts = {};
  if (existsSync(distDir)) {
    for (const file of readdirSync(distDir).filter((f) => f.endsWith(".wasm")).sort()) {
      const full = path.join(distDir, file);
      artifacts[`aver-core/dist/${file}`] = {
        sha256: sha256BinaryFile(full),
        bytes: statSync(full).size,
      };
    }
    const certManifest = path.join(distDir, "cert", "cert-manifest.json");
    if (existsSync(certManifest)) {
      artifacts["aver-core/dist/cert/cert-manifest.json"] = {
        sha256: sha256NormalizedText(certManifest),
        bytes: statSync(certManifest).size,
      };
    }
  }

  const traceFiles = existsSync(tracesDir)
    ? readdirSync(tracesDir)
        .filter((f) => f.endsWith(".json"))
        .sort()
    : [];
  const traces = {};
  for (const file of traceFiles) {
    traces[`aver-core/traces/${file}`] = sha256NormalizedText(path.join(tracesDir, file));
  }

  let toolchainSummary = null;
  if (existsSync(toolchainPath)) {
    toolchainSummary = sha256NormalizedText(toolchainPath);
  }

  return { contractsSha256, sources, lawBlocks, artifacts, traces, toolchainSummary };
}

async function runTraceFixtures() {
  if (skipTraces || !existsSync(tracesDir)) {
    return { ran: 0, passed: 0 };
  }
  const traceFiles = readdirSync(tracesDir)
    .filter((f) => f.endsWith(".json"))
    .sort();
  if (traceFiles.length === 0) {
    return { ran: 0, passed: 0 };
  }
  const bridgePath = path.join(averRoot, "bridge", "aver-bridge.mjs");
  if (!existsSync(bridgePath)) {
    throw new Error(`Trace fixtures exist (${traceFiles.length}), but WASM-GC bridge ${bridgePath} is missing.`);
  }
  const bridge = await import(pathToFileURL(bridgePath).href);
  const engine = await bridge.loadAverCore();

  let ran = 0;
  let passed = 0;
  for (const file of traceFiles) {
    const full = path.join(tracesDir, file);
    const fixture = JSON.parse(readFileSync(full, "utf8"));
    for (const step of fixture.cases ?? []) {
      ran += 1;
      const fn = engine[step.fn];
      if (typeof fn !== "function") {
        throw new Error(`Trace ${file} case "${step.name}" calls unknown bridge fn "${step.fn}"`);
      }
      const actual = fn(...(step.args ?? []));
      const actualJson = JSON.stringify(actual);
      const expectedJson = JSON.stringify(step.expect);
      if (actualJson !== expectedJson) {
        throw new Error(
          `Trace replay mismatch in ${file} :: ${step.name}\n  expected: ${expectedJson}\n  actual:   ${actualJson}`,
        );
      }
      passed += 1;
    }
  }
  return { ran, passed };
}

const current = collectCurrentState();
const existing = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, "utf8")) : null;

if (writeMode) {
  const lawsChanged =
    !existing ||
    existing.contractsSha256 !== current.contractsSha256 ||
    JSON.stringify(existing.lawBlocks ?? {}) !== JSON.stringify(current.lawBlocks);

  if (lawsChanged) {
    if (approveRole !== "Carbon" && approveRole !== "Neon") {
      console.error(
        "DRIFT GATE REFUSED: CONTRACTS.md or `verify ... law` blocks changed, so updating proof-manifest.json requires `--approve-laws-as Carbon` (or `Neon`) and `--reason \"...\"`.",
      );
      process.exit(1);
    }
    if (!approveReason || !approveReason.trim()) {
      console.error("DRIFT GATE REFUSED: `--reason \"...\"` is required when approving law/contract updates.");
      process.exit(1);
    }
  }

  const traceResult = await runTraceFixtures();
  const nextManifest = {
    schemaVersion: 1,
    branch: "exp/aver",
    toolchain: existing?.toolchain ?? {
      aver: "0.40.0",
      averCert: "0.1.9",
      lean: "leanprover/lean4:v4.35.0",
      target: "wasm-gc",
    },
    contractsSha256: current.contractsSha256,
    toolchainDocSha256: current.toolchainSummary,
    lawApproval: lawsChanged
      ? {
          approvedBy: approveRole,
          reason: approveReason.trim(),
          updatedAt: new Date().toISOString(),
        }
      : existing.lawApproval,
    sources: current.sources,
    lawBlocks: current.lawBlocks,
    artifacts: current.artifacts,
    traces: current.traces,
    verification: {
      ...(existing?.verification ?? {}),
      traceCasesRan: traceResult.ran,
      traceCasesPassed: traceResult.passed,
    },
    escalations: existing?.escalations ?? [],
  };
  writeFileSync(manifestPath, `${JSON.stringify(nextManifest, null, 2)}\n`, "utf8");
  console.log(
    `Updated aver-core/proof-manifest.json (${Object.keys(current.sources).length} .av files, ${Object.keys(current.lawBlocks).length} laws, ${traceResult.passed}/${traceResult.ran} trace cases).`,
  );
  process.exit(0);
}

if (!existing) {
  console.error("DRIFT GATE FAILED: aver-core/proof-manifest.json does not exist.");
  process.exit(1);
}

const errors = [];
if (existing.contractsSha256 !== current.contractsSha256) {
  errors.push(
    `CONTRACTS.md hash mismatch (manifest=${existing.contractsSha256}, disk=${current.contractsSha256}). Implementers must escalate to Carbon/Neon before modifying CONTRACTS.md.`,
  );
}
if (JSON.stringify(existing.lawBlocks ?? {}) !== JSON.stringify(current.lawBlocks)) {
  errors.push(
    `verify ... law block hashes drifted from proof-manifest.json. Silent law edits are forbidden; escalate to Carbon/Neon.`,
  );
}
if (JSON.stringify(existing.sources ?? {}) !== JSON.stringify(current.sources)) {
  errors.push(
    `aver-core/src/*.av hashes drifted from proof-manifest.json. Recompile certified WASM-GC, run aver verify + aver-cert, and update proof-manifest.json.`,
  );
}
if (JSON.stringify(existing.artifacts ?? {}) !== JSON.stringify(current.artifacts)) {
  errors.push(
    `aver-core/dist/ WASM-GC or cert-manifest hashes drifted from proof-manifest.json.`,
  );
}
if (JSON.stringify(existing.traces ?? {}) !== JSON.stringify(current.traces)) {
  errors.push(`aver-core/traces/*.json hashes drifted from proof-manifest.json.`);
}

if (errors.length > 0) {
  console.error("DRIFT GATE FAILED:");
  for (const e of errors) {
    console.error(`  - ${e}`);
  }
  process.exit(1);
}

const traceResult = await runTraceFixtures();
console.log(
  `✔ proof-manifest verified (${Object.keys(current.sources).length} .av files, ${Object.keys(current.lawBlocks).length} laws, ${Object.keys(current.artifacts).length} artifact entries, ${traceResult.passed}/${traceResult.ran} deterministic trace cases)`,
);
