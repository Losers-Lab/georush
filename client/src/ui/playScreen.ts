import type { GameClient, GameState } from "../game/gameClient";
import type { MapPack } from "../../../shared/mappack";
import type { MapView } from "../map/mapView";
import type { RaceProgress, TeamRaceStatus } from "../../../shared/protocol";
import { finalStretchThreshold, type TeamId } from "../../../shared/roundConfig";
import { sfx } from "../audio/sfx";
import { accuracyPercent, el, formatClock, setText, type Screen } from "./dom";

export type PlayDeps = {
  mapView: MapView;
  client: GameClient;
  packOf(): MapPack | null;
};

type RaceRow = {
  root: HTMLElement;
  tag: HTMLElement;
  fill: HTMLElement;
  fx: HTMLElement;
  count: HTMLElement;
};

function buildRaceRow(team: TeamId): RaceRow {
  const root = el("div", `race-row ${team}`);
  const label = el("span", "race-label", team === "red" ? "🔴 Red" : "🔵 Blue");
  const tag = el("span", "race-tag hidden", "YOU");
  label.append(tag);
  const track = el("div", "race-track");
  const fill = el("div", `race-fill ${team}`);
  const flag = el("span", "race-flag", "🏁");
  flag.setAttribute("aria-hidden", "true");
  track.append(fill, flag);
  const meta = el("span", "race-meta");
  const fx = el("span", "race-fx");
  const count = el("strong", "race-count", "0/0");
  meta.append(fx, count);
  root.append(label, track, meta);
  return { root, tag, fill, fx, count };
}

/**
 * Playing HUD: shared prompt banner with the headline numbers (found, time,
 * accuracy), Co-op hint chip, recent-hits ticker, zoom pad. In Versus the
 * tug-of-war is replaced by a spoiler-free dual race track.
 */
export type PlayScreen = Screen & { showTimeDelta(deltaMs: number): void };

export function createPlayScreen(container: HTMLElement, deps: PlayDeps): PlayScreen {
  const hud = el("div", "hud");

  const raceBar = el("div", "race-bar hidden");
  const redRow = buildRaceRow("red");
  const blueRow = buildRaceRow("blue");
  const raceCallout = el("div", "race-callout hidden");
  raceBar.append(redRow.root, blueRow.root, raceCallout);

  const top = el("div", "hud-top");
  const prompt = el("div", "prompt");
  prompt.append(el("span", "prompt-label", "Find"));
  const promptName = el("span", "prompt-name", "…");
  prompt.append(promptName);
  const comboChip = el("span", "combo-chip hidden");
  prompt.append(comboChip);

  const stats = el("div", "hud-stats");
  const foundStat = el("span", "stat found-stat");
  const timeStat = el("span", "stat time");
  const accuracyStat = el("span", "stat bad");
  stats.append(foundStat, timeStat, accuracyStat);

  const skipButton = el("button", "btn-ghost skip-btn hidden");
  skipButton.type = "button";
  skipButton.textContent = "⏭ Skip";
  skipButton.title = "Move this target to the back of your team's queue (S)";
  skipButton.addEventListener("click", () => deps.client.skip());

  const menuButton = el("button", "btn-ghost menu-btn");
  menuButton.type = "button";
  menuButton.title = "Vote to return to the menu — it happens once everyone votes";
  menuButton.addEventListener("click", () => deps.client.voteLobby());
  const sfxButton = el("button", "btn-ghost sfx-btn");
  sfxButton.type = "button";
  const renderSfx = (): void => {
    sfxButton.textContent = sfx.muted ? "🔇" : "🔊";
    sfxButton.setAttribute("aria-label", sfx.muted ? "Unmute sounds" : "Mute sounds");
  };
  renderSfx();
  sfxButton.addEventListener("click", () => {
    sfx.toggle();
    renderSfx();
  });
  top.append(prompt, stats, skipButton, menuButton, sfxButton);

  const hintChip = el("div", "hud-hint hidden");
  hintChip.textContent = "Tough one? The answer is outlined on the map.";

  const lockBadge = el("div", "hud-lock hidden");
  lockBadge.setAttribute("aria-live", "polite");

  const ticker = el("div", "hud-ticker");

  const zoomControls = el("div", "zoom-controls");
  const zoomIn = el("button");
  zoomIn.type = "button";
  zoomIn.textContent = "+";
  zoomIn.setAttribute("aria-label", "Zoom in");
  const zoomOut = el("button");
  zoomOut.type = "button";
  zoomOut.textContent = "−";
  zoomOut.setAttribute("aria-label", "Zoom out");
  const zoomReset = el("button");
  zoomReset.type = "button";
  zoomReset.textContent = "⌂";
  zoomReset.setAttribute("aria-label", "Reset view");
  zoomIn.addEventListener("click", () => deps.mapView.zoomStep(1.5));
  zoomOut.addEventListener("click", () => deps.mapView.zoomStep(1 / 1.5));
  zoomReset.addEventListener("click", () => deps.mapView.resetView());
  zoomControls.append(zoomIn, zoomOut, zoomReset);

  // Prompt bar lives at the BOTTOM of the stack: mobile embeds lose the top
  // of the viewport to platform chrome, and the target name is the one thing
  // every player must always see.
  hud.append(raceBar, hintChip, lockBadge, ticker, zoomControls, top);
  container.append(hud);

  const panHint = el("div", "pan-hint hidden", "Drag to pan · Pinch to zoom");
  hud.append(panHint);
  let panHintDismissed = false;
  let prevStreak = 0;
  deps.mapView.onViewportCropped((cropped) => {
    if (cropped && !panHintDismissed && window.matchMedia("(orientation: portrait)").matches) {
      panHint.classList.remove("hidden");
    }
  });
  deps.mapView.onUserInteract(() => {
    if (!panHintDismissed) {
      panHintDismissed = true;
      panHint.classList.add("hidden");
    }
  });

  function triggerShake(): void {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    hud.classList.remove("hud-shake");
    void hud.offsetWidth;
    hud.classList.add("hud-shake");
  }

  let lastTarget: string | null = null;
  let lastFoundCount = -1;

  /** Re-run a CSS animation by forcing a reflow between class swaps. */
  function retrigger(node: HTMLElement, className: string): void {
    node.classList.remove(className);
    void node.offsetWidth;
    node.classList.add(className);
  }

  function featureName(pack: MapPack | null, id: string): string {
    return pack?.features.find((feature) => feature.id === id)?.name ?? id;
  }

  function playerName(state: GameState, id: string): string {
    return state.players.find((player) => player.id === id)?.name ?? "Someone";
  }

  function teamLabel(team: TeamId): string {
    return team === "red" ? "Red" : "Blue";
  }

  let lastHeartbeatSec: number | null = null;
  function showTimeDelta(deltaMs: number): void {
    const pill = el("span", deltaMs > 4000 ? "time-delta combo" : deltaMs > 0 ? "time-delta bonus" : "time-delta penalty");
    pill.textContent = deltaMs > 0 ? `+${Math.round(deltaMs / 1000)}s` : `${Math.round(deltaMs / 1000)}s`;
    const host = timeStat.parentElement ?? timeStat;
    host.style.position = "relative";
    host.append(pill);
    setTimeout(() => pill.remove(), 780);
  }

  // --- Versus suspense bookkeeping -----------------------------------------
  let prevLeader: TeamId | "tie" | null = null;
  let prevPhase: string | null = null;
  let finalStretchFired = false;
  let handledEventAt = 0;
  let transientUntil = 0;
  let transientText = "";
  let fxTimer: ReturnType<typeof setTimeout> | null = null;

  function resetSuspense(): void {
    prevLeader = null;
    finalStretchFired = false;
    handledEventAt = 0;
    transientUntil = 0;
    transientText = "";
    if (fxTimer !== null) {
      clearTimeout(fxTimer);
      fxTimer = null;
    }
  }

  function paintRaceRow(row: RaceRow, status: TeamRaceStatus, isYou: boolean): void {
    const ratio = status.total === 0 ? 0 : (status.foundCount / status.total) * 100;
    row.fill.style.width = `${ratio}%`;
    setText(row.count, `${status.foundCount}/${status.total}`);
    row.tag.classList.toggle("hidden", !isYou);
    if (status.streak >= 2) {
      setText(row.fx, `🔥x${status.streak}`);
      row.fx.classList.add("hot");
    } else {
      setText(row.fx, "");
      row.fx.classList.remove("hot");
    }
  }

  function flashFx(row: RaceRow, glyph: string, className: string): void {
    setText(row.fx, glyph);
    row.fx.classList.remove("hot");
    retrigger(row.root, className);
    if (fxTimer !== null) {
      clearTimeout(fxTimer);
    }
    fxTimer = setTimeout(() => {
      fxTimer = null;
      setText(row.fx, "");
    }, 900);
  }

  /** Skip hotkey: Versus only, ignoring typing and modifier combos. */
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key.toLowerCase() !== "s" || event.metaKey || event.ctrlKey || event.altKey) {
      return;
    }
    const target = event.target as HTMLElement | null;
    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target?.isContentEditable
    ) {
      return;
    }
    if (skipButton.classList.contains("hidden") || skipButton.disabled) {
      return;
    }
    event.preventDefault();
    deps.client.skip();
  };
  window.addEventListener("keydown", onKeyDown);

  function updateRace(state: GameState, progress: RaceProgress): void {
    const youTeam = state.yourTeam;
    const oppTeam: TeamId | null =
      youTeam === "red" ? "blue" : youTeam === "blue" ? "red" : null;
    const red = progress.red;
    const blue = progress.blue;
    paintRaceRow(redRow, red, youTeam === "red");
    paintRaceRow(blueRow, blue, youTeam === "blue");

    // Fresh opponent event: whiff shake on a miss, blink on a skip.
    const event = state.lastRaceEvent;
    if (event && event.at !== handledEventAt && event.team !== youTeam) {
      handledEventAt = event.at;
      const row = event.team === "red" ? redRow : blueRow;
      if (event.kind === "miss") {
        flashFx(row, "✖", "whiff");
      } else if (event.kind === "skip") {
        flashFx(row, "⏭", "blink");
      }
    }

    const oppStatus = oppTeam ? progress[oppTeam] : null;
    const oppRemaining = oppStatus ? oppStatus.total - oppStatus.foundCount : Number.POSITIVE_INFINITY;
    const danger =
      oppStatus !== null && oppRemaining > 0 && oppRemaining <= finalStretchThreshold(oppStatus.total);
    if (oppTeam) {
      const row = oppTeam === "red" ? redRow : blueRow;
      row.root.classList.toggle("danger", danger);
      const own = oppTeam === "red" ? blueRow : redRow;
      own.root.classList.remove("danger");
    }
    if (danger && oppStatus && !finalStretchFired) {
      finalStretchFired = true;
      sfx.finalStretch();
    }

    // Lead change (only once both sides have scored something).
    const leader: TeamId | "tie" =
      red.foundCount === blue.foundCount ? "tie" : red.foundCount > blue.foundCount ? "red" : "blue";
    if (
      prevLeader !== null &&
      leader !== "tie" &&
      prevLeader !== leader &&
      red.foundCount + blue.foundCount > 0
    ) {
      const youLead = leader === youTeam;
      transientText = youLead ? "⚡ You took the lead!" : `⚡ ${teamLabel(leader)} took the lead!`;
      transientUntil = Date.now() + 2400;
      sfx.leadChange(youLead);
    }
    prevLeader = leader;

    // Callout priority: danger > transient lead change > neck-and-neck.
    let callout: string | null = null;
    let tone = "info";
    if (danger && oppTeam) {
      callout = `🚨 ${teamLabel(oppTeam)} has ${oppRemaining} left!`;
      tone = "danger";
    } else if (Date.now() < transientUntil) {
      callout = transientText;
      tone = "lead";
    } else if (
      progress.sameTarget &&
      red.foundCount === blue.foundCount &&
      red.foundCount > 0
    ) {
      callout = "⚔️ Neck & neck — same target!";
      tone = "info";
    }
    if (callout === null) {
      raceCallout.classList.add("hidden");
    } else {
      setText(raceCallout, callout);
      raceCallout.className = `race-callout ${tone}`;
    }
  }

  return {
    showTimeDelta,
    update(state: GameState): void {
      const pack = deps.packOf();
      const versus = state.config.mode === "versus";
      const blitz = state.config.timer === "blitz";
      hud.classList.toggle("versus", versus);
      raceBar.classList.toggle("hidden", !versus);

      if (state.phase !== prevPhase) {
        prevPhase = state.phase;
        resetSuspense();
      }

      if (versus && state.raceProgress) {
        updateRace(state, state.raceProgress);
      }

      setText(promptName, state.target !== null ? featureName(pack, state.target) : "…");
      setText(foundStat, `${state.foundIds.length} / ${state.orderLength}`);
      const secs = blitz ? (state.remainingSeconds ?? 0) : state.elapsedSeconds;
      setText(timeStat, formatClock(secs));
      const urgent = blitz && state.remainingSeconds !== null && state.remainingSeconds <= 10 && state.remainingSeconds > 0;
      timeStat.classList.toggle("urgent", !!urgent);
      if (blitz && state.remainingSeconds !== null) {
        if (lastHeartbeatSec !== state.remainingSeconds && state.remainingSeconds <= 10 && state.remainingSeconds > 0) {
          lastHeartbeatSec = state.remainingSeconds;
          sfx.heartbeat(state.remainingSeconds);
        }
        if (state.remainingSeconds > 10) lastHeartbeatSec = null;
      } else {
        lastHeartbeatSec = null;
      }
      const attempts = state.correct + state.misses;
      setText(accuracyStat, accuracyPercent(state.correct, attempts));
      accuracyStat.classList.toggle("bad", attempts === 0 || state.correct < state.misses);
      accuracyStat.classList.toggle("good", attempts > 0 && state.correct >= state.misses);
      hintChip.classList.toggle("hidden", !state.hintActive);

      // Skip: Versus only, with a live cooldown readout on the button.
      skipButton.classList.toggle("hidden", !versus);
      if (versus) {
        skipButton.disabled = !state.canSkip;
        if (state.canSkip) {
          setText(skipButton, "⏭ Skip");
        } else if (state.skipCooldownMs > 0) {
          setText(skipButton, `⏭ ${(state.skipCooldownMs / 1000).toFixed(1)}s`);
        } else {
          setText(skipButton, "⏭ Skip");
        }
      }

      // Penalty box pill: floats above the HUD row, never crowds the stats.
      const locked = state.lockoutRemainingMs > 0;
      lockBadge.classList.toggle("hidden", !locked);
      if (locked) {
        setText(lockBadge, `❄️ Locked ${(state.lockoutRemainingMs / 1000).toFixed(1)}s`);
      }
      top.classList.toggle("locked", locked);

      // Combo streak HUD: hidden below x2, golden glow at x5+, pop on growth.
      if (state.streak >= 2) {
        setText(comboChip, `🔥 x${state.streak}${state.streak >= 5 ? " ON FIRE" : ""}`);
        comboChip.classList.remove("hidden");
        comboChip.classList.toggle("on-fire", state.streak >= 5);
        if (state.streak > prevStreak) {
          retrigger(comboChip, "pop");
        }
      } else {
        comboChip.classList.add("hidden");
        comboChip.classList.remove("on-fire");
        if (prevStreak >= 2 && state.streak === 0) {
          triggerShake();
        }
      }
      prevStreak = state.streak;

      // Motion cues for the two moments players watch for: a new target
      // sliding in, and the found counter popping when someone scores.
      if (state.target !== lastTarget) {
        lastTarget = state.target;
        retrigger(promptName, "swap");
      }
      if (state.foundIds.length > lastFoundCount && lastFoundCount >= 0) {
        retrigger(foundStat, "pop");
      }
      lastFoundCount = state.foundIds.length;

      const votes = state.lobbyVotes.length;
      const mine = state.you !== null && state.lobbyVotes.includes(state.you);
      menuButton.textContent =
        votes > 0 ? `Menu ${mine ? "✓ " : ""}${votes}/${state.players.length}` : "Menu";
      menuButton.classList.toggle("voted", mine);

      ticker.replaceChildren(
        ...state.ticker.map((entry) => {
          const row = el(
            "div",
            `ticker-row ${entry.skipped ? "skip" : entry.correct ? "good" : "bad"}`,
          );
          const entryTeam = state.teams[entry.byPlayer] ?? null;
          const who = el(
            "span",
            state.config.mode === "versus" && entryTeam ? `who team-${entryTeam}` : "who",
            playerName(state, entry.byPlayer),
          );
          const what = el(
            "span",
            "what",
            entry.skipped
              ? ` skipped ${featureName(pack, entry.featureId)} → back of queue`
              : entry.correct
                ? ` found ${featureName(pack, entry.featureId)}`
                : ` missed on ${featureName(pack, entry.featureId)}`,
          );
          row.append(who, what);
          return row;
        }),
      );
    },
    destroy(): void {
      window.removeEventListener("keydown", onKeyDown);
      if (fxTimer !== null) {
        clearTimeout(fxTimer);
        fxTimer = null;
      }
      hud.remove();
    },
  };
}
