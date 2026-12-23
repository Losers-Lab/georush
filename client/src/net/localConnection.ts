import {
  createInitialRoomState,
  reduce,
  type Rng,
  type RoomCommand,
  type RoomEffect,
  type RoomState,
} from "../../../shared/core/index.ts";
import type { ClientMessage, ServerMessage } from "../../../shared/protocol";
import type { RoundConfig } from "../../../shared/roundConfig";
import { randomSeed } from "../game/shuffle";
import { dispatchMessage, type Connection, type ConnectionHandlers } from "./connection";

function createLocalRng(): Rng {
  const nextUint32 = (): number => randomSeed();
  return {
    nextUint32,
    nextFloat: () => nextUint32() / 4294967296,
  };
}

/**
 * In-browser loopback that delegates all game state transitions to the pure
 * deterministic core (`shared/core/`), executing returned effects via a
 * microtask outbox and a local blitz timeout timer.
 */
export class LocalConnection implements Connection {
  readonly kind = "local" as const;

  private readonly handlers: ConnectionHandlers;
  private readonly playerId: string;
  private readonly rng: Rng = createLocalRng();
  private state: RoomState | null = createInitialRoomState();
  private outbox: ServerMessage[] = [];
  private closed = false;
  private blitzTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(handlers: ConnectionHandlers, name: string) {
    this.handlers = handlers;
    this.playerId = crypto.randomUUID();
    this.dispatch({
      type: "join",
      playerId: this.playerId,
      name,
    });
  }

  send(message: ClientMessage): void {
    if (this.closed || this.state === null) {
      return;
    }
    switch (message.t) {
      case "hello":
        this.dispatch({
          type: "join",
          playerId: this.playerId,
          name: message.name,
          avatar: message.avatar,
        });
        break;
      case "ping":
        this.enqueue({ t: "pong" });
        break;
      case "start":
        this.dispatch({
          type: "start",
          senderId: this.playerId,
          packId: message.packId,
          order: message.order,
          hints: message.hints,
          config: (message as { config?: Partial<RoundConfig> }).config,
        });
        break;
      case "guess":
        this.dispatch({
          type: "guess",
          senderId: this.playerId,
          featureId: message.featureId,
        });
        break;
      // Solo play has nobody to show a pointer to.
      case "cursor":
        break;
      case "verdict":
        this.dispatch({
          type: "verdict",
          senderId: this.playerId,
          outcome: message.outcome,
        });
        break;
      case "advance":
        this.dispatch({
          type: "advance",
          senderId: this.playerId,
          index: message.index,
        });
        break;
      case "win":
        this.dispatch({
          type: "win",
          senderId: this.playerId,
          seconds: message.seconds,
          guesses: message.guesses,
        });
        break;
      case "lobby":
        this.dispatch({ type: "lobby", senderId: this.playerId });
        break;
      case "vote-lobby":
        this.dispatch({ type: "vote-lobby", senderId: this.playerId });
        break;
      // Solo has Start and the dice button; nominations are a crowd feature.
      case "pack-vote":
      case "pack-vote-resolve":
      case "set-team":
      case "balance-teams":
        break;
      case "set-config":
        this.dispatch({
          type: "set-config",
          senderId: this.playerId,
          config: message.config,
        });
        break;
      case "blitz-timeout":
        this.dispatch({ type: "blitz-timeout" });
        break;
    }
  }

  close(): void {
    this.closed = true;
    this.outbox = [];
    this.clearBlitzTimer();
    this.state = null;
  }

  private dispatch(command: RoomCommand): void {
    if (this.closed || this.state === null) {
      return;
    }
    const result = reduce(this.state, command, {
      nowMs: Date.now(),
      rng: this.rng,
    });
    this.state = result.state;
    this.applyEffects(result.effects);
  }

  private applyEffects(effects: readonly RoomEffect[]): void {
    for (const effect of effects) {
      switch (effect.type) {
        case "send":
          if (effect.toPlayerId === this.playerId) {
            this.enqueue(effect.message);
          }
          break;
        case "broadcast":
          if (effect.exceptPlayerId !== this.playerId) {
            this.enqueue(effect.message);
          }
          break;
        case "schedule-timer":
          if (effect.id === "blitz-timeout") {
            this.scheduleBlitz(effect.atMs);
          }
          break;
        case "cancel-timer":
          if (effect.id === "blitz-timeout") {
            this.clearBlitzTimer();
          }
          break;
        case "persist":
        case "teardown":
        case "log":
          break;
      }
    }
  }

  private scheduleBlitz(atMs: number): void {
    this.clearBlitzTimer();
    const delay = Math.max(0, atMs - Date.now());
    this.blitzTimer = setTimeout(() => {
      this.blitzTimer = null;
      this.dispatch({ type: "blitz-timeout" });
    }, delay);
  }

  private clearBlitzTimer(): void {
    if (this.blitzTimer !== null) {
      clearTimeout(this.blitzTimer);
      this.blitzTimer = null;
    }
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
