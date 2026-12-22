#!/usr/bin/env node
/**
 * Focused Aver context extractor for fast-loop implementer edits
 * (Helium / DeepSeek V4.1 Flash / GLM-5.3-Flash).
 *
 * Usage:
 *   node aver-core/scripts/focus-context.mjs <file.av> --focus <fnName> [--budget 10kb]
 *
 * Runs `aver context` (directly if `aver` is in PATH inside Docker, otherwise via
 * `docker compose run --rm -T aver`) and pairs the module architecture header with
 * the exact `<fnName>` signature, body, and colocated `verify <fnName>` blocks.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
if (args.length === 0 || args.includes("--help") || args.includes("-h")) {
  console.log("Usage: node aver-core/scripts/focus-context.mjs <file.av> [--focus <fnName>] [--budget 10kb]");
  process.exit(0);
}

let targetFile = null;
let focusFn = null;
let budget = "10kb";

for (let i = 0; i < args.length; i += 1) {
  const a = args[i];
  if (a === "--focus") {
    focusFn = args[i + 1] ?? null;
    i += 1;
  } else if (a === "--budget") {
    budget = args[i + 1] ?? "10kb";
    i += 1;
  } else if (!a.startsWith("-") && !targetFile) {
    targetFile = a;
  }
}

if (!targetFile) {
  console.error("Error: missing <file.av> path");
  process.exit(1);
}

const repoRoot = process.cwd();
const absFile = path.resolve(repoRoot, targetFile);
const relPosix = path.relative(repoRoot, absFile).split(path.sep).join("/");

function hasLocalAver() {
  try {
    execFileSync("aver", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function runAverContext() {
  const local = hasLocalAver();
  // First try native `--focus` if supported by this `aver` version; fall back to `--budget`.
  const tryCmd = (extraArgs) => {
    if (local) {
      return execFileSync(
        "aver",
        ["context", relPosix, "--module-root", "aver-core/src", "--budget", budget, ...extraArgs],
        { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
      );
    }
    return execFileSync(
      "docker",
      [
        "compose",
        "run",
        "--rm",
        "-T",
        "aver",
        "aver",
        "context",
        relPosix,
        "--module-root",
        "aver-core/src",
        "--budget",
        budget,
        ...extraArgs,
      ],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    );
  };

  if (focusFn) {
    try {
      return { output: tryCmd(["--focus", focusFn]), nativeFocus: true };
    } catch {
      // `--focus` not accepted as a CLI flag by this aver version; combine `aver context` + slice below.
    }
  }
  return { output: tryCmd([]), nativeFocus: false };
}

function extractFocusedSlice(source, fnName) {
  const lines = source.split(/\r?\n/);
  const blocks = [];
  let i = 0;

  // Always include module header + type/record declarations referenced in the file.
  while (i < lines.length) {
    const line = lines[i];
    if (/^(module|type|record)\s+/.test(line)) {
      const start = i;
      i += 1;
      while (i < lines.length && (lines[i].trim() === "" || /^\s+/.test(lines[i]))) {
        i += 1;
      }
      blocks.push({ kind: "decl", startLine: start + 1, text: lines.slice(start, i).join("\n").trimEnd() });
      continue;
    }
    if (
      new RegExp(`^fn\\s+${fnName}\\b`).test(line) ||
      new RegExp(`^verify\\s+${fnName}(\\s|$)`).test(line)
    ) {
      const start = i;
      const isLaw = new RegExp(`^verify\\s+${fnName}\\s+law\\b`).test(line);
      i += 1;
      while (i < lines.length && (lines[i].trim() === "" || /^\s+/.test(lines[i]))) {
        i += 1;
      }
      blocks.push({
        kind: isLaw ? "law (READ-ONLY FOR IMPLEMENTERS)" : "focus",
        startLine: start + 1,
        text: lines.slice(start, i).join("\n").trimEnd(),
      });
      continue;
    }
    i += 1;
  }
  return blocks;
}

const ctx = runAverContext();
console.log("=== aver context ===");
console.log(ctx.output.trimEnd());

if (focusFn && !ctx.nativeFocus) {
  const src = readFileSync(absFile, "utf8");
  const blocks = extractFocusedSlice(src, focusFn);
  console.log(`\n=== focused slice: ${relPosix} :: ${focusFn} ===`);
  for (const b of blocks) {
    console.log(`\n--- [${b.kind}] line ${b.startLine} ---`);
    console.log(b.text);
  }
}
