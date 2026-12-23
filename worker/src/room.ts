import { DurableObject } from "cloudflare:workers";
import {
  ALARM_INTERVAL_MS,
  MAX_PARTICIPANTS,
  bendGameCore,
  type CoreRoundConfigPatch,
  type GameCore,
  type RoomCommand,
  type RoomEffect,
  type RoomState,
} from "../../shared/core/index.ts";
import { PACK_FEATURE_IDS } from "../../shared/pack-feature-ids.ts";
import { PACK_IDS } from "../../shared/pack-manifest.ts";
import {
  CLOSE_HELLO_TIMEOUT,
  CLOSE_ROOM_FULL,
  PING_MESSAGE,
  PONG_MESSAGE,
  type ClientMessage,
  type ServerMessage,
} from "../../shared/protocol.ts";
import { BROKER_SINGLETON } from "./broker";
import type { Env } from "./env";
import { rejectUpgrade } from "./upgrade";

const HELLO_TIMEOUT_MS = 30_000;
// Every webSocketMessage on a hibernating DO is a billable request, and
// cursors are the bulk of live traffic. Clients lerp between updates, so
// ~6-7/s per player reads just as smoothly as 12/s at half the cost — this
// floor matches CURSOR_SEND_MS in mapView.ts so a forged client cannot send
// faster than a real one.
const CURSOR_MIN_INTERVAL_MS = 150;
// Cursor fan-out is O(seats²): the per-sender floor stretches with the
// roster so a full voice channel cannot multiply request volume quadratically.
const CURSOR_FLOOR_PER_SEAT_MS = 50;
// Non-cursor messages are player-paced; the bucket only exists so a hostile
// client cannot convert one socket into unbounded billable invocations.
const MESSAGE_BURST_LIMIT = 25;
const MESSAGE_BURST_WINDOW_MS = 1_000;

type SocketAttachment = { playerId: string };

export type GameRoomOptions = {
  now?: () => number;
  initialRngSeed?: number;
  core?: GameCore;
  packFeatureIds?: Readonly<Record<string, readonly string[]>> | null;
};

function randomUint32(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0]!;
}

function parseConfigPatch(raw: unknown): CoreRoundConfigPatch | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return null;
  }
  const src = raw as Record<string, unknown>;
  return {
    mode: typeof src.mode === "string" ? src.mode : null,
    timer: typeof src.timer === "string" ? src.timer : null,
    timeLimitSec:
      typeof src.timeLimitSec === "number" && Number.isFinite(src.timeLimitSec)
        ? src.timeLimitSec
        : null,
    hints: typeof src.hints === "boolean" ? src.hints : null,
    strikes:
      typeof src.strikes === "number" && Number.isFinite(src.strikes) ? src.strikes : null,
    clearStrikes: src.strikes === null,
    modifier: typeof src.modifier === "string" ? src.modifier : null,
  };
}

/**
 * Thin Cloudflare Durable Object shell around the single opaque `GameCore`
 * entrypoint (`shared/core/index.ts`). Owns WebSocket hibernation, ping/pong
 * auto-response, hello timeout, burst limiting, live 60fps cursor relay,
 * untrusted wire-frame validation, storage, alarms, and broker heartbeats.
 */
export class GameRoom extends DurableObject<Env> {
  private readonly roomId: string;
  private readonly now: () => number;
  private readonly initialRngSeed: number | undefined;
  private readonly core: GameCore;
  private readonly packFeatureIds: Readonly<Record<string, readonly string[]>> | null;
  private room: RoomState | null = null;
  private brokerBeatAt: number | undefined = undefined;
  private sockets = new Map<string, WebSocket>();
  private pending = new Map<WebSocket, number>();
  private lastCursorAt = new Map<string, number>();
  private msgBuckets = new Map<string, { windowStart: number; count: number }>();
  private ready: Promise<void> | null = null;

  constructor(ctx: DurableObjectState, env: Env, opts?: GameRoomOptions) {
    super(ctx, env);
    this.roomId = ctx.id.name ?? ctx.id.toString();
    this.now = opts?.now ?? (() => Date.now());
    this.initialRngSeed = opts?.initialRngSeed;
    this.core = opts?.core ?? bendGameCore;
    this.packFeatureIds = opts?.packFeatureIds === undefined ? PACK_FEATURE_IDS : opts.packFeatureIds;
    ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair(
        JSON.stringify(PING_MESSAGE),
        JSON.stringify(PONG_MESSAGE),
      ),
    );
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
      return Response.json({ error: "websocket required" }, { status: 426 });
    }
    await this.ensureReady();
    if (this.room === null) {
      const seed = this.initialRngSeed ?? randomUint32();
      this.room = this.core.initialState(seed);
      await this.persist();
    }

    const url = new URL(request.url);
    const playerId = url.searchParams.get("player") || crypto.randomUUID();
    const returning = this.room.players.some((p) => p.id === playerId);
    if (!returning && this.room.players.length >= MAX_PARTICIPANTS) {
      return rejectUpgrade("room-full", CLOSE_ROOM_FULL);
    }

    const pair = new WebSocketPair();
    const server = pair[1];
    server.serializeAttachment({ playerId } satisfies SocketAttachment);
    this.ctx.acceptWebSocket(server, [`player:${playerId}`, `room:${this.roomId}`]);
    this.pending.set(server, this.now());
    await this.armSoonestAlarm(HELLO_TIMEOUT_MS);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    await this.ensureReady();
    if (typeof raw !== "string") {
      this.sendTo(ws, { t: "rejected", reason: "binary unsupported" });
      return;
    }
    let message: ClientMessage;
    try {
      message = JSON.parse(raw) as ClientMessage;
    } catch {
      this.sendTo(ws, { t: "rejected", reason: "malformed json" });
      return;
    }
    if (typeof message?.t !== "string") {
      this.sendTo(ws, { t: "rejected", reason: "malformed message" });
      return;
    }

    const playerId = this.attachedPlayer(ws);
    if (playerId === null) {
      this.sendTo(ws, { t: "rejected", reason: "unidentified socket" });
      return;
    }
    if (message.t === "hello") {
      this.pending.delete(ws);
      this.sockets.set(playerId, ws);
      await this.dispatch({
        type: "Join",
        playerId,
        name: typeof message.name === "string" ? message.name : "",
        avatar: typeof message.avatar === "string" ? message.avatar : null,
        roomId: this.roomId,
      });
      return;
    }
    if (!this.room?.players.some((p) => p.id === playerId)) {
      this.sendTo(ws, { t: "rejected", reason: "hello required" });
      return;
    }
    if (this.exceedsMessageBudget(playerId)) {
      return;
    }

    // Live pointer positions bypass the deterministic core & trace logs entirely.
    if (message.t === "cursor") {
      this.relayCursor(ws, playerId, message.x, message.y);
      return;
    }

    switch (message.t) {
      case "guess":
        if (typeof message.featureId !== "string") {
          this.sendTo(ws, { t: "rejected", reason: "invalid guess" });
          break;
        }
        await this.dispatch({ type: "Guess", senderId: playerId, featureId: message.featureId });
        break;
      case "start": {
        const rawConfig = (message as { config?: unknown }).config;
        let configPatch: CoreRoundConfigPatch | null = null;
        if (rawConfig !== undefined) {
          configPatch = parseConfigPatch(rawConfig);
          if (configPatch === null) {
            this.sendTo(ws, { t: "rejected", reason: "invalid config" });
            break;
          }
        }
        if (
          typeof message.packId !== "string" ||
          !Array.isArray(message.order) ||
          message.order.some((id) => typeof id !== "string")
        ) {
          this.sendTo(ws, { t: "rejected", reason: "invalid start" });
          break;
        }
        await this.dispatch({
          type: "Start",
          senderId: playerId,
          packId: message.packId,
          order: message.order,
          hints: typeof message.hints === "boolean" ? message.hints : null,
          config: configPatch,
        });
        break;
      }
      case "set-config": {
        const configPatch = parseConfigPatch((message as { config?: unknown }).config);
        if (configPatch === null) {
          this.sendTo(ws, { t: "rejected", reason: "invalid config" });
          break;
        }
        await this.dispatch({
          type: "SetConfig",
          senderId: playerId,
          config: configPatch,
        });
        break;
      }
      case "set-team": {
        const rawTeam = (message as { team?: unknown }).team;
        const rawTarget = (message as { targetPlayerId?: unknown }).targetPlayerId;
        if (typeof rawTeam !== "string") {
          this.sendTo(ws, { t: "rejected", reason: "invalid team" });
          break;
        }
        await this.dispatch({
          type: "SetTeam",
          senderId: playerId,
          team: rawTeam,
          targetPlayerId: typeof rawTarget === "string" ? rawTarget : null,
        });
        break;
      }
      case "balance-teams":
        await this.dispatch({ type: "BalanceTeams", senderId: playerId });
        break;
      case "blitz-timeout":
        await this.dispatch({ type: "BlitzTimeout", roomId: this.roomId });
        break;
      case "verdict": {
        const rawOutcome = message.outcome as Record<string, unknown> | null | undefined;
        if (
          !rawOutcome ||
          typeof rawOutcome.featureId !== "string" ||
          typeof rawOutcome.byPlayer !== "string" ||
          typeof rawOutcome.correct !== "boolean"
        ) {
          this.sendTo(ws, { t: "rejected", reason: "invalid verdict" });
          break;
        }
        await this.dispatch({
          type: "Verdict",
          senderId: playerId,
          outcome: {
            featureId: rawOutcome.featureId,
            byPlayer: rawOutcome.byPlayer,
            correct: rawOutcome.correct,
            remaining:
              typeof rawOutcome.remaining === "number" && Number.isFinite(rawOutcome.remaining)
                ? rawOutcome.remaining
                : 0,
            lockoutMs:
              typeof rawOutcome.lockoutMs === "number" && Number.isFinite(rawOutcome.lockoutMs)
                ? rawOutcome.lockoutMs
                : null,
          },
        });
        break;
      }
      case "advance":
        if (typeof message.index !== "number" || !Number.isFinite(message.index)) {
          this.sendTo(ws, { t: "rejected", reason: "invalid advance" });
          break;
        }
        await this.dispatch({ type: "Advance", senderId: playerId, index: message.index });
        break;
      case "win":
        if (
          typeof message.seconds !== "number" ||
          !Number.isFinite(message.seconds) ||
          typeof message.guesses !== "number" ||
          !Number.isFinite(message.guesses)
        ) {
          this.sendTo(ws, { t: "rejected", reason: "invalid win" });
          break;
        }
        await this.dispatch({
          type: "Win",
          senderId: playerId,
          seconds: message.seconds,
          guesses: message.guesses,
          roomId: this.roomId,
        });
        break;
      case "lobby":
        await this.dispatch({ type: "Lobby", senderId: playerId });
        break;
      case "vote-lobby":
        await this.dispatch({ type: "VoteLobby", senderId: playerId });
        break;
      case "pack-vote":
        if (typeof message.packId !== "string") {
          this.sendTo(ws, { t: "rejected", reason: "invalid pack vote" });
          break;
        }
        await this.dispatch({
          type: "PackVote",
          senderId: playerId,
          packId: message.packId,
          roomId: this.roomId,
        });
        break;
      case "pack-vote-resolve":
        await this.dispatch({ type: "PackVoteResolve", roomId: this.roomId });
        break;
      default:
        this.sendTo(ws, { t: "rejected", reason: "unknown message" });
    }
  }

  private exceedsMessageBudget(playerId: string): boolean {
    const now = this.now();
    let bucket = this.msgBuckets.get(playerId);
    if (!bucket || now - bucket.windowStart >= MESSAGE_BURST_WINDOW_MS) {
      bucket = { windowStart: now, count: 0 };
      this.msgBuckets.set(playerId, bucket);
    }
    bucket.count += 1;
    return bucket.count > MESSAGE_BURST_LIMIT;
  }

  /** Live pointer positions are pure relay traffic: no storage, no reducer, sender excluded. */
  private relayCursor(sender: WebSocket, playerId: string, x: unknown, y: unknown): void {
    if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }
    if (this.ctx.getWebSockets().length <= 1) {
      return;
    }
    const now = this.now();
    const floor = Math.max(
      CURSOR_MIN_INTERVAL_MS,
      CURSOR_FLOOR_PER_SEAT_MS * (this.room?.players.length ?? 0),
    );
    if (now - (this.lastCursorAt.get(playerId) ?? 0) < floor) {
      return;
    }
    this.lastCursorAt.set(playerId, now);
    const encoded = JSON.stringify({
      t: "cursor",
      byPlayer: playerId,
      x,
      y,
    } satisfies ServerMessage);
    const versusActive = this.room?.phase === "playing" && this.room?.config.mode === "versus";
    const senderTeam = versusActive ? this.room?.teams[playerId] : undefined;
    for (const ws of this.ctx.getWebSockets()) {
      if (ws !== sender && ws.readyState === WebSocket.READY_STATE_OPEN) {
        if (versusActive && senderTeam) {
          const attached = ws.deserializeAttachment() as { playerId?: string } | null;
          const peerId = attached?.playerId ?? null;
          if (peerId && this.room && this.room.teams[peerId] !== senderTeam) continue;
        }
        ws.send(encoded);
      }
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    await this.ensureReady();
    const playerId = this.attachedPlayer(ws);
    this.pending.delete(ws);
    if (!playerId || this.sockets.get(playerId) !== ws) {
      return;
    }
    this.sockets.delete(playerId);
    this.lastCursorAt.delete(playerId);
    this.msgBuckets.delete(playerId);
    if (!this.room) {
      return;
    }
    await this.dispatch({ type: "Leave", playerId, roomId: this.roomId });
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }

  async alarm(): Promise<void> {
    await this.ensureReady();
    const now = this.now();
    for (const [ws, joinedAt] of this.pending) {
      if (now - joinedAt > HELLO_TIMEOUT_MS) {
        this.pending.delete(ws);
        ws.close(CLOSE_HELLO_TIMEOUT, "hello-timeout");
      }
    }
    if (this.ctx.getWebSockets().length === 0 || this.room === null || this.room.players.length === 0) {
      await this.teardown();
      return;
    }

    const livePlayerIds: string[] = [];
    for (const ws of this.ctx.getWebSockets()) {
      const attached = ws.deserializeAttachment() as SocketAttachment | null;
      if (attached && typeof attached.playerId === "string") {
        livePlayerIds.push(attached.playerId);
      }
    }

    await this.dispatch({
      type: "TimerFired",
      timerId: null,
      livePlayerIds,
      roomId: this.roomId,
    });
    if (!this.room) {
      return;
    }
    await this.heartbeatBroker();
    await this.scheduleAlarm();
  }

  private async dispatch(command: RoomCommand): Promise<void> {
    if (!this.room) {
      return;
    }
    const result = this.core.reduce(this.room, command, {
      nowMs: this.now(),
      validPackIds: PACK_IDS,
      packFeatureIds: this.packFeatureIds,
    });
    this.room = result.state;
    await this.applyEffects(result.effects);
  }

  private async applyEffects(effects: readonly RoomEffect[]): Promise<void> {
    for (const effect of effects) {
      switch (effect.type) {
        case "Persist":
          await this.persist();
          break;
        case "Teardown":
          await this.teardown();
          break;
        case "Send": {
          const ws = this.sockets.get(effect.toPlayerId);
          if (ws) {
            this.sendTo(ws, effect.message);
          }
          break;
        }
        case "Broadcast": {
          const except =
            effect.exceptPlayerId !== null ? this.sockets.get(effect.exceptPlayerId) : undefined;
          this.broadcast(effect.message, except);
          break;
        }
        case "ScheduleTimer":
          if (effect.soonestOnly) {
            await this.armSoonestAlarm(Math.max(0, effect.atMs - this.now()));
          } else {
            await this.ctx.storage.setAlarm(effect.atMs);
          }
          break;
        case "CancelTimer":
          break;
        case "Log":
          console.log(JSON.stringify({ event: effect.event, ...effect.data }));
          break;
      }
    }
  }

  private async ensureReady(): Promise<void> {
    this.ready ??= (async () => {
      const stored = (await this.ctx.storage.get<Record<string, unknown>>("room")) ?? null;
      this.room =
        stored === null
          ? null
          : this.core.decodePersistedState(stored, this.initialRngSeed ?? randomUint32());
      for (const ws of this.ctx.getWebSockets()) {
        const attached = ws.deserializeAttachment() as SocketAttachment | null;
        if (attached && typeof attached.playerId === "string") {
          this.sockets.set(attached.playerId, ws);
        }
      }
    })();
    return this.ready;
  }

  private attachedPlayer(ws: WebSocket): string | null {
    if (ws.deserializeAttachment) {
      const attached = ws.deserializeAttachment() as SocketAttachment | null;
      if (attached) {
        return attached.playerId;
      }
    }
    const tag = this.ctx.getTags(ws).find((t) => t.startsWith("player:"));
    return tag ? tag.slice("player:".length) : null;
  }

  private sendTo(ws: WebSocket, message: ServerMessage): void {
    if (ws.readyState === WebSocket.READY_STATE_OPEN) {
      ws.send(JSON.stringify(message));
    }
  }

  private broadcast(message: ServerMessage, except?: WebSocket): void {
    const encoded = JSON.stringify(message);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws !== except && ws.readyState === WebSocket.READY_STATE_OPEN) {
        ws.send(encoded);
      }
    }
  }

  private async scheduleAlarm(): Promise<void> {
    if ((await this.ctx.storage.getAlarm()) === null) {
      await this.ctx.storage.setAlarm(this.now() + ALARM_INTERVAL_MS);
    }
  }

  private async armSoonestAlarm(within: number): Promise<void> {
    const deadline = this.now() + within;
    const existing = await this.ctx.storage.getAlarm();
    if (existing === null || existing > deadline) {
      await this.ctx.storage.setAlarm(deadline);
    }
  }

  private async persist(): Promise<void> {
    await this.ctx.storage.put("room", this.room);
  }

  private async teardown(): Promise<void> {
    for (const ws of this.pending.keys()) {
      ws.close(CLOSE_HELLO_TIMEOUT, "room-closed");
    }
    this.pending.clear();
    this.lastCursorAt.clear();
    this.msgBuckets.clear();
    this.brokerBeatAt = undefined;
    await this.ctx.storage.deleteAll();
    await this.ctx.storage.deleteAlarm();
    this.room = null;
    this.ready = null;
    await this.releaseWithBroker();
  }

  private async heartbeatBroker(): Promise<void> {
    if (
      this.brokerBeatAt !== undefined &&
      this.now() - this.brokerBeatAt < ALARM_INTERVAL_MS * 0.75
    ) {
      return;
    }
    await this.brokerCall("heartbeat").catch(() => undefined);
    if (this.room) {
      this.brokerBeatAt = this.now();
    }
  }

  private async releaseWithBroker(): Promise<void> {
    await this.brokerCall("release").catch(() => undefined);
  }

  private brokerCall(action: "heartbeat" | "release"): Promise<Response> {
    const broker = this.env.BROKER.get(this.env.BROKER.idFromName(BROKER_SINGLETON));
    return broker.fetch(`https://broker/${action}`, {
      method: "POST",
      body: JSON.stringify({ roomId: this.roomId }),
    });
  }
}
