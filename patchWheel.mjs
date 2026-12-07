import fs from "node:fs";
let n = fs.readFileSync("client/src/ui/carryWheel.ts", "utf8").replace(/\r\n/g, "\n");
n = n.replace(
`export function createCarryWheel(): Wheel {`,
`export function createCarryWheel(teamFilter?: import("../../../shared/roundConfig").TeamId | null, teamLabel?: string): Wheel {`);
n = n.replace(
`    update(state: GameState): void {
      const multi = state.players.length > 1;`,
`    update(state: GameState): void {
      const rows = teamFilter ? state.scoreboard.filter((r) => r.team === teamFilter) : state.scoreboard;
      const multi = rows.length > 1;`);
n = n.replace(
`      const next = state.scoreboard.map((row) => \`\${row.id}:\${row.correct}\`).join("|");`,
`      const next = rows.map((row) => \`\${row.id}:\${row.correct}\`).join("|");`);
n = n.replace(
`      signature = next;
      buildSlices(state.scoreboard);`,
`      signature = next;
      buildSlices(rows);`);
n = n.replace(
`      result.textContent = \`👑 \${winner.name} carried the team!\`;`,
`      result.textContent = teamLabel ? \`👑 \${winner.name} carried \${teamLabel}!\` : \`👑 \${winner.name} carried the team!\`;`);
fs.writeFileSync("client/src/ui/carryWheel.ts", n.replace(/\n/g, "\r\n"));
console.log("wheel ok");
