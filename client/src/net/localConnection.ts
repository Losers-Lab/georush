import type {
  ClientMessage,
  GuessOutcome,
  Phase,
  Player,
  RoomSnapshot,
  ServerMessage,
} from "../../../shared/protocol";
import type {
  RoundConfig,
} from "../../../shared/roundConfig";
import {
  DEFAULT_ROUND_CONFIG,
  computeBlitzDeltaMs,
  sanitizeRoundConfig,
} from "../../../shared/roundConfig.ts";
import { dispatchMessage, type Connection, type ConnectionHandlers } from "./connection";
import { randomSeed } from "../game/shuffle";

type LocalRoom = {
  players: Player[];
  hostId: string | null;
  phase: Phase;
  packId: string | null;
  order: string[];
  orderIndex: number | null;
  found: string[];
  heat: Record<string, number>;
  tallies: Record<string, { correct: number; misses: number }>;
  hintsEnabled: boolean;
  wheelSeed: number | null;
  startedAt: number | null;
  targetStartedAt: number | null;
  config: RoundConfig;
  deadlineAt: number | null;
  endReason: "cleared" | "timeout" | null;
  blitzStreak: number;
};

function emptyRoom(): LocalRoom {
  return { players: [], hostId: null, phase: "lobby", packId: null, order: [], orderIndex: null, found: [], heat: {}, tallies: {}, hintsEnabled: true, wheelSeed: null, startedAt: null, targetStartedAt: null, config: { ...DEFAULT_ROUND_CONFIG }, deadlineAt: null, endReason: null, blitzStreak: 0 };
}

/**
 * In-browser loopback that speaks the relay's exact message contract, so the
 * same game code runs solo (capacity-rejected, no Discord context, WS
 * failure) without a server. The single local player is always the host.
 */
export class LocalConnection implements Connection {
  readonly kind = "local" as const;

  private readonly handlers: ConnectionHandlers;
  private readonly playerId: string;
  private room: LocalRoom | null = emptyRoom();
  private outbox: ServerMessage[] = [];
  private closed = false;
  private blitzTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(handlers: ConnectionHandlers, name: string) {
    this.handlers = handlers;
    this.playerId = crypto.randomUUID();
    this.join(name.trim().slice(0, 32) || "Player");
  }

  send(message: ClientMessage): void {
    if (this.closed) {
      return;
    }
    switch (message.t) {
      case "hello":
        this.rename(message.name);
        break;
      case "ping":
        this.enqueue({ t: "pong" });
        break;
      case "start":
        this.start(message.packId, message.order, message.hints, (message as { config?: Partial<RoundConfig> }).config);
        break;
      case "guess":
        if (this.hasJoined()) {
          this.enqueue({ t: "guess", featureId: message.featureId, byPlayer: this.playerId });
        }
        break;
      // Solo play has nobody to show a pointer to.
      case "cursor":
        break;
      case "verdict":
        this.verdict(message.outcome);
        break;
      case "advance":
        this.advance(message.index);
        break;
      case "win":
        this.win(message.seconds, message.guesses);
        break;
      case "lobby":
        this.backToLobby();
        break;
      // Solo: the lone seat is instantly unanimous.
      case "vote-lobby":
        this.backToLobby();
        break;
      // Solo has Start and the dice button; nominations are a crowd feature.
      case "pack-vote":
      case "pack-vote-resolve":
        break;
      case "set-config":
        this.setConfig(message.config);
        break;
      // Solo is always co-op: there is no split board to skip on.
      case "skip":
        break;
      case "blitz-timeout":
        this.resolveTimeoutIfDue();
        break;
      case "set-team":
      case "balance-teams":
        break;
    }
  }

  close(): void {
    this.closed = true;
    this.outbox = [];
    if (this.blitzTimer !== null) {
      clearTimeout(this.blitzTimer);
      this.blitzTimer = null;
    }
    this.room = null;
  }

  private join(name: string): void {
    const room = this.room!;
    const player: Player = { id: this.playerId, name };
    room.players.push(player);
    room.hostId = player.id;
    this.enqueue({ t: "welcome", you: this.playerId, snapshot: this.snapshot() });
    this.enqueue({ t: "host", hostId: room.hostId });
    this.enqueue({ t: "snapshot", snapshot: this.snapshot() });
  }

  private rename(rawName: string): void {
    const player = this.room?.players.find((p) => p.id === this.playerId);
    if (!player) {
      return;
    }
    player.name = rawName.trim().slice(0, 32) || "Player";
    this.enqueue({ t: "snapshot", snapshot: this.snapshot() });
  }

  private setConfig(raw: unknown): void {
    if (!this.requireHost()) return;
    const room = this.room!;
    if (room.phase !== "lobby" || typeof raw !== "object" || raw === null) return;
    const merged = sanitizeRoundConfig({ ...room.config, ...(raw as Partial<RoundConfig>) }, room.config);
    merged.mode = "coop";
    room.config = merged;
    room.hintsEnabled = merged.hints;
    this.enqueue({ t: "snapshot", snapshot: this.snapshot() });
  }

  private start(packId: unknown, order: unknown, hints: unknown, rawConfig?: unknown): void {
    if (!this.requireHost()) {
      return;
    }
    if (
      typeof packId !== "string" ||
      !packId ||
      !Array.isArray(order) ||
      order.length === 0 ||
      order.some((id) => typeof id !== "string" || !id)
    ) {
      this.reject("invalid start");
      return;
    }
    const sequence = order as string[];
    if (new Set(sequence).size !== sequence.length) {
      this.reject("duplicate order entries");
      return;
    }
    const room = this.room!;
    if (rawConfig !== undefined && (typeof rawConfig !== "object" || rawConfig === null)) {
      this.reject("invalid config");
      return;
    }
    if (rawConfig !== undefined) {
      const merged = sanitizeRoundConfig({ ...room.config, ...(rawConfig as Partial<RoundConfig>) }, room.config);
      merged.mode = "coop";
      room.config = merged;
      room.hintsEnabled = merged.hints;
    } else {
      room.config.hints = hints !== false;
      room.hintsEnabled = room.config.hints;
    }
    room.phase = "playing";
    room.packId = packId;
    room.order = sequence;
    room.orderIndex = 0;
    room.found = [];
    room.heat = {};
    room.tallies = {};
    room.startedAt = Date.now();
    room.targetStartedAt = room.startedAt;
    room.endReason = null;
    room.blitzStreak = 0;
    if (room.config.timer === "blitz") {
      room.deadlineAt = room.startedAt + (room.config.timeLimitSec ?? 60) * 1000;
      this.scheduleBlitz();
    } else {
      room.deadlineAt = null;
    }
    this.enqueue({ t: "snapshot", snapshot: this.snapshot() });
  }

  private verdict(outcome: GuessOutcome): void {
    if (!this.requireHost()) {
      return;
    }
    const room = this.room!;
    if (room.phase !== "playing") return;
    if (room.deadlineAt !== null && Date.now() >= room.deadlineAt) {
      this.endByTimeout();
      return;
    }
    if (!room.players.some((p) => p.id === outcome.byPlayer)) {
      this.reject("unknown player");
      return;
    }
    const tally = room.tallies[outcome.byPlayer] ?? { correct: 0, misses: 0 };
    if (outcome.correct) {
      if (!room.found.includes(outcome.featureId)) {
        room.found.push(outcome.featureId);
        tally.correct += 1;
      }
    } else {
      tally.misses += 1;
      const target = room.orderIndex !== null ? room.order[room.orderIndex] : null;
      if (target !== null) {
        room.heat[target] = (room.heat[target] ?? 0) + 1;
      }
    }
    room.tallies[outcome.byPlayer] = tally;
    let timeDeltaMs: number | undefined;
    if (room.config.timer === "blitz" && room.deadlineAt !== null) {
      room.blitzStreak = outcome.correct ? room.blitzStreak + 1 : 0;
      timeDeltaMs = computeBlitzDeltaMs(outcome.correct, room.blitzStreak);
      const capMs = Math.max((room.config.timeLimitSec ?? 60) * 1000 * 2, 180_000);
      room.deadlineAt = Math.min(Date.now() + capMs, room.deadlineAt + timeDeltaMs);
      this.scheduleBlitz();
    }
    const verified: GuessOutcome = {
      featureId: outcome.featureId,
      byPlayer: outcome.byPlayer,
      correct: outcome.correct,
      remaining: Math.max(0, room.order.length - room.found.length),
      ...(timeDeltaMs !== undefined ? { deadlineAt: room.deadlineAt, timeDeltaMs } : {}),
      ...(typeof outcome.lockoutMs === "number" && Number.isFinite(outcome.lockoutMs) && outcome.lockoutMs > 0
        ? { lockoutMs: Math.min(5_000, Math.round(outcome.lockoutMs)) }
        : {}),
    };
    this.enqueue({ t: "verdict", outcome: verified });
    if (room.config.timer === "blitz" && room.deadlineAt !== null && room.deadlineAt <= Date.now()) {
      this.endByTimeout();
    }
  }

  private resolveTimeoutIfDue(): void {
    const room = this.room;
    if (!room || room.phase !== "playing" || room.deadlineAt === null) return;
    if (Date.now() < room.deadlineAt) {
      this.scheduleBlitz();
      return;
    }
    this.endByTimeout();
  }

  private scheduleBlitz(): void {
    if (this.blitzTimer !== null) {
      clearTimeout(this.blitzTimer);
      this.blitzTimer = null;
    }
    const room = this.room;
    if (!room || room.phase !== "playing" || room.deadlineAt === null) return;
    const delay = Math.max(0, room.deadlineAt - Date.now());
    this.blitzTimer = setTimeout(() => {
      this.blitzTimer = null;
      this.resolveTimeoutIfDue();
    }, delay);
  }

  private endByTimeout(): void {
    const room = this.room!;
    if (room.phase !== "playing" || room.deadlineAt === null) return;
    room.phase = "victory";
    room.endReason = "timeout";
    room.deadlineAt = null;
    room.wheelSeed = randomSeed();
    if (this.blitzTimer !== null) {
      clearTimeout(this.blitzTimer);
      this.blitzTimer = null;
    }
    const stampedSeconds = room.startedAt !== null ? Math.round((Date.now() - room.startedAt) / 1000) : 0;
    const guesses = Object.values(room.tallies).reduce((s, t) => s + t.correct + t.misses, 0);
    this.enqueue({
      t: "win",
      seconds: stampedSeconds,
      guesses,
      wheelSeed: room.wheelSeed,
      reason: "timeout",
      foundCount: room.found.length,
    });
  }

  private advance(index: number): void {
    if (!this.requireHost()) {
      return;
    }
    const room = this.room!;
    const current = room.orderIndex ?? -1;
    if (typeof index !== "number" || !Number.isInteger(index)) {
      this.reject("invalid advance");
      return;
    }
    if (index <= current) {
      return;
    }
    if (index >= room.order.length) {
      this.reject("invalid advance");
      return;
    }
    room.orderIndex = index;
    room.targetStartedAt = Date.now();
    this.enqueue({ t: "snapshot", snapshot: this.snapshot() });
  }

  private win(seconds: number, guesses: number): void {
    if (!this.requireHost()) {
      return;
    }
    const room = this.room!;
    if (typeof seconds !== "number" || typeof guesses !== "number") {
      this.reject("invalid win");
      return;
    }
    if (room.phase !== "playing" || room.startedAt === null || room.found.length < room.order.length) {
      this.reject("win not earned");
      return;
    }
    // Mirror the relay: the clock owner restamps finish time rather than
    // trusting the hosting client.
    const stampedSeconds = Math.round((Date.now() - room.startedAt) / 1000);
    room.phase = "victory";
    room.endReason = "cleared";
    room.deadlineAt = null;
    if (this.blitzTimer !== null) {
      clearTimeout(this.blitzTimer);
      this.blitzTimer = null;
    }
    room.wheelSeed = randomSeed();
    this.enqueue({
      t: "win",
      seconds: stampedSeconds,
      guesses,
      wheelSeed: room.wheelSeed,
      reason: "cleared",
      foundCount: room.found.length,
    });
  }

  /** Mirrors the relay: clear the round and reopen the map picker. */
  private backToLobby(): void {
    if (!this.requireHost()) {
      return;
    }
    const room = this.room!;
    if (room.phase === "lobby") {
      return;
    }
    if (this.blitzTimer !== null) {
      clearTimeout(this.blitzTimer);
      this.blitzTimer = null;
    }
    room.phase = "lobby";
    room.orderIndex = null;
    room.found = [];
    room.heat = {};
    room.tallies = {};
    room.startedAt = null;
    room.targetStartedAt = null;
    room.wheelSeed = null;
    room.deadlineAt = null;
    room.endReason = null;
    room.blitzStreak = 0;
    this.enqueue({ t: "snapshot", snapshot: this.snapshot() });
  }

  private requireHost(): boolean {
    return this.room?.hostId === this.playerId;
  }

  private hasJoined(): boolean {
    return this.room?.players.some((p) => p.id === this.playerId) ?? false;
  }

  private reject(reason: string): void {
    this.enqueue({ t: "rejected", reason });
  }

  private snapshot(): RoomSnapshot {
    const room = this.room!;
    return {
      hostId: room.hostId,
      players: room.players.map(({ id, name }) => ({ id, name })),
      phase: room.phase,
      packId: room.packId,
      order: [...room.order],
      orderIndex: room.orderIndex,
      found: [...room.found],
      heat: { ...room.heat },
      tallies: Object.fromEntries(Object.entries(room.tallies).map(([id, t]) => [id, { ...t }])),
      hintsEnabled: room.hintsEnabled,
      ...(room.wheelSeed !== null && room.phase === "victory" ? { wheelSeed: room.wheelSeed } : {}),
      target: room.orderIndex !== null ? (room.order[room.orderIndex] ?? null) : null,
      startedAt: room.startedAt,
      targetStartedAt: room.targetStartedAt,
      serverNow: Date.now(),
      config: { ...room.config },
      teams: {},
      deadlineAt: room.deadlineAt,
      ...(room.endReason !== null ? { endReason: room.endReason } : {}),
    };
  }

  private enqueue(message: ServerMessage): void {
    if (this.closed) {
      return;
    }
    this.outbox.push(message);
    queueMicrotask(() => this.drain());
  }

  private drain(): void {
    if (this.closed) {
      return;
    }
    for (const message of this.outbox.splice(0)) {
      dispatchMessage(this.handlers, JSON.stringify(message));
    }
  }
}
