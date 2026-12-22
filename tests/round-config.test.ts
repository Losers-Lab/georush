import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assignNextTeam,
  balanceTeams,
  computeBlitzDeltaMs,
  computeTeamScores,
  decideVersusWinner,
  ensureTeamsPopulated,
  finalStretchThreshold,
  sanitizeRoundConfig,
  versusLockoutMs,
} from "../shared/roundConfig.ts";

test("sanitize clamps blitz presets and defaults stopwatch", () => {
  assert.deepEqual(sanitizeRoundConfig({ timer: "blitz", timeLimitSec: 90, hints: false }), {
    mode: "coop",
    timer: "blitz",
    timeLimitSec: 90,
    hints: false,
  });
  assert.deepEqual(sanitizeRoundConfig({ timer: "blitz", timeLimitSec: 45 } as never), {
    mode: "coop",
    timer: "blitz",
    timeLimitSec: 60,
    hints: true,
  });
  const stop = sanitizeRoundConfig({ timer: "stopwatch", timeLimitSec: 90 });
  assert.equal(stop.timer, "stopwatch");
  assert.equal(stop.timeLimitSec, undefined);
});

test("versus forces hints off, whatever the payload claims", () => {
  const forced = sanitizeRoundConfig({ mode: "versus", hints: true });
  assert.equal(forced.mode, "versus");
  assert.equal(forced.hints, false);
  // Co-op still honours the explicit choice.
  assert.equal(sanitizeRoundConfig({ mode: "coop", hints: false }).hints, false);
});

test("team helpers assign, populate, balance", () => {
  assert.equal(assignNextTeam({}, ["a"]), "red");
  assert.equal(assignNextTeam({ a: "red" }, ["a", "b"]), "blue");
  const teams: Record<string, string> = { a: "red", ghost: "blue" };
  ensureTeamsPopulated(teams as never, ["a", "b"]);
  assert.ok(!("ghost" in teams));
  assert.ok(teams["b"] === "red" || teams["b"] === "blue");
  const balanced = balanceTeams(["a", "b", "c"], () => 0.99);
  assert.equal(Object.keys(balanced).length, 3);
  const reds = Object.values(balanced).filter((t) => t === "red").length;
  assert.equal(reds, 2);
});

test("versus lockout escalates 1.5s, 3s, then caps at 5s", () => {
  assert.equal(versusLockoutMs(1), 1500);
  assert.equal(versusLockoutMs(2), 3000);
  assert.equal(versusLockoutMs(3), 5000);
  assert.equal(versusLockoutMs(4), 5000);
  assert.equal(versusLockoutMs(99), 5000);
});

test("final stretch threshold scales with pack size", () => {
  assert.equal(finalStretchThreshold(7), 2);
  assert.equal(finalStretchThreshold(12), 3);
  assert.equal(finalStretchThreshold(50), 3);
  assert.equal(finalStretchThreshold(1), 1);
  assert.equal(finalStretchThreshold(0), 1);
});

test("versus winner: count first, then accuracy, then dead heat", () => {
  assert.equal(
    decideVersusWinner({ foundCount: 9, misses: 3 }, { foundCount: 7, misses: 0 }),
    "red",
  );
  // Equal clears: the cleaner team takes it.
  assert.equal(
    decideVersusWinner({ foundCount: 8, misses: 2 }, { foundCount: 8, misses: 6 }),
    "red",
  );
  assert.equal(
    decideVersusWinner({ foundCount: 8, misses: 6 }, { foundCount: 6, misses: 0 }),
    "red",
  );
  assert.equal(
    decideVersusWinner({ foundCount: 5, misses: 5 }, { foundCount: 5, misses: 5 }),
    null,
  );
  assert.equal(
    decideVersusWinner({ foundCount: 0, misses: 0 }, { foundCount: 0, misses: 0 }),
    null,
  );
});

test("blitz deltas and team scores", () => {
  assert.equal(computeBlitzDeltaMs(true, 1), 3000);
  assert.equal(computeBlitzDeltaMs(true, 2), 5000);
  assert.equal(computeBlitzDeltaMs(false, 0), -2000);
  assert.deepEqual(
    computeTeamScores(["f1", "f2", "f3"], { f1: "a", f2: "b", f3: "c" }, { a: "red", b: "blue", c: "red" }),
    { red: 2, blue: 1 },
  );
});
