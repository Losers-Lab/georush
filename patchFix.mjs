import fs from "node:fs";
let n = fs.readFileSync("worker/src/room.ts", "utf8").replace(/\r\n/g, "\n");
const bad = `    if (room.config.timer === "blitz" && room.deadlineAt !== null && !parsed.correct !== undefined) {
      const isDup = parsed.correct && room.found.filter((f) => f === parsed.featureId).length > 1;
      if (!isDup) {
        room.blitzStreak = parsed.correct ? room.blitzStreak + 1 : 0;
        timeDeltaMs = computeBlitzDeltaMs(parsed.correct, room.blitzStreak);
        const limitMs = (room.config.timeLimitSec ?? 60) * 1000;
        const capMs = Math.max(limitMs * 2, 180_000);
        const maxRemainingMs = capMs;
        room.deadlineAt = Math.min(Date.now() + maxRemainingMs, room.deadlineAt + timeDeltaMs);
      }
    }`;
const good = `    if (room.config.timer === "blitz" && room.deadlineAt !== null) {
      room.blitzStreak = parsed.correct ? room.blitzStreak + 1 : 0;
      timeDeltaMs = computeBlitzDeltaMs(parsed.correct, room.blitzStreak);
      const limitMs = (room.config.timeLimitSec ?? 60) * 1000;
      const capMs = Math.max(limitMs * 2, 180_000);
      room.deadlineAt = Math.min(Date.now() + capMs, room.deadlineAt + timeDeltaMs);
    }`;
if (!n.includes(bad)) { console.error("MISS blitzcond"); process.exit(1); }
n = n.replace(bad, good);
fs.writeFileSync("worker/src/room.ts", n.replace(/\n/g, "\r\n"));
console.log("fixed");
