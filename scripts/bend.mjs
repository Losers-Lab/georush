#!/usr/bin/env node
/**
 * Cross-platform runner for the Dockerized Bend 2 + Lean v4.34.0 toolchain.
 * Uses opt-in Compose profiles (`bend` and `bend-verdict`) so `npm run dev`
 * stays unaffected and no host installation is required.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [cmd = "version", targetArg] = process.argv.slice(2);

function runCompose(profile, service, args) {
  const userFlags =
    process.platform !== "win32" && typeof process.getuid === "function"
      ? ["--user", `${process.getuid()}:${process.getgid()}`]
      : [];
  const fullArgs = [
    "compose",
    "--profile",
    profile,
    "run",
    "--rm",
    ...userFlags,
    service,
    ...args,
  ];
  const result = spawnSync("docker", fullArgs, {
    cwd: ROOT,
    stdio: "inherit",
  });
  if (result.error) {
    console.error(`Failed to execute docker: ${result.error.message}`);
    process.exit(1);
  }
  process.exit(result.status ?? 1);
}

switch (cmd) {
  case "version":
    runCompose("bend", "bend", ["bend", "version"]);
    break;
  case "guide":
    runCompose("bend", "bend", ["bend", "guide"]);
    break;
  case "base":
    runCompose("bend", "bend", ["bend", "base"]);
    break;
  case "check":
    runCompose("bend", "bend", ["bend", targetArg ?? "bend-core/PROOF.bend"]);
    break;
  case "verdict":
    runCompose("bend-verdict", "bend-verdict", [
      "bend",
      targetArg ?? "bend-core/PROOF.bend",
      "--verdict",
    ]);
    break;
  case "build": {
    const distDir = path.join(ROOT, "bend-core", "dist");
    fs.mkdirSync(distDir, { recursive: true });
    const dtsPath = path.join(distDir, "core.d.mts");
    const dts = [
      "export type BendNode = { readonly $: string; readonly [key: string]: unknown };",
      "declare const core: {",
      "  initial_state(rngSeed: number): BendNode;",
      "  reduce(state: BendNode, command: BendNode, env: BendNode): BendNode;",
      "  view(state: BendNode, playerId: BendNode, nowMs: BendNode): BendNode;",
      "  encode_snapshot(state: BendNode, nowMs: BendNode, withOrder: boolean): BendNode;",
      "  decode_snapshot(snapshot: BendNode, priorOrder: BendNode, rngSeed: number): BendNode;",
      "};",
      "export default core;",
      "",
    ].join("\n");
    const result = spawnSync(
      "docker",
      [
        "compose",
        "--profile",
        "bend",
        "run",
        "--rm",
        ...(process.platform !== "win32" && typeof process.getuid === "function"
          ? ["--user", `${process.getuid()}:${process.getgid()}`]
          : []),
        "bend",
        "bend",
        "bend-core/exports.bend",
        "-o",
        "bend-core/dist/core.mjs",
      ],
      { cwd: ROOT, stdio: "inherit" },
    );
    if (result.error) {
      console.error(`Failed to execute docker: ${result.error.message}`);
      process.exit(1);
    }
    if ((result.status ?? 1) === 0) {
      fs.writeFileSync(dtsPath, dts, "utf8");
    }
    process.exit(result.status ?? 1);
    break;
  }
  default:
    console.error(
      `Unknown bend subcommand "${cmd}". Expected: version | guide | base | check | verdict | build`,
    );
    process.exit(1);
}
