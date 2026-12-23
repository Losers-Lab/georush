#!/usr/bin/env node
/**
 * Headless Digital Twin Universe (DTU) harness.
 * Instantiates the REAL worker/src/index.ts, GameRoom, RoomBroker,
 * CloudflareRoomLimit, exchangeCode, and verifyInstance against deterministic
 * in-memory twins for Cloudflare DO/LIMITS_KV and Discord SDK/OAuth.
 */
import assert from "node:assert/strict";
import { GHOST_GRACE_MS, createRng } from "../../shared/core/index.ts";
import { PING_MESSAGE, PONG_MESSAGE, type ServerMessage } from "../../shared/protocol.ts";
import { VirtualClock } from "../dst/clock.ts";
import { loadPackFeatureIds } from "../dst/packs.ts";
import { createWorkerTwinEnv } from "./cloudflare.ts";
import { DiscordSdkTwin, createDiscordApiFetch } from "./discord.ts";

let passed = 0;

async function scenario(name: string, fn: () => Promise<void>): Promise<void> {
  await fn();
  passed += 1;
  console.log(`✔ DTU: ${name}`);
}

async function withMockFetch<T>(mockFetch: typeof fetch, fn: () => Promise<T>): Promise<T> {
  const prev = globalThis.fetch;
  globalThis.fetch = mockFetch;
  try {
    return await fn();
  } finally {
    globalThis.fetch = prev;
  }
}

async function main(): Promise<void> {
  const packFeatureIds = loadPackFeatureIds();

  await scenario("GameRoom routing, hello/welcome, ping/pong hibernation auto-response, full round + win", async () => {
    const clock = new VirtualClock(1_700_000_000_000);
    const twin = await createWorkerTwinEnv({ clock, rng: createRng(101), packFeatureIds });

    const health = await twin.worker.fetch(new Request("https://georush.test/api/health"), twin.env);
    assert.equal(health.status, 200);

    const p1 = await twin.connectRoom("open:ABC234", "alice");
    assert.equal(p1.response.status, 101);
    assert.ok(p1.clientWs && p1.roomState);

    // Auto-response ping/pong stays free (does not invoke webSocketMessage).
    await p1.roomState.deliverMessage(p1.clientWs, JSON.stringify(PING_MESSAGE));
    const pongFrames = p1.clientWs.drainJson<ServerMessage>();
    assert.deepEqual(pongFrames, [PONG_MESSAGE]);

    await p1.roomState.deliverMessage(p1.clientWs, { t: "hello", name: "Alice" });
    const welcome = p1.clientWs.drainJson<ServerMessage>()[0]!;
    assert.equal(welcome.t, "welcome");

    const p2 = await twin.connectRoom("open:abc234", "bob");
    assert.equal(p2.response.status, 101);
    assert.ok(p2.clientWs && p2.roomState);
    assert.equal(p2.roomState, p1.roomState, "case-insensitive open room codes must resolve to same DO");
    await p2.roomState.deliverMessage(p2.clientWs, { t: "hello", name: "Bob" });
    p1.clientWs.drainJson();
    p2.clientWs.drainJson();

    const order = packFeatureIds["continents"]!.slice(0, 2);
    await p1.roomState.deliverMessage(p1.clientWs, {
      t: "start",
      packId: "continents",
      order,
      config: { mode: "coop", timer: "stopwatch", hints: true },
    });
    await p1.roomState.deliverMessage(p1.clientWs, {
      t: "verdict",
      outcome: { featureId: order[0]!, byPlayer: "alice", correct: true, remaining: 1 },
    });
    await p1.roomState.deliverMessage(p1.clientWs, { t: "advance", index: 1 });
    await p1.roomState.deliverMessage(p1.clientWs, {
      t: "verdict",
      outcome: { featureId: order[1]!, byPlayer: "bob", correct: true, remaining: 0 },
    });
    await p1.roomState.deliverMessage(p1.clientWs, { t: "win", seconds: 4, guesses: 2 });

    const aliceMsgs = p1.clientWs.drainJson<ServerMessage>();
    const winMsg = aliceMsgs.find((m) => m.t === "win");
    assert.ok(winMsg && winMsg.t === "win");
    assert.equal(winMsg.reason, "cleared");
    assert.equal(winMsg.foundCount, 2);
  });

  await scenario("Discord SDK + OAuth happy path, cancelled auth, expired code (401), network timeout (502), invalid instance (404 -> 4004), participant desync", async () => {
    const clock = new VirtualClock(1_700_000_000_000);
    const twin = await createWorkerTwinEnv({
      clock,
      rng: createRng(202),
      discordBotToken: "bot-secret",
      discordClientId: "app-1",
      discordClientSecret: "secret-1",
      packFeatureIds,
    });

    // Happy path
    const sdkOk = new DiscordSdkTwin({ instanceId: "inst-valid-123", fault: "ok" });
    await withMockFetch(createDiscordApiFetch({ validInstances: new Set(["inst-valid-123"]) }), async () => {
      await sdkOk.ready();
      const { code } = await sdkOk.commands.authorize({
        client_id: "app-1",
        response_type: "code",
        scope: ["identify"],
      });
      const tokenRes = await twin.worker.fetch(
        new Request("https://georush.test/api/token", {
          method: "POST",
          body: JSON.stringify({ code }),
        }),
        twin.env,
      );
      assert.equal(tokenRes.status, 200);
      const { access_token } = (await tokenRes.json()) as { access_token: string };
      const auth = await sdkOk.commands.authenticate({ access_token });
      assert.equal(auth.user.id, "disc-u1");

      const okConn = await twin.connectRoom("inst-valid-123", auth.user.id);
      assert.equal(okConn.response.status, 101);
      assert.equal(okConn.clientWs?.closeInfo, null);
    });

    // Cancelled auth
    const sdkCancel = new DiscordSdkTwin({ fault: "cancelled-auth" });
    await assert.rejects(() =>
      sdkCancel.commands.authorize({ client_id: "app-1", response_type: "code", scope: ["identify"] }),
      /cancelled/i,
    );

    // Expired code -> HTTP 401
    await withMockFetch(createDiscordApiFetch({ oauthFault: "expired-code" }), async () => {
      const res = await twin.worker.fetch(
        new Request("https://georush.test/api/token", {
          method: "POST",
          body: JSON.stringify({ code: "expired-code-000" }),
        }),
        twin.env,
      );
      assert.equal(res.status, 401);
    });

    // Network timeout -> HTTP 502
    await withMockFetch(createDiscordApiFetch({ oauthFault: "network-timeout" }), async () => {
      const res = await twin.worker.fetch(
        new Request("https://georush.test/api/token", {
          method: "POST",
          body: JSON.stringify({ code: "valid-code-999" }),
        }),
        twin.env,
      );
      assert.equal(res.status, 502);
    });

    // Invalid instance (404 from Discord API) -> close 4004
    await withMockFetch(createDiscordApiFetch({ instanceFault: "instance-404" }), async () => {
      const bad = await twin.connectRoom("fake-instance-xyz", "mallory");
      assert.equal(bad.clientWs?.closeInfo?.code, 4004);
    });

    // Participant desync returns stale list until recovered
    const sdkDesync = new DiscordSdkTwin({
      fault: "participant-desync",
      participants: [
        { id: "u1", username: "a" },
        { id: "u2", username: "b" },
      ],
    });
    const stale = await sdkDesync.commands.getInstanceConnectedParticipants();
    assert.equal(stale.participants.length, 1);
    sdkDesync.fault = "ok";
    const recovered = await sdkDesync.commands.getInstanceConnectedParticipants();
    assert.equal(recovered.participants.length, 2);
  });

  await scenario("LIMITS_KV capacity gate, 4002 reject, existing room joiner allowed, KV fault resilience, broker TTL sweep & release", async () => {
    const clock = new VirtualClock(1_700_000_000_000);
    const twin = await createWorkerTwinEnv({ clock, rng: createRng(303), packFeatureIds });
    await twin.kv.set("limits", JSON.stringify({ maxRooms: 1 }));

    const r1 = await twin.connectRoom("open:AAA234", "p1");
    assert.equal(r1.clientWs?.closeInfo, null);
    await r1.roomState!.deliverMessage(r1.clientWs!, { t: "hello", name: "P1" });

    // Second NEW room rejected with 4002 capacity
    const r2 = await twin.connectRoom("open:BBB234", "p2");
    assert.equal(r2.clientWs?.closeInfo?.code, 4002);

    // Joiner into EXISTING room still passes even at capacity
    const r1Join = await twin.connectRoom("open:AAA234", "p2");
    assert.equal(r1Join.clientWs?.closeInfo, null);
    await r1Join.roomState!.deliverMessage(r1Join.clientWs!, { t: "hello", name: "P2" });

    // Release on last departure frees slot
    await r1.roomState!.deliverClose(r1.clientWs!);
    await r1Join.roomState!.deliverClose(r1Join.clientWs!);
    const r2Retry = await twin.connectRoom("open:BBB234", "p2");
    assert.equal(r2Retry.clientWs?.closeInfo, null);

    // Transient KV 5xx/timeout/empty/stale do not crash broker admission
    for (const mode of ["rate-limit", "error-5xx", "timeout", "empty", "stale"] as const) {
      const c2 = new VirtualClock(1_700_000_000_000);
      const t2 = await createWorkerTwinEnv({ clock: c2, rng: createRng(304), kvMode: mode, packFeatureIds });
      const res = await t2.connectRoom("open:CCC234", "p1");
      assert.equal(res.clientWs?.closeInfo, null, `KV mode "${mode}" should fail open cleanly`);
    }

    // Broker TTL sweep expires orphaned room after >30m
    const c3 = new VirtualClock(1_700_000_000_000);
    const t3 = await createWorkerTwinEnv({ clock: c3, rng: createRng(305), packFeatureIds });
    await t3.kv.set("limits", "1");
    await t3.connectRoom("open:DDD234", "p1");
    c3.advanceBy(31 * 60_000);
    const afterSweep = await t3.connectRoom("open:EEE234", "p2");
    assert.equal(afterSweep.clientWs?.closeInfo, null, "expired orphan should be swept by broker");
  });

  await scenario("Mid-round reconnect state restoration (found, heat, tallies, foundBy, host reclaim)", async () => {
    const clock = new VirtualClock(1_700_000_000_000);
    const twin = await createWorkerTwinEnv({ clock, rng: createRng(404), packFeatureIds });
    const order = packFeatureIds["continents"]!.slice(0, 3);

    const a1 = await twin.connectRoom("open:REC234", "alice");
    const b1 = await twin.connectRoom("open:REC234", "bob");
    await a1.roomState!.deliverMessage(a1.clientWs!, { t: "hello", name: "Alice" });
    await b1.roomState!.deliverMessage(b1.clientWs!, { t: "hello", name: "Bob" });
    await a1.roomState!.deliverMessage(a1.clientWs!, { t: "start", packId: "continents", order });
    await a1.roomState!.deliverMessage(a1.clientWs!, {
      t: "verdict",
      outcome: { featureId: "miss-x", byPlayer: "bob", correct: false, remaining: 3 },
    });
    await a1.roomState!.deliverMessage(a1.clientWs!, {
      t: "verdict",
      outcome: { featureId: order[0]!, byPlayer: "alice", correct: true, remaining: 2 },
    });
    await a1.roomState!.deliverMessage(a1.clientWs!, { t: "advance", index: 1 });

    // Alice drops and reconnects mid-round -> should restore full state & reclaim host!
    await a1.roomState!.deliverClose(a1.clientWs!);
    const a2 = await twin.connectRoom("open:REC234", "alice");
    await a2.roomState!.deliverMessage(a2.clientWs!, { t: "hello", name: "Alice" });
    const welcome = a2.clientWs!.drainJson<ServerMessage>().find((m) => m.t === "welcome");
    assert.ok(welcome && welcome.t === "welcome");
    assert.equal(welcome.snapshot.hostId, "alice", "round host should reclaim crown on reconnect");
    assert.deepEqual(welcome.snapshot.found, [order[0]]);
    assert.deepEqual(welcome.snapshot.foundBy, { [order[0]!]: "alice" });
    assert.equal(welcome.snapshot.heat?.[order[0]!], 1);
    assert.deepEqual(welcome.snapshot.tallies?.alice, { correct: 1, misses: 0 });
    assert.deepEqual(welcome.snapshot.tallies?.bob, { correct: 0, misses: 1 });
  });

  await scenario("Virtual-clock DO alarms: hello timeout (4001), pack-vote roll without nudge, blitz timeout, ghost eviction", async () => {
    const clock = new VirtualClock(1_700_000_000_000);
    const twin = await createWorkerTwinEnv({ clock, rng: createRng(505), packFeatureIds });

    // 1. Hello timeout closes pending socket with 4001
    const mute = await twin.connectRoom("open:AHM234", "mute");
    await twin.advanceAlarmsTo(clock.nowMs + 31_000);
    assert.equal(mute.clientWs?.closeInfo?.code, 4001);

    // 2. Pack-vote deadline rolls without any client nudge
    const p1 = await twin.connectRoom("open:AHM234", "p1");
    const p2 = await twin.connectRoom("open:AHM234", "p2");
    await p1.roomState!.deliverMessage(p1.clientWs!, { t: "hello", name: "P1" });
    await p2.roomState!.deliverMessage(p2.clientWs!, { t: "hello", name: "P2" });
    await p1.roomState!.deliverMessage(p1.clientWs!, { t: "pack-vote", packId: "europe" });
    p1.clientWs!.drainJson();
    await twin.advanceAlarmsTo(clock.nowMs + 16_000);
    const rolledSnap = p1.clientWs!.drainJson<ServerMessage>().find((m) => m.t === "snapshot");
    assert.ok(rolledSnap && rolledSnap.t === "snapshot" && rolledSnap.snapshot.chosenPackId === "europe");

    // 3. Blitz timeout alarm ends round with reason="timeout"
    await p1.roomState!.deliverMessage(p1.clientWs!, {
      t: "start",
      packId: "europe",
      order: packFeatureIds["europe"]!.slice(0, 3),
      config: { mode: "coop", timer: "blitz", timeLimitSec: 60 },
    });
    p1.clientWs!.drainJson();
    await twin.advanceAlarmsTo(clock.nowMs + 61_000);
    const timeoutWin = p1.clientWs!.drainJson<ServerMessage>().find((m) => m.t === "win");
    assert.ok(timeoutWin && timeoutWin.t === "win" && timeoutWin.reason === "timeout");

    // 4. Ghost-seat eviction after GHOST_GRACE_MS
    p1.roomState!.silentDrop(p2.clientWs!);
    await twin.advanceAlarmsTo(clock.nowMs + GHOST_GRACE_MS + 11 * 60_000);
    const afterGhost = p1.clientWs!.drainJson<ServerMessage>().filter((m) => m.t === "snapshot").at(-1);
    assert.ok(afterGhost && afterGhost.t === "snapshot");
    assert.deepEqual(
      afterGhost.snapshot.players.map((p) => p.id),
      ["p1"],
    );
  });

  console.log(`\nsim:twins PASSED (${passed} scenarios)`);
}

main().catch((err) => {
  console.error("sim:twins FAILED:", err);
  process.exit(1);
});
