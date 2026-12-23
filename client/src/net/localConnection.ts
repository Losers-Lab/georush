import {
  bendGameCore,
  type CoreRoundConfigPatch,
  type GameCore,
  type RoomCommand,
  type RoomEffect,
  type RoomState,
} from "../../../shared/core/index.ts";
import { PACK_IDS } from "../../../shared/pack-manifest.ts";
import type { ClientMessage, ServerMessage } from "../../../shared/protocol";
import type { RoundConfig } from "../../../shared/roundConfig";
import { randomSeed } from "../game/shuffle";
import { dispatchMessage, type Connection, type ConnectionHandlers } from "./connection";

function toConfigPatch(raw: Partial<RoundConfig>): CoreRoundConfigPatch {
  return {
    mode: typeof raw.mode === "string" ? raw.mode : null,
    timer: typeof raw.timer === "string" ? raw.timer : null,
    timeLimitSec:
      typeof raw.timeLimitSec === "number" && Number.isFinite(raw.timeLimitSec)
        ? raw.timeLimitSec
        : null,
    hints: typeof raw.hints === "boolean" ? raw.hints : null,
    strikes: typeof raw.strikes === "number" && Number.isFinite(raw.strikes) ? raw.strikes : null,
    clearStrikes: raw.strikes === null,
    modifier: typeof raw.modifier === "string" ? raw.modifier : null,
  };
}

/**
 * In-browser loopback delegating all game state transitions through the single
 * opaque `GameCore` entrypoint (`shared/core/index.ts`).
 */
export class LocalConnection implements Connection {
  readonly kind = "local" as const;

  private readonly handlers: ConnectionHandlers;
  private readonly playerId: string;
  private readonly core: GameCore;
  private state: RoomState | null;
  private outbox: ServerMessage[] = [];
  private closed = false;
  private blitzTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(handlers: ConnectionHandlers, name: string, core: GameCore = bendGameCore) {
    this.handlers = handlers;
    this.playerId = crypto.randomUUID();
    this.core = core;
    this.state = core.initialState(randomSeed());
    this.dispatch({
      type: "Join",
      playerId: this.playerId,
      name,
      avatar: null,
      roomId: null,
    });
  }

  send(message: ClientMessage): void {
    if (this.closed || this.state === null) {
      return;
    }
    switch (message.t) {
      case "hello":
        this.dispatch({
          type: "Join",
          playerId: this.playerId,
          name: message.name,
          avatar: typeof message.avatar === "string" ? message.avatar : null,
          roomId: null,
        });
        break;
      case "ping":
        this.enqueue({ t: "pong" });
        break;
      case "start": {
        const rawConfig = (message as { config?: Partial<RoundConfig> }).config;
        this.dispatch({
          type: "Start",
          senderId: this.playerId,
          packId: message.packId,
          order: message.order,
          hints: typeof message.hints === "boolean" ? message.hints : null,
          config: rawConfig ? toConfigPatch(rawConfig) : null,
        });
        break;
      }
      case "guess":
        this.dispatch({
          type: "Guess",
          senderId: this.playerId,
          featureId: message.featureId,
        });
        break;
      case "cursor":
        break;
      case "verdict":
        this.dispatch({
          type: "Verdict",
          senderId: this.playerId,
          outcome: {
            featureId: message.outcome.featureId,
            byPlayer: message.outcome.byPlayer,
            correct: message.outcome.correct,
            remaining: message.outcome.remaining,
            lockoutMs:
              typeof message.outcome.lockoutMs === "number" &&
              Number.isFinite(message.outcome.lockoutMs)
                ? message.outcome.lockoutMs
                : null,
          },
        });
        break;
      case "advance":
        this.dispatch({
          type: "Advance",
          senderId: this.playerId,
          index: message.index,
        });
        break;
      case "win":
        this.dispatch({
          type: "Win",
          senderId: this.playerId,
          seconds: message.seconds,
          guesses: message.guesses,
          roomId: null,
        });
        break;
      case "lobby":
        this.dispatch({ type: "Lobby", senderId: this.playerId });
        break;
      case "vote-lobby":
        this.dispatch({ type: "VoteLobby", senderId: this.playerId });
        break;
      case "pack-vote":
      case "pack-vote-resolve":
      case "set-team":
      case "balance-teams":
        break;
      case "set-config":
        this.dispatch({
          type: "SetConfig",
          senderId: this.playerId,
          config: toConfigPatch(message.config),
        });
        break;
      case "blitz-timeout":
        this.dispatch({ type: "BlitzTimeout", roomId: null });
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
    const result = this.core.reduce(this.state, command, {
      nowMs: Date.now(),
      validPackIds: PACK_IDS,
      packFeatureIds: null,
    });
    this.state = result.state;
    this.applyEffects(result.effects);
  }

  private applyEffects(effects: readonly RoomEffect[]): void {
    for (const effect of effects) {
      switch (effect.type) {
        case "Send":
          if (effect.toPlayerId === this.playerId) {
            this.enqueue(effect.message);
          }
          break;
        case "Broadcast":
          if (effect.exceptPlayerId !== this.playerId) {
            this.enqueue(effect.message);
          }
          break;
        case "ScheduleTimer":
          if (effect.id === "blitz-timeout") {
            this.scheduleBlitz(effect.atMs);
          }
          break;
        case "CancelTimer":
          if (effect.id === "blitz-timeout") {
            this.clearBlitzTimer();
          }
          break;
        case "Persist":
        case "Teardown":
        case "Log":
          break;
      }
    }
  }

  private scheduleBlitz(atMs: number): void {
    this.clearBlitzTimer();
    const delay = Math.max(0, atMs - Date.now());
    this.blitzTimer = setTimeout(() => {
      this.blitzTimer = null;
      this.dispatch({ type: "BlitzTimeout", roomId: null });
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
