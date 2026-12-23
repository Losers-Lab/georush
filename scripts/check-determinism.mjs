#!/usr/bin/env node
/**
 * Static determinism gate for shared/core/.
 * Fails if any file under shared/core/ imports forbidden host/runtime modules
 * or references non-deterministic clocks, RNG, timers, or I/O globals.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("../client/node_modules/typescript");

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CORE_DIR = path.join(ROOT, "shared", "core");
const SHARED_DIR = path.join(ROOT, "shared");

const FORBIDDEN_MODULES = new Set([
  "fs",
  "path",
  "http",
  "https",
  "net",
  "crypto",
  "timers",
  "child_process",
  "os",
  "worker_threads",
  "dgram",
  "dns",
  "tls",
]);

const FORBIDDEN_MEMBER_ACCESS = [
  ["Date", "now"],
  ["performance", "now"],
  ["Math", "random"],
  ["crypto", "randomUUID"],
  ["crypto", "getRandomValues"],
  ["process", "env"],
  ["process", "hrtime"],
  ["globalThis", "fetch"],
  ["globalThis", "crypto"],
  ["globalThis", "WebSocket"],
];

const FORBIDDEN_IDENTIFIERS = new Set([
  "Date",
  "setTimeout",
  "setInterval",
  "clearTimeout",
  "clearInterval",
  "fetch",
  "WebSocket",
]);

function walkFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (/\.(ts|mts|js|mjs)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results.sort();
}

function lineAndCol(sourceFile, pos) {
  const { line, character } = sourceFile.getLineAndCharacterOfPosition(pos);
  return `${line + 1}:${character + 1}`;
}

function checkImportSpecifier(file, sourceFile, spec, node, violations) {
  const rel = path.relative(ROOT, file).replaceAll("\\", "/");
  if (
    spec.startsWith("node:") ||
    spec.startsWith("cloudflare:") ||
    spec.startsWith("@discord/") ||
    FORBIDDEN_MODULES.has(spec)
  ) {
    violations.push(`${rel}:${lineAndCol(sourceFile, node.getStart(sourceFile))} forbidden import "${spec}"`);
    return;
  }
  if (spec.startsWith(".")) {
    const resolved = path.resolve(path.dirname(file), spec);
    if (!resolved.startsWith(SHARED_DIR + path.sep) && resolved !== SHARED_DIR) {
      violations.push(
        `${rel}:${lineAndCol(sourceFile, node.getStart(sourceFile))} import escapes shared/: "${spec}"`,
      );
    }
  }
}

function scanFile(file) {
  const text = fs.readFileSync(file, "utf8");
  const rel = path.relative(ROOT, file).replaceAll("\\", "/");
  const sourceFile = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.ES2022,
    true,
    file.endsWith(".ts") || file.endsWith(".mts") ? ts.ScriptKind.TS : ts.ScriptKind.JS,
  );
  const violations = [];

  function visit(node) {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      checkImportSpecifier(file, sourceFile, node.moduleSpecifier.text, node, violations);
    }

    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      checkImportSpecifier(file, sourceFile, node.arguments[0].text, node, violations);
    }

    if (ts.isPropertyAccessExpression(node)) {
      const objText = node.expression.getText(sourceFile);
      const propText = node.name.text;
      for (const [obj, prop] of FORBIDDEN_MEMBER_ACCESS) {
        if (objText === obj && propText === prop) {
          violations.push(
            `${rel}:${lineAndCol(sourceFile, node.getStart(sourceFile))} forbidden reference "${obj}.${prop}"`,
          );
        }
      }
    }

    if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "Date") {
      violations.push(
        `${rel}:${lineAndCol(sourceFile, node.getStart(sourceFile))} forbidden "new Date(...)"`,
      );
    }

    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const name = node.expression.text;
      if (FORBIDDEN_IDENTIFIERS.has(name)) {
        violations.push(
          `${rel}:${lineAndCol(sourceFile, node.getStart(sourceFile))} forbidden call "${name}(...)"`,
        );
      }
    }

    if (
      ts.isIdentifier(node) &&
      node.text === "WebSocket" &&
      !(ts.isTypeReferenceNode(node.parent) && node.parent.typeName === node)
    ) {
      violations.push(
        `${rel}:${lineAndCol(sourceFile, node.getStart(sourceFile))} forbidden runtime reference "WebSocket"`,
      );
    }

    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return violations;
}

if (!fs.existsSync(CORE_DIR)) {
  console.error(`Missing core directory: ${CORE_DIR}`);
  process.exit(1);
}

const files = walkFiles(CORE_DIR);
const allViolations = [];
for (const file of files) {
  allViolations.push(...scanFile(file));
}

if (allViolations.length > 0) {
  console.error("Determinism check FAILED:\n");
  for (const v of allViolations) {
    console.error(`  ✖ ${v}`);
  }
  process.exit(1);
}

console.log(`check:determinism passed (${files.length} files scanned in shared/core/)`);
