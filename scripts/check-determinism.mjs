#!/usr/bin/env node
/**
 * Static determinism & opaque-boundary gate for shared/core/.
 * 1. Fails if any file under shared/core/ (or any shared/ file imported at
 *    runtime by shared/core/) imports forbidden host/runtime modules or
 *    references non-deterministic clocks, RNG, timers, eval/Function,
 *    queueMicrotask, or I/O globals.
 * 2. Rejects runtime (non-type) imports from shared/ outside shared/core/
 *    unless that file is explicitly scanned by scanCoreFile.
 * 3. Fails if any file in worker/src/, client/src/, sim/, or tests/ imports
 *    internal modules under shared/core/ other than index.ts or contract.ts.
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
const BEND_DIR = path.join(ROOT, "bend-core");
const BEND_DIST_FILE = path.join(BEND_DIR, "dist", "core.mjs");
const ALLOWED_PUBLIC_CORE_ENTRIES = new Set([
  path.join(CORE_DIR, "index.ts"),
  path.join(CORE_DIR, "contract.ts"),
]);
// Shared modules outside shared/core/ that core is allowed to import at runtime
// because they are explicitly scanned by scanCoreFile below.
const SCANNED_SHARED_FILES = new Set([
  path.join(SHARED_DIR, "roundConfig.ts"),
]);
const CALLER_DIRS = ["worker/src", "client/src", "sim", "tests"];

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
  ["globalThis", "eval"],
  ["globalThis", "Function"],
  ["globalThis", "queueMicrotask"],
];

const FORBIDDEN_IDENTIFIERS = new Set([
  "Date",
  "setTimeout",
  "setInterval",
  "clearTimeout",
  "clearInterval",
  "fetch",
  "WebSocket",
  "eval",
  "Function",
  "queueMicrotask",
]);

const FORBIDDEN_BARE_RUNTIME_IDENTIFIERS = new Set([
  "WebSocket",
  "eval",
  "queueMicrotask",
]);

function walkFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (
      /\.(ts|mts|js|mjs)$/.test(entry.name) &&
      !entry.name.endsWith(".d.ts") &&
      !entry.name.endsWith(".d.mts")
    ) {
      results.push(full);
    }
  }
  return results.sort();
}

function lineAndCol(sourceFile, pos) {
  const { line, character } = sourceFile.getLineAndCharacterOfPosition(pos);
  return `${line + 1}:${character + 1}`;
}

function isTypeOnlyModuleDeclaration(node) {
  if (ts.isImportDeclaration(node)) {
    const clause = node.importClause;
    if (!clause) return false;
    if (clause.isTypeOnly) return true;
    if (
      !clause.name &&
      clause.namedBindings &&
      ts.isNamedImports(clause.namedBindings) &&
      clause.namedBindings.elements.length > 0 &&
      clause.namedBindings.elements.every((el) => el.isTypeOnly)
    ) {
      return true;
    }
    return false;
  }
  if (ts.isExportDeclaration(node)) {
    if (node.isTypeOnly) return true;
    if (
      node.exportClause &&
      ts.isNamedExports(node.exportClause) &&
      node.exportClause.elements.length > 0 &&
      node.exportClause.elements.every((el) => el.isTypeOnly)
    ) {
      return true;
    }
    return false;
  }
  return false;
}

function checkCoreImportSpecifier(file, sourceFile, spec, node, isTypeOnly, violations) {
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
    if (resolved === BEND_DIST_FILE && file === path.join(CORE_DIR, "bend.ts")) {
      return;
    }
    if (!resolved.startsWith(SHARED_DIR + path.sep) && resolved !== SHARED_DIR) {
      violations.push(
        `${rel}:${lineAndCol(sourceFile, node.getStart(sourceFile))} import escapes shared/: "${spec}"`,
      );
      return;
    }
    if (!isTypeOnly && !resolved.startsWith(CORE_DIR + path.sep)) {
      const normalized = resolved.endsWith(".ts") ? resolved : `${resolved}.ts`;
      if (!SCANNED_SHARED_FILES.has(normalized)) {
        violations.push(
          `${rel}:${lineAndCol(sourceFile, node.getStart(sourceFile))} runtime import from unscanned shared/ file "${spec}" (must be type-only or added to SCANNED_SHARED_FILES)`,
        );
      }
    }
  }
}

function isPropertyOrTypeName(node) {
  const parent = node.parent;
  if (!parent) return false;
  if (ts.isTypeReferenceNode(parent) && parent.typeName === node) return true;
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) return true;
  if (ts.isPropertyAssignment(parent) && parent.name === node) return true;
  if (ts.isPropertySignature(parent) && parent.name === node) return true;
  if (ts.isMethodDeclaration(parent) && parent.name === node) return true;
  if (ts.isMethodSignature(parent) && parent.name === node) return true;
  return false;
}

function scanCoreFile(file) {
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
      checkCoreImportSpecifier(
        file,
        sourceFile,
        node.moduleSpecifier.text,
        node,
        isTypeOnlyModuleDeclaration(node),
        violations,
      );
    }

    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      checkCoreImportSpecifier(file, sourceFile, node.arguments[0].text, node, false, violations);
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

    if (
      ts.isNewExpression(node) &&
      ts.isIdentifier(node.expression) &&
      (node.expression.text === "Date" || node.expression.text === "Function")
    ) {
      violations.push(
        `${rel}:${lineAndCol(sourceFile, node.getStart(sourceFile))} forbidden "new ${node.expression.text}(...)"`,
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
      FORBIDDEN_BARE_RUNTIME_IDENTIFIERS.has(node.text) &&
      !isPropertyOrTypeName(node) &&
      !(ts.isCallExpression(node.parent) && node.parent.expression === node)
    ) {
      violations.push(
        `${rel}:${lineAndCol(sourceFile, node.getStart(sourceFile))} forbidden runtime reference "${node.text}"`,
      );
    }

    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return violations;
}

function scanCallerBoundary(file) {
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

  function checkSpec(spec, node) {
    if (!spec.startsWith(".")) return;
    const resolved = path.resolve(path.dirname(file), spec);
    if (resolved.startsWith(CORE_DIR + path.sep)) {
      if (!ALLOWED_PUBLIC_CORE_ENTRIES.has(resolved)) {
        violations.push(
          `${rel}:${lineAndCol(sourceFile, node.getStart(sourceFile))} imports internal shared/core module "${spec}" (use shared/core/index.ts or contract.ts)`,
        );
      }
    }
  }

  function visit(node) {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      checkSpec(node.moduleSpecifier.text, node);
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

function walkBendFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "dist") continue;
      results.push(...walkBendFiles(full));
    } else if (entry.name.endsWith(".bend")) {
      results.push(full);
    }
  }
  return results.sort();
}

function scanBendFile(file) {
  const rel = path.relative(ROOT, file).replaceAll("\\", "/");
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
  const violations = [];
  const rules = [
    { re: /@unsafe\b/, msg: 'forbidden "@unsafe"' },
    { re: /\bforeign\b/, msg: 'forbidden "foreign"' },
    { re: /\bArray\.fork\b/, msg: 'forbidden "Array.fork"' },
    { re: /\bArray\.join\b/, msg: 'forbidden "Array.join"' },
    { re: /\bIO\b/, msg: 'forbidden "IO"' },
    { re: /\?TODO\b/, msg: 'forbidden proof hole "?TODO"' },
    { re: /(?:^|[\s(:=,])(\?[A-Za-z_][A-Za-z0-9_]*|\?)(?=$|[\s),:])/, msg: 'forbidden proof hole "?"' },
  ];
  for (let i = 0; i < lines.length; i++) {
    const stripped = lines[i].replace(/#.*$/, "");
    if (!stripped.trim()) continue;
    for (const rule of rules) {
      if (rule.re.test(stripped)) {
        violations.push(`${rel}:${i + 1} ${rule.msg}`);
      }
    }
  }
  return violations;
}

const coreFiles = [...walkFiles(CORE_DIR), ...[...SCANNED_SHARED_FILES].sort()];
const bendFiles = walkBendFiles(BEND_DIR);
const callerFiles = CALLER_DIRS.flatMap((d) => walkFiles(path.join(ROOT, d)));
const allViolations = [];
for (const file of coreFiles) {
  allViolations.push(...scanCoreFile(file));
}
for (const file of bendFiles) {
  allViolations.push(...scanBendFile(file));
}
for (const file of callerFiles) {
  allViolations.push(...scanCallerBoundary(file));
}

if (allViolations.length > 0) {
  console.error("Determinism / boundary check FAILED:\n");
  for (const v of allViolations) {
    console.error(`  ✖ ${v}`);
  }
  process.exit(1);
}

console.log(
  `check:determinism passed (${coreFiles.length} core/shared files, ${bendFiles.length} bend files, ${callerFiles.length} caller files scanned)`,
);
