/**
 * Universal thin JS host bridge for GeoRush's compiled Aver WASM-GC core
 * (`aver-core/dist/georush.wasm`).
 *
 * Works identically across:
 *   - Cloudflare Workers (`workerd`): `initAverCoreSync(staticWasmModule)`
 *   - Vite browser client: `await initAverCore(wasmUrl)`
 *   - Node.js (`node --test`, `verify-manifest.mjs`): auto-hydrates via
 *     `process.getBuiltinModule("node:fs")` with zero static `node:*` imports.
 */

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8");

let cachedCore = null;
let cachedInitMs = null;

function buildApi(instance, initMs) {
  const ex = instance.exports;

  const memU8 = () => new Uint8Array(ex.memory.buffer);
  const ensurePages = (needed) => {
    const current = ex.__rt_memory_pages();
    if (needed > current) {
      ex.__rt_memory_grow(needed - current);
    }
  };
  const toStr = (value) => {
    const s = value == null ? "" : String(value);
    const upperBytes = s.length * 3;
    ensurePages(((upperBytes + 65535) >> 16) || 1);
    const { written } = encoder.encodeInto(s, memU8());
    return ex.__rt_string_from_lm(written);
  };
  const fromStr = (ref) => {
    const len = ex.__rt_string_to_lm(ref);
    return decoder.decode(memU8().subarray(0, len));
  };
  const toInt = (n) => ex.__rt_aint_from_i64(BigInt(Math.trunc(Number(n))));
  const fromInt = (ref) => Number(ex.__rt_aint_to_i64_checked(ref));
  const toBool = (b) => (b ? 1 : 0);
  const fromBool = (v) => v !== 0;

  const splitNonEmpty = (raw, sep) => (raw === "" ? [] : raw.split(sep));
  const parsePackVotesLines = (lines) => {
    const out = [];
    for (const line of lines) {
      if (!line) continue;
      const tab = line.indexOf("\t");
      if (tab >= 0) {
        out.push([line.slice(0, tab), line.slice(tab + 1)]);
      }
    }
    return out;
  };
  const encodePackVotes = (entries) => {
    if (Array.isArray(entries)) {
      return entries.map(([pid, pk]) => `${pid}\t${pk}`).join("\n");
    }
    return Object.entries(entries ?? {})
      .map(([pid, pk]) => `${pid}\t${pk}`)
      .join("\n");
  };

  return {
    initMs,
    pingBanner(roomCode) {
      return fromStr(ex.pingBanner(toStr(roomCode)));
    },
    nextSeed(seed) {
      return fromInt(ex.nextSeed(toInt(seed)));
    },
    rollBps(seed) {
      return fromInt(ex.rollBps(toInt(seed)));
    },
    seededShuffleStrings(items, seed) {
      if (!Array.isArray(items) || items.length <= 1) {
        return Array.isArray(items) ? items.slice() : [];
      }
      const res = fromStr(ex.shuffleCsv(toStr(items.join("\n")), toInt(seed)));
      return splitNonEmpty(res, "\n");
    },
    pickTicketBps(tickets, rollValueBps) {
      if (!Array.isArray(tickets) || tickets.length === 0) {
        return null;
      }
      const picked = fromStr(ex.pickTicketCsv(toStr(tickets.join("\n")), toInt(rollValueBps)));
      return picked === "" ? null : picked;
    },
    isUnanimous(votes, playerIds) {
      const voteList = votes instanceof Set ? Array.from(votes) : Array.from(votes ?? []);
      const seatList = Array.from(playerIds ?? []);
      return fromBool(ex.isUnanimousCsv(toStr(voteList.join("\n")), toStr(seatList.join("\n"))));
    },
    toggleLobbyVote(votes, voterId, playerIds) {
      const res = fromStr(
        ex.toggleLobbyVoteCsv(toStr((votes ?? []).join("\n")), toStr(voterId), toStr((playerIds ?? []).join("\n"))),
      );
      return splitNonEmpty(res, "\n");
    },
    applyPackVote(packVotes, voterId, packId, playerIds, hasDeadline) {
      const raw = fromStr(
        ex.applyPackVoteFrame(
          toStr(encodePackVotes(packVotes)),
          toStr(voterId),
          toStr(packId),
          toStr((playerIds ?? []).join("\n")),
          toBool(hasDeadline),
        ),
      );
      const lines = raw.split("\n");
      const [openDeadline, rollNow, noop] = (lines[0] ?? "0\t0\t0").split("\t");
      const votes = Object.fromEntries(parsePackVotesLines(lines.slice(1)));
      return {
        openDeadline: openDeadline === "1",
        rollNow: rollNow === "1",
        noop: noop === "1",
        votes,
      };
    },
    shouldOpenDeadlineOnJoin(phase, hasChosenPack, hasDeadline, voteCount, playerCount) {
      return fromBool(
        ex.shouldOpenDeadlineOnJoin(
          toStr(phase),
          toBool(hasChosenPack),
          toBool(hasDeadline),
          toInt(voteCount),
          toInt(playerCount),
        ),
      );
    },
    settleSeatDeparture({
      playerIds,
      departedId,
      hostId,
      lastHostId,
      phase,
      lobbyVotes,
      packVotes,
      hasChosenPack,
      hasDeadline,
    }) {
      const raw = fromStr(
        ex.settleDepartureFrame(
          toStr((playerIds ?? []).join("\n")),
          toStr(departedId),
          toStr(hostId ?? ""),
          toStr(lastHostId ?? ""),
          toStr(phase),
          toStr((lobbyVotes ?? []).join("\n")),
          toStr(encodePackVotes(packVotes)),
          toBool(hasChosenPack),
          toBool(hasDeadline),
        ),
      );
      const lines = raw.split("\n");
      const [hostChanged, teardown, clearDeadline, resetToLobby, rollPackNow] = (lines[0] ?? "").split("\t");
      const remainingPlayers = splitNonEmpty(lines[1] ?? "", ",");
      const nextLobbyVotes = splitNonEmpty(lines[2] ?? "", ",");
      const pvPairs = splitNonEmpty(lines[3] ?? "", ";").map((pair) => {
        const idx = pair.indexOf("\t");
        return [pair.slice(0, idx), pair.slice(idx + 1)];
      });
      const [nextHostId, nextLastHostId] = (lines[4] ?? "\t").split("\t");
      return {
        hostChanged: hostChanged === "1",
        teardown: teardown === "1",
        clearDeadline: clearDeadline === "1",
        resetToLobby: resetToLobby === "1",
        rollPackNow: rollPackNow === "1",
        remainingPlayers,
        lobbyVotes: nextLobbyVotes,
        packVotes: Object.fromEntries(pvPairs),
        hostId: nextHostId === "" ? null : nextHostId,
        lastHostId: nextLastHostId === "" ? null : nextLastHostId,
      };
    },
    planGhostSweep(players, liveIds, nowMs, graceMs, stampIntervalMs) {
      const liveSet = liveIds instanceof Set ? liveIds : new Set(liveIds ?? []);
      const seatsLines = (players ?? [])
        .map((p) => {
          const hasStamp = typeof p.lastSeenAt === "number" ? "1" : "0";
          const seen = typeof p.lastSeenAt === "number" ? Math.trunc(p.lastSeenAt) : 0;
          const isLive = liveSet.has(p.id) ? "1" : "0";
          return `${p.id}\t${hasStamp}\t${seen}\t${isLive}`;
        })
        .join("\n");
      const raw = fromStr(
        ex.planGhostSweepFrame(
          toStr(seatsLines),
          toInt(nowMs),
          toInt(graceMs),
          toInt(stampIntervalMs),
        ),
      );
      const [ghostLine = "", stampLine = ""] = raw.split("\n");
      const ghosts = splitNonEmpty(ghostLine, ",");
      const restampIds = splitNonEmpty(stampLine, ",");
      return { ghosts, restampIds };
    },
    heatTier(missesOnRegion) {
      return fromInt(ex.heatTier(toInt(missesOnRegion)));
    },
    accuracyBps(correct, misses) {
      return fromInt(ex.accuracyBps(toInt(correct), toInt(misses)));
    },
    accuracyPercentInt(correct, misses) {
      return fromInt(ex.accuracyPercentInt(toInt(correct), toInt(misses)));
    },
    versusLockoutMs(missCount) {
      return fromInt(ex.versusLockoutMs(toInt(missCount)));
    },
    sanitizeLockoutMs(rawMs) {
      if (typeof rawMs !== "number" || !Number.isFinite(rawMs)) {
        return null;
      }
      const val = fromInt(ex.sanitizeLockoutMsVal(toInt(Math.round(rawMs))));
      return val > 0 ? val : null;
    },
    computeHintActive(mode, hintsEnabled, hasTarget, targetMisses, targetElapsedMs) {
      return fromBool(
        ex.computeHintActive(
          toStr(mode),
          toBool(hintsEnabled),
          toBool(hasTarget),
          toInt(targetMisses),
          toInt(targetElapsedMs),
        ),
      );
    },
    stalemateHintSeconds(mode, hintsEnabled, hasTarget, targetElapsedMs) {
      const val = fromInt(
        ex.stalemateHintSecondsVal(
          toStr(mode),
          toBool(hintsEnabled),
          toBool(hasTarget),
          toInt(targetElapsedMs),
        ),
      );
      return val >= 0 ? val : null;
    },
    computeBlitzDeltaMs(correct, nextStreak) {
      return fromInt(ex.computeBlitzDeltaMs(toBool(correct), toInt(nextStreak)));
    },
    applyBlitzDeadline(nowMs, currentDeadlineMs, timeLimitSec, correct, currentStreak) {
      const raw = fromStr(
        ex.applyBlitzFrame(
          toInt(nowMs),
          toInt(currentDeadlineMs),
          toInt(timeLimitSec),
          toBool(correct),
          toInt(currentStreak),
        ),
      );
      const [nextStreak, timeDeltaMs, nextDeadlineMs] = raw.split("\t").map((v) => Number(v));
      return { nextStreak, timeDeltaMs, nextDeadlineMs };
    },
    canDispatchGuess(phase, isLockedOut, alreadyFound, alreadyMissed, alreadyPending) {
      return fromBool(
        ex.canDispatchGuess(
          toStr(phase),
          toBool(isLockedOut),
          toBool(alreadyFound),
          toBool(alreadyMissed),
          toBool(alreadyPending),
        ),
      );
    },
    adjudicateGuess({
      featureId,
      targetId,
      byPlayer,
      orderLen,
      foundIds,
      adjudicatedMissKeys,
      mode,
      playerTargetMisses,
      isPlayerLockedOut,
    }) {
      const raw = fromStr(
        ex.adjudicateGuessFrame(
          toStr(featureId),
          toStr(targetId),
          toStr(byPlayer),
          toInt(orderLen),
          toStr((foundIds ?? []).join("\n")),
          toStr((adjudicatedMissKeys ?? []).join("\n")),
          toStr(mode),
          toInt(playerTargetMisses),
          toBool(isPlayerLockedOut),
        ),
      );
      const [emit, correct, alreadyFound, remaining, lockoutMs, nextPlayerMisses, missKey = ""] =
        raw.split("\t");
      return {
        emitVerdict: emit === "1",
        correct: correct === "1",
        alreadyFound: alreadyFound === "1",
        remaining: Number(remaining),
        lockoutMs: Number(lockoutMs),
        nextPlayerMisses: Number(nextPlayerMisses),
        missKey,
      };
    },
    sanitizeRoundConfig({
      modeIn,
      timerIn,
      timeLimitIn,
      hasExplicitHints,
      hintsIn,
      fallbackHints,
      modeChangedToVersus,
      modeChangedToCoop,
    }) {
      const raw = fromStr(
        ex.sanitizeRoundConfigFrame(
          toStr(modeIn ?? ""),
          toStr(timerIn ?? ""),
          toInt(timeLimitIn ?? 0),
          toBool(hasExplicitHints),
          toBool(hintsIn),
          toBool(fallbackHints),
          toBool(modeChangedToVersus),
          toBool(modeChangedToCoop),
        ),
      );
      const [mode, timer, timeLimitSec, hints] = raw.split("\t");
      return {
        mode,
        timer,
        timeLimitSec: Number(timeLimitSec),
        hints: hints === "1",
      };
    },
    assignNextTeam(redCount, blueCount) {
      return fromStr(ex.assignNextTeam(toInt(redCount), toInt(blueCount)));
    },
    computeCarrySharesBps(correctCounts) {
      if (!Array.isArray(correctCounts) || correctCounts.length === 0) {
        return [];
      }
      const csv = fromStr(ex.carrySharesCsv(toStr(correctCounts.map((n) => Math.trunc(n)).join(","))));
      return splitNonEmpty(csv, ",").map((v) => Number(v));
    },
    pickCarryWinnerIndex(correctCounts, wheelSeed) {
      if (!Array.isArray(correctCounts) || correctCounts.length <= 1) {
        return 0;
      }
      return fromInt(
        ex.pickCarryWinnerCsv(
          toStr(correctCounts.map((n) => Math.trunc(n)).join(",")),
          toInt(wheelSeed),
        ),
      );
    },
    formatClock(seconds) {
      return fromStr(ex.formatClock(toInt(seconds)));
    },
    formatAccuracy(correct, misses) {
      return fromStr(ex.formatAccuracy(toInt(correct), toInt(misses)));
    },
    buildHudView({
      isBlitz,
      elapsedSec,
      remainingSec,
      foundCount,
      totalCount,
      correct,
      misses,
      streak,
      lockoutRemainingMs,
      stalemateSec,
      lobbyVoteCount,
      playerCount,
      redScore,
      blueScore,
    }) {
      const raw = fromStr(
        ex.buildHudFrame(
          toBool(isBlitz),
          toInt(elapsedSec),
          toInt(remainingSec),
          toInt(foundCount),
          toInt(totalCount),
          toInt(correct),
          toInt(misses),
          toInt(streak),
          toInt(lockoutRemainingMs),
          toInt(stalemateSec),
          toInt(lobbyVoteCount),
          toInt(playerCount),
          toInt(redScore),
          toInt(blueScore),
        ),
      );
      const [
        clockText,
        accuracyText,
        foundText,
        comboText,
        menuLabel,
        lockoutText,
        stalemateText,
        redPct,
        bluePct,
      ] = raw.split("\t");
      return {
        clockText,
        accuracyText,
        foundText,
        comboText,
        menuLabel,
        lockoutText,
        stalemateText,
        redPct: Number(redPct),
        bluePct: Number(bluePct),
      };
    },
    diffRegionPatches(prevPatches, currentEntries, targetId, hintActive) {
      const prevLines = (prevPatches ?? [])
        .map(
          (p) =>
            `${p.featureId}\t${p.found ? "1" : "0"}\t${Math.trunc(p.heatTier)}\t${p.team ?? ""}\t${p.isTarget ? "1" : "0"}\t${p.showHint ? "1" : "0"}`,
        )
        .join("\n");
      const entryLines = (currentEntries ?? [])
        .map((e) => `${e.featureId}\t${Math.trunc(e.misses)}\t${e.team ?? ""}`)
        .join("\n");
      const raw = fromStr(
        ex.diffPatchesFrame(toStr(prevLines), toStr(entryLines), toStr(targetId ?? ""), toBool(hintActive)),
      );
      return splitNonEmpty(raw, "\n").map((line) => {
        const [featureId, found, heatTier, team, isTarget, showHint] = line.split("\t");
        return {
          featureId,
          found: found === "1",
          heatTier: Number(heatTier),
          team,
          isTarget: isTarget === "1",
          showHint: showHint === "1",
        };
      });
    },
  };
}

export function initAverCoreSync(wasmModule) {
  if (cachedCore) {
    return cachedCore;
  }
  const t0 = performance.now();
  const instance = new WebAssembly.Instance(wasmModule, {});
  cachedInitMs = performance.now() - t0;
  cachedCore = buildApi(instance, cachedInitMs);
  return cachedCore;
}

export async function initAverCore(source) {
  if (cachedCore) {
    return cachedCore;
  }
  const t0 = performance.now();
  let instance;
  if (source instanceof WebAssembly.Module) {
    instance = new WebAssembly.Instance(source, {});
  } else if (source instanceof URL || typeof source === "string") {
    const response = await fetch(source);
    if (!response.ok) {
      throw new Error(`Failed to fetch Aver WASM-GC core (${response.status})`);
    }
    if (typeof WebAssembly.instantiateStreaming === "function") {
      try {
        const streamed = await WebAssembly.instantiateStreaming(response.clone(), {});
        instance = streamed.instance;
      } catch {
        const bytes = await response.arrayBuffer();
        const instantiated = await WebAssembly.instantiate(bytes, {});
        instance = instantiated instanceof WebAssembly.Instance ? instantiated : instantiated.instance;
      }
    } else {
      const bytes = await response.arrayBuffer();
      const instantiated = await WebAssembly.instantiate(bytes, {});
      instance = instantiated instanceof WebAssembly.Instance ? instantiated : instantiated.instance;
    }
  } else if (source instanceof ArrayBuffer || ArrayBuffer.isView(source)) {
    const instantiated = await WebAssembly.instantiate(source, {});
    instance = instantiated instanceof WebAssembly.Instance ? instantiated : instantiated.instance;
  } else {
    throw new Error("Unsupported WASM-GC source passed to initAverCore");
  }
  cachedInitMs = performance.now() - t0;
  cachedCore = buildApi(instance, cachedInitMs);
  return cachedCore;
}

export function getAverCore() {
  if (cachedCore) {
    return cachedCore;
  }
  // Synchronous Node.js fallback for `node --test` and CLI scripts without
  // pulling a static `node:fs` import into Vite or Wrangler bundles.
  const nodeFs = globalThis.process?.getBuiltinModule?.("node:fs");
  if (nodeFs) {
    const t0 = performance.now();
    const bytes = nodeFs.readFileSync(new URL("../dist/georush.wasm", import.meta.url));
    const mod = new WebAssembly.Module(bytes);
    const instance = new WebAssembly.Instance(mod, {});
    cachedInitMs = performance.now() - t0;
    cachedCore = buildApi(instance, cachedInitMs);
    return cachedCore;
  }
  throw new Error("Aver WASM-GC core not initialized; call initAverCore(...) or initAverCoreSync(...) first.");
}

export async function loadAverCore() {
  return getAverCore();
}
