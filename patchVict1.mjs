import fs from "node:fs";
let n = fs.readFileSync("client/src/ui/victoryScreen.ts", "utf8").replace(/\r\n/g, "\n");
function must(label, o, nn) {
  o = o.replace(/\r\n/g, "\n"); nn = nn.replace(/\r\n/g, "\n");
  if (!n.includes(o)) { console.error("MISS " + label); process.exit(1); }
  n = n.replace(o, nn);
  console.log("ok " + label);
}
must("imports",
`import { createCarryWheel } from "./carryWheel";
import { launchConfetti } from "./confetti";
import { sfx } from "../audio/sfx";`,
`import { createCarryWheel } from "./carryWheel";
import { BLUE_CONFETTI, RED_CONFETTI, launchConfetti } from "./confetti";
import { sfx } from "../audio/sfx";`);
must("ctor",
`export function createVictoryScreen(container: HTMLElement, deps: VictoryDeps): Screen {
  const panel = el("div", "panel victory-panel");
  launchConfetti();
  sfx.win();
  const title = el("h2", "victory-title", "Map cleared!");`,
`export function createVictoryScreen(container: HTMLElement, deps: VictoryDeps): Screen {
  const panel = el("div", "panel victory-panel");
  let celebrated = false;
  const title = el("h2", "victory-title", "Map cleared!");`);
must("update-start",
`  return {
    update(state: GameState): void {
      const seconds = state.win?.seconds ?? state.elapsedSeconds;
      setText(guessValue, String(state.win?.guesses ?? state.correct + state.misses));
      setText(
        accuracyValue,
        accuracyPercent(state.correct, state.correct + state.misses),
      );`,
`  function celebrate(state: GameState): void {
    if (celebrated) return;
    celebrated = true;
    const versus = state.config.mode === "versus";
    const timeout = (state.win?.reason ?? state.endReason) === "timeout";
    if (versus) {
      const red = state.teamScores.red;
      const blue = state.teamScores.blue;
      if (red === blue) {
        sfx.timesUp();
      } else if (red > blue) {
        launchConfetti(3200, RED_CONFETTI);
        sfx.win();
      } else {
        launchConfetti(3200, BLUE_CONFETTI);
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
      const lockedTimeout = (state.win?.reason ?? state.endReason) === "timeout";
      const versus = state.config.mode === "versus";
      if (versus) {
        const red = state.teamScores.red;
        const blue = state.teamScores.blue;
        if (red > blue) setText(title, "🔴 Red Team Wins!");
        else if (blue > red) setText(title, "🔵 Blue Team Wins!");
        else setText(title, "🤝 Tie Game!");
        setText(sub, \`\${red} — \${blue}\`);
      }
      const seconds = state.win?.seconds ?? state.elapsedSeconds;
      const clearedCount = state.win?.foundCount ?? state.foundCountAtEnd ?? state.foundIds.length;
      if (!versus && lockedTimeout) {
        setText(timeValue, \`\${clearedCount}/\${state.orderLength}\`);
        const timeLabel = timeCell.querySelector(".label");
        if (timeLabel) timeLabel.textContent = "Cleared";
      } else {
        setText(timeValue, formatClock(seconds));
        const timeLabel = timeCell.querySelector(".label");
        if (timeLabel) timeLabel.textContent = "Time";
      }
      setText(guessValue, String(state.win?.guesses ?? state.correct + state.misses));
      setText(
        accuracyValue,
        accuracyPercent(state.correct, state.correct + state.misses),
      );
      if (!versus && lockedTimeout) {
        setText(sub, \`Time's up — Blitz ended, \${clearedCount} of \${state.orderLength} cleared!\`);
      }`);
must("best",
`      // Personal best: recorded once per victory from the relay-stamped time.
      if (!bestRecorded && state.win && state.packId) {
        bestRecorded = true;
        const previous = loadBest(state.packId);
        bestImproved = previous === null || seconds < previous;
        if (bestImproved) {
          saveBest(state.packId, seconds);
          bestSeconds = seconds;
        } else {
          bestSeconds = previous;
        }
      }`,
`      // Personal best: recorded once per victory from the relay-stamped time.
      // Blitz cleared records under a blitz key; timeouts never overwrite stopwatch bests.
      if (!bestRecorded && state.win && state.packId) {
        bestRecorded = true;
        const isBlitz = state.config.timer === "blitz";
        const timeout = (state.win?.reason ?? state.endReason) === "timeout";
        const cleared = !timeout;
        const key = isBlitz ? \`georush:blitz-best:\${state.packId}:\${state.config.timeLimitSec ?? 60}\` : state.packId;
        const loadKey = isBlitz ? key : state.packId;
        const prevRaw = (() => {
          try {
            const s = localStorage.getItem(isBlitz ? key : "georush:best:" + state.packId);
            return s === null ? null : Number(s);
          } catch { return null; }
        })();
        void loadKey;
        const previous = prevRaw;
        if (isBlitz) {
          if (cleared) {
            bestImproved = previous === null || (state.remainingSeconds ?? 0) > 0 && seconds < previous || previous === null;
            // Blitz best = fastest clear; store elapsed.
            if (previous === null || seconds < previous) {
              try { localStorage.setItem(key, String(seconds)); } catch {}
              bestSeconds = seconds;
              bestImproved = true;
            } else {
              bestSeconds = previous;
              bestImproved = false;
            }
          } else {
            bestSeconds = previous;
            bestImproved = false;
          }
        } else {
          bestImproved = previous === null || seconds < previous;
          if (bestImproved) {
            saveBest(state.packId, seconds);
            bestSeconds = seconds;
          } else {
            bestSeconds = previous;
          }
        }
      }`);
fs.writeFileSync("client/src/ui/victoryScreen.ts", n.replace(/\n/g, "\r\n"));
console.log("victory part1 ok");
