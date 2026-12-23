/**
 * Schema and parser for declarative holdout scenarios (.json or .md)
 * and recorded DTU trajectories evaluated by the isolated Judge session.
 */
import type { UIState } from "../../shared/core/index.ts";
import type { KVFaultMode } from "../twins/cloudflare.ts";
import type { DiscordApiFault, DiscordAuthFault } from "../twins/discord.ts";

export type ScenarioStep =
  | { type: "discord-auth"; atMs?: number; fault?: DiscordAuthFault; oauthFault?: DiscordApiFault }
  | { type: "join"; atMs?: number; playerId: string; name: string; roomId?: string; avatar?: string }
  | { type: "leave"; atMs?: number; playerId: string }
  | { type: "silent-drop"; atMs?: number; playerId: string }
  | { type: "send"; atMs?: number; playerId: string; message: Record<string, unknown> }
  | { type: "advance-time"; ms: number }
  | { type: "set-kv-fault"; atMs?: number; mode: KVFaultMode };

export type HoldoutScenario = {
  id: string;
  title: string;
  seed?: number;
  roomId?: string;
  openRooms?: string;
  discordBotToken?: string;
  kvLimit?: number;
  kvFault?: KVFaultMode;
  satisfactionCriterion: string;
  steps: ScenarioStep[];
};

export type TrajectoryStep = {
  step: number;
  nowMs: number;
  action: ScenarioStep;
  emittedMessages: { to: string; message: Record<string, unknown> }[];
  phaseBefore: string;
  phaseAfter: string;
  uiSnapshot: UIState | null;
  errors: string[];
};

export type Trajectory = {
  scenarioId: string;
  title: string;
  satisfactionCriterion: string;
  seed: number;
  startedAtMs: number;
  durationSimulatedMs: number;
  initialState: Record<string, unknown> | null;
  steps: TrajectoryStep[];
  finalState: Record<string, unknown> | null;
  invariantViolations: string[];
  errors: string[];
};

export type JudgeVerdict = {
  scenarioId: string;
  score: number;
  passed: boolean;
  confidence: "low" | "medium" | "high";
  evidence: string[];
  defects: string[];
};

/**
 * Parses either a `.json` scenario file or a `.md` scenario file containing
 * a fenced ```json block and a `## Satisfaction Criterion` section.
 */
export function parseScenarioFile(raw: string, filename: string): HoldoutScenario {
  if (filename.endsWith(".json")) {
    const parsed = JSON.parse(raw) as HoldoutScenario;
    validateScenario(parsed, filename);
    return parsed;
  }

  if (filename.endsWith(".md")) {
    const jsonMatch = /```json\s*([\s\S]*?)\s*```/i.exec(raw);
    if (!jsonMatch) {
      throw new Error(`Markdown scenario ${filename} is missing a fenced json block`);
    }
    const parsed = JSON.parse(jsonMatch[1]!) as Partial<HoldoutScenario>;
    if (!parsed.satisfactionCriterion) {
      const critMatch = /##\s+Satisfaction Criterion\s*\n+([\s\S]*?)(?=\n##\s|$)/i.exec(raw);
      if (critMatch) {
        parsed.satisfactionCriterion = critMatch[1]!.trim();
      }
    }
    validateScenario(parsed as HoldoutScenario, filename);
    return parsed as HoldoutScenario;
  }

  throw new Error(`Unsupported scenario extension: ${filename}`);
}

function validateScenario(scenario: HoldoutScenario, filename: string): void {
  if (!scenario.id || typeof scenario.id !== "string") {
    throw new Error(`Scenario ${filename} missing string "id"`);
  }
  if (!scenario.title || typeof scenario.title !== "string") {
    throw new Error(`Scenario ${filename} missing string "title"`);
  }
  if (!scenario.satisfactionCriterion || typeof scenario.satisfactionCriterion !== "string") {
    throw new Error(`Scenario ${filename} missing string "satisfactionCriterion"`);
  }
  if (!Array.isArray(scenario.steps) || scenario.steps.length === 0) {
    throw new Error(`Scenario ${filename} must define non-empty "steps" array`);
  }
}

export function validateJudgeVerdict(raw: unknown): JudgeVerdict {
  const v = raw as Partial<JudgeVerdict> | null;
  if (!v || typeof v !== "object") {
    throw new Error("Verdict must be a JSON object");
  }
  if (typeof v.scenarioId !== "string" || !v.scenarioId) {
    throw new Error("Verdict missing scenarioId");
  }
  if (typeof v.score !== "number" || !Number.isFinite(v.score) || v.score < 0 || v.score > 1) {
    throw new Error("Verdict score must be a finite number in [0.0, 1.0]");
  }
  if (typeof v.passed !== "boolean") {
    throw new Error("Verdict passed must be boolean");
  }
  if (v.confidence !== "low" && v.confidence !== "medium" && v.confidence !== "high") {
    throw new Error('Verdict confidence must be "low" | "medium" | "high"');
  }
  if (!Array.isArray(v.evidence) || !Array.isArray(v.defects)) {
    throw new Error("Verdict evidence and defects must be string arrays");
  }
  return v as JudgeVerdict;
}
