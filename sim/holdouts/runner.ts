#!/usr/bin/env node
/**
 * Holdout Scenario Runner.
 * Reads declarative scenarios from GEORUSH_HOLDOUT_DIR (default: ../georush-holdouts)
 * or --dir <path>, executes each scenario against the Digital Twin Universe (DTU),
 * and writes structured JSON trajectories to sim/trajectories/ (gitignored).
 *
 * If the external holdout directory is missing, prints setup instructions and
 * exits 0 unless --strict is passed.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  tsGameCore,
  type RoomState,
} from "../../shared/core/index.ts";
import { assertPlainJsonBoundary, deepFreeze } from "../dst/boundary.ts";
import { VirtualClock } from "../dst/clock.ts";
import { loadPackFeatureIds } from "../dst/packs.ts";
import {
  createWorkerTwinEnv,
  type TwinDurableObjectState,
  type TwinWebSocket,
} from "../twins/cloudflare.ts";
import { DiscordSdkTwin, createDiscordApiFetch } from "../twins/discord.ts";
import {
  parseScenarioFile,
  type HoldoutScenario,
  type Trajectory,
  type TrajectoryStep,
} from "./schema.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const TRAJECTORIES_DIR = path.join(ROOT, "sim", "trajectories");

function parseArgs(argv: string[]) {
  let dir = process.env.GEORUSH_HOLDOUT_DIR || path.resolve(ROOT, "..", "georush-holdouts");
  let strict = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dir" && argv[i + 1]) {
      dir = path.resolve(argv[++i]!);
    } else if (arg === "--strict") {
      strict = true;
    }
  }
  return { dir, strict };
}

async function readStoredRoomState(
  roomState: TwinDurableObjectState | null,
  fallbackSeed: number,
): Promise<RoomState | null> {
  if (!roomState) {
    return null;
  }
  const raw = await roomState.storage.get<Record<string, unknown>>("room");
  if (!raw) {
    return null;
  }
  const decoded = deepFreeze(tsGameCore.decodePersistedState(raw, fallbackSeed));
  assertPlainJsonBoundary(decoded, "holdout.roomState");
  return decoded;
}

async function runScenario(
  scenario: HoldoutScenario,
  packFeatureIds: Readonly<Record<string, readonly string[]>>,
): Promise<Trajectory> {
  const seed = scenario.seed ?? 1;
  const startMs = 1_700_000_000_000;
  const clock = new VirtualClock(startMs);
  const twin = await createWorkerTwinEnv({
    clock,
    initialRngSeed: seed,
    openRooms: scenario.openRooms ?? "true",
    discordBotToken: scenario.discordBotToken,
    kvMode: scenario.kvFault ?? "ok",
    packFeatureIds,
  });

  if (scenario.kvLimit !== undefined) {
    await twin.kv.set("limits", JSON.stringify({ maxRooms: scenario.kvLimit }));
  }

  const defaultRoomId = scenario.roomId ?? "open:HLD234";
  const sockets = new Map<string, { ws: TwinWebSocket; roomState: TwinDurableObjectState }>();
  let primaryRoomState: TwinDurableObjectState | null = null;

  const trajectorySteps: TrajectoryStep[] = [];
  const invariantViolations: string[] = [];
  const topErrors: string[] = [];
  let initialState: RoomState | null = null;

  const drainAllMessages = (): { to: string; message: Record<string, unknown> }[] => {
    const out: { to: string; message: Record<string, unknown> }[] = [];
    for (const [playerId, entry] of sockets) {
      for (const msg of entry.ws.drainJson()) {
        out.push({ to: playerId, message: msg });
      }
    }
    return out;
  };

  for (let i = 0; i < scenario.steps.length; i++) {
    const action = scenario.steps[i]!;
    if ("atMs" in action && typeof action.atMs === "number") {
      await twin.advanceAlarmsTo(Math.max(clock.nowMs, startMs + action.atMs));
    }

    const beforeState = await readStoredRoomState(primaryRoomState, seed);
    const phaseBefore = beforeState?.phase ?? "none";
    const stepErrors: string[] = [];

    try {
      switch (action.type) {
        case "discord-auth": {
          const sdk = new DiscordSdkTwin({ fault: action.fault ?? "ok" });
          const prevFetch = globalThis.fetch;
          globalThis.fetch = createDiscordApiFetch({ oauthFault: action.oauthFault ?? "ok" });
          try {
            await sdk.ready();
            const { code } = await sdk.commands.authorize({
              client_id: "123456789",
              response_type: "code",
              scope: ["identify"],
            });
            const tokenRes = await twin.worker.fetch(
              new Request("https://georush.test/api/token", {
                method: "POST",
                body: JSON.stringify({ code }),
              }),
              twin.env,
            );
            if (!tokenRes.ok) {
              stepErrors.push(`token-exchange-http-${tokenRes.status}`);
            } else {
              const { access_token } = (await tokenRes.json()) as { access_token: string };
              await sdk.commands.authenticate({ access_token });
            }
          } catch (err) {
            stepErrors.push(err instanceof Error ? err.message : String(err));
          } finally {
            globalThis.fetch = prevFetch;
          }
          break;
        }
        case "join": {
          const roomId = action.roomId ?? defaultRoomId;
          const conn = await twin.connectRoom(roomId, action.playerId);
          if (conn.roomState && !primaryRoomState) {
            primaryRoomState = conn.roomState;
          }
          if (!conn.clientWs || !conn.roomState) {
            stepErrors.push(`connect-failed:${conn.response.status}`);
          } else if (conn.clientWs.closeInfo) {
            stepErrors.push(`rejected:${conn.clientWs.closeInfo.code}:${conn.clientWs.closeInfo.reason}`);
          } else {
            sockets.set(action.playerId, { ws: conn.clientWs, roomState: conn.roomState });
            await conn.roomState.deliverMessage(conn.clientWs, {
              t: "hello",
              name: action.name,
              ...(action.avatar ? { avatar: action.avatar } : {}),
            });
          }
          break;
        }
        case "leave": {
          const entry = sockets.get(action.playerId);
          if (entry) {
            await entry.roomState.deliverClose(entry.ws);
            sockets.delete(action.playerId);
          }
          break;
        }
        case "silent-drop": {
          const entry = sockets.get(action.playerId);
          if (entry) {
            entry.roomState.silentDrop(entry.ws);
            sockets.delete(action.playerId);
          }
          break;
        }
        case "send": {
          const entry = sockets.get(action.playerId);
          if (!entry) {
            stepErrors.push(`no-socket-for:${action.playerId}`);
          } else {
            await entry.roomState.deliverMessage(entry.ws, action.message);
          }
          break;
        }
        case "advance-time": {
          await twin.advanceAlarmsTo(clock.nowMs + action.ms);
          break;
        }
        case "set-kv-fault": {
          twin.kv.mode = action.mode;
          break;
        }
      }
    } catch (err) {
      stepErrors.push(err instanceof Error ? err.message : String(err));
    }

    const emittedMessages = drainAllMessages();
    const afterState = await readStoredRoomState(primaryRoomState, seed);
    if (i === 0) {
      initialState = afterState;
    }
    const phaseAfter = afterState?.phase ?? "none";

    // Basic structural invariant checks on the live DO state.
    if (afterState) {
      if (new Set(afterState.found).size !== afterState.found.length) {
        invariantViolations.push(`step ${i + 1}: duplicate found entries`);
      }
      if (afterState.players.length > 0 && !afterState.players.some((p) => p.id === afterState.hostId)) {
        invariantViolations.push(`step ${i + 1}: invalid hostId ${String(afterState.hostId)}`);
      }
      if (afterState.lobbyVotes.length > afterState.players.length) {
        invariantViolations.push(`step ${i + 1}: lobbyVotes overflow`);
      }
    }

    trajectorySteps.push({
      step: i + 1,
      nowMs: clock.nowMs,
      action,
      emittedMessages,
      phaseBefore,
      phaseAfter,
      uiSnapshot: afterState ? tsGameCore.view(afterState, afterState.hostId, clock.nowMs) : null,
      errors: stepErrors,
    });
    topErrors.push(...stepErrors);
  }

  const finalState = await readStoredRoomState(primaryRoomState, seed);
  return {
    scenarioId: scenario.id,
    title: scenario.title,
    satisfactionCriterion: scenario.satisfactionCriterion,
    seed,
    startedAtMs: startMs,
    durationSimulatedMs: clock.nowMs - startMs,
    initialState: initialState as Record<string, unknown> | null,
    steps: trajectorySteps,
    finalState: finalState as Record<string, unknown> | null,
    invariantViolations,
    errors: topErrors,
  };
}

async function main(): Promise<void> {
  const { dir, strict } = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(dir)) {
    const message =
      `Holdout directory not found: ${dir}\n` +
      `To run private holdouts, create ${dir} outside this repo or set GEORUSH_HOLDOUT_DIR.\n` +
      `See sim/judge/README.md for the expected folder layout.`;
    if (strict) {
      console.error(message);
      process.exit(1);
    }
    console.log(message);
    process.exit(0);
  }

  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json") || f.endsWith(".md"))
    .sort();
  if (files.length === 0) {
    console.log(`No scenario files found in ${dir}`);
    process.exit(strict ? 1 : 0);
  }

  fs.mkdirSync(TRAJECTORIES_DIR, { recursive: true });
  const packFeatureIds = loadPackFeatureIds();
  let violations = 0;

  for (const file of files) {
    const full = path.join(dir, file);
    const scenario = parseScenarioFile(fs.readFileSync(full, "utf8"), file);
    const trajectory = await runScenario(scenario, packFeatureIds);
    const outPath = path.join(TRAJECTORIES_DIR, `${scenario.id}.trajectory.json`);
    fs.writeFileSync(outPath, JSON.stringify(trajectory, null, 2), "utf8");
    const ok = trajectory.invariantViolations.length === 0;
    if (!ok) violations += 1;
    console.log(
      `${ok ? "✔" : "✖"} ${scenario.id} (${trajectory.steps.length} steps, ${trajectory.errors.length} error(s), ${trajectory.invariantViolations.length} violation(s)) -> ${path.relative(ROOT, outPath).replaceAll("\\", "/")}`,
    );
  }

  if (violations > 0) {
    process.exit(1);
  }
  console.log(`sim:holdouts completed (${files.length} scenario(s))`);
}

main().catch((err) => {
  console.error("sim:holdouts FAILED:", err);
  process.exit(1);
});
