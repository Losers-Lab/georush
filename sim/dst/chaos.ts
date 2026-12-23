/**
 * Adversarial multi-player workload & chaos fault generator for GeoRush DST.
 * Simulates 1-12+ players, valid + malicious commands, host drops, reconnects,
 * duplicate/stale verdicts, network latency, reordering, drops, and ghost timeouts.
 */
import {
  GHOST_GRACE_MS,
  createRng,
  seededShuffle,
  type Rng,
  type RoomCommand,
  type RoomState,
} from "../../shared/core/index.ts";
import { PACK_IDS } from "../../shared/pack-manifest.ts";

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
  private readonly rng: Rng;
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
    this.rng = createRng(seed ^ 0x517cc1b7);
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
    return seededShuffle(features, this.rng).slice(0, len);
  }

  private addPlayer(): SimPlayer {
    const id = `p${this.nextPlayerSeq++}`;
    const p: SimPlayer = { id, name: `Player ${id}`, status: "connected", sessionSeq: 1 };
    this.players.push(p);
    return p;
  }

  nextAction(
    state: RoomState,
  ): { command: RoomCommand; delayMs: number; duplicate: boolean; drop: boolean } {
    const roll = this.rng.nextFloat();
    const delayMs = Math.floor(this.rng.nextFloat() * 400);
    const duplicate = this.rng.nextFloat() < 0.08;
    const drop = this.rng.nextFloat() < 0.03;

    // Ensure at least one player joins early.
    if (state.players.length === 0) {
      const p = this.addPlayer();
      return {
        command: { type: "join", playerId: p.id, name: p.name },
        delayMs: 0,
        duplicate: false,
        drop: false,
      };
    }

    const connected = this.connectedPlayers();
    const hostId = state.hostId ?? state.players[0]!.id;
    const anySeat = this.pick(state.players).id;

    // 1. Joins & reconnects (same or new session ID).
    if (roll < 0.14) {
      if (this.players.length < this.maxPlayers && this.rng.nextFloat() < 0.65) {
        const p = this.addPlayer();
        return {
          command: { type: "join", playerId: p.id, name: p.name },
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
          type: "join",
          playerId: returning.id,
          name: `${returning.name}#${returning.sessionSeq}`,
          avatar: this.rng.nextFloat() < 0.2 ? "javascript:alert(1)" : "https://cdn.example/a.png",
        },
        delayMs,
        duplicate,
        drop: false,
      };
    }

    // 2. Leaves / silent ghost disconnects.
    if (roll < 0.23 && connected.length > 0) {
      const victim = this.pick(connected);
      if (this.rng.nextFloat() < 0.35) {
        // Silent disconnect (socket dropped without close frame -> ghost sweep must reclaim it).
        victim.status = "ghost";
        return {
          command: {
            type: "reconcile-ghosts",
            livePlayerIds: this.liveIds(),
          },
          delayMs: GHOST_GRACE_MS + 1_000,
          duplicate: false,
          drop: false,
        };
      }
      victim.status = "disconnected";
      return {
        command: { type: "leave", playerId: victim.id },
        delayMs,
        duplicate,
        drop: false,
      };
    }

    // 3. Ghost sweep / alarm firing.
    if (roll < 0.28) {
      const jump = this.rng.nextFloat() < 0.4 ? GHOST_GRACE_MS + 5_000 : 16_000;
      return {
        command: { type: "timer-fired", livePlayerIds: this.liveIds() },
        delayMs: jump,
        duplicate,
        drop: false,
      };
    }

    // Phase-specific workloads + adversarial inputs.
    if (state.phase === "lobby") {
      if (roll < 0.45) {
        const packId = this.rng.nextFloat() < 0.12 ? "unknown-pack-xyz" : this.randomPackId();
        return {
          command: { type: "pack-vote", senderId: anySeat, packId },
          delayMs,
          duplicate,
          drop,
        };
      }
      if (roll < 0.52) {
        return {
          command: { type: "pack-vote-resolve" },
          delayMs: this.rng.nextFloat() < 0.5 ? 16_000 : 200,
          duplicate,
          drop,
        };
      }
      if (roll < 0.62) {
        const sender = this.rng.nextFloat() < 0.25 ? anySeat : hostId;
        const mode = this.rng.nextFloat() < 0.5 ? "versus" : "coop";
        const timer = this.rng.nextFloat() < 0.5 ? "blitz" : "stopwatch";
        return {
          command: {
            type: "set-config",
            senderId: sender,
            config: {
              mode,
              timer,
              timeLimitSec: this.rng.nextFloat() < 0.5 ? 60 : 90,
              hints: this.rng.nextFloat() < 0.5,
            },
          },
          delayMs,
          duplicate,
          drop,
        };
      }
      if (roll < 0.72) {
        const team = this.rng.nextFloat() < 0.1 ? "purple" : this.rng.nextFloat() < 0.5 ? "red" : "blue";
        const target = this.rng.nextFloat() < 0.3 ? anySeat : undefined;
        return {
          command: {
            type: "set-team",
            senderId: anySeat,
            team,
            ...(target ? { targetPlayerId: target } : {}),
          },
          delayMs,
          duplicate,
          drop,
        };
      }
      if (roll < 0.77) {
        return {
          command: { type: "balance-teams", senderId: this.rng.nextFloat() < 0.25 ? anySeat : hostId },
          delayMs,
          duplicate,
          drop,
        };
      }
      if (roll < 0.94) {
        const sender = this.rng.nextFloat() < 0.15 ? anySeat : hostId;
        let packId = state.chosenPackId ?? this.randomPackId();
        let order = this.randomOrder(packId);
        // Adversarial start mutations.
        const adv = this.rng.nextFloat();
        if (adv < 0.08) {
          packId = "nonexistent-pack";
        } else if (adv < 0.16 && order.length >= 1) {
          order = [order[0]!, order[0]!]; // duplicate order
        } else if (adv < 0.24) {
          order = ["__bogus_feature__"]; // invalid feature ID
        } else if (adv < 0.28) {
          order = [];
        } else {
          this.staleFeaturePool = order;
        }
        return {
          command: {
            type: "start",
            senderId: sender,
            packId,
            order,
            config: {
              mode: this.rng.nextFloat() < 0.5 ? "versus" : "coop",
              timer: this.rng.nextFloat() < 0.5 ? "blitz" : "stopwatch",
              timeLimitSec: this.rng.nextFloat() < 0.5 ? 60 : 90,
            },
          },
          delayMs,
          duplicate,
          drop: false,
        };
      }
      return {
        command: { type: "vote-lobby", senderId: anySeat },
        delayMs,
        duplicate,
        drop,
      };
    }

    if (state.phase === "playing") {
      const target =
        state.orderIndex !== null ? (state.order[state.orderIndex] ?? state.order[0]!) : state.order[0]!;
      if (roll < 0.36) {
        const fid = this.rng.nextFloat() < 0.15 ? "__invalid__" : this.rng.nextFloat() < 0.5 ? target : this.pick(state.order);
        return {
          command: { type: "guess", senderId: anySeat, featureId: fid },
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
          // Duplicate hit on already-found feature
          fid = this.pick(state.found);
        } else if (fRoll < 0.85 && this.staleFeaturePool.length > 0) {
          // Stale feature from prior round
          fid = this.pick(this.staleFeaturePool);
        } else if (fRoll < 0.93) {
          // Completely bogus feature id
          fid = "__not_in_order__";
        } else {
          fid = this.pick(state.order);
        }
        const lockoutMs = this.rng.nextFloat() < 0.2 ? 999_999 : this.rng.nextFloat() < 0.3 ? 1_500 : undefined;
        return {
          command: {
            type: "verdict",
            senderId: sender,
            outcome: {
              featureId: fid,
              byPlayer,
              correct,
              remaining: Math.max(0, state.order.length - state.found.length),
              ...(lockoutMs !== undefined ? { lockoutMs } : {}),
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
          command: { type: "advance", senderId: sender, index: nextIdx },
          delayMs,
          duplicate,
          drop,
        };
      }
      if (roll < 0.85) {
        return {
          command: {
            type: "win",
            senderId: this.rng.nextFloat() < 0.15 ? anySeat : hostId,
            seconds: 12,
            guesses: state.found.length,
          },
          delayMs,
          duplicate,
          drop,
        };
      }
      if (roll < 0.91) {
        return {
          command: { type: "blitz-timeout" },
          delayMs: this.rng.nextFloat() < 0.4 ? 120_000 : 100,
          duplicate,
          drop,
        };
      }
      if (roll < 0.96) {
        return {
          command: { type: "vote-lobby", senderId: anySeat },
          delayMs,
          duplicate,
          drop,
        };
      }
      return {
        command: { type: "lobby", senderId: this.rng.nextFloat() < 0.2 ? anySeat : hostId },
        delayMs,
        duplicate,
        drop,
      };
    }

    // Victory phase
    if (roll < 0.55) {
      return {
        command: { type: "lobby", senderId: this.rng.nextFloat() < 0.2 ? anySeat : hostId },
        delayMs,
        duplicate,
        drop,
      };
    }
    if (roll < 0.78) {
      return {
        command: { type: "vote-lobby", senderId: anySeat },
        delayMs,
        duplicate,
        drop,
      };
    }
    const packId = this.randomPackId();
    return {
      command: {
        type: "start",
        senderId: hostId,
        packId,
        order: this.randomOrder(packId),
      },
      delayMs,
      duplicate,
      drop,
    };
  }
}
