#!/usr/bin/env node
/**
 * Judge CLI stub for isolated Carbon/Neon trajectory evaluation sessions.
 * Usage:
 *   node sim/judge/stub.ts packet sim/trajectories/<id>.trajectory.json
 *   node sim/judge/stub.ts validate path/to/verdict.json
 */
import fs from "node:fs";
import { validateJudgeVerdict, type Trajectory } from "../holdouts/schema.ts";

function buildJudgePacket(trajectory: Trajectory): string {
  return [
    "# Isolated Trajectory Judge Packet",
    "",
    `Scenario ID: ${trajectory.scenarioId}`,
    `Title: ${trajectory.title}`,
    "",
    "## Satisfaction Criterion",
    trajectory.satisfactionCriterion,
    "",
    "## Required Verdict JSON Schema",
    JSON.stringify(
      {
        scenarioId: trajectory.scenarioId,
        score: "number in [0.0, 1.0]",
        passed: "boolean",
        confidence: '"low" | "medium" | "high"',
        evidence: ["string"],
        defects: ["string"],
      },
      null,
      2,
    ),
    "",
    "## Recorded Trajectory",
    "```json",
    JSON.stringify(trajectory, null, 2),
    "```",
  ].join("\n");
}

function main(): void {
  const [cmd, file] = process.argv.slice(2);
  if (!cmd || !file) {
    console.error("Usage: node sim/judge/stub.ts <packet|validate> <file>");
    process.exit(1);
  }
  const raw = fs.readFileSync(file, "utf8");
  const parsed = JSON.parse(raw) as unknown;

  if (cmd === "packet") {
    console.log(buildJudgePacket(parsed as Trajectory));
    return;
  }
  if (cmd === "validate") {
    const verdict = validateJudgeVerdict(parsed);
    console.log(`✔ Valid verdict for ${verdict.scenarioId} (score=${verdict.score}, passed=${verdict.passed}, confidence=${verdict.confidence})`);
    return;
  }
  console.error(`Unknown subcommand: ${cmd}`);
  process.exit(1);
}

main();
