/**
 * Adversarial multi-player workload & chaos fault generator for GeoRush DST.
 * Emits strictly typed plain-JSON `RoomCommand` values with explicit `null` fields.
 */
import {
  GHOST_GRACE_MS,
  type RoomCommand,
  type RoomState,
} from "../../shared/core/index.ts";
import { PACK_IDS } from "../../shared/pack-manifest.ts";
import { createSimRng, shuffleSim, type SimRng } from "./prng.ts";

export type SimPlayer = {
  id: string;
  name: string;
  status: "connected" | "disconnected" | "ghost";
  sessionSeq: number;
};

export type ChaosOptions = {
  maxPlayers?: number;
};

export class ChaosGenerator {
  private readonly rng: SimRng;
  private readonly packFeatureIds: Readonly<Record<string, readonly string[]>>;
  private readonly players: SimPlayer[] = [];
  private readonly maxPlayers: number;
  private nextPlayerSeq = 1;
  private staleFeaturePool: string[] = [];

  constructor(
    seed: number,
    packFeatureIds: Readonly<Record<string, readonly string[]>>,
    opts?: ChaosOptions,
  ) {
    this.rng = createSimRng(seed ^ 0x517cc1b7);
    this.packFeatureIds = packFeatureIds;
    this.maxPlayers = opts?.maxPlayers ?? 12;
  }

  private pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.rng.nextFloat() * items.length)]!;
  }

  private connectedPlayers(): SimPlayer[] {
    return this.players.filter((p) => p.status === "connected");
  }

  private liveIds(): string[] {
    return this.connectedPlayers().map((p) => p.id);
  }

  private randomPackId(): string {
    return this.pick(PACK_IDS);
  }

  private randomOrder(packId: string): string[] {
    const features = this.packFeatureIds[packId] ?? ["f1", "f2", "f3"];
    const maxLen = Math.min(features.length, 6);
    const len = 1 + Math.floor(this.rng.nextFloat() * maxLen);
    return shuffleSim(features, this.rng).slice(0, len);
  }

  private addPlayer(): SimPlayer {
    const id = `p${this.nextPlayerSeq++}`;
    const p: SimPlayer = { id, name: `Player ${id}`, status: "connected", sessionSeq: 1 };
    this.players.push(p);
    return p;
  }

  nextAction(state: RoomState): {
    command: RoomCommand;
    delayMs: number;
    duplicate: boolean;
    drop: boolean;
    burst?: readonly RoomCommand[];
    exactAtMs?: number;
  } {
    const roll = this.rng.nextFloat();
    const delayMs = Math.floor(this.rng.nextFloat() * 400);
    const duplicate = this.rng.nextFloat() < 0.08;
    const drop = this.rng.nextFloat() < 0.03;

    if (state.players.length === 0) {
      const p = this.addPlayer();
      return {
        command: { type: "Join", playerId: p.id, name: p.name, avatar: null, roomId: null },
        delayMs: 0,
        duplicate: false,
        drop: false,
      };
    }

    const connected = this.connectedPlayers();
    const hostId = state.hostId ?? state.players[0]!.id;
    const anySeat = this.pick(state.players).id;

    if (roll < 0.14) {
      if (this.players.length < this.maxPlayers && this.rng.nextFloat() < 0.65) {
        const p = this.addPlayer();
        return {
          command: { type: "Join", playerId: p.id, name: p.name, avatar: null, roomId: null },
          delayMs,
          duplicate,
          drop: false,
        };
      }
      const returning = this.pick(this.players);
      returning.status = "connected";
      returning.sessionSeq += 1;
      return {
        command: {
          type: "Join",
          playerId: returning.id,
          name: `${returning.name}#${returning.sessionSeq}`,
          avatar: this.rng.nextFloat() < 0.2 ? "javascript:alert(1)" : "https://cdn.example/a.png",
          roomId: null,
        },
        delayMs,
        duplicate,
        drop: false,
      };
    }

    if (roll < 0.23 && connected.length > 0) {
      const victim = this.pick(connected);
      if (this.rng.nextFloat() < 0.35) {
        victim.status = "ghost";
        return {
          command: {
            type: "ReconcileGhosts",
            livePlayerIds: this.liveIds(),
            roomId: null,
          },
          delayMs: GHOST_GRACE_MS + 1_000,
          duplicate: false,
          drop: false,
        };
      }
      victim.status = "disconnected";
      return {
        command: { type: "Leave", playerId: victim.id, roomId: null },
        delayMs,
        duplicate,
        drop: false,
      };
    }

    if (roll < 0.28) {
      const jump = this.rng.nextFloat() < 0.4 ? GHOST_GRACE_MS + 5_000 : 16_000;
      return {
        command: { type: "TimerFired", timerId: null, livePlayerIds: this.liveIds(), roomId: null },
        delayMs: jump,
        duplicate,
        drop: false,
      };
    }

    if (state.phase === "lobby") {
      if (roll < 0.45) {
        const packId = this.rng.nextFloat() < 0.12 ? "unknown-pack-xyz" : this.randomPackId();
        return {
          command: { type: "PackVote", senderId: anySeat, packId, roomId: null },
          delayMs,
          duplicate,
          drop,
        };
      }
      if (roll < 0.52) {
        return {
          command: { type: "PackVoteResolve", roomId: null },
          delayMs: this.rng.nextFloat() < 0.5 ? 16_000 : 200,
          duplicate,
          drop,
        };
      }
      if (roll < 0.62) {
        const sender = this.rng.nextFloat() < 0.25 ? anySeat : hostId;
        return {
          command: {
            type: "SetConfig",
            senderId: sender,
            config: {
              mode: this.rng.nextFloat() < 0.5 ? "versus" : "coop",
              timer: this.rng.nextFloat() < 0.5 ? "blitz" : "stopwatch",
              timeLimitSec: this.rng.nextFloat() < 0.5 ? 60 : 90,
              hints: this.rng.nextFloat() < 0.5,
              strikes: null,
              clearStrikes: false,
              modifier: null,
            },
          },
          delayMs,
          duplicate,
          drop,
        };
      }
      if (roll < 0.72) {
        const team = this.rng.nextFloat() < 0.1 ? "purple" : this.rng.nextFloat() < 0.5 ? "red" : "blue";
        const target = this.rng.nextFloat() < 0.3 ? anySeat : null;
        return {
          command: {
            type: "SetTeam",
            senderId: anySeat,
            team,
            targetPlayerId: target,
          },
          delayMs,
          duplicate,
          drop,
        };
      }
      if (roll < 0.77) {
        return {
          command: { type: "BalanceTeams", senderId: this.rng.nextFloat() < 0.25 ? anySeat : hostId },
          delayMs,
          duplicate,
          drop,
        };
      }
      if (roll < 0.94) {
        const sender = this.rng.nextFloat() < 0.15 ? anySeat : hostId;
        let packId = state.chosenPackId ?? this.randomPackId();
        let order = this.randomOrder(packId);
        const adv = this.rng.nextFloat();
        if (adv < 0.08) {
          packId = "nonexistent-pack";
        } else if (adv < 0.16 && order.length >= 1) {
          order = [order[0]!, order[0]!];
        } else if (adv < 0.24) {
          order = ["__bogus_feature__"];
        } else if (adv < 0.28) {
          order = [];
        } else {
          this.staleFeaturePool = order;
        }
        return {
          command: {
            type: "Start",
            senderId: sender,
            packId,
            order,
            hints: null,
            config: {
              mode: this.rng.nextFloat() < 0.5 ? "versus" : "coop",
              timer: this.rng.nextFloat() < 0.5 ? "blitz" : "stopwatch",
              timeLimitSec: this.rng.nextFloat() < 0.5 ? 60 : 90,
              hints: null,
              strikes: null,
              clearStrikes: false,
              modifier: null,
            },
          },
          delayMs,
          duplicate,
          drop: false,
        };
      }
      return {
        command: { type: "VoteLobby", senderId: anySeat },
        delayMs,
        duplicate,
        drop,
      };
    }

    if (state.phase === "playing") {
      // Dedicated simultaneous final-region race: when exactly 1 region remains
      // and >= 2 seats are active, enqueue two distinct players' Guess/Verdict
      // commands targeting the final region at the exact same timestamp, and
      // occasionally pair with BlitzTimeout or VoteLobby at the same timestamp.
      const remainingUnfound = state.order.length - state.found.length;
      if (remainingUnfound === 1 && state.players.length >= 2 && roll < 0.55) {
        const lastFeature =
          state.order.find((id) => !state.found.includes(id)) ?? state.order[0]!;
        const idxA = Math.floor(this.rng.nextFloat() * state.players.length);
        let idxB = Math.floor(this.rng.nextFloat() * (state.players.length - 1));
        if (idxB >= idxA) idxB += 1;
        const pA = state.players[idxA]!;
        const pB = state.players[idxB]!;

        const firstCmd: RoomCommand = {
          type: "Guess",
          senderId: pA.id,
          featureId: lastFeature,
        };
        const burst: RoomCommand[] = [
          { type: "Guess", senderId: pB.id, featureId: lastFeature },
          {
            type: "Verdict",
            senderId: hostId,
            outcome: {
              featureId: lastFeature,
              byPlayer: pA.id,
              correct: true,
              remaining: 0,
              lockoutMs: null,
            },
          },
          {
            type: "Verdict",
            senderId: hostId,
            outcome: {
              featureId: lastFeature,
              byPlayer: pB.id,
              correct: true,
              remaining: 0,
              lockoutMs: null,
            },
          },
        ];

        let exactAtMs: number | undefined;
        const pairRoll = this.rng.nextFloat();
        if (pairRoll < 0.25 && state.deadlineAt !== null) {
          burst.push({ type: "BlitzTimeout", roomId: null });
          exactAtMs = state.deadlineAt;
        } else if (pairRoll < 0.45) {
          burst.push({ type: "VoteLobby", senderId: pB.id });
          if (state.players.length === 2 && this.rng.nextFloat() < 0.5) {
            burst.push({ type: "VoteLobby", senderId: pA.id });
          }
        }

        return {
          command: firstCmd,
          delayMs,
          duplicate: false,
          drop: false,
          burst,
          ...(exactAtMs !== undefined ? { exactAtMs } : {}),
        };
      }

      const target =
        state.orderIndex !== null ? (state.order[state.orderIndex] ?? state.order[0]!) : state.order[0]!;
      if (roll < 0.36) {
        const fid =
          this.rng.nextFloat() < 0.15 ? "__invalid__" : this.rng.nextFloat() < 0.5 ? target : this.pick(state.order);
        return {
          command: { type: "Guess", senderId: anySeat, featureId: fid },
          delayMs,
          duplicate,
          drop,
        };
      }
      if (roll < 0.68) {
        const sender = this.rng.nextFloat() < 0.1 ? anySeat : hostId;
        const byPlayer = this.rng.nextFloat() < 0.08 ? "ghost-unknown" : anySeat;
        const correct = this.rng.nextFloat() < 0.55;
        let fid: string;
        const fRoll = this.rng.nextFloat();
        if (fRoll < 0.55) {
          fid = target;
        } else if (fRoll < 0.72 && state.found.length > 0) {
          fid = this.pick(state.found);
        } else if (fRoll < 0.85 && this.staleFeaturePool.length > 0) {
          fid = this.pick(this.staleFeaturePool);
        } else if (fRoll < 0.93) {
          fid = "__not_in_order__";
        } else {
          fid = this.pick(state.order);
        }
        const lockoutMs = this.rng.nextFloat() < 0.2 ? 999_999 : this.rng.nextFloat() < 0.3 ? 1_500 : null;
        return {
          command: {
            type: "Verdict",
            senderId: sender,
            outcome: {
              featureId: fid,
              byPlayer,
              correct,
              remaining: Math.max(0, state.order.length - state.found.length),
              lockoutMs,
            },
          },
          delayMs,
          duplicate,
          drop,
        };
      }
      if (roll < 0.78) {
        const sender = this.rng.nextFloat() < 0.1 ? anySeat : hostId;
        const nextIdx =
          this.rng.nextFloat() < 0.25
            ? state.order.length + 2
            : Math.min(state.order.length - 1, Math.floor(this.rng.nextFloat() * state.order.length));
        return {
          command: { type: "Advance", senderId: sender, index: nextIdx },
          delayMs,
          duplicate,
          drop,
        };
      }
      if (roll < 0.85) {
        return {
          command: {
            type: "Win",
            senderId: this.rng.nextFloat() < 0.15 ? anySeat : hostId,
            seconds: 12,
            guesses: state.found.length,
            roomId: null,
          },
          delayMs,
          duplicate,
          drop,
        };
      }
      if (roll < 0.91) {
        return {
          command: { type: "BlitzTimeout", roomId: null },
          delayMs: this.rng.nextFloat() < 0.4 ? 120_000 : 100,
          duplicate,
          drop,
        };
      }
      if (roll < 0.96) {
        return {
          command: { type: "VoteLobby", senderId: anySeat },
          delayMs,
          duplicate,
          drop,
        };
      }
      return {
        command: { type: "Lobby", senderId: this.rng.nextFloat() < 0.2 ? anySeat : hostId },
        delayMs,
        duplicate,
        drop,
      };
    }

    if (roll < 0.55) {
      return {
        command: { type: "Lobby", senderId: this.rng.nextFloat() < 0.2 ? anySeat : hostId },
        delayMs,
        duplicate,
        drop,
      };
    }
    if (roll < 0.78) {
      return {
        command: { type: "VoteLobby", senderId: anySeat },
        delayMs,
        duplicate,
        drop,
      };
    }
    const packId = this.randomPackId();
    return {
      command: {
        type: "Start",
        senderId: hostId,
        packId,
        order: this.randomOrder(packId),
        hints: null,
        config: null,
      },
      delayMs,
      duplicate,
      drop,
    };
  }
}
