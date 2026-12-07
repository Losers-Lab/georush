import fs from "node:fs";
let n = fs.readFileSync("client/src/main.ts", "utf8").replace(/\r\n/g, "\n");
const o = "mapView.updatePeerCursor(playerId, player.name, player.avatar, x, y);";
if (!n.includes(o)) { console.log("already patched or missing"); process.exit(0); }
n = n.replace(o, "mapView.updatePeerCursor(playerId, player.name, player.avatar, x, y, (lastState?.teams as Record<string, string> | undefined)?.[playerId] ?? (player as { team?: string | null }).team ?? null);");
fs.writeFileSync("client/src/main.ts", n.replace(/\n/g, "\r\n"));
console.log("peer ok");
