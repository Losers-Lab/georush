import fs from "node:fs";
let n = fs.readFileSync("client/src/game/gameClient.ts", "utf8").replace(/\r\n/g, "\n");
function must(label, oldStr, newStr) {
  const o = oldStr.replace(/\r\n/g, "\n");
  if (!n.includes(o)) { console.error("MISS " + label); process.exit(1); }
  n = n.replace(o, newStr.replace(/\r\n/g, "\n"));
  console.log("ok " + label);
}
must("dup-meta",
`        this.events.onVerdict(outcome, {
          streak: this.streak,
          brokenStreak: 0,
          fast: false,
        });`,
`        this.events.onVerdict(outcome, {
          streak: this.streak,
          brokenStreak: 0,
          fast: false,
          timeDeltaMs: outcome.timeDeltaMs,
        });`);
must("emit",
`    this.emitPending = false;
    const snapshot = this.snapshot;
    const target = snapshot?.target ?? null;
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
      })),
      isHost: this.isHost(),
      packId: snapshot?.packId ?? null,
      orderLength: snapshot?.order.length ?? 0,
      foundIds: snapshot?.found ?? [],
      target,
      elapsedSeconds: this.elapsedSeconds(),
      correct: this.correct,
      misses: this.misses,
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
      clockOffsetMs: this.clockOffset,`,
`    this.emitPending = false;
    const snapshot = this.snapshot;
    const target = snapshot?.target ?? null;
    const yourTeam = this.you ? (this.teams[this.you] ?? null) : null;
    const teamScores = computeTeamScores(snapshot?.found ?? [], this.foundByRegion, this.teams);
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
      clockOffsetMs: this.clockOffset,`);
must("scoreboard",
`      scoreboard: (snapshot?.players ?? []).map((player) => {
        const tally = this.tallies.get(player.id) ?? { correct: 0, misses: 0 };
        return {
          id: player.id,
          name: player.name,
          avatar: player.avatar ?? null,
          isYou: player.id === this.you,
          correct: tally.correct,
          misses: tally.misses,
        };
      }),`,
`      scoreboard: (snapshot?.players ?? []).map((player) => {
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
      }),`);
fs.writeFileSync("client/src/game/gameClient.ts", n.replace(/\n/g, "\r\n"));
console.log("part3 done");
