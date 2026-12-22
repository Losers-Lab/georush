import type { GameClient, GameState } from "../game/gameClient";
import type { MapPack } from "../../../shared/mappack";
import type { MapView } from "../map/mapView";
import { sfx } from "../audio/sfx";
import { el, setText, type Screen } from "./dom";
import { getAverCore } from "../../../aver-core/bridge/aver-bridge.mjs";

export type PlayDeps = {
  mapView: MapView;
  client: GameClient;
  packOf(): MapPack | null;
};

/**
 * Playing HUD: shared prompt banner with the headline numbers (found, time,
 * accuracy), hint chip after repeated misses, recent-hits ticker, zoom pad.
 * The map itself fills the screen behind it.
 */
export type PlayScreen = Screen & { showTimeDelta(deltaMs: number): void };
export function createPlayScreen(container: HTMLElement, deps: PlayDeps): PlayScreen {
  const hud = el("div", "hud");
  const versusBar = el("div", "versus-bar hidden");
  const redSide = el("span", "versus-side red");
  const track = el("div", "versus-track");
  const redFill = el("div", "versus-fill red");
  const blueFill = el("div", "versus-fill blue");
  track.append(redFill, blueFill);
  const blueSide = el("span", "versus-side blue");
  versusBar.append(redSide, track, blueSide);

  const top = el("div", "hud-top");
  const prompt = el("div", "prompt");
  prompt.append(el("span", "prompt-label", "Find"));
  const promptName = el("span", "prompt-name", "…");
  prompt.append(promptName);
  const comboChip = el("span", "combo-chip hidden");
  prompt.append(comboChip);
  const hintTimer = el("span", "hint-timer hidden");
  prompt.append(hintTimer);
  const stats = el("div", "hud-stats");
  const foundStat = el("span", "stat found-stat");
  const timeStat = el("span", "stat time");
  const accuracyStat = el("span", "stat bad");
  const lockBadge = el("span", "stat lock hidden");
  lockBadge.setAttribute("aria-live", "polite");
  stats.append(foundStat, timeStat, accuracyStat, lockBadge);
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
  top.append(prompt, stats, menuButton, sfxButton);

  const hintChip = el("div", "hud-hint hidden");
  hintChip.textContent = "Tough one? The answer is outlined on the map.";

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
  hud.append(versusBar, hintChip, ticker, zoomControls, top);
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

  let lastHeartbeatSec: number | null = null;
  function showTimeDelta(deltaMs: number): void {
    const pill = el("span", deltaMs > 4000 ? "time-delta combo" : deltaMs > 0 ? "time-delta bonus" : "time-delta penalty");
    pill.textContent = deltaMs > 0 ? `+${Math.round(deltaMs / 1000)}s` : `${Math.round(deltaMs / 1000)}s`;
    const host = timeStat.parentElement ?? timeStat;
    host.style.position = "relative";
    host.append(pill);
    setTimeout(() => pill.remove(), 780);
  }

  return {
    showTimeDelta,
    update(state: GameState): void {
      const pack = deps.packOf();
      const versus = state.config.mode === "versus";
      const blitz = state.config.timer === "blitz";
      const hintIn = state.stalemateHintInSeconds;
      const votes = state.lobbyVotes.length;
      const hudView = getAverCore().buildHudView({
        isBlitz: blitz,
        elapsedSec: state.elapsedSeconds,
        remainingSec: state.remainingSeconds ?? 0,
        foundCount: state.foundIds.length,
        totalCount: state.orderLength,
        correct: state.correct,
        misses: state.misses,
        streak: state.streak,
        lockoutRemainingMs: state.lockoutRemainingMs,
        stalemateSec: hintIn !== null && !state.hintActive ? hintIn : 0,
        lobbyVoteCount: votes,
        playerCount: state.players.length,
        redScore: state.teamScores.red,
        blueScore: state.teamScores.blue,
      });
      hud.classList.toggle("versus", versus);
      versusBar.classList.toggle("hidden", !versus);
      if (versus) {
        const red = state.teamScores.red;
        const blue = state.teamScores.blue;
        redFill.style.width = `${hudView.redPct}%`;
        blueFill.style.width = `${hudView.bluePct}%`;
        setText(redSide, `🔴 Red `);
        const rs = el("strong", undefined, String(red));
        redSide.replaceChildren(document.createTextNode("🔴 Red "), rs);
        blueSide.replaceChildren();
        const bs = el("strong", undefined, String(blue));
        blueSide.append(bs, document.createTextNode(" Blue 🔵"));
        redSide.classList.toggle("mine", state.yourTeam === "red");
        blueSide.classList.toggle("mine", state.yourTeam === "blue");
      }
      setText(promptName, state.target !== null ? featureName(pack, state.target) : "…");
      setText(foundStat, hudView.foundText);
      setText(timeStat, hudView.clockText);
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
      setText(accuracyStat, hudView.accuracyText);
      accuracyStat.classList.toggle("bad", attempts === 0 || state.correct < state.misses);
      accuracyStat.classList.toggle("good", attempts > 0 && state.correct >= state.misses);
      // Versus hints are a shared 12s stalemate breaker, never a miss reward.
      setText(hintChip, versus ? "Stalemate! The answer is outlined for everyone." : "Tough one? The answer is outlined on the map.");
      hintChip.classList.toggle("hidden", !state.hintActive);
      // Countdown so the shared outline never appears out of nowhere; absent
      // entirely when hints are off (no stalemate scenario at all).
      hintTimer.classList.toggle("hidden", !hudView.stalemateText);
      if (hudView.stalemateText) {
        setText(hintTimer, hudView.stalemateText);
      }
      // Penalty-box countdown: prominent, drains while the seat is locked.
      const locked = Boolean(hudView.lockoutText);
      lockBadge.classList.toggle("hidden", !locked);
      if (locked) {
        setText(lockBadge, hudView.lockoutText);
      }
      top.classList.toggle("locked", locked);

      // Combo streak HUD: hidden below x2, golden glow at x5+, pop on growth.
      if (hudView.comboText) {
        setText(comboChip, hudView.comboText);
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

      const mine = state.you !== null && state.lobbyVotes.includes(state.you);
      menuButton.textContent =
        votes > 0 ? (mine ? hudView.menuLabel.replace("Menu ", "Menu ✓ ") : hudView.menuLabel) : hudView.menuLabel;
      menuButton.classList.toggle("voted", mine);

      ticker.replaceChildren(
        ...state.ticker.map((entry) => {
          const row = el(
            "div",
            `ticker-row ${entry.correct ? "good" : "bad"}`,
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
            entry.correct
              ? ` found ${featureName(pack, entry.featureId)}`
              : ` missed on ${featureName(pack, entry.featureId)}`,
          );
          row.append(who, what);
          return row;
        }),
      );
    },
    destroy(): void {
      hud.remove();
    },
  };
}
