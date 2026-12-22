import { DurableObject } from "cloudflare:workers";
import { planGhostSweep } from "./ghost-sweep";
import type { Env } from "./env";
import {
  CLOSE_HELLO_TIMEOUT,
  CLOSE_ROOM_FULL,
  PING_MESSAGE,
  PONG_MESSAGE,
  type ClientMessage,
  type GuessOutcome,
  type Phase,
  type RaceProgress,
  type RacePulseEvent,
  type RoomSnapshot,
  type ServerMessage,
  type TeamRaceStatus,
} from "../../shared/protocol";
import {
  DEFAULT_ROUND_CONFIG,
  SKIP_COOLDOWN_MS,
  assignNextTeam,
  balanceTeams,
  computeBlitzDeltaMs,
  decideVersusWinner,
  ensureTeamsPopulated,
  sanitizeRoundConfig,
  versusLockoutMs,
  type RoundConfig,
  type TeamId,
} from "../../shared/roundConfig";
import { BROKER_SINGLETON } from "./broker";
import { rejectUpgrade } from "./upgrade";
import { PACK_IDS } from "../../shared/pack-manifest";
import { isUnanimous, pickTicket } from "./vote-math";

// Matches the design-patterns guidance that voice channels are the real ceiling.
const MAX_PARTICIPANTS = 30;
const MAX_NAME_LENGTH = 32;
// Full CDN URLs (guild avatars included) run ~80-100 chars; a 64 cap rejected
// every real Discord avatar and rendered everyone as initials.
const MAX_AVATAR_LENGTH = 512;
const HELLO_TIMEOUT_MS = 30_000;
// Doubles as the broker heartbeat cadence; ROOM_TTL_MS in broker.ts must
// stay a comfortable multiple of this.
const ALARM_INTERVAL_MS = 10 * 60_000;
// Every webSocketMessage on a hibernating DO is a billable request, and
// cursors are the bulk of live traffic. Clients lerp between updates, so
// ~6-7/s per player reads just as smoothly as 12/s at half the cost — this
// floor matches CURSOR_SEND_MS in mapView.ts so a forged client cannot send
// faster than a real one.
const CURSOR_MIN_INTERVAL_MS = 150;
// Cursor fan-out is O(seats²): the per-sender floor stretches with the
// roster so a full voice channel cannot multiply request volume quadratically.
const CURSOR_FLOOR_PER_SEAT_MS = 50;
// Host-supplied round orders come from pack features; anything larger is a
// bug or abuse and would ride inside every snapshot and persist all round.
const MAX_ORDER_LENGTH = 1000;
const MAX_ORDER_ID_LENGTH = 64;
// Non-cursor messages are player-paced; the bucket only exists so a hostile
// client cannot convert one socket into unbounded billable invocations.
const MESSAGE_BURST_LIMIT = 25;
const MESSAGE_BURST_WINDOW_MS = 1_000;
// A seat whose socket vanished without a deliverable close frame (killed
// app, dropped network) stops counting against the roster cap after this
// much silence — plus up to one stamp interval of measurement slack.
const GHOST_GRACE_MS = 20 * 60_000;
/** Liveness stamps refresh at most this often, so extra alarms stay write-free. */
const GHOST_STAMP_INTERVAL_MS = ALARM_INTERVAL_MS;
// How long lobby map nominations stay open before the relay rolls one at
// random. Unanimous nominations resolve immediately instead.
const PACK_VOTE_WINDOW_MS = 15_000;

type StoredPlayer = {
  id: string;
  name: string;
  avatar?: string | null;
  joinedAt: number;
  /**
   * Last alarm that saw a live socket for this seat. Absent on rooms
   * persisted before ghost reconciliation — stamped, never evicted, on
   * first sight so legacy seats age in instead of vanishing.
   */
  lastSeenAt?: number;
};

/**
 * Everything needed to render a room after eviction. Membership and progress
 * only: correctness of guesses stays on the hosting client, so this stays
 * relay state rather than game rules.
 */
/**
 * One team's private copy of the round: its own queue, cursor, found set and
 * per-target penalties. Both teams start from the same shuffled order, so the
 * race is fair while neither side can see the other's answers.
 */
type TeamBoard = {
  queue: string[];
  cursor: number;
  found: string[];
  heat: Record<string, number>;
  foundBy: Record<string, string>;
  streak: number;
  skips: number;
  lastSkipAt: number;
  lastMissAt: number | null;
  missCounts: Record<string, number>;
  lockoutUntil: Record<string, number>;
  adjudicatedMisses: string[];
};

function makeTeamBoard(queue: readonly string[]): TeamBoard {
  return {
    queue: [...queue],
    cursor: 0,
    found: [],
    heat: {},
    foundBy: {},
    streak: 0,
    skips: 0,
    lastSkipAt: 0,
    lastMissAt: null,
    missCounts: {},
    lockoutUntil: {},
    adjudicatedMisses: [],
  };
}

type PersistedRoom = {
  players: StoredPlayer[];
  hostId: string | null;
  /** Most recent handoff donor, so a refresh can reclaim an idle crown. */
  lastHostId: string | null;
  /** Host that started the current round, so a mid-round refresh can reclaim. */
  roundHostId: string | null;
  phase: Phase;
  packId: string | null;
  order: string[];
  orderIndex: number | null;
  found: string[];
  /** Wrong attempts it took to find each found region (per current target). */
  heat: Record<string, number>;
  /** Per-player round tallies, so rejoined clients recover the full score. */
  tallies: Record<string, { correct: number; misses: number }>;
  /** Finder of each found region, by feature id — replayed as badges. */
  foundBy: Record<string, string>;
  /** Seats that voted to return to the lobby during the current round. */
  lobbyVotes: string[];
  /** Lobby map nominations, by player id — the democratic random roll's pool. */
  packVotes: Record<string, string>;
  /** Relay-clock ms when nominations roll; null while none are open. */
  packVoteDeadline: number | null;
  /** The rolled winner; set exactly once per nomination window. */
  chosenPackId: string | null;
  /** Host's choice at start: does this round grant miss-streak hints. */
  hintsEnabled: boolean;
  /**
   * Relay-clock epoch ms when the current target was presented (start or
   * advance). Drives the shared versus stalemate hint; null outside play.
   */
  targetStartedAt: number | null;
  /** Authoritative match settings; lobby-persisted across rematches. */
  config: RoundConfig;
  /** Team seats for versus mode; persists across lobby rounds. */
  teams: Record<string, TeamId>;
  /** Relay-clock ms when a blitz round expires; null in stopwatch mode. */
  deadlineAt: number | null;
  /** Why the round ended; null until victory. */
  endReason: "cleared" | "timeout" | "forfeit" | null;
  /** Consecutive correct verdicts in blitz mode; drives +5s combo bonus. */
  blitzStreak: number;
  /** Versus split race: one full board per team; null outside versus. */
  teamBoards: Record<TeamId, TeamBoard> | null;
  /** Versus victory-only: winning team, null for a dead heat. */
  winnerTeam: TeamId | null;
  /** Seed for the victory carry-wheel; persisted so a mid-victory refresh crowns the same player. */
  wheelSeed: number | null;
  startedAt: number | null;
  /** Last broker heartbeat wall-clock; a throttle, not game state. */
  brokerBeatAt?: number;
};

type SocketAttachment = { playerId: string };

/** Vote state scoped to the current lobby/round; every site clears it as a unit. */
function emptyBallot(): Pick<
  PersistedRoom,
  "lobbyVotes" | "packVotes" | "packVoteDeadline" | "chosenPackId"
> {
  return { lobbyVotes: [], packVotes: {}, packVoteDeadline: null, chosenPackId: null };
}

function clearBallot(room: PersistedRoom): void {
  Object.assign(room, emptyBallot());
}

export class GameRoom extends DurableObject<Env> {
  private readonly roomId: string;
  private room: PersistedRoom | null = null;
  private sockets = new Map<string, WebSocket>();
  private pending = new Map<WebSocket, number>();
  private lastCursorAt = new Map<string, number>();
  private msgBuckets = new Map<string, { windowStart: number; count: number }>();
  private ready: Promise<void> | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.roomId = ctx.id.name ?? ctx.id.toString();
    // Answered by the runtime while hibernating, so keepalives never wake us.
    // Built from the shared frames — a client-side rename would otherwise
    // silently turn every keepalive into a billable wake-up.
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
      this.room = {
        players: [],
        hostId: null,
        lastHostId: null,
        roundHostId: null,
        phase: "lobby",
        packId: null,
        order: [],
        orderIndex: null,
        found: [],
        heat: {},
        tallies: {},
        foundBy: {},
        lobbyVotes: [],
        packVotes: {},
        packVoteDeadline: null,
        chosenPackId: null,
        hintsEnabled: true,
        wheelSeed: null,
        startedAt: null,
        targetStartedAt: null,
        config: { ...DEFAULT_ROUND_CONFIG },
        teams: {},
        deadlineAt: null,
        endReason: null,
        blitzStreak: 0,
        teamBoards: null,
        winnerTeam: null,
      };
      await this.persist();
    }

    const url = new URL(request.url);
    const playerId = url.searchParams.get("player") || crypto.randomUUID();
    const returning = this.room?.players.some((p) => p.id === playerId) ?? false;
    if (!returning && this.room !== null && this.room.players.length >= MAX_PARTICIPANTS) {
      return rejectUpgrade("room-full", CLOSE_ROOM_FULL);
    }

    const pair = new WebSocketPair();
    const server = pair[1];
    server.serializeAttachment({ playerId } satisfies SocketAttachment);
    this.ctx.acceptWebSocket(server, [`player:${playerId}`, `room:${this.roomId}`]);
    this.pending.set(server, Date.now());
    // Enforce the hello deadline on its own schedule: waiting out the full
    // heartbeat cadence would let a hello-less socket linger ~10 minutes.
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
      await this.join(ws, playerId, message.name, message.avatar);
      return;
    }
    if (!this.room?.players.some((p) => p.id === playerId)) {
      this.sendTo(ws, { t: "rejected", reason: "hello required" });
      return;
    }
    if (this.exceedsMessageBudget(playerId)) {
      return;
    }

    switch (message.t) {
      case "guess":
        if (typeof message.featureId !== "string" || !message.featureId || message.featureId.length > 64) {
          this.sendTo(ws, { t: "rejected", reason: "invalid guess" });
          break;
        }
        if (this.versusRaceActive()) {
          // Split race: the relay is the adjudicator, so neither team waits on
          // the host's connection and no answer ever crosses teams.
          await this.handleVersusGuess(playerId, message.featureId);
          break;
        }
        this.broadcast({ t: "guess", featureId: message.featureId, byPlayer: playerId });
        break;
      case "skip":
        await this.handleVersusSkip(playerId);
        break;
      case "cursor":
        this.relayCursor(ws, playerId, message.x, message.y);
        break;
      case "start":
        await this.start(
          playerId,
          message.packId,
          message.order,
          message.hints,
          (message as { config?: Partial<RoundConfig> }).config,
        );
        break;
      case "set-config":
        await this.setConfig(playerId, (message as { config: Partial<RoundConfig> }).config);
        break;
      case "set-team":
        await this.setTeam(
          playerId,
          (message as { team: TeamId }).team,
          (message as { targetPlayerId?: string }).targetPlayerId,
        );
        break;
      case "balance-teams":
        await this.balanceRoster(playerId);
        break;
      case "blitz-timeout":
        await this.resolveTimeoutIfDue();
        break;
      case "verdict":
        await this.verdict(playerId, message.outcome);
        break;
      case "advance":
        await this.advance(playerId, message.index);
        break;
      case "win":
        await this.win(playerId, message.seconds, message.guesses);
        break;
      case "lobby":
        await this.backToLobby(playerId);
        break;
      case "vote-lobby":
        await this.voteLobby(playerId);
        break;
      case "pack-vote":
        await this.packVote(playerId, message.packId);
        break;
      case "pack-vote-resolve":
        await this.resolvePackVotesIfDue();
        break;
      default:
        this.sendTo(ws, { t: "rejected", reason: "unknown message" });
    }
  }

  /**
   * Sliding one-second bucket per seat. Cursors are floored well under the
   * limit, so legitimate play never touches it — this only caps hostile
   * floods of billable invocations.
   */
  private exceedsMessageBudget(playerId: string): boolean {
    const now = Date.now();
    let bucket = this.msgBuckets.get(playerId);
    if (!bucket || now - bucket.windowStart >= MESSAGE_BURST_WINDOW_MS) {
      bucket = { windowStart: now, count: 0 };
      this.msgBuckets.set(playerId, bucket);
    }
    bucket.count += 1;
    return bucket.count > MESSAGE_BURST_LIMIT;
  }

  /** Live pointer positions are pure relay traffic: no storage, sender excluded. */
  private relayCursor(sender: WebSocket, playerId: string, x: unknown, y: unknown): void {
    if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }
    // A cursor with no audience is pure cost: solo embedded sessions would
    // otherwise bill relay requests that nobody can ever receive.
    if (this.ctx.getWebSockets().length <= 1) {
      return;
    }
    const now = Date.now();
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
      // A reconnect already took the player's seat; this is just the stale twin.
      return;
    }
    this.sockets.delete(playerId);
    this.lastCursorAt.delete(playerId);
    this.msgBuckets.delete(playerId);
    if (!this.room) {
      return;
    }
    await this.removeSeat(this.room, playerId);
  }

  /**
   * Drops one seat and settles everything that depended on it — vote rolls,
   * host handoff, instant unanimity, teardown on the last departure. Shared
   * by the socket-close path and the alarm's ghost sweep so both leave the
   * room in exactly the same shape.
   */
  private async removeSeat(room: PersistedRoom, playerId: string): Promise<void> {
    const departed = room.players.find((p) => p.id === playerId);
    room.players = room.players.filter((p) => p.id !== playerId);
    if (departed) {
      console.log(JSON.stringify({
        event: "player_leave",
        roomId: this.roomId,
        playerId,
        name: departed.name,
        secondsPlayed: Math.round((Date.now() - departed.joinedAt) / 1000),
      }));
    }
    if (room.players.length === 0) {
      await this.teardown();
      return;
    }
    room.lobbyVotes = room.lobbyVotes.filter((id) => id !== playerId);
    delete room.packVotes[playerId];
    delete room.teams[playerId];
    if (Object.keys(room.packVotes).length === 0) {
      room.packVoteDeadline = null;
    }
    if (room.players.length <= 1 && room.chosenPackId === null) {
      // Back down to a solo seat: a rolling window has no audience left to
      // race, so it closes and the nomination reverts to a pre-selection.
      room.packVoteDeadline = null;
    }
    if (room.hostId === playerId) {
      room.lastHostId = playerId;
      room.hostId = room.players[0].id;
      this.broadcast({ t: "host", hostId: room.hostId });
    }
    // The leaver may have been the only holdout: everyone still present who
    // voted is now a unanimous room, so honor it without another click.
    if (this.unanimousLobbyVote(room)) {
      await this.resetToLobby(room);
      return;
    }
    // Same for nominations: the leaver may have been the last missing pick.
    if (
      room.phase === "lobby" &&
      room.chosenPackId === null &&
      room.packVoteDeadline !== null &&
      isUnanimous(new Set(Object.keys(room.packVotes)), room.players.map((p) => p.id))
    ) {
      await this.resolvePackChoice(room);
      return;
    }
    // A split race with an empty side has nobody left to race: end it now as
    // a forfeit instead of leaving the survivors chasing a ghost.
    if (room.phase === "playing" && room.config.mode === "versus" && room.teamBoards) {
      const reds = room.players.filter((p) => room.teams[p.id] === "red").length;
      const blues = room.players.filter((p) => room.teams[p.id] === "blue").length;
      if (reds === 0 && blues > 0) {
        await this.endVersusVictory(room, "blue", "forfeit");
        return;
      }
      if (blues === 0 && reds > 0) {
        await this.endVersusVictory(room, "red", "forfeit");
        return;
      }
    }
    await this.persist();
    if (room.config.mode === "versus" && room.phase !== "lobby" && room.teamBoards) {
      this.broadcastTeamSnapshots(room);
    } else {
      this.broadcast({ t: "snapshot", snapshot: this.snapshot(room) });
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }

  async alarm(): Promise<void> {
    // Alarms wake a hibernated DO with no in-memory state; every predicate
    // below reads persisted state, so hydrate before deciding anything.
    await this.ensureReady();
    const now = Date.now();
    for (const [ws, joinedAt] of this.pending) {
      if (now - joinedAt > HELLO_TIMEOUT_MS) {
        this.pending.delete(ws);
        ws.close(CLOSE_HELLO_TIMEOUT, "hello-timeout");
      }
    }
    if (this.ctx.getWebSockets().length === 0 || this.isEmpty()) {
      await this.teardown();
      return;
    }
    // The alarm may have been set to a nomination deadline rather than the
    // regular heartbeat; settle the roll before resuming the cadence.
    await this.resolvePackVotesIfDue();
    await this.resolveTimeoutIfDue();
    await this.reconcileGhosts();
    if (!this.room) {
      // The last seat turned out to be a ghost; teardown already cleared
      // storage and the alarm, so resume nothing.
      return;
    }
    await this.heartbeatBroker();
    await this.scheduleAlarm();
  }

  private async join(ws: WebSocket, playerId: string, rawName: string, rawAvatar: unknown): Promise<void> {
    const room = this.room;
    if (!room) {
      return;
    }
    this.pending.delete(ws);
    const name = (rawName || "").trim().slice(0, MAX_NAME_LENGTH) || "Player";
    // Avatars render as <img src>, so the only sanitization that matters is
    // "is it an https URL we are willing to display"; rewriting the string
    // would just corrupt it.
    const avatar =
      typeof rawAvatar === "string" &&
      rawAvatar.startsWith("https://") &&
      rawAvatar.length <= MAX_AVATAR_LENGTH
        ? rawAvatar
        : null;
    let player = room.players.find((p) => p.id === playerId);
    if (!player) {
      player = { id: playerId, name, joinedAt: Date.now(), lastSeenAt: Date.now() };
      room.players.push(player);
      console.log(JSON.stringify({ event: "player_join", roomId: this.roomId, playerId, name }));
    } else {
      player.name = name;
      player.lastSeenAt = Date.now();
    }
    player.avatar = avatar;
    this.sockets.set(playerId, ws);
    if (room.config.mode === "versus" && room.teams[playerId] !== "red" && room.teams[playerId] !== "blue") {
      room.teams[playerId] = assignNextTeam(room.teams, room.players.map((p) => p.id));
    }

    const electedHost = room.hostId === null;
    // A page refresh can close the old socket before the new hello arrives,
    // which hands the crown away; the refresher takes it back so Start never
    // wanders away from the room's owner.
    const reclaimable =
      !electedHost && room.hostId !== playerId &&
      (room.phase === "lobby" ? room.lastHostId === playerId : room.roundHostId === playerId);
    if (electedHost || reclaimable) {
      room.hostId = playerId;
    }
    // A solo nomination sat windowless waiting for company (see packVote):
    // this join is that company, so the countdown starts now.
    if (
      room.phase === "lobby" &&
      room.chosenPackId === null &&
      room.packVoteDeadline === null &&
      Object.keys(room.packVotes).length > 0 &&
      room.players.length > 1
    ) {
      room.packVoteDeadline = Date.now() + PACK_VOTE_WINDOW_MS;
      await this.ctx.storage.setAlarm(room.packVoteDeadline);
    }
    await this.persist();
    this.sendTo(ws, {
      t: "welcome",
      you: playerId,
      snapshot: this.snapshot(room, true, room.teams[playerId] ?? null),
    });
    if (electedHost || reclaimable) {
      this.broadcast({ t: "host", hostId: playerId });
    }
    // The joiner already holds the freshest state via welcome; re-sending
    // the identical snapshot to that socket doubles its parse for nothing.
    if (room.config.mode === "versus" && room.phase !== "lobby" && room.teamBoards) {
      this.broadcastTeamSnapshots(room, false, ws);
    } else {
      this.broadcast({ t: "snapshot", snapshot: this.snapshot(room) }, ws);
    }
  }

  private async start(hostId: string, packId: unknown, order: unknown, hints: unknown, rawConfig?: unknown): Promise<void> {
    if (!this.requireHost(hostId)) {
      return;
    }
    if (
      typeof packId !== "string" ||
      !packId ||
      !Array.isArray(order) ||
      order.length === 0 ||
      order.length > MAX_ORDER_LENGTH ||
      order.some((id) => typeof id !== "string" || !id || id.length > MAX_ORDER_ID_LENGTH)
    ) {
      this.denyHost(hostId, "invalid start");
      return;
    }
    const sequence = order as string[];
    if (new Set(sequence).size !== sequence.length) {
      this.denyHost(hostId, "duplicate order entries");
      return;
    }
    const room = this.room;
    if (!room) {
      return;
    }
    // Once the roll has spoken, the reveal owns the start: only the chosen
    // pack may launch. But if the host is asking for a DIFFERENT pack, the
    // choice must have failed to load on their end — clear it and hand
    // control back instead of bricking the lobby behind a hidden Start.
    if (room.chosenPackId !== null && packId !== room.chosenPackId) {
      clearBallot(room);
    }
    room.phase = "playing";
    room.packId = packId;
    room.order = sequence;
    room.orderIndex = 0;
    room.found = [];
    room.heat = {};
    room.tallies = {};
    room.foundBy = {};
    if (rawConfig !== undefined && (typeof rawConfig !== "object" || rawConfig === null)) {
      this.denyHost(hostId, "invalid config");
      return;
    }
    if (rawConfig !== undefined) {
      const partial = rawConfig as Partial<RoundConfig>;
      room.config = sanitizeRoundConfig({ ...room.config, ...partial }, room.config);
      // Versus ships hint-free: only an explicit hints choice enables them.
      if (partial.mode === "versus" && typeof partial.hints !== "boolean") {
        room.config.hints = false;
      } else if (partial.mode === "coop" && typeof partial.hints !== "boolean") {
        room.config.hints = true;
      }
      room.hintsEnabled = room.config.hints;
    } else {
      room.config.hints = hints !== false;
      room.hintsEnabled = room.config.hints;
    }
    // Versus needs two seats; a solo Versus start coerces to co-op.
    if (room.players.length < 2) {
      room.config.mode = "coop";
    }
    if (room.config.mode === "versus") {
      // Versus is a hint-free split race, enforced here so no client can opt in.
      room.config.hints = false;
      room.hintsEnabled = false;
      ensureTeamsPopulated(room.teams, room.players.map((p) => p.id));
      const vals = Object.values(room.teams);
      if (!vals.includes("red") || !vals.includes("blue")) {
        Object.assign(room.teams, balanceTeams(room.players.map((p) => p.id), () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32));
      }
      // Both teams race the exact same shuffled order on private copies.
      room.teamBoards = {
        red: makeTeamBoard(sequence),
        blue: makeTeamBoard(sequence),
      };
    } else {
      room.teamBoards = null;
    }
    room.winnerTeam = null;
    clearBallot(room);
    room.startedAt = Date.now();
    room.targetStartedAt = room.startedAt;
    room.roundHostId = hostId;
    room.endReason = null;
    room.blitzStreak = 0;
    if (room.config.timer === "blitz") {
      const limitMs = (room.config.timeLimitSec ?? 60) * 1000;
      room.deadlineAt = room.startedAt + limitMs;
      await this.persist();
      await this.armSoonestAlarm(limitMs);
    } else {
      room.deadlineAt = null;
      await this.persist();
    }
    // The one broadcast that carries the order: every seat's copy for the
    // whole round comes from right here (or their later welcome). In versus
    // each seat receives its own team's board, never the opponent's.
    if (room.config.mode === "versus" && room.teamBoards) {
      this.broadcastTeamSnapshots(room, true);
    } else {
      this.broadcast({ t: "snapshot", snapshot: this.snapshot(room, true) });
    }
  }

  private async verdict(hostId: string, outcome: unknown): Promise<void> {
    if (this.versusRaceActive()) {
      // The relay owns versus adjudication; a host verdict is stale (or forged).
      return;
    }
    if (!this.requireHost(hostId)) {
      return;
    }
    const parsed = outcome as Partial<GuessOutcome> | null;
    if (
      !parsed ||
      typeof parsed.featureId !== "string" ||
      typeof parsed.byPlayer !== "string" ||
      typeof parsed.correct !== "boolean"
    ) {
      this.denyHost(hostId, "invalid verdict");
      return;
    }
    const room = this.room;
    if (!room) {
      return;
    }
    if (!room.players.some((p) => p.id === parsed.byPlayer)) {
      this.denyHost(hostId, "unknown player");
      return;
    }
    if (room.phase !== "playing") {
      return;
    }
    if (room.deadlineAt !== null && Date.now() >= room.deadlineAt) {
      await this.endByTimeout(room);
      return;
    }
    const remaining = Math.max(0, room.order.length - room.found.length);
    if (parsed.correct && room.found.includes(parsed.featureId)) {
      // Duplicate verdict for an already-found feature: nothing to record,
      // but clients still want the echo for click feedback. Skip the write.
      this.broadcast({
        t: "verdict",
        outcome: {
          featureId: parsed.featureId,
          byPlayer: parsed.byPlayer,
          correct: true,
          remaining,
        },
      });
      return;
    }
    // The relay owns round bookkeeping (heat + per-player tallies) so
    // rejoined clients recover the full history, not just their tenure.
    const tally = room.tallies[parsed.byPlayer] ?? { correct: 0, misses: 0 };
    if (parsed.correct) {
      if (!room.found.includes(parsed.featureId)) {
        room.found.push(parsed.featureId);
        tally.correct += 1;
        room.foundBy[parsed.featureId] = parsed.byPlayer;
      }
    } else {
      tally.misses += 1;
      const target = room.orderIndex !== null ? room.order[room.orderIndex] : null;
      if (target !== null) {
        room.heat[target] = (room.heat[target] ?? 0) + 1;
      }
    }
    room.tallies[parsed.byPlayer] = tally;
    let timeDeltaMs: number | undefined;
    if (room.config.timer === "blitz" && room.deadlineAt !== null) {
      room.blitzStreak = parsed.correct ? room.blitzStreak + 1 : 0;
      timeDeltaMs = computeBlitzDeltaMs(parsed.correct, room.blitzStreak);
      const limitMs = (room.config.timeLimitSec ?? 60) * 1000;
      const capMs = Math.max(limitMs * 2, 180_000);
      room.deadlineAt = Math.min(Date.now() + capMs, room.deadlineAt + timeDeltaMs);
    }
    // remaining was computed pre-push; restamp after bookkeeping.
    // A host-computed versus lockout rides along when sane; anything else
    // is dropped so a forged client cannot invent or stretch a penalty.
    const lockoutMs =
      typeof parsed.lockoutMs === "number" &&
      Number.isFinite(parsed.lockoutMs) &&
      parsed.lockoutMs > 0 &&
      parsed.lockoutMs <= 5_000
        ? Math.round(parsed.lockoutMs)
        : undefined;
    const stamped: GuessOutcome = {
      featureId: parsed.featureId,
      byPlayer: parsed.byPlayer,
      correct: parsed.correct,
      remaining: Math.max(0, room.order.length - room.found.length),
      ...(timeDeltaMs !== undefined ? { deadlineAt: room.deadlineAt, timeDeltaMs } : {}),
      ...(lockoutMs !== undefined ? { lockoutMs } : {}),
    };
    await this.persist();
    this.broadcast({ t: "verdict", outcome: stamped });
    if (room.config.timer === "blitz" && room.deadlineAt !== null) {
      if (room.deadlineAt <= Date.now()) {
        await this.endByTimeout(room);
        return;
      }
      if (timeDeltaMs !== undefined && timeDeltaMs < 0) {
        await this.armSoonestAlarm(Math.max(100, room.deadlineAt - Date.now()));
      } else if (timeDeltaMs !== undefined && timeDeltaMs > 0) {
        await this.armSoonestAlarm(Math.max(100, room.deadlineAt - Date.now()));
      }
    }
  }

  private async advance(hostId: string, index: unknown): Promise<void> {
    if (this.versusRaceActive()) {
      return;
    }
    if (!this.requireHost(hostId)) {
      return;
    }
    const room = this.room;
    if (!room) {
      return;
    }
    const current = room.orderIndex ?? -1;
    if (typeof index !== "number" || !Number.isInteger(index)) {
      this.denyHost(hostId, "invalid advance");
      return;
    }
    if (index <= current) {
      // Racing verdicts can advance twice from a stale index; a redundant
      // advance is benign, so absorb it silently instead of toasting an error.
      return;
    }
    if (index >= room.order.length) {
      this.denyHost(hostId, "invalid advance");
      return;
    }
    room.orderIndex = index;
    room.targetStartedAt = Date.now();
    await this.persist();
    this.broadcast({ t: "snapshot", snapshot: this.snapshot(room) });
  }

  private async win(hostId: string, seconds: unknown, guesses: unknown): Promise<void> {
    if (this.versusRaceActive()) {
      return;
    }
    if (!this.requireHost(hostId)) {
      return;
    }
    const room = this.room;
    if (!room) {
      return;
    }
    if (room.phase !== "playing" || room.found.length < room.order.length) {
      this.denyHost(hostId, "win not earned");
      return;
    }
    if (typeof seconds !== "number" || typeof guesses !== "number") {
      this.denyHost(hostId, "invalid win");
      return;
    }
    // The relay owns the clock: startedAt was stamped here, so finish time is
    // restamped rather than trusted from the hosting client.
    const stampedSeconds =
      room.startedAt !== null ? Math.round((Date.now() - room.startedAt) / 1000) : seconds;
    room.phase = "victory";
    room.endReason = "cleared";
    room.deadlineAt = null;
    // The carry wheel must crown the same player on every screen: one relay
    // rolled seed, persisted and fanned out to all clients, beats N local
    // Math.randoms — and survives a refresh mid-victory via the snapshot.
    room.wheelSeed = crypto.getRandomValues(new Uint32Array(1))[0];
    await this.persist();
    console.log(JSON.stringify({
      event: "round_complete",
      roomId: this.roomId,
      packId: room.packId,
      seconds: stampedSeconds,
      guesses,
      players: room.players.map((p) => ({
        name: p.name,
        correct: room.tallies[p.id]?.correct ?? 0,
        misses: room.tallies[p.id]?.misses ?? 0,
      })),
    }));
    this.broadcast({
      t: "win",
      seconds: stampedSeconds,
      guesses,
      wheelSeed: room.wheelSeed,
      reason: "cleared",
      foundCount: room.found.length,
    });
  }

  /**
   * Host-only: clear the round and reopen the map picker, so a finished room
   * can change packs without tearing the activity down and rejoining.
   */
  private async backToLobby(hostId: string): Promise<void> {
    if (!this.requireHost(hostId)) {
      return;
    }
    const room = this.room;
    if (!room || room.phase === "lobby") {
      return;
    }
    await this.resetToLobby(room);
  }

  /**
   * Any player toggles a vote to abandon the round; once every seat present
   * has voted — trivially and instantly true solo — the picker reopens
   * without waiting on the host. Voting again rescinds.
   */
  private async voteLobby(playerId: string): Promise<void> {
    const room = this.room;
    if (!room || room.phase === "lobby") {
      return;
    }
    const votes = new Set(room.lobbyVotes);
    if (!votes.delete(playerId)) {
      votes.add(playerId);
    }
    // Rebuild in seat order so a voter who already left never lingers.
    room.lobbyVotes = room.players.filter((p) => votes.has(p.id)).map((p) => p.id);
    if (this.unanimousLobbyVote(room)) {
      await this.resetToLobby(room);
      return;
    }
    await this.persist();
    this.broadcast({ t: "snapshot", snapshot: this.snapshot(room) });
  }

  private unanimousLobbyVote(room: PersistedRoom): boolean {
    return isUnanimous(new Set(room.lobbyVotes), room.players.map((p) => p.id));
  }

  /**
   * Lobby map nomination: every seat (not just the host) names a pack; the
   * first nomination opens a window, unanimous nominations close it instantly,
   * and when the window expires the relay rolls a weighted-random winner.
   * Re-nominating moves the seat's vote.
   */
  private async packVote(playerId: string, rawPackId: unknown): Promise<void> {
    const room = this.room;
    if (!room || room.phase !== "lobby" || room.chosenPackId !== null) {
      return;
    }
    if (typeof rawPackId !== "string" || !PACK_IDS.includes(rawPackId)) {
      const ws = this.sockets.get(playerId);
      if (ws) {
        this.sendTo(ws, { t: "rejected", reason: "invalid pack vote" });
      }
      return;
    }
    if (room.packVotes[playerId] === rawPackId && room.packVoteDeadline !== null) {
      // The picker UI invites re-clicks of an already-nominated card; state is
      // provably unchanged, so skip the blob write and snapshot fan-out.
      return;
    }
    room.packVotes[playerId] = rawPackId;
    if (room.players.length <= 1) {
      // Solo: a nomination is just a pre-selection. No window, no roll — the
      // lone seat starts their own pick with the Start button. The countdown
      // begins only when a second seat arrives (see join()).
      await this.persist();
      this.broadcast({ t: "snapshot", snapshot: this.snapshot(room) });
      return;
    }
    if (room.packVoteDeadline === null) {
      room.packVoteDeadline = Date.now() + PACK_VOTE_WINDOW_MS;
      // The relay rolls at the deadline itself, so an all-backgrounded room
      // (throttled client timers) still resolves — nudges are just polish.
      await this.ctx.storage.setAlarm(room.packVoteDeadline);
    }
    if (isUnanimous(new Set(Object.keys(room.packVotes)), room.players.map((p) => p.id))) {
      await this.resolvePackChoice(room);
      return;
    }
    await this.persist();
    this.broadcast({ t: "snapshot", snapshot: this.snapshot(room) });
  }

  /**
   * Seats whose socket disappeared without a close frame never trigger
   * webSocketClose, so only this periodic sweep can reclaim them — otherwise
   * ghosts hold the roster cap forever while broadcasts keep serializing for
   * nobody. Live sockets and legacy seats (no stamp yet) just get stamped.
   */
  private async reconcileGhosts(): Promise<void> {
    const room = this.room;
    if (!room || room.players.length === 0) {
      return;
    }
    const live = new Set<string>();
    for (const ws of this.ctx.getWebSockets()) {
      const attached = ws.deserializeAttachment() as SocketAttachment | null;
      if (attached && typeof attached.playerId === "string") {
        live.add(attached.playerId);
      }
    }
    const now = Date.now();
    // Restamping is throttled so the extra alarms this DO now wakes for
    // (hello deadlines, nomination rolls) don't buy a blob write each.
    const plan = planGhostSweep(room.players, live, now, GHOST_GRACE_MS, GHOST_STAMP_INTERVAL_MS);
    let touched = plan.stamps.size > 0;
    for (const [playerId, at] of plan.stamps) {
      const player = room.players.find((p) => p.id === playerId);
      if (player) {
        player.lastSeenAt = at;
      }
    }
    if (plan.ghosts.length > 0) {
      // removeSeat persists and rebroadcasts per departure, which also
      // carries any stamps made above.
      for (const playerId of plan.ghosts) {
        if (!this.room) {
          return;
        }
        await this.removeSeat(this.room, playerId);
      }
      return;
    }
    if (touched) {
      await this.persist();
    }
  }

  /**
   * The alarm fires at the deadline, but a foregrounded client's nudge can
   * land a beat sooner — same predicate either way.
   */
  private async resolvePackVotesIfDue(): Promise<void> {
    const room = this.room;
    if (
      !room ||
      room.phase !== "lobby" ||
      room.chosenPackId !== null ||
      room.packVoteDeadline === null ||
      Date.now() < room.packVoteDeadline
    ) {
      return;
    }
    await this.resolvePackChoice(room);
  }

  /**
   * Weighted roll: each nomination is one ticket, so a pack three players
   * picked is three times as likely — consensus shapes the odds without
   * taking the choice away from the minority.
   */
  private async resolvePackChoice(room: PersistedRoom): Promise<void> {
    const tickets = Object.values(room.packVotes);
    if (tickets.length === 0) {
      room.packVoteDeadline = null;
      await this.persist();
      return;
    }
    room.chosenPackId = pickTicket(
      tickets,
      () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32,
    );
    await this.persist();
    console.log(JSON.stringify({
      event: "pack_chosen",
      roomId: this.roomId,
      packId: room.chosenPackId,
      tickets: tickets.length,
    }));
    this.broadcast({ t: "snapshot", snapshot: this.snapshot(room) });
  }

  private async resetToLobby(room: PersistedRoom): Promise<void> {
    room.phase = "lobby";
    room.orderIndex = null;
    room.found = [];
    room.heat = {};
    room.tallies = {};
    room.foundBy = {};
    room.startedAt = null;
    room.roundHostId = null;
    clearBallot(room);
    room.hintsEnabled = room.config.hints;
    room.wheelSeed = null;
    room.deadlineAt = null;
    room.targetStartedAt = null;
    room.endReason = null;
    room.blitzStreak = 0;
    room.foundBy = {};
    room.teamBoards = null;
    room.winnerTeam = null;
    await this.persist();
    this.broadcast({ t: "snapshot", snapshot: this.snapshot(room) });
  }

  private async setConfig(hostId: string, raw: unknown): Promise<void> {
    if (!this.requireHost(hostId)) return;
    const room = this.room;
    if (!room || room.phase !== "lobby") return;
    if (typeof raw !== "object" || raw === null) {
      this.denyHost(hostId, "invalid config");
      return;
    }
    room.config = sanitizeRoundConfig({ ...room.config, ...(raw as Partial<RoundConfig>) }, room.config);
    // Versus ships hint-free: switching mode is not consent to the stalemate
    // hint. Only an explicit hints toggle turns it on (and coop restores its
    // own miss-hint default when switched back).
    const partial = raw as Partial<RoundConfig>;
    if (partial.mode === "versus" && typeof partial.hints !== "boolean") {
      room.config.hints = false;
    } else if (partial.mode === "coop" && typeof partial.hints !== "boolean") {
      room.config.hints = true;
    }
    // sanitize forces hints off in versus; mirror that into the legacy flag.
    if (room.config.mode === "versus") {
      room.config.hints = false;
      ensureTeamsPopulated(room.teams, room.players.map((p) => p.id));
    }
    room.hintsEnabled = room.config.hints;
    await this.persist();
    this.broadcast({ t: "snapshot", snapshot: this.snapshot(room) });
  }

  private async setTeam(senderId: string, team: unknown, targetPlayerId?: unknown): Promise<void> {
    const room = this.room;
    if (!room || room.phase !== "lobby") return;
    if (team !== "red" && team !== "blue") {
      const ws = this.sockets.get(senderId);
      if (ws) this.sendTo(ws, { t: "rejected", reason: "invalid team" });
      return;
    }
    const target = typeof targetPlayerId === "string" ? targetPlayerId : senderId;
    if (!room.players.some((p) => p.id === target)) {
      const ws = this.sockets.get(senderId);
      if (ws) this.sendTo(ws, { t: "rejected", reason: "unknown player" });
      return;
    }
    if (target !== senderId && room.hostId !== senderId) {
      const ws = this.sockets.get(senderId);
      if (ws) this.sendTo(ws, { t: "rejected", reason: "not-host" });
      return;
    }
    room.teams[target] = team;
    await this.persist();
    this.broadcast({ t: "snapshot", snapshot: this.snapshot(room) });
  }

  private async balanceRoster(hostId: string): Promise<void> {
    if (!this.requireHost(hostId)) return;
    const room = this.room;
    if (!room || room.phase !== "lobby") return;
    Object.assign(
      room.teams,
      balanceTeams(room.players.map((p) => p.id), () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32),
    );
    await this.persist();
    this.broadcast({ t: "snapshot", snapshot: this.snapshot(room) });
  }

  private async resolveTimeoutIfDue(): Promise<void> {
    const room = this.room;
    if (!room || room.phase !== "playing" || room.deadlineAt === null) return;
    if (Date.now() < room.deadlineAt) {
      await this.armSoonestAlarm(room.deadlineAt - Date.now());
      return;
    }
    await this.endByTimeout(room);
  }

  private async endByTimeout(room: PersistedRoom): Promise<void> {
    if (room.phase !== "playing" || room.deadlineAt === null) return;
    room.phase = "victory";
    room.endReason = "timeout";
    room.deadlineAt = null;
    room.wheelSeed = crypto.getRandomValues(new Uint32Array(1))[0];
    const stampedSeconds = room.startedAt !== null ? Math.round((Date.now() - room.startedAt) / 1000) : 0;
    const totalGuesses = Object.values(room.tallies).reduce((s, t) => s + t.correct + t.misses, 0);
    const versus = room.config.mode === "versus" && room.teamBoards !== null;
    const progress = versus ? this.raceProgress(room) : null;
    const winner = progress ? decideVersusWinner(progress.red, progress.blue) : null;
    if (versus) {
      room.winnerTeam = winner;
    }
    await this.persist();
    console.log(JSON.stringify({
      event: "round_complete",
      roomId: this.roomId,
      packId: room.packId,
      seconds: stampedSeconds,
      guesses: totalGuesses,
      reason: "timeout",
      ...(winner ? { winnerTeam: winner } : {}),
    }));
    this.broadcast({
      t: "win",
      seconds: stampedSeconds,
      guesses: totalGuesses,
      wheelSeed: room.wheelSeed,
      reason: "timeout",
      foundCount: versus && progress
        ? Math.max(progress.red.foundCount, progress.blue.foundCount)
        : room.found.length,
      ...(progress ? { winnerTeam: winner, raceProgress: progress } : {}),
    });
  }

  /** True while a split-board versus race is live and relay-adjudicated. */
  private versusRaceActive(): boolean {
    const room = this.room;
    return (
      room !== null &&
      room.phase === "playing" &&
      room.config.mode === "versus" &&
      room.teamBoards !== null
    );
  }

  private raceProgress(room: PersistedRoom): RaceProgress {
    const boards = room.teamBoards!;
    const missesFor = (team: TeamId): number =>
      room.players.reduce(
        (sum, p) =>
          room.teams[p.id] === team ? sum + (room.tallies[p.id]?.misses ?? 0) : sum,
        0,
      );
    const status = (team: TeamId): TeamRaceStatus => {
      const board = boards[team];
      return {
        foundCount: board.found.length,
        total: board.queue.length,
        streak: board.streak,
        misses: missesFor(team),
        skips: board.skips,
        lastMissAt: board.lastMissAt,
      };
    };
    const redTarget = boards.red.queue[boards.red.cursor] ?? null;
    const blueTarget = boards.blue.queue[boards.blue.cursor] ?? null;
    return {
      red: status("red"),
      blue: status("blue"),
      sameTarget: redTarget !== null && redTarget === blueTarget,
    };
  }

  /**
   * Split-race guess handling: adjudicated here against the sender's own
   * board, so the host's connection is never in the path and the opposing
   * team only ever learns spoiler-free telemetry.
   */
  private async handleVersusGuess(playerId: string, featureId: string): Promise<void> {
    const room = this.room;
    if (!room || !room.teamBoards) return;
    const team = room.teams[playerId];
    if (team !== "red" && team !== "blue") return;
    const board = room.teamBoards[team];
    if (room.deadlineAt !== null && Date.now() >= room.deadlineAt) {
      await this.endByTimeout(room);
      return;
    }
    // Penalty box is relay-enforced: a scared client cannot click out of it.
    if (Date.now() < (board.lockoutUntil[playerId] ?? 0)) return;
    const target = board.queue[board.cursor] ?? null;
    if (target === null) return;
    const remaining = Math.max(0, board.queue.length - board.found.length);
    const opponent: TeamId = team === "red" ? "blue" : "red";

    if (board.found.includes(featureId)) {
      // A teammate already claimed it: green flash only, no double score.
      this.sendToTeam(team, {
        t: "verdict",
        outcome: { featureId, byPlayer: playerId, correct: true, remaining },
      });
      return;
    }

    const tally = room.tallies[playerId] ?? { correct: 0, misses: 0 };

    if (featureId === target) {
      board.found.push(featureId);
      board.foundBy[featureId] = playerId;
      board.cursor += 1;
      board.streak += 1;
      board.missCounts = {};
      board.lockoutUntil = {};
      board.adjudicatedMisses = [];
      tally.correct += 1;
      room.tallies[playerId] = tally;
      await this.persist();
      this.sendToTeam(team, {
        t: "verdict",
        outcome: {
          featureId,
          byPlayer: playerId,
          correct: true,
          remaining: Math.max(0, board.queue.length - board.found.length),
        },
      });
      if (board.found.length >= board.queue.length) {
        await this.endVersusVictory(room, team, "cleared");
        return;
      }
      this.broadcastTeamSnapshots(room);
      // Opponents get the count and the flame, never the feature id.
      this.sendToTeam(opponent, {
        t: "race-pulse",
        progress: this.raceProgress(room),
        event: { team, kind: "hit", streak: board.streak },
      });
      return;
    }

    const missKey = playerId + ":" + featureId;
    if (board.adjudicatedMisses.includes(missKey)) return;
    board.adjudicatedMisses.push(missKey);
    const count = (board.missCounts[playerId] ?? 0) + 1;
    board.missCounts[playerId] = count;
    const lockoutMs = versusLockoutMs(count);
    board.lockoutUntil[playerId] = Date.now() + lockoutMs;
    tally.misses += 1;
    room.tallies[playerId] = tally;
    board.heat[target] = (board.heat[target] ?? 0) + 1;
    board.streak = 0;
    board.lastMissAt = Date.now();
    await this.persist();
    this.sendToTeam(team, {
      t: "verdict",
      outcome: { featureId, byPlayer: playerId, correct: false, remaining, lockoutMs },
    });
    this.sendToTeam(opponent, {
      t: "race-pulse",
      progress: this.raceProgress(room),
      event: { team, kind: "miss", streak: 0 },
    });
  }

  /**
   * Skip moves the team's current target to the back of its own queue. It
   * costs the team its streak, so cherry-picking easy regions cannot farm one.
   */
  private async handleVersusSkip(playerId: string): Promise<void> {
    const room = this.room;
    if (!room || !room.teamBoards || room.phase !== "playing") return;
    const team = room.teams[playerId];
    if (team !== "red" && team !== "blue") return;
    const board = room.teamBoards[team];
    if (board.queue.length - board.cursor <= 1) return;
    if (Date.now() < (board.lockoutUntil[playerId] ?? 0)) return;
    if (Date.now() - board.lastSkipAt < SKIP_COOLDOWN_MS) return;
    const [skipped] = board.queue.splice(board.cursor, 1);
    if (skipped === undefined) return;
    board.queue.push(skipped);
    board.skips += 1;
    board.lastSkipAt = Date.now();
    board.streak = 0;
    // Per-target misses reset, but active teammate lockouts stay: skipping
    // must never launder somebody else's penalty box.
    board.missCounts = {};
    board.adjudicatedMisses = [];
    await this.persist();
    const opponent: TeamId = team === "red" ? "blue" : "red";
    this.sendToTeam(team, {
      t: "skipped",
      byPlayer: playerId,
      featureId: skipped,
      nextTarget: board.queue[board.cursor] ?? null,
      skipAvailableAt: board.lastSkipAt + SKIP_COOLDOWN_MS,
    });
    this.broadcastTeamSnapshots(room);
    this.sendToTeam(opponent, {
      t: "race-pulse",
      progress: this.raceProgress(room),
      event: { team, kind: "skip", streak: 0 },
    });
  }

  private async endVersusVictory(
    room: PersistedRoom,
    winner: TeamId,
    reason: "cleared" | "forfeit",
  ): Promise<void> {
    if (room.phase !== "playing") return;
    room.phase = "victory";
    room.endReason = reason;
    room.deadlineAt = null;
    room.winnerTeam = winner;
    room.wheelSeed = crypto.getRandomValues(new Uint32Array(1))[0];
    const stampedSeconds =
      room.startedAt !== null ? Math.round((Date.now() - room.startedAt) / 1000) : 0;
    const totalGuesses = Object.values(room.tallies).reduce(
      (s, t) => s + t.correct + t.misses,
      0,
    );
    const progress = this.raceProgress(room);
    await this.persist();
    console.log(JSON.stringify({
      event: "round_complete",
      roomId: this.roomId,
      packId: room.packId,
      seconds: stampedSeconds,
      guesses: totalGuesses,
      reason,
      winnerTeam: winner,
    }));
    this.broadcast({
      t: "win",
      seconds: stampedSeconds,
      guesses: totalGuesses,
      wheelSeed: room.wheelSeed,
      reason,
      foundCount: progress[winner].foundCount,
      winnerTeam: winner,
      raceProgress: progress,
    });
  }

  private socketsOfTeam(team: TeamId): WebSocket[] {
    const room = this.room;
    if (!room) return [];
    const out: WebSocket[] = [];
    for (const ws of this.ctx.getWebSockets()) {
      const attached = ws.deserializeAttachment() as SocketAttachment | null;
      const pid = attached?.playerId;
      if (pid && room.teams[pid] === team) out.push(ws);
    }
    return out;
  }

  private sendToTeam(team: TeamId, message: ServerMessage): void {
    const encoded = JSON.stringify(message);
    for (const ws of this.socketsOfTeam(team)) {
      if (ws.readyState === WebSocket.READY_STATE_OPEN) {
        ws.send(encoded);
      }
    }
  }

  /** Each socket receives the snapshot for its own team, never the other's. */
  private broadcastTeamSnapshots(
    room: PersistedRoom,
    withOrder = false,
    except?: WebSocket,
  ): void {
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except || ws.readyState !== WebSocket.READY_STATE_OPEN) continue;
      const attached = ws.deserializeAttachment() as SocketAttachment | null;
      const pid = attached?.playerId ?? null;
      const team = pid ? (room.teams[pid] ?? null) : null;
      ws.send(
        JSON.stringify({
          t: "snapshot",
          snapshot: this.snapshot(room, withOrder, team),
        } satisfies ServerMessage),
      );
    }
  }

  private requireHost(senderId: string): boolean {
    if (this.room?.hostId === senderId) {
      return true;
    }
    this.denyHost(senderId, "not-host");
    return false;
  }

  private denyHost(playerId: string, reason: string): void {
    const ws = this.sockets.get(playerId);
    if (ws) {
      this.sendTo(ws, { t: "rejected", reason });
    }
  }

  private async ensureReady(): Promise<void> {
    this.ready ??= (async () => {
      const stored = (await this.ctx.storage.get<PersistedRoom>("room")) ?? null;
      // Rooms persisted by older worker versions predate the vote fields;
      // fill them in so snapshot/close never dereference undefined.
      this.room =
        stored === null
          ? null
          : {
              ...emptyBallot(),
              ...stored,
              hintsEnabled: stored.hintsEnabled ?? true,
              config: sanitizeRoundConfig(
                (stored as Partial<PersistedRoom>).config ?? {
                  mode: "coop",
                  timer: "stopwatch",
                  hints: stored.hintsEnabled ?? true,
                },
                DEFAULT_ROUND_CONFIG,
              ),
              teams: (stored as Partial<PersistedRoom>).teams ?? {},
              deadlineAt: (stored as Partial<PersistedRoom>).deadlineAt ?? null,
              targetStartedAt: (stored as Partial<PersistedRoom>).targetStartedAt ?? null,
              endReason: (stored as Partial<PersistedRoom>).endReason ?? null,
              blitzStreak: (stored as Partial<PersistedRoom>).blitzStreak ?? 0,
              teamBoards: (stored as Partial<PersistedRoom>).teamBoards ?? null,
              winnerTeam: (stored as Partial<PersistedRoom>).winnerTeam ?? null,
            };
      if (this.room) {
        this.room.config.hints = this.room.config.hints ?? this.room.hintsEnabled;
      }
      for (const ws of this.ctx.getWebSockets()) {
        const attached = ws.deserializeAttachment() as SocketAttachment | null;
        if (attached && typeof attached.playerId === "string") {
          this.sockets.set(attached.playerId, ws);
        }
      }
    })();
    return this.ready;
  }

  private isEmpty(): boolean {
    return this.room === null || this.room.players.length === 0;
  }

  /**
   * Routine snapshots omit the round order: it never changes mid-round and
   * every seat received it in their welcome or the starting broadcast, so
   * re-shipping hundreds of feature ids per mutation is pure egress. Only
   * those two moments pass `withOrder`.
   */
  private snapshot(
    room: PersistedRoom,
    withOrder = false,
    forTeam: TeamId | null = null,
  ): RoomSnapshot {
    // In a split race, a seat sees its own team's board only — never the
    // opponent's found set, target, or order.
    const board =
      room.phase !== "lobby" && room.config.mode === "versus" && room.teamBoards && forTeam
        ? room.teamBoards[forTeam]
        : null;
    const race =
      room.config.mode === "versus" && room.teamBoards
        ? this.raceProgress(room)
        : undefined;
    return {
      hostId: room.hostId,
      players: room.players.map(({ id, name, avatar }) => ({
        id,
        name,
        ...(avatar ? { avatar } : {}),
      })),
      phase: room.phase,
      packId: room.packId,
      ...(withOrder ? { order: [...(board ? board.queue : room.order)] } : {}),
      orderIndex: board ? board.cursor : room.orderIndex,
      found: board ? board.found : room.found,
      heat: board ? board.heat : room.heat,
      tallies: room.tallies,
      foundBy: board ? board.foundBy : room.foundBy,
      ...(room.lobbyVotes.length > 0 ? { lobbyVotes: [...room.lobbyVotes] } : {}),
      ...(Object.keys(room.packVotes).length > 0 ? { packVotes: { ...room.packVotes } } : {}),
      ...(room.packVoteDeadline !== null && room.chosenPackId === null
        ? { packVoteDeadline: room.packVoteDeadline }
        : {}),
      ...(room.chosenPackId !== null ? { chosenPackId: room.chosenPackId } : {}),
      hintsEnabled: board ? false : room.hintsEnabled,
      ...(room.wheelSeed !== null && room.phase === "victory"
        ? { wheelSeed: room.wheelSeed }
        : {}),
      target: board
        ? (board.queue[board.cursor] ?? null)
        : room.orderIndex !== null
          ? (room.order[room.orderIndex] ?? null)
          : null,
      startedAt: room.startedAt,
      targetStartedAt: room.targetStartedAt,
      serverNow: Date.now(),
      config: { ...room.config },
      teams: { ...room.teams },
      deadlineAt: room.deadlineAt,
      ...(room.endReason !== null ? { endReason: room.endReason } : {}),
      ...(race ? { raceProgress: race } : {}),
      ...(room.config.mode === "versus" && room.phase === "victory"
        ? { winnerTeam: room.winnerTeam }
        : {}),
      ...(board ? { skipAvailableAt: board.lastSkipAt + SKIP_COOLDOWN_MS } : {}),
    };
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
      await this.ctx.storage.setAlarm(Date.now() + ALARM_INTERVAL_MS);
    }
  }

  /**
   * Arms an alarm `within` ms from now unless one already fires sooner.
   * Never clobbers a nearer deadline (e.g. a nomination roll).
   */
  private async armSoonestAlarm(within: number): Promise<void> {
    const deadline = Date.now() + within;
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
    await this.ctx.storage.deleteAll();
    await this.ctx.storage.deleteAlarm();
    this.room = null;
    this.ready = null;
    await this.releaseWithBroker();
  }

  private async heartbeatBroker(): Promise<void> {
    const room = this.room;
    // Early alarms (hello deadlines, nomination rolls) must not multiply
    // broker traffic: the TTL math assumes roughly one beat per interval.
    if (
      room &&
      room.brokerBeatAt !== undefined &&
      Date.now() - room.brokerBeatAt < ALARM_INTERVAL_MS * 0.75
    ) {
      return;
    }
    await this.brokerCall("heartbeat").catch(() => undefined);
    // Deliberately unpersisted: losing the stamp to an eviction just buys
    // one redundant beat, and saving it would cost a blob write every beat.
    if (room) {
      room.brokerBeatAt = Date.now();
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
