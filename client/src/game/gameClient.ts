import type {
  GuessOutcome,
  RaceProgress,
  RacePulseEvent,
  RoomSnapshot,
  ServerMessage,
} from "../../../shared/protocol";
import type {
  RoundConfig,
  TeamId,
} from "../../../shared/roundConfig";
import {
  DEFAULT_ROUND_CONFIG,
  computeTeamScores,
  versusLockoutMs,
} from "../../../shared/roundConfig.ts";
import type { MapPack } from "../../../shared/mappack";
import type { CloseInfo, Connection } from "../net/connection";
import { randomSeed, seededShuffle } from "./shuffle.ts";

const HINT_AFTER_MISSES = 3;
const TICK_MS = 250;
const NOTICE_MS = 4000;
const MAX_NAME_LENGTH = 32;
const TICKER_SIZE = 4;

export type VerdictMeta = {
  streak: number;
  brokenStreak: number;
  fast: boolean;
  timeDeltaMs?: number;
};

export type TickerEntry = {
  byPlayer: string;
  featureId: string;
  correct: boolean;
  /** Versus skip: the row reads "skipped X -> back of queue". */
  skipped?: boolean;
};

export type ScoreRow = {
  id: string;
  name: string;
  avatar: string | null;
  isYou: boolean;
  correct: number;
  misses: number;
  team: TeamId | null;
};

export type GameState = {
  phase: "boot" | "lobby" | "playing" | "victory";
  connectionKind: Connection["kind"] | null;
  you: string | null;
  name: string;
  players: { id: string; name: string; avatar: string | null; isHost: boolean; isYou: boolean; team: TeamId | null }[];
  isHost: boolean;
  packId: string | null;
  orderLength: number;
  foundIds: string[];
  target: string | null;
  elapsedSeconds: number;
  remainingSeconds: number | null;
  correct: number;
  misses: number;
  config: RoundConfig;
  teams: Record<string, TeamId>;
  yourTeam: TeamId | null;
  teamScores: { red: number; blue: number };
  deadlineAt: number | null;
  endReason: "cleared" | "timeout" | "forfeit" | null;
  foundCountAtEnd: number | null;
  /** Wrong attempts it took to find each region; drives fill-color tiers. */
  missesByRegion: Record<string, number>;
  /** Who found each found region; drives the finder badge on the map. */
  foundBy: Record<string, string>;
  /** Seats currently voted to return to the lobby; unanimous consent ends the round. */
  lobbyVotes: string[];
  /** Lobby map nominations by player id — feeds the democratic random roll. */
  packVotes: Record<string, string>;
  /** Relay-clock ms when nominations roll into a random choice; null while closed. */
  packVoteDeadline: number | null;
  /** The rolled winner; clients play the reveal, then the host starts it. */
  chosenPackId: string | null;
  /** Relay-clock minus local clock at the last snapshot, for deadline math. */
  clockOffsetMs: number | null;
  hintActive: boolean;
  /** This seat's versus penalty-box lockout, ms remaining; 0 when free. */
  lockoutRemainingMs: number;
  /** Versus: spoiler-free race telemetry for both teams. */
  raceProgress: RaceProgress | null;
  /** Versus: the freshest opponent event, for whiff/skip/flame cues. */
  lastRaceEvent: (RacePulseEvent & { at: number }) | null;
  /** Versus victory: relay-decided winner; null is a dead heat. */
  winnerTeam: TeamId | null;
  /** Versus: ms until this team may skip again; 0 when ready. */
  skipCooldownMs: number;
  /** Versus: the Skip action is available right now. */
  canSkip: boolean;
  /** Host's choice at start: does this round grant miss-streak hints. */
  hintsEnabled: boolean;
  /** Victory-only relay seed for the carry wheel; survives a mid-victory refresh. */
  wheelSeed: number | null;
  streak: number;
  bestStreak: number;
  ticker: TickerEntry[];
  win: { seconds: number; guesses: number; wheelSeed?: number; reason?: "cleared" | "timeout" | "forfeit"; foundCount?: number } | null;
  scoreboard: ScoreRow[];
  notice: { text: string; kind: "info" | "error" } | null;
};

export type GameEvents = {
  onState: (state: GameState) => void;
  onVerdict: (outcome: GuessOutcome, meta: VerdictMeta) => void;
  onLinkLost: (info: CloseInfo) => void;
  onPeerCursor: (byPlayer: string, x: number, y: number) => void;
};

type PlayerTally = { correct: number; misses: number };

/**
 * Client-side room brain. Renders ServerMessages into UI state and, while
 * hosting, adjudicates guesses into verdict/advance/win exactly as the
 * relay's host rules expect — over socket or local loopback alike.
 */
export class GameClient {
  private connection: Connection | null = null;
  /**
   * Latest relay state. The wire omits `order` from routine snapshots, so
   * everything this client holds is normalized to always carry the round's
   * order (see applySnapshot) and readers never re-check.
   */
  private snapshot: (RoomSnapshot & { order: string[] }) | null = null;
  private you: string | null = null;
  private connected = false;
  private correct = 0;
  private misses = 0;
  private roundGuesses = 0;
  private roundKey: number | null = null;
  private lastOrderIndex: number | null = null;
  private missesByTarget = new Map<string, number>();
  /** Wrong attempts it took to find each region, frozen at the moment of finding. */
  private foundHeat = new Map<string, number>();
  private missedRegions = new Set<string>();
  private foundByRegion: Record<string, string> = {};
  private lobbyVotes: string[] = [];
  private packVotes: Record<string, string> = {};
  private packVoteDeadline: number | null = null;
  private chosenPackId: string | null = null;
  private hintsEnabled = true;
  private wheelSeed: number | null = null;
  private config: RoundConfig = { ...DEFAULT_ROUND_CONFIG };
  private teams: Record<string, TeamId> = {};
  private deadlineAt: number | null = null;
  private endReason: "cleared" | "timeout" | "forfeit" | null = null;
  private foundCountAtEnd: number | null = null;
  private timeoutNudged = false;
  private tallies = new Map<string, PlayerTally>();
  /** Relay-clock minus local-clock at the last snapshot, so elapsed time survives device clock skew. */
  private clockOffset: number | null = null;
  private ticker: TickerEntry[] = [];
  private win: GameState["win"] = null;
  private streak = 0;
  private bestStreak = 0;
  private targetShownAt = Date.now();
  private pendingGuesses = new Set<string>();
  private adjudicatedMisses = new Set<string>();
  /** Relay-clock ms when the current target was presented; stalemate clock. */
  private targetStartedAt: number | null = null;
  /** Host-side: consecutive misses per player on the current target (Co-op only now). */
  private versusMissCounts = new Map<string, number>();
  /** Host-side: penalty-box expiry per player on the current target (Co-op only now). */
  private versusLockoutUntil = new Map<string, number>();
  /** This seat's penalty-box expiry; null when free to click. */
  private lockoutUntil: number | null = null;
  private lockoutTimer: ReturnType<typeof setInterval> | null = null;
  /** Versus race telemetry, straight from the relay. */
  private raceProgress: RaceProgress | null = null;
  private lastRaceEvent: (RacePulseEvent & { at: number }) | null = null;
  private winnerTeam: TeamId | null = null;
  /** Relay-clock ms when this team's skip cooldown clears. */
  private skipAvailableAt: number | null = null;
  private notice: GameState["notice"] = null;
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;
  private tickTimer: ReturnType<typeof setInterval>;
  private disposed = false;
  // Explicit fields rather than constructor-parameter properties: strip-only
  // TS runtimes (node --test) reject the shorthand, and testability wins.
  private readonly events: GameEvents;
  private name: string;
  private readonly avatar: string | null;

  constructor(events: GameEvents, name: string, avatar: string | null = null) {
    this.events = events;
    this.name = name;
    this.avatar = avatar;
    this.tickTimer = setInterval(() => this.onTick(), TICK_MS);
  }

  get kind(): Connection["kind"] | null {
    return this.connection?.kind ?? null;
  }

  get playerName(): string {
    return this.name;
  }

  get playerAvatar(): string | null {
    return this.avatar;
  }

  connect(connection: Connection): void {
    this.resetRound();
    this.connection = connection;
    this.connected = true;
    connection.send({ t: "hello", name: this.name, avatar: this.avatar });
    this.emit();
  }

  onMessage = (message: ServerMessage): void => {
    if (this.disposed) {
      return;
    }
    // One inbound frame should cost at most one full state rebuild, even
    // when handling it touches several emit sites (welcome + host + ...).
    this.batchDepth += 1;
    try {
      this.dispatch(message);
    } finally {
      this.batchDepth -= 1;
    }
    if (this.batchDepth === 0 && this.emitPending) {
      this.emit();
    }
  };

  private batchDepth = 0;
  private emitPending = false;

  private dispatch(message: ServerMessage): void {
    switch (message.t) {
      case "welcome":
        this.you = message.you;
        this.applySnapshot(message.snapshot);
        break;
      case "snapshot":
        this.applySnapshot(message.snapshot);
        break;
      case "host": {
        const previous = this.snapshot?.hostId ?? null;
        if (this.snapshot) {
          this.snapshot = { ...this.snapshot, hostId: message.hostId };
        }
        if (previous !== null && previous !== message.hostId) {
          this.pendingGuesses.clear();
          // A new host adjudicates fresh: drop any penalty box we were in.
          this.clearLockout();
          const name =
            this.snapshot?.players.find((player) => player.id === message.hostId)?.name ??
            "Someone";
          this.setNotice(
            message.hostId === this.you ? "You are now the host" : `${name} is now the host`,
            "info",
          );
        }
        break;
      }
      case "guess":
        // Versus is adjudicated by the relay now; only Co-op hosts rule here.
        if (this.config.mode !== "versus") {
          this.adjudicate(message.byPlayer, message.featureId);
        }
        break;
      case "race-pulse":
        // Spoiler-free opponent telemetry: counts, flame, miss, skip.
        this.raceProgress = message.progress;
        this.lastRaceEvent = { ...message.event, at: Date.now() };
        break;
      case "skipped": {
        this.missedRegions.clear();
        this.pendingGuesses.clear();
        this.streak = 0;
        this.skipAvailableAt = message.skipAvailableAt;
        if (this.snapshot) {
          this.snapshot = { ...this.snapshot, target: message.nextTarget };
        }
        this.ticker = [
          { byPlayer: message.byPlayer, featureId: message.featureId, correct: false, skipped: true },
          ...this.ticker,
        ].slice(0, TICKER_SIZE);
        break;
      }
      case "verdict":
        this.absorbVerdict(message.outcome);
        break;
      case "cursor":
        this.events.onPeerCursor(message.byPlayer, message.x, message.y);
        // Pure relay traffic: the cursor layer paints it directly, so a full
        // GameState rebuild per peer movement would melt the UI thread in
        // crowded rooms.
        return;
      case "win":
        this.win = { seconds: message.seconds, guesses: message.guesses, wheelSeed: message.wheelSeed, reason: message.reason, foundCount: message.foundCount };
        if (message.raceProgress !== undefined) {
          this.raceProgress = message.raceProgress;
        }
        if (message.winnerTeam !== undefined) {
          this.winnerTeam = message.winnerTeam;
        }
        this.endReason = message.reason ?? "cleared";
        this.foundCountAtEnd = message.foundCount ?? this.snapshot?.found.length ?? null;
        if (this.snapshot) {
          this.snapshot = { ...this.snapshot, phase: "victory" };
        }
        break;
      case "rejected":
        this.setNotice(`Rejected: ${message.reason}`, "error");
        break;
      case "pong":
        return; // keepalive answered; nothing observable changed
    }
    this.emit();
  }

  /**
   * Transport failure. State stays mounted so a quick reconnect resumes
   * invisibly; the caller decides between retrying and degrading to solo.
   */
  onClose = (info: CloseInfo): void => {
    if (this.disposed || this.connection === null) {
      return;
    }
    this.connection = null;
    this.connected = false;
    this.pendingGuesses.clear();
    this.events.onLinkLost(info);
    this.emit();
  };

  /** Mid-reconnect limbo: keep the last known room rendered under a notice. */
  pauseForReconnect(attempt: number, max: number): void {
    this.setNotice(`Connection lost — reconnecting (${attempt}/${max})…`, "error");
    this.emit();
  }

  /** Retries exhausted: give up the seat honestly before the solo room opens. */
  degradeToSolo(detail: string): void {
    this.connected = false;
    this.you = null;
    this.setNotice(`Couldn't stay in the room (${detail}) — playing solo`, "info");
    this.emit();
  }

  rename(rawName: string): void {
    const name = rawName.trim().slice(0, MAX_NAME_LENGTH);
    if (!name || name === this.name) {
      return;
    }
    this.name = name;
    // The avatar rides along because the relay treats hello as the full
    // identity: omitting it would read as "no avatar" and wipe the seat's.
    this.connection?.send({ t: "hello", name, avatar: this.avatar });
    this.emit();
  }

  startGame(pack: MapPack, hintsOrConfig: boolean | Partial<RoundConfig> = true): void {
    if (!this.isHost()) {
      return;
    }
    // Seeded Fisher-Yates; the explicit order travels on the wire so every
    // client derives identical prompts without trusting local RNG mid-round.
    const order = seededShuffle(
      pack.features.map((feature) => feature.id),
      randomSeed(),
    );
    if (typeof hintsOrConfig === "boolean") {
      this.send({ t: "start", packId: pack.packId, order, hints: hintsOrConfig });
    } else {
      this.send({ t: "start", packId: pack.packId, order, config: hintsOrConfig });
    }
  }

  setConfig(partial: Partial<RoundConfig>): void {
    this.send({ t: "set-config", config: partial });
  }

  setTeam(team: TeamId, targetPlayerId?: string): void {
    this.send(targetPlayerId ? { t: "set-team", team, targetPlayerId } : { t: "set-team", team });
  }

  balanceTeams(): void {
    this.send({ t: "balance-teams" });
  }

  /** Host-only: leave victory (or abort the round) and reopen the map picker. */
  backToLobby(): void {
    if (!this.isHost()) {
      return;
    }
    this.send({ t: "lobby" });
  }

  /**
   * Any seat, playing or stuck on the victory screen: toggles this seat's
   * vote to send everyone back to the picker. Solo rooms leave immediately.
   */
  voteLobby(): void {
    const phase = this.snapshot?.phase;
    if (phase !== "playing" && phase !== "victory") {
      return;
    }
    this.send({ t: "vote-lobby" });
  }

  /** Lobby: nominate a map for the democratic random roll (any seat). */
  votePack(packId: string): void {
    if (this.snapshot?.phase !== "lobby") {
      return;
    }
    this.send({ t: "pack-vote", packId });
  }

  /** Nudge the relay once the nomination window expires. */
  resolvePackVotes(): void {
    this.send({ t: "pack-vote-resolve" });
  }

  /** True while this seat's versus penalty box is still running. */
  isLockedOut(): boolean {
    return this.lockoutUntil !== null && Date.now() < this.lockoutUntil;
  }

  /** Versus: move the current target to the back of this team's queue. */
  skip(): boolean {
    if (!this.canSkipNow()) {
      return false;
    }
    this.send({ t: "skip" });
    return true;
  }

  private canSkipNow(): boolean {
    const snapshot = this.snapshot;
    if (!snapshot || snapshot.phase !== "playing" || this.config.mode !== "versus") {
      return false;
    }
    if (this.isLockedOut()) {
      return false;
    }
    const remaining = snapshot.order.length - snapshot.found.length;
    if (remaining <= 1) {
      return false;
    }
    return this.skipCooldownMs() === 0;
  }

  private skipCooldownMs(): number {
    if (this.skipAvailableAt === null) {
      return 0;
    }
    return Math.max(0, this.skipAvailableAt - this.relayNow());
  }

  /** False means the click was swallowed locally and needs its own feedback. */
  guess(featureId: string): boolean {
    const snapshot = this.snapshot;
    if (!snapshot || snapshot.phase !== "playing") {
      return false;
    }
    // Penalty box: a locked seat's clicks never leave the client, so a
    // carpet-bombing spree cannot reach the relay at all.
    if (this.isLockedOut()) {
      return false;
    }
    // Repeat-clicking a region already ruled out for this target must not
    // flood the relay or tank accuracy; the caller flashes feedback instead.
    // pendingGuesses closes the <25ms pre-verdict double-click race where two
    // rapid clicks on the same region both pass the local gate.
    if (
      snapshot.found.includes(featureId) ||
      this.missedRegions.has(featureId) ||
      this.pendingGuesses.has(featureId)
    ) {
      return false;
    }
    this.pendingGuesses.add(featureId);
    this.send({ t: "guess", featureId });
    return true;
  }

  sendCursor(x: number, y: number): void {
    // Peer cursors are the bulk of relay traffic and every relayed frame is a
    // billable request on the worker; a solo session has nobody to show them
    // to and should transmit nothing at all.
    if ((this.snapshot?.players.length ?? 1) < 2) {
      return;
    }
    this.connection?.send({ t: "cursor", x, y });
  }

  dispose(): void {
    this.disposed = true;
    clearInterval(this.tickTimer);
    if (this.lockoutTimer !== null) {
      clearInterval(this.lockoutTimer);
      this.lockoutTimer = null;
    }
    this.clearNotice();
    this.connection?.close();
    this.connection = null;
  }

  private applySnapshot(snapshot: RoomSnapshot): void {
    if (snapshot.startedAt !== this.roundKey) {
      this.resetRound();
      this.roundKey = snapshot.startedAt;
      this.targetShownAt = Date.now();
    } else if (snapshot.orderIndex !== this.lastOrderIndex) {
      this.missedRegions.clear();
      this.pendingGuesses.clear();
      this.adjudicatedMisses.clear();
      // A new target is a clean slate: per-target lockouts do not carry over.
      this.versusMissCounts.clear();
      this.versusLockoutUntil.clear();
      this.clearLockout();
      this.targetShownAt = Date.now();
    }
    this.lastOrderIndex = snapshot.orderIndex;
    // Heat and tallies are relay-owned: adopting them wholesale keeps
    // rejoining clients in sync with everything that happened while away.
    if (snapshot.heat) {
      this.foundHeat = new Map(Object.entries(snapshot.heat));
    }
    if (snapshot.tallies) {
      this.tallies = new Map(Object.entries(snapshot.tallies));
    }
    if (snapshot.foundBy) {
      this.foundByRegion = snapshot.foundBy;
    }
    this.lobbyVotes = snapshot.lobbyVotes ?? [];
    this.packVotes = snapshot.packVotes ?? {};
    this.packVoteDeadline = snapshot.packVoteDeadline ?? null;
    this.chosenPackId = snapshot.chosenPackId ?? null;
    this.hintsEnabled = snapshot.hintsEnabled ?? true;
    if (snapshot.config !== undefined) {
      this.config = { ...DEFAULT_ROUND_CONFIG, ...snapshot.config };
      this.hintsEnabled = this.config.hints;
    } else {
      this.config = { ...DEFAULT_ROUND_CONFIG, hints: this.hintsEnabled };
    }
    this.teams = snapshot.teams ? { ...snapshot.teams } : {};
    if (snapshot.deadlineAt !== undefined) {
      const prev = this.deadlineAt;
      this.deadlineAt = snapshot.deadlineAt;
      if (this.deadlineAt !== null && prev !== null && this.deadlineAt > Date.now() + (this.clockOffset ?? 0)) {
        this.timeoutNudged = false;
      }
      if (this.deadlineAt === null) this.timeoutNudged = false;
    }
    if (snapshot.targetStartedAt !== undefined) {
      this.targetStartedAt = snapshot.targetStartedAt;
    }
    if (snapshot.endReason !== undefined) {
      this.endReason = snapshot.endReason;
    }
    if (snapshot.raceProgress !== undefined) {
      this.raceProgress = snapshot.raceProgress;
    }
    if (snapshot.winnerTeam !== undefined) {
      this.winnerTeam = snapshot.winnerTeam;
    }
    if (snapshot.skipAvailableAt !== undefined) {
      this.skipAvailableAt = snapshot.skipAvailableAt ?? null;
    }
    if (snapshot.wheelSeed !== undefined) {
      this.wheelSeed = snapshot.wheelSeed;
    }
    if (typeof snapshot.serverNow === "number") {
      this.clockOffset = snapshot.serverNow - Date.now();
    }
    // Routine snapshots omit the (unchanging) round order; keep the copy the
    // welcome/start snapshot delivered. A lobby snapshot is a fresh slate —
    // the previous round's order must not leak into picker stats.
    const carriedOrder =
      snapshot.phase === "lobby" ? [] : (snapshot.order ?? this.snapshot?.order ?? []);
    this.snapshot = { ...snapshot, order: carriedOrder };
  }

  private resetRound(): void {
    this.correct = 0;
    this.misses = 0;
    this.roundGuesses = 0;
    this.lastOrderIndex = null;
    this.missesByTarget.clear();
    this.foundHeat.clear();
    this.missedRegions.clear();
    this.pendingGuesses.clear();
    this.adjudicatedMisses.clear();
    this.versusMissCounts.clear();
    this.versusLockoutUntil.clear();
    this.clearLockout();
    this.targetStartedAt = null;
    this.streak = 0;
    this.bestStreak = 0;
    this.targetShownAt = Date.now();
    this.foundByRegion = {};
    this.lobbyVotes = [];
    this.packVotes = {};
    this.packVoteDeadline = null;
    this.chosenPackId = null;
    this.hintsEnabled = true;
    this.wheelSeed = null;
    this.deadlineAt = null;
    this.endReason = null;
    this.foundCountAtEnd = null;
    this.timeoutNudged = false;
    this.raceProgress = null;
    this.lastRaceEvent = null;
    this.winnerTeam = null;
    this.skipAvailableAt = null;
    this.tallies.clear();
    this.ticker = [];
    this.win = null;
    this.roundKey = null;
  }

  /**
   * Host duty: turn a relayed guess into an authoritative verdict. Runs off
   * the echoed broadcast for every guesser, including the host's own clicks.
   */
  private adjudicate(byPlayer: string, featureId: string): void {
    const snapshot = this.snapshot;
    if (!this.isHost() || !snapshot || snapshot.phase !== "playing") {
      return;
    }
    const target = snapshot.target;
    if (!target) {
      return;
    }
    const versus = this.config.mode === "versus";
    if (versus && Date.now() < (this.versusLockoutUntil.get(byPlayer) ?? 0)) {
      // Penalty box: the locked seat's clicks never become verdicts, so a
      // carpet-bombing spree cannot reach the relay — or steal a capture.
      return;
    }
    if (snapshot.found.includes(featureId)) {
      // Fast-finger race: the region was solved between this click and its
      // echo. Acknowledge green without touching anyone's score — the relay
      // dedupes found[] and every client treats repeat-corrects as flash-only.
      this.roundGuesses += 1;
      this.send({
        t: "verdict",
        outcome: {
          featureId,
          byPlayer,
          correct: true,
          remaining: Math.max(0, snapshot.order.length - snapshot.found.length),
        },
      });
      return;
    }
    const correct = featureId === target;
    // Versus penalty box: consecutive misses on this target lock ONLY the
    // misser out, escalating 1.5s -> 3s -> 5s. Teammates keep playing.
    let lockoutMs: number | undefined;
    if (!correct) {
      const missKey = `${byPlayer}:${featureId}`;
      if (this.adjudicatedMisses.has(missKey)) {
        return;
      }
      this.adjudicatedMisses.add(missKey);
      if (versus) {
        const count = (this.versusMissCounts.get(byPlayer) ?? 0) + 1;
        this.versusMissCounts.set(byPlayer, count);
        lockoutMs = versusLockoutMs(count);
        this.versusLockoutUntil.set(byPlayer, Date.now() + lockoutMs);
      }
    }
    this.roundGuesses += 1;
    this.send({
      t: "verdict",
      outcome: {
        featureId,
        byPlayer,
        correct,
        remaining: Math.max(0, snapshot.order.length - snapshot.found.length - (correct ? 1 : 0)),
        ...(lockoutMs !== undefined ? { lockoutMs } : {}),
      },
    });
  }

  private absorbVerdict(outcome: GuessOutcome): void {
    this.pendingGuesses.delete(outcome.featureId);
    if (outcome.deadlineAt !== undefined) {
      this.deadlineAt = outcome.deadlineAt;
    }
    // Penalty box lands here: a miss verdict naming us with a lockout starts
    // our local countdown (the relay already validated the duration).
    if (
      !outcome.correct &&
      outcome.byPlayer === this.you &&
      typeof outcome.lockoutMs === "number" &&
      outcome.lockoutMs > 0
    ) {
      this.lockoutUntil = Date.now() + outcome.lockoutMs;
      this.startLockoutTicker();
    }
    const snapshot = this.snapshot;
    const versus = this.config.mode === "versus";
    const yourTeam = this.you ? (this.teams[this.you] ?? null) : null;
    const outcomeTeam = this.teams[outcome.byPlayer] ?? null;
    const alreadyFound = snapshot?.found.includes(outcome.featureId) ?? false;
    if (alreadyFound) {
      if (outcome.correct) {
        // Duplicate ruling from racing clicks: score stays with the first
        // finder, but the late clicker still gets their green flash.
        this.events.onVerdict(outcome, {
          streak: this.streak,
          brokenStreak: 0,
          fast: false,
          timeDeltaMs: outcome.timeDeltaMs,
        });
      }
      return;
    }

    const tally = this.tallies.get(outcome.byPlayer) ?? { correct: 0, misses: 0 };
    if (outcome.correct) {
      const fast = Date.now() - this.targetShownAt <= 2500;
      if (versus) {
        const mine = outcome.byPlayer === this.you || (yourTeam !== null && outcomeTeam === yourTeam);
        if (mine) {
          this.streak += 1;
          this.bestStreak = Math.max(this.bestStreak, this.streak);
        } else {
          const brokenStreak = this.streak;
          this.streak = 0;
          this.tallies.set(outcome.byPlayer, { correct: tally.correct + 1, misses: tally.misses });
          const target = snapshot?.target ?? outcome.featureId;
          this.foundHeat.set(outcome.featureId, this.missesByTarget.get(target) ?? 0);
          this.foundByRegion = { ...this.foundByRegion, [outcome.featureId]: outcome.byPlayer };
          if (snapshot) {
            this.snapshot = { ...snapshot, found: [...snapshot.found, outcome.featureId] };
          }
          this.ticker = [
            { byPlayer: outcome.byPlayer, featureId: outcome.featureId, correct: outcome.correct },
            ...this.ticker,
          ].slice(0, TICKER_SIZE);
          this.events.onVerdict(outcome, { streak: 0, brokenStreak, fast, timeDeltaMs: outcome.timeDeltaMs });
          const next = this.snapshot;
          if (this.isHost() && next && next.phase === "playing" && outcome.correct) {
            if (next.found.length >= next.order.length) {
              this.send({ t: "win", seconds: this.elapsedSeconds(), guesses: Math.max(1, this.roundGuesses) });
            } else {
              this.send({ t: "advance", index: (next.orderIndex ?? -1) + 1 });
            }
          }
          return;
        }
      } else {
        this.streak += 1;
        this.bestStreak = Math.max(this.bestStreak, this.streak);
      }
      this.correct += 1;
      tally.correct += 1;
      const target = snapshot?.target ?? outcome.featureId;
      this.foundHeat.set(outcome.featureId, this.missesByTarget.get(target) ?? 0);
      this.foundByRegion = { ...this.foundByRegion, [outcome.featureId]: outcome.byPlayer };
      if (snapshot) {
        this.snapshot = { ...snapshot, found: [...snapshot.found, outcome.featureId] };
      }
      this.tallies.set(outcome.byPlayer, tally);
      this.ticker = [
        { byPlayer: outcome.byPlayer, featureId: outcome.featureId, correct: outcome.correct },
        ...this.ticker,
      ].slice(0, TICKER_SIZE);
      this.events.onVerdict(outcome, { streak: this.streak, brokenStreak: 0, fast, timeDeltaMs: outcome.timeDeltaMs });

      // Co-op keeps host advancement; in versus the relay already advanced
      // this team's board and decides the win, so the client sends nothing.
      const next = this.snapshot;
      if (!versus && this.isHost() && next && next.phase === "playing" && outcome.correct) {
        if (next.found.length >= next.order.length) {
          this.send({
            t: "win",
            seconds: this.elapsedSeconds(),
            guesses: Math.max(1, this.roundGuesses),
          });
        } else {
          this.send({ t: "advance", index: (next.orderIndex ?? -1) + 1 });
        }
      }
      return;
    }
    const brokenStreak = this.streak;
    // An opposing team's fumble is their problem: score it and ticker it,
    // but leave our streak (and combo audio) untouched.
    const enemyMiss =
      versus &&
      outcome.byPlayer !== this.you &&
      yourTeam !== null &&
      outcomeTeam !== null &&
      outcomeTeam !== yourTeam;
    if (enemyMiss) {
      tally.misses += 1;
    } else {
      this.streak = 0;
      this.misses += 1;
      tally.misses += 1;
      this.missedRegions.add(outcome.featureId);
      const target = snapshot?.target ?? null;
      if (target !== null) {
        this.missesByTarget.set(target, (this.missesByTarget.get(target) ?? 0) + 1);
      }
    }
    this.tallies.set(outcome.byPlayer, tally);

    this.ticker = [
      { byPlayer: outcome.byPlayer, featureId: outcome.featureId, correct: outcome.correct },
      ...this.ticker,
    ].slice(0, TICKER_SIZE);
    this.events.onVerdict(
      outcome,
      enemyMiss
        ? { streak: this.streak, brokenStreak: 0, fast: false, timeDeltaMs: outcome.timeDeltaMs }
        : { streak: 0, brokenStreak, fast: false, timeDeltaMs: outcome.timeDeltaMs },
    );

    // Misses never advance the round; only correct verdicts do (handled above).
  }

  /** Relay clock, so stalemate/deadline math survives device clock skew. */
  private relayNow(): number {
    return Date.now() + (this.clockOffset ?? 0);
  }

  /**
   * Co-op keeps the earned 3-miss hint. Versus has no hints at all: no miss
   * reward and no stalemate outline, so there is nothing to farm.
   */
  private computeHintActive(target: string | null): boolean {
    if (this.config.mode === "versus") {
      return false;
    }
    return (
      this.hintsEnabled &&
      target !== null &&
      (this.missesByTarget.get(target) ?? 0) >= HINT_AFTER_MISSES
    );
  }

  private isHost(): boolean {
    return this.you !== null && this.snapshot?.hostId === this.you;
  }

  private elapsedSeconds(): number {
    const startedAt = this.snapshot?.startedAt;
    if (startedAt === null || startedAt === undefined) {
      return 0;
    }
    const now = Date.now() + (this.clockOffset ?? 0);
    return Math.max(0, Math.round((now - startedAt) / 1000));
  }

  private remainingSeconds(): number | null {
    if (this.config.timer !== "blitz" || this.deadlineAt === null) return null;
    const now = Date.now() + (this.clockOffset ?? 0);
    return Math.max(0, Math.ceil((this.deadlineAt - now) / 1000));
  }

  private onTick(): void {
    if (this.snapshot?.phase === "playing") {
      if (
        this.config.timer === "blitz" &&
        this.deadlineAt !== null &&
        this.isHost() &&
        !this.timeoutNudged
      ) {
        const now = Date.now() + (this.clockOffset ?? 0);
        if (now >= this.deadlineAt) {
          this.timeoutNudged = true;
          this.send({ t: "blitz-timeout" });
        }
      }
      this.emit();
    }
  }

  private setNotice(text: string, kind: "info" | "error"): void {
    this.notice = { text, kind };
    this.clearNotice();
    this.noticeTimer = setTimeout(() => {
      this.notice = null;
      this.emit();
    }, NOTICE_MS);
  }

  private clearLockout(): void {
    this.lockoutUntil = null;
    if (this.lockoutTimer !== null) {
      clearInterval(this.lockoutTimer);
      this.lockoutTimer = null;
    }
  }

  private clearNotice(): void {
    if (this.noticeTimer !== null) {
      clearTimeout(this.noticeTimer);
      this.noticeTimer = null;
    }
  }

  /** 100ms countdown ticks while locked so the HUD badge drains smoothly. */
  private startLockoutTicker(): void {
    if (this.lockoutTimer !== null) {
      return;
    }
    this.lockoutTimer = setInterval(() => {
      if (this.disposed) {
        return;
      }
      if (this.lockoutUntil === null || Date.now() >= this.lockoutUntil) {
        this.clearLockout();
      }
      this.emit();
    }, 100);
  }

  private send(message: Parameters<Connection["send"]>[0]): void {
    this.connection?.send(message);
  }

  private emit(): void {
    if (this.disposed) {
      return;
    }
    if (this.batchDepth > 0) {
      // Mid-dispatch: the frame's tail emits exactly once.
      this.emitPending = true;
      return;
    }
    this.emitPending = false;
    const snapshot = this.snapshot;
    const target = snapshot?.target ?? null;
    const yourTeam = this.you ? (this.teams[this.you] ?? null) : null;
    const teamScores = this.raceProgress
      ? {
          red: this.raceProgress.red.foundCount,
          blue: this.raceProgress.blue.foundCount,
        }
      : computeTeamScores(snapshot?.found ?? [], this.foundByRegion, this.teams);
    const skipCooldownMs = this.skipCooldownMs();
    this.events.onState({
      phase: snapshot?.phase ?? "boot",
      connectionKind: this.connection?.kind ?? null,
      you: this.you,
      name: this.name,
      players: (snapshot?.players ?? []).map((player) => ({
        id: player.id,
        name: player.name,
        avatar: player.avatar ?? null,
        isHost: player.id === snapshot?.hostId,
        isYou: player.id === this.you,
        team: this.teams[player.id] ?? null,
      })),
      isHost: this.isHost(),
      packId: snapshot?.packId ?? null,
      orderLength: snapshot?.order.length ?? 0,
      foundIds: snapshot?.found ?? [],
      target,
      elapsedSeconds: this.elapsedSeconds(),
      remainingSeconds: this.remainingSeconds(),
      correct: this.correct,
      misses: this.misses,
      config: { ...this.config },
      teams: { ...this.teams },
      yourTeam,
      teamScores,
      deadlineAt: this.deadlineAt,
      endReason: this.endReason,
      foundCountAtEnd: this.foundCountAtEnd,
      missesByRegion: Object.fromEntries(this.foundHeat),
      foundBy: this.foundByRegion,
      lobbyVotes: this.lobbyVotes,
      packVotes: this.packVotes,
      packVoteDeadline: this.packVoteDeadline,
      chosenPackId: this.chosenPackId,
      hintsEnabled: this.hintsEnabled,
      wheelSeed: this.wheelSeed ?? this.win?.wheelSeed ?? null,
      streak: this.streak,
      bestStreak: this.bestStreak,
      clockOffsetMs: this.clockOffset,
      hintActive: this.computeHintActive(target),
      lockoutRemainingMs:
        this.lockoutUntil !== null ? Math.max(0, this.lockoutUntil - Date.now()) : 0,
      raceProgress: this.raceProgress,
      lastRaceEvent: this.lastRaceEvent,
      winnerTeam: this.winnerTeam,
      skipCooldownMs,
      canSkip: this.canSkipNow(),
      ticker: this.ticker,
      win: this.win,
      scoreboard: (snapshot?.players ?? []).map((player) => {
        const tally = this.tallies.get(player.id) ?? { correct: 0, misses: 0 };
        return {
          id: player.id,
          name: player.name,
          avatar: player.avatar ?? null,
          isYou: player.id === this.you,
          correct: tally.correct,
          misses: tally.misses,
          team: this.teams[player.id] ?? null,
        };
      }),
      notice: this.notice,
    });
  }
}
