import type { GameClient, GameState } from "../game/gameClient";
import { accuracyPercent, el, formatClock, setText, type Screen } from "./dom";
import { createCarryWheel } from "./carryWheel";
import { BLUE_CONFETTI, RED_CONFETTI, launchConfetti } from "./confetti";
import { sfx } from "../audio/sfx";

const BEST_PREFIX = "georush:best:";

function loadBest(packId: string): number | null {
  try {
    const stored = localStorage.getItem(BEST_PREFIX + packId);
    return stored === null ? null : Number(stored);
  } catch {
    return null;
  }
}

function saveBest(packId: string, seconds: number): void {
  try {
    localStorage.setItem(BEST_PREFIX + packId, String(seconds));
  } catch {
    // A full/private storage mode just means no personal bests.
  }
}

export type VictoryDeps = {
  client: GameClient;
  restart(): Promise<void>;
  /** Host-only: return the room to the lobby so any pack can be picked. */
  changeMap(): void;
};

function scoreRow(state: GameState, index: number): HTMLElement {
  const row = state.scoreboard[index];
  const rowEl = el("li", "score-row");
  if (row.isYou) {
    rowEl.classList.add("you");
  }
  const avatar = el("span", "score-avatar");
  if (row.avatar) {
    const image = document.createElement("img");
    image.src = row.avatar;
    image.alt = "";
    image.referrerPolicy = "no-referrer";
    avatar.append(image);
  } else {
    avatar.textContent = (row.name.trim()[0] ?? "?").toUpperCase();
    avatar.classList.add("initial");
  }
  const name = el("span", "score-name", `${row.name}${row.isYou ? " (you)" : ""}${row.team ? (row.team === "red" ? " 🔴" : " 🔵") : ""}`);
  const stats = el("span", "score-stats");
  const total = row.correct + row.misses;
  stats.append(
    el("span", "score-detail", `${row.correct}/${total} found`),
    el("span", "score-accuracy", accuracyPercent(row.correct, total)),
  );
  rowEl.append(avatar, name, stats);
  return rowEl;
}

/**
 * Victory: the genre's two headline numbers (time + accuracy) plus total
 * guesses, a per-player scoreboard, and a host-only play-again that
 * reshuffles the same pack.
 */
export function createVictoryScreen(container: HTMLElement, deps: VictoryDeps): Screen {
  const panel = el("div", "panel victory-panel");
  let celebrated = false;
  const title = el("h2", "victory-title", "Map cleared!");
  const sub = el("p", "victory-sub");

  const grid = el("div", "stat-grid");
  const timeValue = el("div", "value");
  const timeCell = el("div", "stat-cell");
  timeCell.append(timeValue, el("div", "label", "Time"));
  const guessValue = el("div", "value");
  const guessCell = el("div", "stat-cell");
  guessCell.append(guessValue, el("div", "label", "Guesses"));
  const accuracyValue = el("div", "value");
  const accuracyCell = el("div", "stat-cell");
  accuracyCell.append(accuracyValue, el("div", "label", "Accuracy"));
  grid.append(timeCell, guessCell, accuracyCell);

  const scoreboardLabel = el("div", "section-label", "Who carried");
  const scoreList = el("ul", "score-list");
  let carry: ReturnType<typeof createCarryWheel> | null = null;
  let carryTeam: string | null = null;
  const bestLine = el("p", "victory-best");
  const streakLine = el("p", "victory-streak hidden");
  let bestRecorded = false;
  let bestImproved = false;
  let bestSeconds: number | null = null;

  let restarting = false;
  const againButton = el("button", "btn full");
  againButton.type = "button";
  againButton.textContent = "Play again";
  againButton.addEventListener("click", async () => {
    if (restarting) {
      return;
    }
    restarting = true;
    againButton.disabled = true;
    try {
      await deps.restart();
    } finally {
      restarting = false;
      againButton.disabled = false;
    }
  });
  const waitingNote = el("p", "waiting-note hidden");
  waitingNote.textContent = "Ask the host to run it back.";
  const mapButton = el("button", "btn btn-ghost full");
  mapButton.type = "button";
  mapButton.textContent = "Change map";
  mapButton.addEventListener("click", () => deps.changeMap());
  // Non-hosts have no direct way back to the picker; the same unanimous vote
  // as mid-game works here, so nobody waits on an absent host.
  const voteButton = el("button", "btn btn-ghost full");
  voteButton.type = "button";
  voteButton.addEventListener("click", () => deps.client.voteLobby());

  panel.append(
    title,
    sub,
    grid,
    bestLine,
    streakLine,
    scoreboardLabel,
    scoreList,
    againButton,
    mapButton,
    voteButton,
    waitingNote,
  );
  container.append(panel);

  function celebrate(state: GameState): void {
    if (celebrated) return;
    celebrated = true;
    const versus = state.config.mode === "versus";
    const timeout = (state.win?.reason ?? state.endReason) === "timeout";
    if (versus) {
      const winner = state.winnerTeam;
      if (winner === null) {
        sfx.timesUp();
      } else {
        launchConfetti(3200, winner === "red" ? RED_CONFETTI : BLUE_CONFETTI);
        sfx.win();
      }
    } else if (timeout) {
      sfx.timesUp();
    } else {
      launchConfetti();
      sfx.win();
    }
  }

  return {
    update(state: GameState): void {
      celebrate(state);
      const versus = state.config.mode === "versus";
      const reason = state.win?.reason ?? state.endReason;
      const timeout = reason === "timeout";
      const seconds = state.win?.seconds ?? state.elapsedSeconds;
      const clearedCount = state.win?.foundCount ?? state.foundCountAtEnd ?? state.foundIds.length;
      const progress = state.raceProgress;
      if (versus) {
        // The relay decides the winner; the screen only narrates it.
        const winner = state.winnerTeam;
        if (winner === "red") setText(title, "🔴 Red Team Wins!");
        else if (winner === "blue") setText(title, "🔵 Blue Team Wins!");
        else setText(title, "🤝 Dead Heat!");
        const accuracyOf = (s: { foundCount: number; misses: number }): number =>
          s.foundCount + s.misses === 0
            ? 0
            : Math.round((s.foundCount / (s.foundCount + s.misses)) * 100);
        if (progress) {
          const red = progress.red;
          const blue = progress.blue;
          if (reason === "forfeit") {
            setText(sub, `${winner === "red" ? "Blue" : "Red"} Team left the match.`);
          } else if (timeout) {
            setText(
              sub,
              `Time's up! Red ${red.foundCount}/${red.total} (${accuracyOf(red)}%) vs Blue ${blue.foundCount}/${blue.total} (${accuracyOf(blue)}%)`,
            );
          } else {
            setText(
              sub,
              `Red ${red.foundCount}/${red.total} (${formatClock(seconds)}) · Blue ${blue.foundCount}/${blue.total}`,
            );
          }
        }
        setText(timeValue, formatClock(seconds));
        const lbl = timeCell.querySelector(".label");
        if (lbl) lbl.textContent = "Time";
      } else if (timeout) {
        setText(timeValue, `${clearedCount}/${state.orderLength}`);
        const lbl = timeCell.querySelector(".label");
        if (lbl) lbl.textContent = "Cleared";
        setText(sub, `Time's up — Blitz ended, ${clearedCount} of ${state.orderLength} cleared!`);
      } else {
        setText(timeValue, formatClock(seconds));
        const lbl = timeCell.querySelector(".label");
        if (lbl) lbl.textContent = "Time";
        if (state.config.timer === "blitz") {
          setText(sub, `Blitz cleared with ⚡ ${state.remainingSeconds ?? 0}s to spare!`);
        }
      }
      setText(guessValue, String(state.win?.guesses ?? state.correct + state.misses));
      setText(
        accuracyValue,
        accuracyPercent(state.correct, state.correct + state.misses),
      );
      // Personal best: recorded once per victory from the relay-stamped time.
      // Blitz cleared stores under its own blitz key; timeouts never touch stopwatch bests.
      // Bests belong to solo/co-op runs; a versus race never writes them.
      if (!bestRecorded && !versus && state.win && state.packId) {
        bestRecorded = true;
        const isBlitz = state.config.timer === "blitz";
        if (isBlitz) {
          if (!timeout) {
            const key = `georush:blitz-best:${state.packId}:${state.config.timeLimitSec ?? 60}`;
            let previous: number | null = null;
            try {
              const s = localStorage.getItem(key);
              previous = s === null ? null : Number(s);
            } catch { previous = null; }
            if (previous === null || seconds < previous) {
              try { localStorage.setItem(key, String(seconds)); } catch {}
              bestSeconds = seconds;
              bestImproved = true;
            } else {
              bestSeconds = previous;
              bestImproved = false;
            }
          } else {
            bestSeconds = null;
          }
        } else {
          const previous = loadBest(state.packId);
          bestImproved = previous === null || seconds < previous;
          if (bestImproved) {
            saveBest(state.packId, seconds);
            bestSeconds = seconds;
          } else {
            bestSeconds = previous;
          }
        }
      }
      if (bestRecorded && bestSeconds !== null) {
        setText(
          bestLine,
          bestImproved
            ? `⚡ New personal best — ${formatClock(seconds)}!`
            : `Personal best: ${formatClock(bestSeconds)}`,
        );
        bestLine.classList.remove("hidden");
      } else {
        bestLine.classList.add("hidden");
      }
      if (state.bestStreak >= 3) {
        setText(streakLine, `🔥 Best streak: ${state.bestStreak} in a row`);
        streakLine.classList.remove("hidden");
      } else {
        streakLine.classList.add("hidden");
      }
      if (!versus) {
        const solo = state.players.length <= 1;
        setText(
          sub,
          timeout
            ? sub.textContent ?? ""
            : state.config.timer === "blitz" && !timeout
              ? sub.textContent ?? ""
              : solo
                ? "Solo run complete. Try beating this time."
                : `${state.players.map((player) => player.name).join(", ")} cleared it together.`,
        );
      }
      const ranked = state.scoreboard
        .map((row, index) => ({ row, index }))
        .filter(({ row }) => row.correct + row.misses > 0)
        // Carrying is volume first: one lucky hit must not outrank someone
        // who grinded the map; accuracy breaks ties among equals.
        .sort(
          (a, b) =>
            b.row.correct - a.row.correct ||
            b.row.correct / (b.row.correct + b.row.misses) -
              a.row.correct / (a.row.correct + a.row.misses),
        );
      scoreList.replaceChildren(...ranked.map(({ index }) => scoreRow(state, index)));
      const solo = state.players.length <= 1;
      scoreboardLabel.classList.toggle("hidden", solo || ranked.length === 0);
      scoreList.classList.toggle("hidden", solo || ranked.length === 0);
      // Carry wheel: winning team only in 2v2+, hidden in 1v1 and ties.
      let wantTeam: string | null = null;
      if (versus) {
        // Crown a carrier only on a real 2v2+ winning side; never in 1v1 or ties.
        const winner = state.winnerTeam;
        const winnerCount = winner
          ? state.scoreboard.filter((r) => r.team === winner && r.correct + r.misses > 0).length
          : 0;
        if (winner !== null && winnerCount >= 2) {
          wantTeam = winner;
        }
      } else if (!solo) {
        wantTeam = "";
      }
      if (wantTeam !== null) {
        if (!carry || carryTeam !== wantTeam) {
          carry?.destroy();
          const label = wantTeam === "red" ? "Red Team" : wantTeam === "blue" ? "Blue Team" : undefined;
          carry = createCarryWheel((wantTeam || null) as "red" | "blue" | null ?? null, label);
          panel.insertBefore(carry.element, againButton);
          carryTeam = wantTeam;
        }
        carry.update(state);
      } else {
        carry?.destroy();
        carry = null;
        carryTeam = null;
      }
      againButton.classList.toggle("hidden", !state.isHost);
      mapButton.classList.toggle("hidden", !state.isHost);
      const votes = state.lobbyVotes.length;
      const mine = state.you !== null && state.lobbyVotes.includes(state.you);
      voteButton.textContent =
        votes > 0
          ? `Vote for the menu ${mine ? "✓ " : ""}${votes}/${state.players.length}`
          : "Vote for the menu";
      voteButton.classList.toggle("voted", mine);
      voteButton.classList.toggle("hidden", state.isHost);
      waitingNote.classList.toggle("hidden", state.isHost || votes > 0);
    },
    destroy(): void {
      carry?.destroy();
      panel.remove();
    },
  };
}
