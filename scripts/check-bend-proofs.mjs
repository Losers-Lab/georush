#!/usr/bin/env node
/**
 * Formal-proof gate for bend-core/.
 * 1. Verifies bend-core/PROOF.bend explicitly imports ./LAWS.bend.
 * 2. Counts declared `law ` statements in bend-core/LAWS.bend (must be > 0).
 * 3. Runs `node scripts/bend.mjs check` (and `verdict` when `--verdict` is passed).
 * 4. Prints verbatim output (never truncated) and fails if exit != 0,
 *    output lacks `ALL PROOFS CHECK`, or output mentions unsafe/TODO/holes.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BEND_DIR = path.join(ROOT, "bend-core");
const LAWS_PATH = path.join(BEND_DIR, "LAWS.bend");
const PROOF_PATH = path.join(BEND_DIR, "PROOF.bend");
const WITH_VERDICT = process.argv.includes("--verdict");

if (!fs.existsSync(LAWS_PATH) || !fs.existsSync(PROOF_PATH)) {
  console.error("Missing bend-core/LAWS.bend or bend-core/PROOF.bend");
  process.exit(1);
}

const lawsText = fs.readFileSync(LAWS_PATH, "utf8");
const proofText = fs.readFileSync(PROOF_PATH, "utf8");

if (!/^import\s+\.\/LAWS\.bend\b/m.test(proofText)) {
  console.error("bend-core/PROOF.bend must explicitly import ./LAWS.bend");
  process.exit(1);
}

const lawCount = (lawsText.match(/^law\s+[A-Za-z0-9_.]+\s*:/gm) ?? []).length;
if (lawCount === 0) {
  console.error("bend-core/LAWS.bend declares 0 laws");
  process.exit(1);
}

function runCheck(subcommand) {
  const res = spawnSync(process.execPath, [path.join(ROOT, "scripts", "bend.mjs"), subcommand], {
    cwd: ROOT,
    encoding: "utf8",
  });
  if (res.stdout) process.stdout.write(res.stdout);
  if (res.stderr) process.stderr.write(res.stderr);
  const combined = `${res.stdout ?? ""}\n${res.stderr ?? ""}`;

  if (res.status !== 0) {
    console.error(`\n✖ bend:${subcommand} exited with status ${res.status}`);
    process.exit(res.status ?? 1);
  }
  if (!combined.includes("ALL PROOFS CHECK")) {
    console.error(`\n✖ bend:${subcommand} did not emit "ALL PROOFS CHECK"`);
    process.exit(1);
  }
  if (/\bunsafe\b|\?TODO\b|\bholey?\b|open claim/i.test(combined)) {
    console.error(`\n✖ bend:${subcommand} emitted unsafe/TODO/hole warning`);
    process.exit(1);
  }
}

runCheck("check");
if (WITH_VERDICT) {
  runCheck("verdict");
}

console.log(
  `check:bend-proofs passed (${lawCount} laws in LAWS.bend; modes: check${WITH_VERDICT ? " + verdict" : ""})`,
);
