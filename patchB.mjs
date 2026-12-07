import fs from "node:fs";
let raw = fs.readFileSync("worker/src/room.ts", "utf8");
let n = raw.replace(/\r\n/g, "\n");
function must(label, oldStr, newStr) {
  const o = oldStr.replace(/\r\n/g, "\n");
  if (!n.includes(o)) { console.error("MISS " + label); process.exit(1); }
  n = n.replace(o, newStr.replace(/\r\n/g, "\n"));
  console.log("ok " + label);
}

// --- join: auto-assign versus team ---
must("join-team",
`    player.avatar = avatar;
    this.sockets.set(playerId, ws);`,
`    player.avatar = avatar;
    this.sockets.set(playerId, ws);
    if (room.config.mode === "versus" && room.teams[playerId] !== "red" && room.teams[playerId] !== "blue") {
      room.teams[playerId] = assignNextTeam(room.teams, room.players.map((p) => p.id));
    }`);

// --- start ---
must("start",
`  private async start(hostId: string, packId: unknown, order: unknown, hints: unknown): Promise<void> {`,
`  private async start(hostId: string, packId: unknown, order: unknown, hints: unknown, rawConfig?: unknown): Promise<void> {`);
must("start-body",
`    clearBallot(room);
    room.hintsEnabled = hints !== false;
    room.startedAt = Date.now();
    room.roundHostId = hostId;
    await this.persist();
    // The one broadcast that carries the order: every seat's copy for the
    // whole round comes from right here (or their later welcome).
    this.broadcast({ t: "snapshot", snapshot: this.snapshot(room, true) });`,
`    if (rawConfig !== undefined && (typeof rawConfig !== "object" || rawConfig === null)) {
      this.denyHost(hostId, "invalid config");
      return;
    }
    if (rawConfig !== undefined) {
      room.config = sanitizeRoundConfig({ ...room.config, ...(rawConfig as Partial<RoundConfig>) }, room.config);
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
      ensureTeamsPopulated(room.teams, room.players.map((p) => p.id));
      const vals = Object.values(room.teams);
      if (!vals.includes("red") || !vals.includes("blue")) {
        Object.assign(room.teams, balanceTeams(room.players.map((p) => p.id), () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32));
      }
    }
    clearBallot(room);
    room.startedAt = Date.now();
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
    // whole round comes from right here (or their later welcome).
    this.broadcast({ t: "snapshot", snapshot: this.snapshot(room, true) });`);

// --- verdict ---
must("verdict-guard",
`    if (!room.players.some((p) => p.id === parsed.byPlayer)) {
      this.denyHost(hostId, "unknown player");
      return;
    }`,
`    if (!room.players.some((p) => p.id === parsed.byPlayer)) {
      this.denyHost(hostId, "unknown player");
      return;
    }
    if (room.phase !== "playing") {
      return;
    }
    if (room.deadlineAt !== null && Date.now() >= room.deadlineAt) {
      await this.endByTimeout(room);
      return;
    }`);
must("verdict-tail",
`    room.tallies[parsed.byPlayer] = tally;
    const verified: GuessOutcome = {
      featureId: parsed.featureId,
      byPlayer: parsed.byPlayer,
      correct: parsed.correct,
      remaining,
    };
    await this.persist();
    this.broadcast({ t: "verdict", outcome: verified });`,
`    room.tallies[parsed.byPlayer] = tally;
    let timeDeltaMs: number | undefined;
    if (room.config.timer === "blitz" && room.deadlineAt !== null && !parsed.correct !== undefined) {
      const isDup = parsed.correct && room.found.filter((f) => f === parsed.featureId).length > 1;
      if (!isDup) {
        room.blitzStreak = parsed.correct ? room.blitzStreak + 1 : 0;
        timeDeltaMs = computeBlitzDeltaMs(parsed.correct, room.blitzStreak);
        const limitMs = (room.config.timeLimitSec ?? 60) * 1000;
        const capMs = Math.max(limitMs * 2, 180_000);
        const maxRemainingMs = capMs;
        room.deadlineAt = Math.min(Date.now() + maxRemainingMs, room.deadlineAt + timeDeltaMs);
      }
    }
    // remaining was computed pre-push; restamp after bookkeeping.
    const stamped: GuessOutcome = {
      featureId: parsed.featureId,
      byPlayer: parsed.byPlayer,
      correct: parsed.correct,
      remaining: Math.max(0, room.order.length - room.found.length),
      ...(timeDeltaMs !== undefined ? { deadlineAt: room.deadlineAt, timeDeltaMs } : {}),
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
    }`);

// --- win ---
must("win-stamp",
`    room.phase = "victory";
    // The carry wheel must crown the same player on every screen: one relay
    // rolled seed, persisted and fanned out to all clients, beats N local
    // Math.randoms — and survives a refresh mid-victory via the snapshot.
    room.wheelSeed = crypto.getRandomValues(new Uint32Array(1))[0];
    await this.persist();`,
`    room.phase = "victory";
    room.endReason = "cleared";
    room.deadlineAt = null;
    // The carry wheel must crown the same player on every screen: one relay
    // rolled seed, persisted and fanned out to all clients, beats N local
    // Math.randoms — and survives a refresh mid-victory via the snapshot.
    room.wheelSeed = crypto.getRandomValues(new Uint32Array(1))[0];
    await this.persist();`);
must("win-broadcast",
`    this.broadcast({
      t: "win",
      seconds: stampedSeconds,
      guesses,
      wheelSeed: room.wheelSeed,
    });`,
`    this.broadcast({
      t: "win",
      seconds: stampedSeconds,
      guesses,
      wheelSeed: room.wheelSeed,
      reason: "cleared",
      foundCount: room.found.length,
    });`);

// --- resetToLobby preserve ---
must("reset",
`    clearBallot(room);
    room.hintsEnabled = true;
    room.wheelSeed = null;
    await this.persist();
    this.broadcast({ t: "snapshot", snapshot: this.snapshot(room) });`,
`    clearBallot(room);
    room.hintsEnabled = room.config.hints;
    room.wheelSeed = null;
    room.deadlineAt = null;
    room.endReason = null;
    room.blitzStreak = 0;
    room.foundBy = {};
    await this.persist();
    this.broadcast({ t: "snapshot", snapshot: this.snapshot(room) });`);

// --- snapshot additions ---
must("snapshot-tail",
`      target:
        room.orderIndex !== null ? (room.order[room.orderIndex] ?? null) : null,
      startedAt: room.startedAt,
      serverNow: Date.now(),
    };`,
`      target:
        room.orderIndex !== null ? (room.order[room.orderIndex] ?? null) : null,
      startedAt: room.startedAt,
      serverNow: Date.now(),
      config: { ...room.config },
      teams: { ...room.teams },
      deadlineAt: room.deadlineAt,
      ...(room.endReason !== null ? { endReason: room.endReason } : {}),
    };`);

// --- new methods before requireHost ---
must("new-methods",
`  private requireHost(senderId: string): boolean {`,
`  private async setConfig(hostId: string, raw: unknown): Promise<void> {
    if (!this.requireHost(hostId)) return;
    const room = this.room;
    if (!room || room.phase !== "lobby") return;
    if (typeof raw !== "object" || raw === null) {
      this.denyHost(hostId, "invalid config");
      return;
    }
    room.config = sanitizeRoundConfig({ ...room.config, ...(raw as Partial<RoundConfig>) }, room.config);
    room.hintsEnabled = room.config.hints;
    if (room.config.mode === "versus") {
      ensureTeamsPopulated(room.teams, room.players.map((p) => p.id));
    }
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
    await this.persist();
    console.log(JSON.stringify({
      event: "round_complete",
      roomId: this.roomId,
      packId: room.packId,
      seconds: stampedSeconds,
      guesses: totalGuesses,
      reason: "timeout",
    }));
    this.broadcast({
      t: "win",
      seconds: stampedSeconds,
      guesses: totalGuesses,
      wheelSeed: room.wheelSeed,
      reason: "timeout",
      foundCount: room.found.length,
    });
  }

  private requireHost(senderId: string): boolean {`);

fs.writeFileSync("worker/src/room.ts", n.replace(/\n/g, "\r\n"));
console.log("phaseB done");
