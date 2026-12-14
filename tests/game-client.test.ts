import assert from "node:assert/strict";
import { test } from "node:test";
import { GameClient, type GameState, type ServerMessage } from "../client/src/game/gameClient.ts";

type Harness = {
  client: GameClient;
  states: GameState[];
  send: <T extends ServerMessage>(message: T) => void;
};

/**
 * The client's brain with no transport: messages are fed straight into
 * onMessage and every emitted state is captured for assertions.
 */
function harness(name: string): Harness {
  const states: GameState[] = [];
  const sent: ServerMessage[] = [];
  const client = new GameClient(
    {
      onState: (state) => states.push(state),
      onVerdict: () => undefined,
      onLinkLost: () => undefined,
      onPeerCursor: () => undefined,
    },
    name,
    null,
  );
  return {
    client,
    states,
    send: (message) => {
      sent.push(message);
      client.onMessage(message);
    },
  };
}

const baseSnapshot = {
  hostId: "p1",
  players: [{ id: "p1", name: "Tester" }],
  phase: "lobby" as const,
  packId: "europe",
  order: ["f1", "f2", "f3"],
  orderIndex: null,
  found: [],
  target: null,
  startedAt: null,
  serverNow: 1_000,
};

test("verdicts score finds, misses, and the finder map", () => {
  const h = harness("Tester");
  h.send({ t: "welcome", you: "p1", snapshot: { ...baseSnapshot } });
  h.send({
    t: "snapshot",
    snapshot: { ...baseSnapshot, phase: "playing", orderIndex: 0, target: "f1", startedAt: 500 },
  });
  h.send({
    t: "verdict",
    outcome: { featureId: "f9", byPlayer: "p1", correct: false, remaining: 3 },
  });
  h.send({
    t: "verdict",
    outcome: { featureId: "f1", byPlayer: "p1", correct: true, remaining: 2 },
  });
  const last = h.states.at(-1)!;
  assert.equal(last.correct, 1);
  assert.equal(last.misses, 1);
  assert.equal(last.foundIds.length, 1);
  assert.deepEqual(last.foundBy, { f1: "p1" });
  assert.deepEqual(last.scoreboard[0], {
    id: "p1",
    name: "Tester",
    avatar: null,
    isYou: true,
    correct: 1,
    misses: 1,
    team: null,
  });
  h.client.dispose();
});

test("hint activates after three misses on one target, and only when enabled", () => {
  const h = harness("Tester");
  h.send({ t: "welcome", you: "p1", snapshot: { ...baseSnapshot } });
  const playing = {
    ...baseSnapshot,
    phase: "playing" as const,
    orderIndex: 0,
    target: "f1",
    startedAt: 500,
  };
  h.send({ t: "snapshot", snapshot: { ...playing } });
  for (let i = 0; i < 3; i++) {
    h.send({
      t: "verdict",
      outcome: { featureId: "f9", byPlayer: "p1", correct: false, remaining: 3 },
    });
  }
  assert.equal(h.states.at(-1)!.hintActive, true);

  // Host started a hints-off round: same miss history, no hint.
  h.send({
    t: "snapshot",
    snapshot: { ...playing, startedAt: 999, hintsEnabled: false },
  });
  h.send({
    t: "verdict",
    outcome: { featureId: "f9", byPlayer: "p1", correct: false, remaining: 3 },
  });
  h.send({
    t: "verdict",
    outcome: { featureId: "f9", byPlayer: "p1", correct: false, remaining: 3 },
  });
  h.send({
    t: "verdict",
    outcome: { featureId: "f9", byPlayer: "p1", correct: false, remaining: 3 },
  });
  assert.equal(h.states.at(-1)!.hintActive, false);
  h.client.dispose();
});

test("a new round key resets per-round state but keeps the seat", () => {
  const h = harness("Tester");
  h.send({ t: "welcome", you: "p1", snapshot: { ...baseSnapshot } });
  h.send({
    t: "snapshot",
    snapshot: { ...baseSnapshot, phase: "playing", orderIndex: 0, target: "f1", startedAt: 500 },
  });
  h.send({
    t: "verdict",
    outcome: { featureId: "f1", byPlayer: "p1", correct: true, remaining: 2 },
  });
  assert.equal(h.states.at(-1)!.correct, 1);
  h.send({
    t: "snapshot",
    snapshot: { ...baseSnapshot, phase: "playing", orderIndex: 0, target: "f1", startedAt: 42_000 },
  });
  const fresh = h.states.at(-1)!;
  assert.equal(fresh.correct, 0);
  assert.equal(fresh.foundIds.length, 0);
  assert.deepEqual(fresh.foundBy, {});
  h.client.dispose();
});

test("the win message carries the relay's wheel seed into state", () => {
  const h = harness("Tester");
  h.send({ t: "welcome", you: "p1", snapshot: { ...baseSnapshot } });
  h.send({ t: "win", seconds: 61, guesses: 40, wheelSeed: 123456789 });
  const last = h.states.at(-1)!;
  assert.equal(last.phase, "victory");
  assert.equal(last.win?.wheelSeed, 123456789);
  h.client.dispose();
});

test("pack votes and the chosen pack ride snapshots into state", () => {
  const h = harness("Tester");
  h.send({
    t: "welcome",
    you: "p1",
    snapshot: {
      ...baseSnapshot,
      packVotes: { p1: "europe", p2: "asia" },
      packVoteDeadline: 5_000,
    },
  });
  let last = h.states.at(-1)!;
  assert.deepEqual(last.packVotes, { p1: "europe", p2: "asia" });
  assert.equal(last.packVoteDeadline, 5_000);
  h.send({
    t: "snapshot",
    snapshot: { ...baseSnapshot, chosenPackId: "asia" },
  });
  last = h.states.at(-1)!;
  assert.equal(last.chosenPackId, "asia");
  h.client.dispose();
});

test("a refresh mid-victory crowns the same player via the snapshot seed", () => {
  const h = harness("Tester");
  // The rejoined client never saw the one-shot win broadcast; the victory
  // snapshot must carry the relay's seed on its own.
  h.send({
    t: "welcome",
    you: "p1",
    snapshot: { ...baseSnapshot, phase: "victory", wheelSeed: 987654321 },
  });
  const last = h.states.at(-1)!;
  assert.equal(last.wheelSeed, 987654321);
  assert.equal(last.win, null);
  h.client.dispose();
});

test("routine snapshots omit the order and the client carries it forward", () => {
  const h = harness("Tester");
  h.send({ t: "welcome", you: "p1", snapshot: { ...baseSnapshot } });
  h.send({
    t: "snapshot",
    snapshot: {
      ...baseSnapshot,
      phase: "playing",
      orderIndex: 0,
      target: "f1",
      startedAt: 500,
    },
  });
  // The starting snapshot carried the order; the relay stops re-shipping it.
  const light = { ...baseSnapshot, order: undefined };
  delete (light as { order?: unknown }).order;
  h.send({
    t: "snapshot",
    snapshot: { ...light, phase: "playing", orderIndex: 1, target: "f2", startedAt: 500 },
  });
  assert.deepEqual(h.states.at(-1)!.foundIds, []);
  // orderLength feeds HUD stats; dropping it mid-round would zero them.
  const { orderLength } = h.states.at(-1)!;
  assert.equal(orderLength, 3);
  // Back to lobby is a fresh slate: the old round's order must not leak in.
  h.send({
    t: "snapshot",
    snapshot: { ...light, phase: "lobby", orderIndex: null, target: null, startedAt: null },
  });
  assert.equal(h.states.at(-1)!.orderLength, 0);
  h.client.dispose();
});

test("pre-verdict double-click suppression sends only one guess frame", () => {
  const states: GameState[] = [];
  const outbox: { t: string; featureId?: string }[] = [];
  const stub = {
    kind: "local" as const,
    send: (message: { t: string; featureId?: string }) => {
      outbox.push(message);
    },
    close: () => undefined,
  };
  const client = new GameClient(
    {
      onState: (state) => states.push(state),
      onVerdict: () => undefined,
      onLinkLost: () => undefined,
      onPeerCursor: () => undefined,
    },
    "Tester",
    null,
  );
  client.connect(stub);
  client.onMessage({ t: "welcome", you: "p1", snapshot: { ...baseSnapshot } });
  client.onMessage({
    t: "snapshot",
    snapshot: { ...baseSnapshot, phase: "playing", orderIndex: 0, target: "f1", startedAt: 500 },
  });
  outbox.length = 0;
  assert.equal(client.guess("f9"), true);
  assert.equal(client.guess("f9"), false);
  assert.equal(outbox.filter((m) => m.t === "guess").length, 1);
  // Advancing the target unlocks f9 for the next prompt.
  client.onMessage({
    t: "snapshot",
    snapshot: { ...baseSnapshot, phase: "playing", orderIndex: 1, target: "f2", startedAt: 500 },
  });
  outbox.length = 0;
  assert.equal(client.guess("f9"), true);
  assert.equal(outbox.filter((m) => m.t === "guess").length, 1);
  // Host migration unlocks in-flight guesses.
  assert.equal(client.guess("f8"), true);
  client.onMessage({ t: "host", hostId: "p2" });
  // f8 was cleared by the host change, so it can be sent again.
  assert.equal(client.guess("f8"), true);
  client.dispose();
});

test("host-side duplicate miss adjudication emits only one verdict", () => {
  const states: GameState[] = [];
  const outbox: { t: string; outcome?: { featureId: string; byPlayer: string; correct: boolean } }[] = [];
  const stub = {
    kind: "local" as const,
    send: (message: { t: string; outcome?: { featureId: string; byPlayer: string; correct: boolean } }) => {
      outbox.push(message);
    },
    close: () => undefined,
  };
  const client = new GameClient(
    {
      onState: (state) => states.push(state),
      onVerdict: () => undefined,
      onLinkLost: () => undefined,
      onPeerCursor: () => undefined,
    },
    "Tester",
    null,
  );
  client.connect(stub);
  client.onMessage({ t: "welcome", you: "p1", snapshot: { ...baseSnapshot } });
  client.onMessage({
    t: "snapshot",
    snapshot: { ...baseSnapshot, phase: "playing", orderIndex: 0, target: "f1", startedAt: 500 },
  });
  outbox.length = 0;
  client.onMessage({ t: "guess", byPlayer: "p2", featureId: "f9" });
  client.onMessage({ t: "guess", byPlayer: "p2", featureId: "f9" });
  const verdicts = outbox.filter((m) => m.t === "verdict");
  assert.equal(verdicts.length, 1);
  // A second player's miss on the same region still adjudicates normally.
  outbox.length = 0;
  client.onMessage({ t: "guess", byPlayer: "p3", featureId: "f9" });
  assert.equal(outbox.filter((m) => m.t === "verdict").length, 1);
  client.dispose();
});

test("combo streak lifecycle increments, breaks, and resets per round", () => {
  type Meta = { streak: number; brokenStreak: number; fast: boolean };
  const states: GameState[] = [];
  const metas: Meta[] = [];
  const client = new GameClient(
    {
      onState: (state) => states.push(state),
      onVerdict: (_outcome, meta) => metas.push(meta),
      onLinkLost: () => undefined,
      onPeerCursor: () => undefined,
    },
    "Tester",
    null,
  );
  client.connect({
    kind: "local",
    send: () => undefined,
    close: () => undefined,
  });
  client.onMessage({ t: "welcome", you: "p1", snapshot: { ...baseSnapshot } });
  client.onMessage({
    t: "snapshot",
    snapshot: { ...baseSnapshot, phase: "playing", orderIndex: 0, target: "f1", startedAt: 500 },
  });
  client.onMessage({
    t: "verdict",
    outcome: { featureId: "f1", byPlayer: "p1", correct: true, remaining: 2 },
  });
  assert.equal(states.at(-1)!.streak, 1);
  assert.equal(metas.at(-1)!.streak, 1);
  client.onMessage({
    t: "snapshot",
    snapshot: { ...baseSnapshot, phase: "playing", orderIndex: 1, target: "f2", startedAt: 500 },
  });
  client.onMessage({
    t: "verdict",
    outcome: { featureId: "f2", byPlayer: "p1", correct: true, remaining: 1 },
  });
  assert.equal(states.at(-1)!.streak, 2);
  assert.equal(states.at(-1)!.bestStreak, 2);
  assert.equal(metas.at(-1)!.streak, 2);
  client.onMessage({
    t: "verdict",
    outcome: { featureId: "f9", byPlayer: "p1", correct: false, remaining: 1 },
  });
  assert.equal(states.at(-1)!.streak, 0);
  assert.equal(metas.at(-1)!.brokenStreak, 2);
  // New round resets both streak and best.
  client.onMessage({
    t: "snapshot",
    snapshot: { ...baseSnapshot, phase: "playing", orderIndex: 0, target: "f1", startedAt: 42_000 },
  });
  assert.equal(states.at(-1)!.streak, 0);
  assert.equal(states.at(-1)!.bestStreak, 0);
  client.dispose();
});

test("versus config, teams, and scores hydrate from snapshots", () => {
  const h = harness("Tester");
  h.send({ t: "welcome", you: "p1", snapshot: { ...baseSnapshot } });
  h.send({
    t: "snapshot",
    snapshot: {
      ...baseSnapshot,
      phase: "playing",
      orderIndex: 0,
      target: "f1",
      startedAt: 500,
      config: { mode: "versus", timer: "stopwatch", hints: true },
      teams: { p1: "red" },
    },
  });
  const last = h.states.at(-1)!;
  assert.equal(last.config.mode, "versus");
  assert.equal(last.yourTeam, "red");
  h.client.dispose();
});

test("versus streak breaks on enemy steal and enemy misses do not block", () => {
  const h = harness("Tester");
  h.send({
    t: "welcome",
    you: "p1",
    snapshot: {
      ...baseSnapshot,
      players: [{ id: "p1", name: "A" }, { id: "p2", name: "B" }],
      phase: "playing",
      order: ["f1", "f2", "f3"],
      orderIndex: 0,
      target: "f1",
      startedAt: 500,
      config: { mode: "versus", timer: "stopwatch", hints: true },
      teams: { p1: "red", p2: "blue" },
    },
  });
  h.send({ t: "verdict", outcome: { featureId: "f1", byPlayer: "p1", correct: true, remaining: 2 } });
  assert.equal(h.states.at(-1)!.streak, 1);
  // Enemy steal breaks your streak.
  h.send({ t: "snapshot", snapshot: {
    ...baseSnapshot,
    players: [{ id: "p1", name: "A" }, { id: "p2", name: "B" }],
    phase: "playing", order: ["f1", "f2", "f3"], orderIndex: 1, target: "f2", startedAt: 500,
    found: ["f1"], foundBy: { f1: "p1" },
    config: { mode: "versus", timer: "stopwatch", hints: true },
    teams: { p1: "red", p2: "blue" },
  }});
  h.send({ t: "verdict", outcome: { featureId: "f2", byPlayer: "p2", correct: true, remaining: 1 } });
  const last = h.states.at(-1)!;
  assert.equal(last.streak, 0);
  assert.deepEqual(last.teamScores, { red: 1, blue: 1 });
  h.client.dispose();
});

test("blitz deadline updates on verdict deltas and timeout wins", () => {
  const h = harness("Tester");
  const now = Date.now();
  h.send({
    t: "welcome",
    you: "p1",
    snapshot: {
      ...baseSnapshot,
      phase: "playing",
      orderIndex: 0,
      target: "f1",
      startedAt: now,
      serverNow: now,
      config: { mode: "coop", timer: "blitz", timeLimitSec: 60, hints: true },
      deadlineAt: now + 60000,
    },
  });
  let last = h.states.at(-1)!;
  assert.ok((last.remainingSeconds ?? 0) <= 60 && (last.remainingSeconds ?? 0) > 50);
  h.send({ t: "verdict", outcome: { featureId: "f1", byPlayer: "p1", correct: true, remaining: 2, deadlineAt: now + 63000, timeDeltaMs: 3000 } });
  last = h.states.at(-1)!;
  assert.equal(last.deadlineAt, now + 63000);
  h.send({ t: "win", seconds: 30, guesses: 5, reason: "timeout", foundCount: 1 });
  last = h.states.at(-1)!;
  assert.equal(last.phase, "victory");
  assert.equal(last.endReason, "timeout");
  assert.equal(last.foundCountAtEnd, 1);
  h.client.dispose();
});

const versusBase = {
  ...baseSnapshot,
  players: [
    { id: "p1", name: "Red" },
    { id: "p2", name: "Blue" },
  ],
  config: { mode: "versus" as const, timer: "stopwatch" as const, hints: true },
  teams: { p1: "red" as const, p2: "blue" as const },
};

const versusPlaying = {
  ...versusBase,
  phase: "playing" as const,
  orderIndex: 0,
  target: "f1",
  startedAt: 500,
};

test("versus misses never trigger the hint, however many pile up", () => {
  const h = harness("Tester");
  h.send({ t: "welcome", you: "p1", snapshot: { ...baseSnapshot } });
  h.send({ t: "snapshot", snapshot: { ...versusPlaying } });
  for (let i = 0; i < 5; i++) {
    h.send({ t: "verdict", outcome: { featureId: "f9", byPlayer: "p1", correct: false, remaining: 3 } });
  }
  const last = h.states.at(-1)!;
  assert.equal(last.misses, 5);
  assert.equal(last.hintActive, false);
  h.client.dispose();
});

test("versus stalemate timer grants the shared hint after 12s", () => {
  const h = harness("Tester");
  h.send({ t: "welcome", you: "p1", snapshot: { ...baseSnapshot } });
  // Fresh target, relay clock only just started: no hint yet.
  h.send({ t: "snapshot", snapshot: { ...versusPlaying } });
  assert.equal(h.states.at(-1)!.hintActive, false);
  // Same target 21 relay-seconds old: every seat gets the hint together.
  h.send({
    t: "snapshot",
    snapshot: { ...versusPlaying, targetStartedAt: -20_000 },
  });
  assert.equal(h.states.at(-1)!.hintActive, true);
  h.client.dispose();
});

test("versus stalemate hint stays off when hints are disabled", () => {
  const h = harness("Tester");
  h.send({ t: "welcome", you: "p1", snapshot: { ...baseSnapshot } });
  h.send({
    t: "snapshot",
    snapshot: {
      ...versusPlaying,
      hintsEnabled: false,
      config: { mode: "versus" as const, timer: "stopwatch" as const, hints: false },
      targetStartedAt: -20_000,
    },
  });
  assert.equal(h.states.at(-1)!.hintActive, false);
  assert.equal(h.states.at(-1)!.stalemateHintInSeconds, null);
  h.client.dispose();
});

test("versus announces the stalemate countdown only while it is pending", () => {
  const h = harness("Tester");
  h.send({ t: "welcome", you: "p1", snapshot: { ...baseSnapshot } });
  // 5s into a 12s stalemate: seven seconds to go, announced.
  h.send({ t: "snapshot", snapshot: { ...versusPlaying, targetStartedAt: -4_000 } });
  assert.equal(h.states.at(-1)!.stalemateHintInSeconds, 7);
  assert.equal(h.states.at(-1)!.hintActive, false);
  // Past the threshold: outline is up, so the countdown disappears.
  h.send({ t: "snapshot", snapshot: { ...versusPlaying, targetStartedAt: -12_000 } });
  assert.equal(h.states.at(-1)!.hintActive, true);
  assert.equal(h.states.at(-1)!.stalemateHintInSeconds, null);
  h.client.dispose();
});

test("versus lockout blocks only the locked seat until the target advances", () => {
  const h = harness("Tester");
  h.send({ t: "welcome", you: "p1", snapshot: { ...baseSnapshot } });
  h.send({ t: "snapshot", snapshot: { ...versusPlaying } });
  // A miss verdict naming us starts our penalty box.
  h.send({ t: "verdict", outcome: { featureId: "f9", byPlayer: "p1", correct: false, remaining: 3, lockoutMs: 1500 } });
  const locked = h.states.at(-1)!;
  assert.ok(locked.lockoutRemainingMs > 0 && locked.lockoutRemainingMs <= 1500);
  assert.equal(h.client.guess("f8"), false);
  assert.equal(h.client.isLockedOut(), true);
  h.client.dispose();

  // A lockout naming any other seat never touches us.
  const h2 = harness("Tester");
  h2.send({ t: "welcome", you: "p1", snapshot: { ...baseSnapshot } });
  h2.send({ t: "snapshot", snapshot: { ...versusPlaying } });
  h2.send({ t: "verdict", outcome: { featureId: "f9", byPlayer: "p2", correct: false, remaining: 3, lockoutMs: 5000 } });
  assert.equal(h2.states.at(-1)!.lockoutRemainingMs, 0);
  assert.equal(h2.client.guess("f8"), true);
  h2.client.dispose();

  // Advancing the target clears the box immediately — no waiting it out.
  const h3 = harness("Tester");
  h3.send({ t: "welcome", you: "p1", snapshot: { ...baseSnapshot } });
  h3.send({ t: "snapshot", snapshot: { ...versusPlaying } });
  h3.send({ t: "verdict", outcome: { featureId: "f9", byPlayer: "p1", correct: false, remaining: 3, lockoutMs: 5000 } });
  assert.equal(h3.client.guess("f8"), false);
  h3.send({ t: "snapshot", snapshot: { ...versusPlaying, orderIndex: 1, target: "f2" } });
  assert.equal(h3.states.at(-1)!.lockoutRemainingMs, 0);
  assert.equal(h3.client.guess("f8"), true);
  h3.client.dispose();
});

test("host adjudicate escalates versus lockout per player", async () => {
  const outbox: { t: string; featureId?: string; outcome?: { featureId: string; byPlayer: string; correct: boolean; lockoutMs?: number } }[] = [];
  const client = new GameClient(
    {
      onState: () => undefined,
      onVerdict: () => undefined,
      onLinkLost: () => undefined,
      onPeerCursor: () => undefined,
    },
    "Tester",
    null,
  );
  client.connect({
    kind: "local",
    send: (message: { t: string }) => {
      outbox.push(message as { t: string });
    },
    close: () => undefined,
  });
  const threePlayer = {
    ...versusBase,
    players: [
      { id: "p1", name: "RedOne" },
      { id: "p2", name: "RedTwo" },
      { id: "p3", name: "Blue" },
    ],
    teams: { p1: "red" as const, p2: "red" as const, p3: "blue" as const },
  };
  client.onMessage({ t: "welcome", you: "p1", snapshot: { ...baseSnapshot } });
  client.onMessage({
    t: "snapshot",
    snapshot: { ...threePlayer, phase: "playing", orderIndex: 0, target: "f1", startedAt: 500 },
  });
  // First miss: 1.5s box attached to the verdict.
  client.onMessage({ t: "guess", byPlayer: "p1", featureId: "f9" });
  const first = outbox.filter((m) => m.t === "verdict");
  assert.equal(first.length, 1);
  assert.equal(first[0].outcome?.lockoutMs, 1500);
  // A click inside the box is swallowed: no verdict, no steal.
  outbox.length = 0;
  client.onMessage({ t: "guess", byPlayer: "p1", featureId: "f8" });
  assert.equal(outbox.filter((m) => m.t === "verdict").length, 0);
  // Teammate and opponent guesses still adjudicate while p1 sits out.
  client.onMessage({ t: "guess", byPlayer: "p2", featureId: "f7" });
  client.onMessage({ t: "guess", byPlayer: "p3", featureId: "f6" });
  const others = outbox.filter((m) => m.t === "verdict");
  assert.equal(others.length, 2);
  assert.equal(others[0].outcome?.lockoutMs, 1500);
  assert.equal(others[1].outcome?.lockoutMs, 1500);
  // Once the box expires, the next miss escalates to the 3s tier.
  await new Promise((resolve) => setTimeout(resolve, 1700));
  outbox.length = 0;
  client.onMessage({ t: "guess", byPlayer: "p1", featureId: "f8" });
  const second = outbox.filter((m) => m.t === "verdict");
  assert.equal(second.length, 1);
  assert.equal(second[0].outcome?.lockoutMs, 3000);
  client.dispose();
});

test("enemy miss in versus leaves our streak and combo audio intact", () => {
  const states: GameState[] = [];
  const metas: { streak: number; brokenStreak: number; fast: boolean }[] = [];
  const client = new GameClient(
    {
      onState: (state) => states.push(state),
      onVerdict: (_outcome, meta) => metas.push(meta),
      onLinkLost: () => undefined,
      onPeerCursor: () => undefined,
    },
    "Tester",
    null,
  );
  client.onMessage({ t: "welcome", you: "p1", snapshot: { ...baseSnapshot } });
  client.onMessage({ t: "snapshot", snapshot: { ...versusPlaying } });
  client.onMessage({ t: "verdict", outcome: { featureId: "f1", byPlayer: "p1", correct: true, remaining: 2 } });
  assert.equal(states.at(-1)!.streak, 1);
  client.onMessage({
    t: "snapshot",
    snapshot: { ...versusPlaying, orderIndex: 1, target: "f2", found: ["f1"], foundBy: { f1: "p1" } },
  });
  client.onMessage({ t: "verdict", outcome: { featureId: "f9", byPlayer: "p2", correct: false, remaining: 2 } });
  assert.equal(states.at(-1)!.streak, 1);
  assert.equal(metas.at(-1)!.streak, 1);
  assert.equal(metas.at(-1)!.brokenStreak, 0);
  client.dispose();
});
