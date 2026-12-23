import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import {
  createInitialRoomState,
  createRng,
  decodePersistedState,
  decodeSnapshot,
  encodePersistedState,
  encodeSnapshot,
  reduce,
  view,
} from "../shared/core/index.ts";

test("check:determinism script passes on shared/core/", () => {
  const out = execFileSync(process.execPath, ["scripts/check-determinism.mjs"], {
    encoding: "utf8",
  });
  assert.match(out, /check:determinism passed/);
});

test("reducer is deterministic and immutable for identical seed + command sequence", () => {
  const commands = [
    { type: "join" as const, playerId: "p1", name: "Alice" },
    { type: "join" as const, playerId: "p2", name: "Bob" },
    { type: "pack-vote" as const, senderId: "p1", packId: "europe" },
    { type: "pack-vote" as const, senderId: "p2", packId: "asia" },
    {
      type: "start" as const,
      senderId: "p1",
      packId: "europe",
      order: ["f1", "f2"],
      config: { mode: "versus" as const, timer: "blitz" as const, timeLimitSec: 60 },
    },
    {
      type: "verdict" as const,
      senderId: "p1",
      outcome: { featureId: "f1", byPlayer: "p1", correct: true, remaining: 1 },
    },
    { type: "advance" as const, senderId: "p1", index: 1 },
    {
      type: "verdict" as const,
      senderId: "p1",
      outcome: { featureId: "f2", byPlayer: "p2", correct: true, remaining: 0 },
    },
    { type: "win" as const, senderId: "p1", seconds: 5, guesses: 2 },
  ];

  const run = () => {
    const rng = createRng(42);
    let state = createInitialRoomState();
    let nowMs = 1_000_000;
    const allEffects = [];
    for (const cmd of commands) {
      nowMs += 1_000;
      const before = structuredClone(state);
      const res = reduce(state, cmd, { nowMs, rng });
      assert.deepEqual(state, before, "reduce must never mutate input state");
      state = res.state;
      allEffects.push(res.effects);
    }
    return { state, allEffects };
  };

  const a = run();
  const b = run();
  assert.deepEqual(a, b);
});

test("encodePersistedState / decodePersistedState and snapshot codecs round-trip cleanly", () => {
  const rng = createRng(99);
  let state = createInitialRoomState();
  state = reduce(state, { type: "join", playerId: "p1", name: "Alice" }, { nowMs: 1000, rng }).state;
  state = reduce(state, { type: "join", playerId: "p2", name: "Bob" }, { nowMs: 1500, rng }).state;
  state = reduce(
    state,
    { type: "start", senderId: "p1", packId: "continents", order: ["af", "eu"], hints: true },
    { nowMs: 2000, rng },
  ).state;
  state = reduce(
    state,
    {
      type: "verdict",
      senderId: "p1",
      outcome: { featureId: "af", byPlayer: "p1", correct: true, remaining: 1 },
    },
    { nowMs: 2500, rng },
  ).state;

  const decodedPersisted = decodePersistedState(encodePersistedState(state));
  assert.deepEqual(decodedPersisted, state);

  const snap = encodeSnapshot(state, 3000, true);
  const reEncoded = encodeSnapshot(decodeSnapshot(snap), 3000, true);
  assert.deepEqual(reEncoded, snap);

  const ui = view(state, "p1", 3000);
  assert.equal(ui.phase, "playing");
  assert.equal(ui.isHost, true);
  assert.equal(ui.hud.foundCount, 1);
  assert.equal(ui.stats.accuracyBps, 10_000);
});
