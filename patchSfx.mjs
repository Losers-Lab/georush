import fs from "node:fs";
let n = fs.readFileSync("client/src/audio/sfx.ts", "utf8").replace(/\r\n/g, "\n");
const oldTail = `  win(): void {
    blip(523, 0, 0.14, 0.07);
    blip(659, 0.12, 0.14, 0.07);
    blip(784, 0.24, 0.24, 0.08);
  },`;
const newTail = `  win(): void {
    blip(523, 0, 0.14, 0.07);
    blip(659, 0.12, 0.14, 0.07);
    blip(784, 0.24, 0.24, 0.08);
  },
  heartbeat(secondsLeft: number): void {
    const tight = secondsLeft <= 5;
    blip(95, 0, 0.1, 0.045);
    blip(78, tight ? 0.09 : 0.11, 0.11, 0.045);
  },
  timesUp(): void {
    blip(260, 0, 0.16, 0.07);
    blip(195, 0.12, 0.2, 0.07);
    blip(130, 0.26, 0.38, 0.08);
  },`;
if (!n.includes(oldTail)) { console.error("MISS sfx"); process.exit(1); }
n = n.replace(oldTail, newTail);
fs.writeFileSync("client/src/audio/sfx.ts", n.replace(/\n/g, "\r\n"));
console.log("sfx ok");
