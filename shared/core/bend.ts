/**
 * Thin, strictly deterministic TypeScript boundary adapter around the compiled
 * Bend 2 core (`bend-core/dist/core.mjs`).
 *
 * Translates between `contract.ts`'s `{ type: "..." }` tagged unions, explicit
 * `null`s, JS safe-integer timestamps, and sorted `Record<string, T>` maps
 * without `JSON.stringify` on `reduce()` or `view()` hot paths.
 */
import bendCore, { type BendNode } from "../../bend-core/dist/core.mjs";
import type { GuessOutcome, Phase, RoomSnapshot, ServerMessage } from "../protocol.ts";
import {
  DEFAULT_ROUND_CONFIG,
  sanitizeRoundConfig,
  type GameMode,
  type MapModifier,
  type RoundConfig,
  type TeamId,
  type TimerMode,
} from "../roundConfig.ts";
import type {
  CoreEnv,
  CoreGuessOutcome,
  CoreRoundConfig,
  GameCore,
  JsonValue,
  PlayerTally,
  ReduceResult,
  RoomCommand,
  RoomEffect,
  RoomEvent,
  RoomState,
  StoredPlayer,
  TimerId,
  UIPlayerRow,
  UIState,
} from "./contract.ts";
import { sortedRecord } from "./rng.ts";

const TWO_POW_32 = 4294967296;

const NONE: BendNode = { $: "None" };
const NIL: BendNode = { $: "Nil" };

function some(value: unknown): BendNode {
  return { $: "Some", value };
}

function toMaybe<T>(value: T | null, encode: (v: T) => unknown): BendNode {
  return value === null ? NONE : some(encode(value));
}

function fromMaybe<T>(node: BendNode, decode: (v: unknown) => T): T | null {
  return node.$ === "Some" ? decode(node.value) : null;
}

function toTs(ms: number): BendNode {
  const safe = Math.max(0, Math.floor(ms));
  const hi = Math.floor(safe / TWO_POW_32) >>> 0;
  const lo = safe >>> 0;
  return { $: "Ts", hi, lo };
}

function fromTs(node: BendNode): number {
  const hi = node.hi as number;
  const lo = node.lo as number;
  return hi * TWO_POW_32 + (lo >>> 0);
}

function toSignedTs(val: number): BendNode {
  if (val < 0) {
    return { $: "SNeg", v: toTs(-val) };
  }
  return { $: "SPos", v: toTs(val) };
}

function fromSignedTs(node: BendNode): number {
  const mag = fromTs(node.v as BendNode);
  if (node.$ === "SNeg") {
    return mag === 0 ? 0 : -mag;
  }
  return mag;
}

function fromSignedU32(node: BendNode): number {
  const val = node.val as number;
  return node.$ === "SU32Neg" ? -val : val;
}

function toBendList<T>(items: readonly T[], encode: (v: T) => unknown): BendNode {
  let acc: BendNode = NIL;
  for (let i = items.length - 1; i >= 0; i--) {
    acc = { $: "Con", head: encode(items[i]!), tail: acc };
  }
  return acc;
}

function fromBendList<T>(node: BendNode, decode: (v: unknown) => T): T[] {
  const out: T[] = [];
  let cur = node;
  while (cur.$ === "Con") {
    out.push(decode(cur.head));
    cur = cur.tail as BendNode;
  }
  return out;
}

function toBendKV<V>(record: Readonly<Record<string, V>>, encodeVal: (v: V) => unknown): BendNode {
  const keys = Object.keys(record).sort();
  let acc: BendNode = NIL;
  for (let i = keys.length - 1; i >= 0; i--) {
    const k = keys[i]!;
    acc = {
      $: "Con",
      head: { $: "KV", k, v: encodeVal(record[k]!) },
      tail: acc,
    };
  }
  return acc;
}

function fromBendKV<V>(node: BendNode, decodeVal: (v: unknown) => V): Record<string, V> {
  const unsorted: Record<string, V> = {};
  let cur = node;
  while (cur.$ === "Con") {
    const entry = cur.head as BendNode;
    unsorted[entry.k as string] = decodeVal(entry.v);
    cur = cur.tail as BendNode;
  }
  return sortedRecord(unsorted);
}

function toPhase(phase: Phase): BendNode {
  return phase === "playing" ? { $: "Playing" } : phase === "victory" ? { $: "Victory" } : { $: "Lobby" };
}

function fromPhase(node: BendNode): Phase {
  return node.$ === "Playing" ? "playing" : node.$ === "Victory" ? "victory" : "lobby";
}

function toGameMode(mode: GameMode): BendNode {
  return mode === "versus" ? { $: "Versus" } : { $: "Coop" };
}

function fromGameMode(node: BendNode): GameMode {
  return node.$ === "Versus" ? "versus" : "coop";
}

function toTimerMode(timer: TimerMode): BendNode {
  return timer === "blitz" ? { $: "Blitz" } : { $: "Stopwatch" };
}

function fromTimerMode(node: BendNode): TimerMode {
  return node.$ === "Blitz" ? "blitz" : "stopwatch";
}

function toTeamId(team: TeamId): BendNode {
  return team === "blue" ? { $: "Blue" } : { $: "Red" };
}

function fromTeamId(node: BendNode): TeamId {
  return node.$ === "Blue" ? "blue" : "red";
}

function toModifier(mod: MapModifier): BendNode {
  return mod === "borderless"
    ? { $: "ModBorderless" }
    : mod === "fog"
      ? { $: "ModFog" }
      : { $: "ModNormal" };
}

function fromModifier(node: BendNode): MapModifier {
  return node.$ === "ModBorderless" ? "borderless" : node.$ === "ModFog" ? "fog" : "normal";
}

function toEndReason(reason: "cleared" | "timeout"): BendNode {
  return reason === "timeout" ? { $: "Timeout" } : { $: "Cleared" };
}

function fromEndReason(node: BendNode): "cleared" | "timeout" {
  return node.$ === "Timeout" ? "timeout" : "cleared";
}

function toTimerId(id: TimerId): BendNode {
  return id === "pack-vote"
    ? { $: "PackVoteTimer" }
    : id === "blitz-timeout"
      ? { $: "BlitzTimeoutTimer" }
      : { $: "MaintenanceTimer" };
}

function fromTimerId(node: BendNode): TimerId {
  return node.$ === "PackVoteTimer"
    ? "pack-vote"
    : node.$ === "BlitzTimeoutTimer"
      ? "blitz-timeout"
      : "maintenance";
}

function toCoreConfig(cfg: CoreRoundConfig): BendNode {
  return {
    $: "CoreRoundConfig",
    mode: toGameMode(cfg.mode),
    timer: toTimerMode(cfg.timer),
    time_limit_sec: toMaybe(cfg.timeLimitSec, (v) => v >>> 0),
    hints: cfg.hints,
    strikes: toMaybe(cfg.strikes, (v) => v >>> 0),
    modifier: toMaybe(cfg.modifier, toModifier),
  };
}

function fromCoreConfig(node: BendNode): CoreRoundConfig {
  return {
    mode: fromGameMode(node.mode as BendNode),
    timer: fromTimerMode(node.timer as BendNode),
    timeLimitSec: fromMaybe(node.time_limit_sec as BendNode, (v) => v as number),
    hints: Boolean(node.hints),
    strikes: fromMaybe(node.strikes as BendNode, (v) => v as number),
    modifier: fromMaybe(node.modifier as BendNode, (v) => fromModifier(v as BendNode)),
  };
}

function toWireConfig(core: CoreRoundConfig): RoundConfig {
  const out: RoundConfig = {
    mode: core.mode,
    timer: core.timer,
    hints: core.hints,
  };
  if (core.timeLimitSec !== null) out.timeLimitSec = core.timeLimitSec;
  if (core.strikes !== null) out.strikes = core.strikes;
  if (core.modifier !== null) out.modifier = core.modifier;
  return out;
}

function toConfigPatch(patch: {
  readonly mode: string | null;
  readonly timer: string | null;
  readonly timeLimitSec: number | null;
  readonly hints: boolean | null;
  readonly strikes: number | null;
  readonly clearStrikes: boolean;
  readonly modifier: string | null;
}): BendNode {
  let limitNode: BendNode = NONE;
  if (patch.timeLimitSec !== null) {
    limitNode = some(patch.timeLimitSec === 60 || patch.timeLimitSec === 90 ? patch.timeLimitSec : 0);
  }
  const strikesNode: BendNode =
    patch.strikes !== null && Number.isFinite(patch.strikes) ? some(patch.strikes >>> 0) : NONE;
  return {
    $: "CoreRoundConfigPatch",
    mode: toMaybe(patch.mode, (s) => s),
    timer: toMaybe(patch.timer, (s) => s),
    time_limit_sec: limitNode,
    hints: toMaybe(patch.hints, (b) => b),
    strikes: strikesNode,
    clear_strikes: patch.clearStrikes,
    modifier: toMaybe(patch.modifier, (s) => s),
  };
}

function toTally(t: PlayerTally): BendNode {
  return { $: "PlayerTally", correct: t.correct >>> 0, misses: t.misses >>> 0 };
}

function fromTally(node: BendNode): PlayerTally {
  return { correct: node.correct as number, misses: node.misses as number };
}

function toStoredPlayer(p: StoredPlayer): BendNode {
  return {
    $: "StoredPlayer",
    id: p.id,
    name: p.name,
    avatar: toMaybe(p.avatar, (s) => s),
    joined_at: toTs(p.joinedAt),
    last_seen_at: toMaybe(p.lastSeenAt, toTs),
  };
}

function fromStoredPlayer(node: BendNode): StoredPlayer {
  return {
    id: node.id as string,
    name: node.name as string,
    avatar: fromMaybe(node.avatar as BendNode, (v) => v as string),
    joinedAt: fromTs(node.joined_at as BendNode),
    lastSeenAt: fromMaybe(node.last_seen_at as BendNode, (v) => fromTs(v as BendNode)),
  };
}

function toBendState(state: RoomState): BendNode {
  return {
    $: "RoomState",
    players: toBendList(state.players, toStoredPlayer),
    host_id: toMaybe(state.hostId, (s) => s),
    last_host_id: toMaybe(state.lastHostId, (s) => s),
    round_host_id: toMaybe(state.roundHostId, (s) => s),
    phase: toPhase(state.phase),
    pack_id: toMaybe(state.packId, (s) => s),
    order: toBendList(state.order, (s) => s),
    order_index: toMaybe(state.orderIndex, (n) => n >>> 0),
    found: toBendList(state.found, (s) => s),
    heat: toBendKV(state.heat, (n) => n >>> 0),
    tallies: toBendKV(state.tallies, toTally),
    found_by: toBendKV(state.foundBy, (s) => s),
    lobby_votes: toBendList(state.lobbyVotes, (s) => s),
    pack_votes: toBendKV(state.packVotes, (s) => s),
    pack_vote_deadline: toMaybe(state.packVoteDeadline, toTs),
    chosen_pack_id: toMaybe(state.chosenPackId, (s) => s),
    hints_enabled: state.hintsEnabled,
    target_started_at: toMaybe(state.targetStartedAt, toTs),
    config: toCoreConfig(state.config),
    teams: toBendKV(state.teams, toTeamId),
    deadline_at: toMaybe(state.deadlineAt, toTs),
    end_reason: toMaybe(state.endReason, toEndReason),
    blitz_streak: state.blitzStreak >>> 0,
    wheel_seed: toMaybe(state.wheelSeed, (n) => n >>> 0),
    started_at: toMaybe(state.startedAt, toTs),
    rng_state: state.rngState >>> 0,
  };
}

function fromBendState(node: BendNode): RoomState {
  return {
    players: fromBendList(node.players as BendNode, (v) => fromStoredPlayer(v as BendNode)),
    hostId: fromMaybe(node.host_id as BendNode, (v) => v as string),
    lastHostId: fromMaybe(node.last_host_id as BendNode, (v) => v as string),
    roundHostId: fromMaybe(node.round_host_id as BendNode, (v) => v as string),
    phase: fromPhase(node.phase as BendNode),
    packId: fromMaybe(node.pack_id as BendNode, (v) => v as string),
    order: fromBendList(node.order as BendNode, (v) => v as string),
    orderIndex: fromMaybe(node.order_index as BendNode, (v) => v as number),
    found: fromBendList(node.found as BendNode, (v) => v as string),
    heat: fromBendKV(node.heat as BendNode, (v) => v as number),
    tallies: fromBendKV(node.tallies as BendNode, (v) => fromTally(v as BendNode)),
    foundBy: fromBendKV(node.found_by as BendNode, (v) => v as string),
    lobbyVotes: fromBendList(node.lobby_votes as BendNode, (v) => v as string),
    packVotes: fromBendKV(node.pack_votes as BendNode, (v) => v as string),
    packVoteDeadline: fromMaybe(node.pack_vote_deadline as BendNode, (v) => fromTs(v as BendNode)),
    chosenPackId: fromMaybe(node.chosen_pack_id as BendNode, (v) => v as string),
    hintsEnabled: Boolean(node.hints_enabled),
    targetStartedAt: fromMaybe(node.target_started_at as BendNode, (v) => fromTs(v as BendNode)),
    config: fromCoreConfig(node.config as BendNode),
    teams: fromBendKV(node.teams as BendNode, (v) => fromTeamId(v as BendNode)),
    deadlineAt: fromMaybe(node.deadline_at as BendNode, (v) => fromTs(v as BendNode)),
    endReason: fromMaybe(node.end_reason as BendNode, (v) => fromEndReason(v as BendNode)),
    blitzStreak: node.blitz_streak as number,
    wheelSeed: fromMaybe(node.wheel_seed as BendNode, (v) => v as number),
    startedAt: fromMaybe(node.started_at as BendNode, (v) => fromTs(v as BendNode)),
    rngState: (node.rng_state as number) >>> 0,
  };
}

function toBendEnv(env: CoreEnv): BendNode {
  return {
    $: "CoreEnv",
    now_ms: toTs(env.nowMs),
    valid_pack_ids: toBendList(env.validPackIds, (s) => s),
    pack_feature_ids: toMaybe(env.packFeatureIds, (tbl) =>
      toBendKV(tbl, (ids) => toBendList(ids, (s) => s)),
    ),
  };
}

function toLockoutInput(lockoutMs: number | null): BendNode {
  if (lockoutMs === null) return { $: "LockNone" };
  if (!Number.isFinite(lockoutMs) || lockoutMs <= 0 || lockoutMs > 5_000) {
    return { $: "LockInvalid" };
  }
  return { $: "LockMs", ms: Math.round(lockoutMs) >>> 0 };
}

function toAdvanceIndex(index: number): BendNode {
  if (!Number.isInteger(index)) return { $: "AdvInvalid" };
  if (index < 0) return { $: "AdvNeg" };
  if (index > 0xffffffff) return { $: "AdvTooBig" };
  return { $: "AdvU32", val: index >>> 0 };
}

function toBendCommand(cmd: RoomCommand): BendNode {
  switch (cmd.type) {
    case "Join":
      return {
        $: "CmdJoin",
        player_id: cmd.playerId,
        name: cmd.name,
        avatar: toMaybe(cmd.avatar, (s) => s),
        room_id: toMaybe(cmd.roomId, (s) => s),
      };
    case "Leave":
      return {
        $: "CmdLeave",
        player_id: cmd.playerId,
        room_id: toMaybe(cmd.roomId, (s) => s),
      };
    case "Start":
      return {
        $: "CmdStart",
        sender_id: cmd.senderId,
        pack_id: cmd.packId,
        order: toBendList(cmd.order, (s) => s),
        hints: toMaybe(cmd.hints, (b) => b),
        config: toMaybe(cmd.config, toConfigPatch),
      };
    case "Guess":
      return { $: "CmdGuess", sender_id: cmd.senderId, feature_id: cmd.featureId };
    case "Verdict":
      return {
        $: "CmdVerdict",
        sender_id: cmd.senderId,
        outcome: {
          $: "CoreGuessOutcomeInput",
          feature_id: cmd.outcome.featureId,
          by_player: cmd.outcome.byPlayer,
          correct: cmd.outcome.correct,
          remaining: cmd.outcome.remaining >>> 0,
          lockout_ms: toLockoutInput(cmd.outcome.lockoutMs),
        },
      };
    case "Advance":
      return {
        $: "CmdAdvance",
        sender_id: cmd.senderId,
        index: toAdvanceIndex(cmd.index),
      };
    case "Win":
      return {
        $: "CmdWin",
        sender_id: cmd.senderId,
        seconds: toSignedTs(cmd.seconds),
        guesses: cmd.guesses >>> 0,
        room_id: toMaybe(cmd.roomId, (s) => s),
      };
    case "Lobby":
      return { $: "CmdLobby", sender_id: cmd.senderId };
    case "VoteLobby":
      return { $: "CmdVoteLobby", sender_id: cmd.senderId };
    case "PackVote":
      return {
        $: "CmdPackVote",
        sender_id: cmd.senderId,
        pack_id: cmd.packId,
        room_id: toMaybe(cmd.roomId, (s) => s),
      };
    case "PackVoteResolve":
      return { $: "CmdPackVoteResolve", room_id: toMaybe(cmd.roomId, (s) => s) };
    case "SetConfig":
      return { $: "CmdSetConfig", sender_id: cmd.senderId, config: toConfigPatch(cmd.config) };
    case "SetTeam":
      return {
        $: "CmdSetTeam",
        sender_id: cmd.senderId,
        team: cmd.team,
        target_player_id: toMaybe(cmd.targetPlayerId, (s) => s),
      };
    case "BalanceTeams":
      return { $: "CmdBalanceTeams", sender_id: cmd.senderId };
    case "BlitzTimeout":
      return { $: "CmdBlitzTimeout", room_id: toMaybe(cmd.roomId, (s) => s) };
    case "ReconcileGhosts":
      return {
        $: "CmdReconcileGhosts",
        live_player_ids: toBendList(cmd.livePlayerIds, (s) => s),
        room_id: toMaybe(cmd.roomId, (s) => s),
      };
    case "TimerFired":
      return {
        $: "CmdTimerFired",
        timer_id: toMaybe(cmd.timerId, toTimerId),
        live_player_ids: toMaybe(cmd.livePlayerIds, (ids) => toBendList(ids, (s) => s)),
        room_id: toMaybe(cmd.roomId, (s) => s),
      };
  }
}

function fromCoreGuessOutcome(node: BendNode): CoreGuessOutcome {
  return {
    featureId: node.feature_id as string,
    byPlayer: node.by_player as string,
    correct: Boolean(node.correct),
    remaining: node.remaining as number,
    deadlineAt: fromMaybe(node.deadline_at as BendNode, (v) => fromTs(v as BendNode)),
    timeDeltaMs: fromMaybe(node.time_delta_ms as BendNode, (v) => fromSignedU32(v as BendNode)),
    lockoutMs: fromMaybe(node.lockout_ms as BendNode, (v) => v as number),
  };
}

function fromWireGuessOutcome(node: BendNode): GuessOutcome {
  const out: GuessOutcome = {
    featureId: node.feature_id as string,
    byPlayer: node.by_player as string,
    correct: Boolean(node.correct),
    remaining: node.remaining as number,
  };
  if (Boolean(node.has_time_delta)) {
    out.deadlineAt = fromMaybe(node.deadline_at as BendNode, (v) => fromTs(v as BendNode));
    const td = fromMaybe(node.time_delta_ms as BendNode, (v) => fromSignedU32(v as BendNode));
    if (td !== null) out.timeDeltaMs = td;
  }
  const lockout = fromMaybe(node.lockout_ms as BendNode, (v) => v as number);
  if (lockout !== null) out.lockoutMs = lockout;
  return out;
}

function fromBendSnapshot(node: BendNode): RoomSnapshot {
  const players = fromBendList(node.players as BendNode, (v) => {
    const p = v as BendNode;
    const avatar = fromMaybe(p.avatar as BendNode, (a) => a as string);
    return avatar !== null
      ? { id: p.id as string, name: p.name as string, avatar }
      : { id: p.id as string, name: p.name as string };
  });
  const order = fromMaybe(node.order as BendNode, (v) =>
    fromBendList(v as BendNode, (s) => s as string),
  );
  const lobbyVotes = fromBendList(node.lobby_votes as BendNode, (s) => s as string);
  const packVotes = fromBendKV(node.pack_votes as BendNode, (s) => s as string);
  const packVoteKeys = Object.keys(packVotes);
  const packVoteDeadline = fromMaybe(node.pack_vote_deadline as BendNode, (v) => fromTs(v as BendNode));
  const chosenPackId = fromMaybe(node.chosen_pack_id as BendNode, (s) => s as string);
  const phase = fromPhase(node.phase as BendNode);
  const wheelSeed = fromMaybe(node.wheel_seed as BendNode, (n) => n as number);
  const endReason = fromMaybe(node.end_reason as BendNode, (r) => fromEndReason(r as BendNode));

  return {
    hostId: fromMaybe(node.host_id as BendNode, (s) => s as string),
    players,
    phase,
    packId: fromMaybe(node.pack_id as BendNode, (s) => s as string),
    ...(order !== null ? { order } : {}),
    orderIndex: fromMaybe(node.order_index as BendNode, (n) => n as number),
    found: fromBendList(node.found as BendNode, (s) => s as string),
    heat: fromBendKV(node.heat as BendNode, (n) => n as number),
    tallies: fromBendKV(node.tallies as BendNode, (t) => fromTally(t as BendNode)),
    foundBy: fromBendKV(node.found_by as BendNode, (s) => s as string),
    ...(lobbyVotes.length > 0 ? { lobbyVotes } : {}),
    ...(packVoteKeys.length > 0 ? { packVotes } : {}),
    ...(packVoteDeadline !== null && chosenPackId === null ? { packVoteDeadline } : {}),
    ...(chosenPackId !== null ? { chosenPackId } : {}),
    hintsEnabled: Boolean(node.hints_enabled),
    ...(wheelSeed !== null && phase === "victory" ? { wheelSeed } : {}),
    target: fromMaybe(node.target as BendNode, (s) => s as string),
    startedAt: fromMaybe(node.started_at as BendNode, (v) => fromTs(v as BendNode)),
    targetStartedAt: fromMaybe(node.target_started_at as BendNode, (v) => fromTs(v as BendNode)),
    serverNow: fromTs(node.server_now as BendNode),
    config: toWireConfig(fromCoreConfig(node.config as BendNode)),
    teams: fromBendKV(node.teams as BendNode, (t) => fromTeamId(t as BendNode)),
    deadlineAt: fromMaybe(node.deadline_at as BendNode, (v) => fromTs(v as BendNode)),
    ...(endReason !== null ? { endReason } : {}),
  };
}

function toCoreConfigFromWire(raw: unknown, fallbackHints: boolean): CoreRoundConfig {
  const wire = sanitizeRoundConfig(
    raw ?? { mode: "coop", timer: "stopwatch", hints: fallbackHints },
    { ...DEFAULT_ROUND_CONFIG, hints: fallbackHints },
  );
  return {
    mode: wire.mode,
    timer: wire.timer,
    timeLimitSec: typeof wire.timeLimitSec === "number" ? wire.timeLimitSec : null,
    hints: wire.hints,
    strikes: typeof wire.strikes === "number" ? wire.strikes : null,
    modifier: wire.modifier ?? null,
  };
}

function toBendSnapshot(snapshot: RoomSnapshot): BendNode {
  const hintsEnabled = snapshot.hintsEnabled ?? true;
  const config = toCoreConfigFromWire(snapshot.config, hintsEnabled);
  return {
    $: "RoomSnapshotData",
    host_id: toMaybe(snapshot.hostId, (s) => s),
    players: toBendList(snapshot.players, (p) => ({
      $: "WireSnapshotPlayer",
      id: p.id,
      name: p.name,
      avatar: toMaybe(typeof p.avatar === "string" ? p.avatar : null, (s) => s),
    })),
    phase: toPhase(snapshot.phase),
    pack_id: toMaybe(snapshot.packId, (s) => s),
    order: snapshot.order ? some(toBendList(snapshot.order, (s) => s)) : NONE,
    order_index: toMaybe(snapshot.orderIndex, (n) => n >>> 0),
    found: toBendList(snapshot.found, (s) => s),
    heat: toBendKV(snapshot.heat ?? {}, (n) => n >>> 0),
    tallies: toBendKV(snapshot.tallies ?? {}, toTally),
    found_by: toBendKV(snapshot.foundBy ?? {}, (s) => s),
    lobby_votes: toBendList(snapshot.lobbyVotes ?? [], (s) => s),
    pack_votes: toBendKV(snapshot.packVotes ?? {}, (s) => s),
    pack_vote_deadline: toMaybe(snapshot.packVoteDeadline ?? null, toTs),
    chosen_pack_id: toMaybe(snapshot.chosenPackId ?? null, (s) => s),
    hints_enabled: hintsEnabled,
    wheel_seed: toMaybe(snapshot.wheelSeed ?? null, (n) => n >>> 0),
    target: toMaybe(snapshot.target, (s) => s),
    started_at: toMaybe(snapshot.startedAt, toTs),
    target_started_at: toMaybe(snapshot.targetStartedAt ?? null, toTs),
    server_now: toTs(snapshot.serverNow ?? 0),
    config: toCoreConfig(config),
    teams: toBendKV(snapshot.teams ?? {}, toTeamId),
    deadline_at: toMaybe(snapshot.deadlineAt ?? null, toTs),
    end_reason: toMaybe(snapshot.endReason ?? null, toEndReason),
  };
}

function fromLogData(node: BendNode): Record<string, JsonValue> {
  const roomId = fromMaybe(node.room_id as BendNode, (s) => s as string);
  switch (node.$) {
    case "LogPlayerJoin": {
      const data: Record<string, JsonValue> = {
        playerId: node.player_id as string,
        name: node.name as string,
      };
      if (roomId !== null) data.roomId = roomId;
      return data;
    }
    case "LogPlayerLeave": {
      const data: Record<string, JsonValue> = {
        playerId: node.player_id as string,
        name: node.name as string,
        secondsPlayed: fromSignedTs(node.seconds_played as BendNode),
      };
      if (roomId !== null) data.roomId = roomId;
      return data;
    }
    case "LogPackChosen": {
      const data: Record<string, JsonValue> = {
        packId: node.pack_id as string,
        tickets: node.tickets as number,
      };
      if (roomId !== null) data.roomId = roomId;
      return data;
    }
    case "LogRoundTimeout": {
      const data: Record<string, JsonValue> = {
        packId: fromMaybe(node.pack_id as BendNode, (s) => s as string),
        seconds: fromSignedTs(node.seconds as BendNode),
        guesses: node.guesses as number,
        reason: "timeout",
      };
      if (roomId !== null) data.roomId = roomId;
      return data;
    }
    case "LogRoundCleared": {
      const players = fromBendList(node.players as BendNode, (v) => {
        const r = v as BendNode;
        return {
          name: r.name as string,
          correct: r.correct as number,
          misses: r.misses as number,
        };
      });
      const data: Record<string, JsonValue> = {
        packId: fromMaybe(node.pack_id as BendNode, (s) => s as string),
        seconds: fromSignedTs(node.seconds as BendNode),
        guesses: node.guesses as number,
        players,
      };
      if (roomId !== null) data.roomId = roomId;
      return data;
    }
    default:
      return {};
  }
}

function fromServerMsg(node: BendNode): ServerMessage {
  switch (node.$) {
    case "MsgWelcome":
      return {
        t: "welcome",
        you: node.you as string,
        snapshot: fromBendSnapshot(node.snapshot as BendNode),
      };
    case "MsgSnapshot":
      return { t: "snapshot", snapshot: fromBendSnapshot(node.snapshot as BendNode) };
    case "MsgHost":
      return { t: "host", hostId: node.host_id as string };
    case "MsgGuess":
      return {
        t: "guess",
        featureId: node.feature_id as string,
        byPlayer: node.by_player as string,
      };
    case "MsgVerdict":
      return { t: "verdict", outcome: fromWireGuessOutcome(node.outcome as BendNode) };
    case "MsgWin":
      return {
        t: "win",
        seconds: fromSignedTs(node.seconds as BendNode),
        guesses: node.guesses as number,
        wheelSeed: node.wheel_seed as number,
        reason: fromEndReason(node.reason as BendNode),
        foundCount: node.found_count as number,
      };
    case "MsgRejected":
      return { t: "rejected", reason: node.reason as string };
    default:
      throw new Error(`Unknown Bend ServerMsg tag: ${node.$}`);
  }
}

function fromBendEvent(node: BendNode): RoomEvent {
  switch (node.$) {
    case "EvtPlayerJoined":
      return {
        type: "PlayerJoined",
        playerId: node.player_id as string,
        name: node.name as string,
        returning: Boolean(node.returning),
      };
    case "EvtPlayerLeft":
      return {
        type: "PlayerLeft",
        playerId: node.player_id as string,
        name: node.name as string,
        secondsPlayed: fromSignedTs(node.seconds_played as BendNode),
      };
    case "EvtHostChanged":
      return { type: "HostChanged", hostId: fromMaybe(node.host_id as BendNode, (s) => s as string) };
    case "EvtPackChosen":
      return { type: "PackChosen", packId: node.pack_id as string, tickets: node.tickets as number };
    case "EvtRoundStarted":
      return {
        type: "RoundStarted",
        packId: node.pack_id as string,
        orderLength: node.order_length as number,
        mode: fromGameMode(node.mode as BendNode),
        timer: fromTimerMode(node.timer as BendNode),
      };
    case "EvtGuessRelayed":
      return {
        type: "GuessRelayed",
        byPlayer: node.by_player as string,
        featureId: node.feature_id as string,
      };
    case "EvtVerdictRecorded":
      return {
        type: "VerdictRecorded",
        outcome: fromCoreGuessOutcome(node.outcome as BendNode),
        duplicate: Boolean(node.duplicate),
      };
    case "EvtTargetAdvanced":
      return { type: "TargetAdvanced", index: node.index as number };
    case "EvtRoundCompleted":
      return {
        type: "RoundCompleted",
        packId: fromMaybe(node.pack_id as BendNode, (s) => s as string),
        seconds: fromSignedTs(node.seconds as BendNode),
        guesses: node.guesses as number,
        reason: fromEndReason(node.reason as BendNode),
        wheelSeed: node.wheel_seed as number,
        foundCount: node.found_count as number,
      };
    case "EvtReturnedToLobby":
      return { type: "ReturnedToLobby" };
    case "EvtConfigUpdated":
      return { type: "ConfigUpdated", config: fromCoreConfig(node.config as BendNode) };
    case "EvtTeamsUpdated":
      return {
        type: "TeamsUpdated",
        teams: fromBendKV(node.teams as BendNode, (t) => fromTeamId(t as BendNode)),
      };
    case "EvtRoomEmptied":
      return { type: "RoomEmptied" };
    case "EvtRejected":
      return {
        type: "Rejected",
        toPlayerId: node.to_player_id as string,
        reason: node.reason as string,
      };
    default:
      throw new Error(`Unknown Bend RoomEvent tag: ${node.$}`);
  }
}

function fromBendEffect(node: BendNode): RoomEffect {
  switch (node.$) {
    case "EffSend":
      return {
        type: "Send",
        toPlayerId: node.to_player_id as string,
        message: fromServerMsg(node.message as BendNode),
      };
    case "EffBroadcast":
      return {
        type: "Broadcast",
        message: fromServerMsg(node.message as BendNode),
        exceptPlayerId: fromMaybe(node.except_player_id as BendNode, (s) => s as string),
      };
    case "EffPersist":
      return { type: "Persist" };
    case "EffTeardown":
      return { type: "Teardown" };
    case "EffScheduleTimer":
      return {
        type: "ScheduleTimer",
        id: fromTimerId(node.id as BendNode),
        atMs: fromTs(node.at_ms as BendNode),
        soonestOnly: Boolean(node.soonest_only),
      };
    case "EffCancelTimer":
      return { type: "CancelTimer", id: fromTimerId(node.id as BendNode) };
    case "EffLog":
      return {
        type: "Log",
        event: node.event as string,
        data: fromLogData(node.data as BendNode),
      };
    default:
      throw new Error(`Unknown Bend RoomEffect tag: ${node.$}`);
  }
}

function fromUIPlayerRow(node: BendNode): UIPlayerRow {
  return {
    id: node.id as string,
    name: node.name as string,
    avatar: fromMaybe(node.avatar as BendNode, (s) => s as string),
    isHost: Boolean(node.is_host),
    isYou: Boolean(node.is_you),
    team: fromMaybe(node.team as BendNode, (t) => fromTeamId(t as BendNode)),
    correct: node.correct as number,
    misses: node.misses as number,
    accuracyBps: node.accuracy_bps as number,
  };
}

function fromBendUIState(node: BendNode): UIState {
  const players = fromBendList(node.players as BendNode, (v) => fromUIPlayerRow(v as BendNode));
  const lobby = node.lobby as BendNode;
  const hud = node.hud as BendNode;
  const teamScores = node.team_scores as BendNode;
  const mapPatch = node.map_patch as BendNode;
  const stats = node.stats as BendNode;
  const teams = fromBendKV(lobby.teams as BendNode, (t) => fromTeamId(t as BendNode));
  const foundBy = fromBendKV(mapPatch.found_by as BendNode, (s) => s as string);

  return {
    phase: fromPhase(node.phase as BendNode),
    you: fromMaybe(node.you as BendNode, (s) => s as string),
    isHost: Boolean(node.is_host),
    hostId: fromMaybe(node.host_id as BendNode, (s) => s as string),
    players,
    lobby: {
      packVotes: fromBendKV(lobby.pack_votes as BendNode, (s) => s as string),
      packVoteDeadline: fromMaybe(lobby.pack_vote_deadline as BendNode, (v) => fromTs(v as BendNode)),
      chosenPackId: fromMaybe(lobby.chosen_pack_id as BendNode, (s) => s as string),
      config: fromCoreConfig(lobby.config as BendNode),
      teams,
    },
    hud: {
      packId: fromMaybe(hud.pack_id as BendNode, (s) => s as string),
      target: fromMaybe(hud.target as BendNode, (s) => s as string),
      foundCount: hud.found_count as number,
      orderLength: hud.order_length as number,
      elapsedSeconds: fromTs(hud.elapsed_seconds as BendNode),
      remainingSeconds: fromMaybe(hud.remaining_seconds as BendNode, (v) => fromTs(v as BendNode)),
      hintsEnabled: Boolean(hud.hints_enabled),
      lobbyVotes: fromBendList(hud.lobby_votes as BendNode, (s) => s as string),
      deadlineAt: fromMaybe(hud.deadline_at as BendNode, (v) => fromTs(v as BendNode)),
      endReason: fromMaybe(hud.end_reason as BendNode, (r) => fromEndReason(r as BendNode)),
      wheelSeed: fromMaybe(hud.wheel_seed as BendNode, (n) => n as number),
    },
    scoreboard: players,
    teamScores: {
      red: teamScores.red as number,
      blue: teamScores.blue as number,
    },
    banner: fromMaybe(node.banner as BendNode, (s) => s as string),
    mapPatch: {
      found: fromBendList(mapPatch.found as BendNode, (s) => s as string),
      heat: fromBendKV(mapPatch.heat as BendNode, (n) => n as number),
      foundBy,
      target: fromMaybe(mapPatch.target as BendNode, (s) => s as string),
      mode: fromGameMode(mapPatch.mode as BendNode),
      teams,
    },
    stats: {
      totalCorrect: stats.total_correct as number,
      totalMisses: stats.total_misses as number,
      accuracyBps: stats.accuracy_bps as number,
    },
  };
}

function cloneSortedTallies(raw: Readonly<Record<string, PlayerTally>> | undefined): Record<string, PlayerTally> {
  if (!raw) return {};
  const out: Record<string, PlayerTally> = {};
  for (const key of Object.keys(raw).sort()) {
    const t = raw[key]!;
    out[key] = { correct: t.correct, misses: t.misses };
  }
  return out;
}

function cloneSortedTeams(raw: Readonly<Record<string, TeamId>> | undefined): Record<string, TeamId> {
  if (!raw) return {};
  const out: Record<string, TeamId> = {};
  for (const key of Object.keys(raw).sort()) {
    const val = raw[key];
    if (val === "red" || val === "blue") {
      out[key] = val;
    }
  }
  return out;
}

export const bendGameCore: GameCore = {
  initialState(rngSeed: number): RoomState {
    return fromBendState(bendCore.initial_state(rngSeed >>> 0));
  },

  reduce(state: RoomState, command: RoomCommand, env: CoreEnv): ReduceResult {
    const res = bendCore.reduce(toBendState(state), toBendCommand(command), toBendEnv(env));
    return {
      state: fromBendState(res.state as BendNode),
      events: fromBendList(res.events as BendNode, (e) => fromBendEvent(e as BendNode)),
      effects: fromBendList(res.effects as BendNode, (e) => fromBendEffect(e as BendNode)),
    };
  },

  view(state: RoomState, playerId: string | null, nowMs: number): UIState {
    return fromBendUIState(
      bendCore.view(toBendState(state), toMaybe(playerId, (s) => s), toTs(nowMs)),
    );
  },

  encodeSnapshot(state: RoomState, nowMs: number, withOrder: boolean): RoomSnapshot {
    return fromBendSnapshot(bendCore.encode_snapshot(toBendState(state), toTs(nowMs), withOrder));
  },

  decodeSnapshot(snapshot: RoomSnapshot, priorOrder: readonly string[], rngSeed: number): RoomState {
    return fromBendState(
      bendCore.decode_snapshot(
        toBendSnapshot(snapshot),
        toBendList(priorOrder, (s) => s),
        rngSeed >>> 0,
      ),
    );
  },

  encodePersistedState(state: RoomState): string {
    return JSON.stringify(state);
  },

  decodePersistedState(raw: string | Record<string, unknown>, fallbackRngSeed: number): RoomState {
    const parsed = (typeof raw === "string" ? JSON.parse(raw) : raw) as Partial<
      Omit<RoomState, "players" | "config"> & {
        players?: readonly {
          id: string;
          name: string;
          avatar?: string | null;
          joinedAt?: number;
          lastSeenAt?: number | null;
        }[];
        config?: unknown;
      }
    >;
    const hintsEnabled = typeof parsed.hintsEnabled === "boolean" ? parsed.hintsEnabled : true;
    const config = toCoreConfigFromWire(parsed.config, hintsEnabled);
    const players: StoredPlayer[] = Array.isArray(parsed.players)
      ? parsed.players.map((p) => ({
          id: p.id,
          name: p.name,
          avatar: typeof p.avatar === "string" ? p.avatar : null,
          joinedAt: typeof p.joinedAt === "number" ? p.joinedAt : 0,
          lastSeenAt: typeof p.lastSeenAt === "number" ? p.lastSeenAt : null,
        }))
      : [];

    return {
      players,
      hostId: parsed.hostId ?? null,
      lastHostId: parsed.lastHostId ?? null,
      roundHostId: parsed.roundHostId ?? null,
      phase: parsed.phase ?? "lobby",
      packId: parsed.packId ?? null,
      order: Array.isArray(parsed.order) ? [...parsed.order] : [],
      orderIndex: parsed.orderIndex ?? null,
      found: Array.isArray(parsed.found) ? [...parsed.found] : [],
      heat: parsed.heat ? sortedRecord(parsed.heat) : {},
      tallies: cloneSortedTallies(parsed.tallies),
      foundBy: parsed.foundBy ? sortedRecord(parsed.foundBy) : {},
      lobbyVotes: Array.isArray(parsed.lobbyVotes) ? [...parsed.lobbyVotes] : [],
      packVotes: parsed.packVotes ? sortedRecord(parsed.packVotes) : {},
      packVoteDeadline: parsed.packVoteDeadline ?? null,
      chosenPackId: parsed.chosenPackId ?? null,
      hintsEnabled,
      targetStartedAt: parsed.targetStartedAt ?? null,
      config,
      teams: cloneSortedTeams(parsed.teams),
      deadlineAt: parsed.deadlineAt ?? null,
      endReason: parsed.endReason ?? null,
      blitzStreak: typeof parsed.blitzStreak === "number" ? parsed.blitzStreak : 0,
      wheelSeed: parsed.wheelSeed ?? null,
      startedAt: parsed.startedAt ?? null,
      rngState: typeof parsed.rngState === "number" ? parsed.rngState >>> 0 : fallbackRngSeed >>> 0,
    };
  },
};
