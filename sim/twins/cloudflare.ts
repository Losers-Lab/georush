/**
 * In-memory behavioral Digital Twin for Cloudflare Durable Objects & LIMITS_KV.
 * Runs the real GameRoom, RoomBroker, and Worker fetch handler on VirtualClock.
 */
import type { GameCore } from "../../shared/core/index.ts";
import { VirtualClock } from "../dst/clock.ts";
import {
  TwinWebSocketRequestResponsePair,
  installWorkerRuntimeGlobals,
  registerWorkerLoader,
} from "./node-loader.mjs";

registerWorkerLoader();

export type KVFaultMode = "ok" | "rate-limit" | "error-5xx" | "timeout" | "stale" | "empty";

export class TwinWebSocket {
  static readonly READY_STATE_OPEN = 1;
  static readonly READY_STATE_CLOSED = 3;

  readonly readyStateOpen = 1;
  readyState = 1;
  peer: TwinWebSocket | null = null;
  received: string[] = [];
  closeInfo: { code: number; reason: string } | null = null;
  onMessageHook: ((raw: string) => void) | null = null;
  onCloseHook: ((code: number, reason: string) => void) | null = null;
  private attachment: unknown = null;
  private accepted = false;

  accept(): void {
    this.accepted = true;
  }

  isAccepted(): boolean {
    return this.accepted;
  }

  send(data: string | ArrayBuffer): void {
    if (this.readyState !== TwinWebSocket.READY_STATE_OPEN) {
      return;
    }
    const text = typeof data === "string" ? data : new TextDecoder().decode(data);
    if (this.peer && this.peer.readyState === TwinWebSocket.READY_STATE_OPEN) {
      this.peer.received.push(text);
      this.peer.onMessageHook?.(text);
    }
  }

  close(code = 1000, reason = ""): void {
    if (this.readyState === TwinWebSocket.READY_STATE_CLOSED) {
      return;
    }
    this.readyState = TwinWebSocket.READY_STATE_CLOSED;
    this.closeInfo = { code, reason };
    if (this.peer && this.peer.readyState !== TwinWebSocket.READY_STATE_CLOSED) {
      this.peer.readyState = TwinWebSocket.READY_STATE_CLOSED;
      this.peer.closeInfo = { code, reason };
      this.peer.onCloseHook?.(code, reason);
    }
  }

  serializeAttachment(value: unknown): void {
    this.attachment = structuredClone(value);
  }

  deserializeAttachment(): unknown {
    return this.attachment === null ? null : structuredClone(this.attachment);
  }

  /** Pulls decoded JSON frames delivered to this socket since the last drain. */
  drainJson<T = Record<string, unknown>>(): T[] {
    return this.received.splice(0).map((s) => JSON.parse(s) as T);
  }
}

export class TwinWebSocketPair {
  0: TwinWebSocket;
  1: TwinWebSocket;

  constructor() {
    const a = new TwinWebSocket();
    const b = new TwinWebSocket();
    a.peer = b;
    b.peer = a;
    this[0] = a;
    this[1] = b;
  }
}

installWorkerRuntimeGlobals(TwinWebSocketPair);

// Ensure WebSocket.READY_STATE_OPEN matches Cloudflare Workers runtime.
if (typeof globalThis.WebSocket === "function") {
  Object.defineProperty(globalThis.WebSocket, "READY_STATE_OPEN", {
    value: 1,
    configurable: true,
  });
}

export class TwinStorage {
  private readonly data = new Map<string, unknown>();
  private alarmAt: number | null = null;
  private readonly clock: VirtualClock;
  private readonly onAlarmChanged?: (atMs: number | null) => void;

  constructor(clock: VirtualClock, onAlarmChanged?: (atMs: number | null) => void) {
    this.clock = clock;
    this.onAlarmChanged = onAlarmChanged;
  }

  async get<T = unknown>(key: string): Promise<T | undefined> {
    const v = this.data.get(key);
    return v === undefined ? undefined : (structuredClone(v) as T);
  }

  async put(key: string, value: unknown): Promise<void> {
    this.data.set(key, structuredClone(value));
  }

  async delete(key: string): Promise<boolean> {
    return this.data.delete(key);
  }

  async deleteAll(): Promise<void> {
    this.data.clear();
  }

  async getAlarm(): Promise<number | null> {
    return this.alarmAt;
  }

  async setAlarm(atMs: number): Promise<void> {
    this.alarmAt = Math.max(this.clock.nowMs, atMs);
    this.onAlarmChanged?.(this.alarmAt);
  }

  async deleteAlarm(): Promise<void> {
    this.alarmAt = null;
    this.onAlarmChanged?.(null);
  }

  /** Test inspection helper. */
  keys(): string[] {
    return [...this.data.keys()].sort();
  }
}

export class TwinDurableObjectId {
  readonly name: string;
  constructor(name: string) {
    this.name = name;
  }
  toString(): string {
    return this.name;
  }
}

type AttachedDoInstance = {
  webSocketMessage?: (ws: TwinWebSocket, raw: string | ArrayBuffer) => Promise<void>;
  webSocketClose?: (ws: TwinWebSocket) => Promise<void>;
  webSocketError?: (ws: TwinWebSocket) => Promise<void>;
  alarm?: () => Promise<void>;
  fetch?: (req: Request) => Promise<Response>;
};

export class TwinDurableObjectState {
  readonly id: TwinDurableObjectId;
  readonly storage: TwinStorage;
  private readonly sockets = new Set<TwinWebSocket>();
  private readonly tags = new Map<TwinWebSocket, string[]>();
  private autoResponse: TwinWebSocketRequestResponsePair | null = null;
  instance: AttachedDoInstance | null = null;

  constructor(name: string, clock: VirtualClock, onAlarm?: (atMs: number | null) => void) {
    this.id = new TwinDurableObjectId(name);
    this.storage = new TwinStorage(clock, onAlarm);
  }

  setWebSocketAutoResponse(pair: TwinWebSocketRequestResponsePair): void {
    this.autoResponse = pair;
  }

  acceptWebSocket(ws: TwinWebSocket, tags: string[] = []): void {
    ws.accept();
    this.sockets.add(ws);
    this.tags.set(ws, [...tags]);
  }

  getWebSockets(tag?: string): TwinWebSocket[] {
    const out: TwinWebSocket[] = [];
    for (const ws of this.sockets) {
      if (ws.readyState !== TwinWebSocket.READY_STATE_OPEN) {
        this.sockets.delete(ws);
        this.tags.delete(ws);
        continue;
      }
      if (!tag || (this.tags.get(ws) ?? []).includes(tag)) {
        out.push(ws);
      }
    }
    return out;
  }

  getTags(ws: TwinWebSocket): string[] {
    return this.tags.get(ws) ?? [];
  }

  /** Sends a frame from the client side into the hibernating DO. */
  async deliverMessage(clientWs: TwinWebSocket, payload: unknown): Promise<void> {
    const serverWs = clientWs.peer;
    if (!serverWs || serverWs.readyState !== TwinWebSocket.READY_STATE_OPEN) {
      return;
    }
    const raw = typeof payload === "string" ? payload : JSON.stringify(payload);
    // Hibernation auto-response answers ping/pong WITHOUT waking the DO.
    if (this.autoResponse && raw === this.autoResponse.request) {
      serverWs.send(this.autoResponse.response);
      return;
    }
    await this.instance?.webSocketMessage?.(serverWs, raw);
  }

  async deliverClose(clientWs: TwinWebSocket, code = 1000, reason = ""): Promise<void> {
    const serverWs = clientWs.peer;
    if (!serverWs) {
      return;
    }
    clientWs.close(code, reason);
    this.sockets.delete(serverWs);
    this.tags.delete(serverWs);
    await this.instance?.webSocketClose?.(serverWs);
  }

  async deliverError(clientWs: TwinWebSocket): Promise<void> {
    const serverWs = clientWs.peer;
    if (!serverWs) {
      return;
    }
    serverWs.readyState = TwinWebSocket.READY_STATE_CLOSED;
    this.sockets.delete(serverWs);
    this.tags.delete(serverWs);
    await this.instance?.webSocketError?.(serverWs);
  }

  /** Simulates a killed client whose socket vanished with no close frame (ghost seat). */
  silentDrop(clientWs: TwinWebSocket): void {
    const serverWs = clientWs.peer;
    if (!serverWs) {
      return;
    }
    serverWs.readyState = TwinWebSocket.READY_STATE_CLOSED;
    clientWs.readyState = TwinWebSocket.READY_STATE_CLOSED;
    this.sockets.delete(serverWs);
    this.tags.delete(serverWs);
  }

  async fireAlarm(): Promise<void> {
    await this.storage.deleteAlarm();
    await this.instance?.alarm?.();
  }
}

export class TwinLimitsKV {
  private readonly store = new Map<string, string>();
  private readonly staleStore = new Map<string, string>();
  mode: KVFaultMode = "ok";
  calls = 0;

  async set(key: string, value: string): Promise<void> {
    const prev = this.store.get(key);
    if (prev !== undefined) {
      this.staleStore.set(key, prev);
    }
    this.store.set(key, value);
  }

  async get(key: string): Promise<string | null> {
    this.calls += 1;
    switch (this.mode) {
      case "rate-limit":
        throw new Error("KV 429: rate limit exceeded");
      case "error-5xx":
        throw new Error("KV 503: service unavailable");
      case "timeout":
        throw new Error("KV timeout: deadline exceeded");
      case "empty":
        return null;
      case "stale":
        return this.staleStore.get(key) ?? null;
      case "ok":
        return this.store.get(key) ?? null;
    }
  }
}

export class TwinDurableObjectNamespace {
  private readonly states = new Map<string, TwinDurableObjectState>();
  private readonly factory: (state: TwinDurableObjectState) => AttachedDoInstance;
  private readonly clock: VirtualClock;
  private readonly label: string;

  constructor(
    label: string,
    clock: VirtualClock,
    factory: (state: TwinDurableObjectState) => AttachedDoInstance,
  ) {
    this.label = label;
    this.clock = clock;
    this.factory = factory;
  }

  idFromName(name: string): TwinDurableObjectId {
    return new TwinDurableObjectId(name);
  }

  getState(name: string): TwinDurableObjectState | null {
    return this.states.get(name) ?? null;
  }

  get(id: TwinDurableObjectId): { fetch: (input: string | Request, init?: RequestInit) => Promise<Response> } {
    const key = id.name;
    let state = this.states.get(key);
    if (!state) {
      state = new TwinDurableObjectState(key, this.clock, (atMs) => {
        const alarmId = `alarm:${this.label}:${key}`;
        if (atMs === null) {
          this.clock.cancel(alarmId);
        } else {
          this.clock.schedule(alarmId, atMs, { kind: "do-alarm", state });
        }
      });
      state.instance = this.factory(state);
      this.states.set(key, state);
    }
    const attached = state;
    return {
      fetch: async (input: string | Request, init?: RequestInit): Promise<Response> => {
        const req = input instanceof Request ? input : new Request(input, init);
        return attached.instance!.fetch!(req);
      },
    };
  }
}

export type WorkerTwinEnv = {
  worker: { fetch: (req: Request, env: unknown) => Promise<Response> };
  env: Record<string, unknown>;
  rooms: TwinDurableObjectNamespace;
  broker: TwinDurableObjectNamespace;
  kv: TwinLimitsKV;
  clock: VirtualClock;
  connectRoom: (
    roomId: string,
    playerId: string,
  ) => Promise<{
    response: Response;
    clientWs: TwinWebSocket | null;
    roomState: TwinDurableObjectState | null;
  }>;
  advanceAlarmsTo: (targetMs: number) => Promise<number>;
};

export async function createWorkerTwinEnv(opts: {
  clock: VirtualClock;
  initialRngSeed: number;
  core?: GameCore;
  openRooms?: string;
  discordBotToken?: string;
  discordClientId?: string;
  discordClientSecret?: string;
  kvMode?: KVFaultMode;
  packFeatureIds?: Readonly<Record<string, readonly string[]>>;
}): Promise<WorkerTwinEnv> {
  const workerMod = await import("../../worker/src/index.ts");
  const kv = new TwinLimitsKV();
  if (opts.kvMode) {
    kv.mode = opts.kvMode;
  }

  const env: Record<string, unknown> = {
    AppAssets: {
      fetch: async (req: Request) => new Response(`asset:${new URL(req.url).pathname}`, { status: 200 }),
    },
    LIMITS_KV: kv,
    DISCORD_CLIENT_ID: opts.discordClientId ?? "123456789",
    DISCORD_CLIENT_SECRET: opts.discordClientSecret ?? "secret-xyz",
    DISCORD_BOT_TOKEN: opts.discordBotToken,
    OPEN_ROOMS: opts.openRooms ?? "true",
    CF_ACCOUNT_ID: undefined,
    CF_API_TOKEN: undefined,
  };

  const rooms = new TwinDurableObjectNamespace("room", opts.clock, (state) => {
    return new workerMod.GameRoom(state as never, env as never, {
      now: () => opts.clock.nowMs,
      initialRngSeed: opts.initialRngSeed,
      core: opts.core,
      packFeatureIds: opts.packFeatureIds ?? null,
    }) as unknown as AttachedDoInstance;
  });

  const broker = new TwinDurableObjectNamespace("broker", opts.clock, (state) => {
    return new workerMod.RoomBroker(state as never, env as never, undefined, {
      now: () => opts.clock.nowMs,
    }) as unknown as AttachedDoInstance;
  });

  env.ROOM = rooms;
  env.BROKER = broker;

  const connectRoom = async (roomId: string, playerId: string) => {
    const req = new Request(
      `https://georush.test/api/room/${encodeURIComponent(roomId)}?player=${encodeURIComponent(playerId)}`,
      { headers: { upgrade: "websocket" } },
    );
    const response = (await workerMod.default.fetch(req as never, env as never)) as Response & {
      webSocket?: TwinWebSocket;
    };
    const clientWs = response.webSocket ?? null;
    const canonical = roomId.startsWith("open:") ? `open:${roomId.slice(5).toUpperCase()}` : roomId;
    return {
      response,
      clientWs,
      roomState: rooms.getState(canonical),
    };
  };

  const advanceAlarmsTo = async (targetMs: number): Promise<number> => {
    let fired = 0;
    while (true) {
      const next = opts.clock.peek();
      if (!next || next.atMs > targetMs) {
        break;
      }
      const evt = opts.clock.next()!;
      const payload = evt.payload as { kind?: string; state?: TwinDurableObjectState } | null;
      if (payload?.kind === "do-alarm" && payload.state) {
        fired += 1;
        await payload.state.fireAlarm();
      }
    }
    opts.clock.advanceTo(targetMs);
    return fired;
  };

  return {
    worker: workerMod.default as unknown as WorkerTwinEnv["worker"],
    env,
    rooms,
    broker,
    kv,
    clock: opts.clock,
    connectRoom,
    advanceAlarmsTo,
  };
}
