import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import {
  tsGameCore,
  type GameCore,
  type RoomCommand,
} from "../shared/core/index.ts";
import { PACK_IDS } from "../shared/pack-manifest.ts";
import { assertPlainJsonBoundary, deepFreeze } from "../sim/dst/boundary.ts";

test("check:determinism script passes on shared/core/ and enforces opaque boundary", () => {
  const out = execFileSync(process.execPath, ["scripts/check-determinism.mjs"], {
    encoding: "utf8",
  });
  assert.match(out, /check:determinism passed/);
});

test("GameCore is deterministic, data-only, immutable, and survives JSON boundary checks", () => {
  const core: GameCore = tsGameCore;
  const commands: RoomCommand[] = [
    { type: "Join", playerId: "p1", name: "Alice", avatar: null, roomId: null },
    { type: "Join", playerId: "p2", name: "Bob", avatar: null, roomId: null },
    { type: "PackVote", senderId: "p1", packId: "europe", roomId: null },
    { type: "PackVote", senderId: "p2", packId: "asia", roomId: null },
    {
      type: "Start",
      senderId: "p1",
      packId: "europe",
      order: ["f1", "f2"],
      hints: null,
      config: {
        mode: "versus",
        timer: "blitz",
        timeLimitSec: 60,
        hints: null,
        strikes: null,
        clearStrikes: false,
        modifier: null,
      },
    },
    {
      type: "Verdict",
      senderId: "p1",
      outcome: { featureId: "f1", byPlayer: "p1", correct: true, remaining: 1, lockoutMs: null },
    },
    { type: "Advance", senderId: "p1", index: 1 },
    {
      type: "Verdict",
      senderId: "p1",
      outcome: { featureId: "f2", byPlayer: "p2", correct: true, remaining: 0, lockoutMs: null },
    },
    { type: "Win", senderId: "p1", seconds: 5, guesses: 2, roomId: null },
  ];

  const run = () => {
    let state = deepFreeze(core.initialState(42));
    let nowMs = 1_000_000;
    const allEffects = [];
    for (const cmd of commands) {
      nowMs += 1_000;
      const env = { nowMs, validPackIds: PACK_IDS, packFeatureIds: null };
      const before = structuredClone(state);
      const res = core.reduce(state, cmd, env);
      assert.deepEqual(state, before, "reduce must never mutate input state");
      state = deepFreeze(res.state);
      assertPlainJsonBoundary(cmd, "command");
      assertPlainJsonBoundary(env, "env");
      assertPlainJsonBoundary(state, "state");
      assertPlainJsonBoundary(res.events, "events");
      assertPlainJsonBoundary(res.effects, "effects");
      assertPlainJsonBoundary(core.view(state, state.hostId, nowMs), "uiState");
      allEffects.push(res.effects);
    }
    return { state, allEffects };
  };

  const a = run();
  const b = run();
  assert.deepEqual(a, b);
});

test("PackVote resolution is independent of JS object-key insertion order", () => {
  const base = tsGameCore.initialState(777);
  const s1 = tsGameCore.reduce(
    tsGameCore.reduce(
      base,
      { type: "Join", playerId: "p1", name: "Alice", avatar: null, roomId: null },
      { nowMs: 1000, validPackIds: PACK_IDS, packFeatureIds: null },
    ).state,
    { type: "Join", playerId: "p2", name: "Bob", avatar: null, roomId: null },
    { nowMs: 1001, validPackIds: PACK_IDS, packFeatureIds: null },
  ).state;

  const env = { nowMs: 20_000, validPackIds: PACK_IDS, packFeatureIds: null };
  const stateA = { ...s1, packVotes: { p1: "europe", p2: "asia" }, packVoteDeadline: 15_000 };
  const stateB = { ...s1, packVotes: { p2: "asia", p1: "europe" }, packVoteDeadline: 15_000 };

  const resA = tsGameCore.reduce(stateA, { type: "PackVoteResolve", roomId: null }, env);
  const resB = tsGameCore.reduce(stateB, { type: "PackVoteResolve", roomId: null }, env);
  assert.equal(resA.state.chosenPackId, resB.state.chosenPackId);
  assert.equal(resA.state.rngState, resB.state.rngState);
});

test("encodePersistedState / decodePersistedState and snapshot codecs round-trip cleanly", () => {
  const env = { nowMs: 1000, validPackIds: PACK_IDS, packFeatureIds: null };
  let state = tsGameCore.initialState(99);
  state = tsGameCore.reduce(
    state,
    { type: "Join", playerId: "p1", name: "Alice", avatar: null, roomId: null },
    env,
  ).state;
  state = tsGameCore.reduce(
    state,
    { type: "Join", playerId: "p2", name: "Bob", avatar: null, roomId: null },
    { ...env, nowMs: 1500 },
  ).state;
  state = tsGameCore.reduce(
    state,
    { type: "Start", senderId: "p1", packId: "continents", order: ["af", "eu"], hints: true, config: null },
    { ...env, nowMs: 2000 },
  ).state;
  state = tsGameCore.reduce(
    state,
    {
      type: "Verdict",
      senderId: "p1",
      outcome: { featureId: "af", byPlayer: "p1", correct: true, remaining: 1, lockoutMs: null },
    },
    { ...env, nowMs: 2500 },
  ).state;

  const decodedPersisted = tsGameCore.decodePersistedState(
    tsGameCore.encodePersistedState(state),
    99,
  );
  assert.deepEqual(decodedPersisted, state);

  const snap = tsGameCore.encodeSnapshot(state, 3000, true);
  const reEncoded = tsGameCore.encodeSnapshot(
    tsGameCore.decodeSnapshot(snap, [], state.rngState),
    3000,
    true,
  );
  assert.deepEqual(reEncoded, snap);

  const ui = tsGameCore.view(state, "p1", 3000);
  assert.equal(ui.phase, "playing");
  assert.equal(ui.isHost, true);
  assert.equal(ui.hud.foundCount, 1);
  assert.equal(ui.stats.accuracyBps, 10_000);
});
