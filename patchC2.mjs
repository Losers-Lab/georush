import fs from "node:fs";
let n = fs.readFileSync("client/src/game/gameClient.ts", "utf8").replace(/\r\n/g, "\n");
function must(label, oldStr, newStr) {
  const o = oldStr.replace(/\r\n/g, "\n");
  if (!n.includes(o)) { console.error("MISS " + label); process.exit(1); }
  n = n.replace(o, newStr.replace(/\r\n/g, "\n"));
  console.log("ok " + label);
}

must("fields",
`  private chosenPackId: string | null = null;
  private hintsEnabled = true;
  private wheelSeed: number | null = null;
  private tallies = new Map<string, PlayerTally>();`,
`  private chosenPackId: string | null = null;
  private hintsEnabled = true;
  private wheelSeed: number | null = null;
  private config: RoundConfig = { ...DEFAULT_ROUND_CONFIG };
  private teams: Record<string, TeamId> = {};
  private deadlineAt: number | null = null;
  private endReason: "cleared" | "timeout" | null = null;
  private foundCountAtEnd: number | null = null;
  private timeoutNudged = false;
  private tallies = new Map<string, PlayerTally>();`);

must("win-dispatch",
`      case "win":
        this.win = { seconds: message.seconds, guesses: message.guesses, wheelSeed: message.wheelSeed };
        if (this.snapshot) {
          this.snapshot = { ...this.snapshot, phase: "victory" };
        }
        break;`,
`      case "win":
        this.win = { seconds: message.seconds, guesses: message.guesses, wheelSeed: message.wheelSeed, reason: message.reason, foundCount: message.foundCount };
        this.endReason = message.reason ?? "cleared";
        this.foundCountAtEnd = message.foundCount ?? this.snapshot?.found.length ?? null;
        if (this.snapshot) {
          this.snapshot = { ...this.snapshot, phase: "victory" };
        }
        break;`);

must("startGame",
`  startGame(pack: MapPack, hints = true): void {
    if (!this.isHost()) {
      return;
    }
    // Seeded Fisher-Yates; the explicit order travels on the wire so every
    // client derives identical prompts without trusting local RNG mid-round.
    const order = seededShuffle(
      pack.features.map((feature) => feature.id),
      randomSeed(),
    );
    this.send({ t: "start", packId: pack.packId, order, hints });
  }`,
`  startGame(pack: MapPack, hintsOrConfig: boolean | Partial<RoundConfig> = true): void {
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
  }`);

must("applySnapshot",
`    this.lobbyVotes = snapshot.lobbyVotes ?? [];
    this.packVotes = snapshot.packVotes ?? {};
    this.packVoteDeadline = snapshot.packVoteDeadline ?? null;
    this.chosenPackId = snapshot.chosenPackId ?? null;
    this.hintsEnabled = snapshot.hintsEnabled ?? true;
    if (snapshot.wheelSeed !== undefined) {
      this.wheelSeed = snapshot.wheelSeed;
    }`,
`    this.lobbyVotes = snapshot.lobbyVotes ?? [];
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
    if (snapshot.endReason !== undefined) {
      this.endReason = snapshot.endReason;
    }
    if (snapshot.wheelSeed !== undefined) {
      this.wheelSeed = snapshot.wheelSeed;
    }`);

must("resetRound",
`    this.hintsEnabled = true;
    this.wheelSeed = null;
    this.tallies.clear();
    this.ticker = [];
    this.win = null;
    this.roundKey = null;`,
`    this.hintsEnabled = true;
    this.wheelSeed = null;
    this.deadlineAt = null;
    this.endReason = null;
    this.foundCountAtEnd = null;
    this.timeoutNudged = false;
    this.tallies.clear();
    this.ticker = [];
    this.win = null;
    this.roundKey = null;`);

must("absorb-start",
`  private absorbVerdict(outcome: GuessOutcome): void {
    this.pendingGuesses.delete(outcome.featureId);
    const snapshot = this.snapshot;`,
`  private absorbVerdict(outcome: GuessOutcome): void {
    this.pendingGuesses.delete(outcome.featureId);
    if (outcome.deadlineAt !== undefined) {
      this.deadlineAt = outcome.deadlineAt;
    }
    const snapshot = this.snapshot;
    const versus = this.config.mode === "versus";
    const yourTeam = this.you ? (this.teams[this.you] ?? null) : null;
    const outcomeTeam = this.teams[outcome.byPlayer] ?? null;`);

must("absorb-correct",
`    const tally = this.tallies.get(outcome.byPlayer) ?? { correct: 0, misses: 0 };
    if (outcome.correct) {
      const fast = Date.now() - this.targetShownAt <= 2500;
      this.streak += 1;
      this.bestStreak = Math.max(this.bestStreak, this.streak);
      this.correct += 1;
      tally.correct += 1;`,
`    const tally = this.tallies.get(outcome.byPlayer) ?? { correct: 0, misses: 0 };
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
      tally.correct += 1;`);

must("absorb-meta",
`      this.events.onVerdict(outcome, { streak: this.streak, brokenStreak: 0, fast });`,
`      this.events.onVerdict(outcome, { streak: this.streak, brokenStreak: 0, fast, timeDeltaMs: outcome.timeDeltaMs });`);

must("absorb-miss",
`    const brokenStreak = this.streak;
    this.streak = 0;
    this.misses += 1;
      tally.misses += 1;
      this.missedRegions.add(outcome.featureId);
      const target = snapshot?.target ?? null;
      if (target !== null) {
        this.missesByTarget.set(target, (this.missesByTarget.get(target) ?? 0) + 1);
      }
    this.tallies.set(outcome.byPlayer, tally);`,
`    const brokenStreak = this.streak;
    if (!versus || outcome.byPlayer === this.you || (yourTeam !== null && outcomeTeam === yourTeam)) {
      this.streak = 0;
      this.misses += 1;
      tally.misses += 1;
      this.missedRegions.add(outcome.featureId);
      const target = snapshot?.target ?? null;
      if (target !== null) {
        this.missesByTarget.set(target, (this.missesByTarget.get(target) ?? 0) + 1);
      }
    } else {
      const prev = this.streak;
      this.streak = 0;
      tally.misses += 1;
      void prev;
    }
    this.tallies.set(outcome.byPlayer, tally);`);

must("absorb-miss-meta",
`    this.events.onVerdict(outcome, { streak: 0, brokenStreak, fast: false });`,
`    this.events.onVerdict(outcome, { streak: 0, brokenStreak, fast: false, timeDeltaMs: outcome.timeDeltaMs });`);

must("elapsed",
`  private elapsedSeconds(): number {
    const startedAt = this.snapshot?.startedAt;
    if (startedAt === null || startedAt === undefined) {
      return 0;
    }
    const now = Date.now() + (this.clockOffset ?? 0);
    return Math.max(0, Math.round((now - startedAt) / 1000));
  }

  private onTick(): void {
    if (this.snapshot?.phase === "playing") {
      this.emit();
    }
  }`,
`  private elapsedSeconds(): number {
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
  }`);

fs.writeFileSync("client/src/game/gameClient.ts", n.replace(/\n/g, "\r\n"));
console.log("part2 done");
