import fs from "node:fs";
let s = fs.readFileSync("worker/src/room.ts", "utf8");
const re = /for \(const ws of this\.ctx\.getWebSockets\(\)\) \{\r?\n      if \(ws !== sender && ws\.readyState === WebSocket\.READY_STATE_OPEN\) \{\r?\n        ws\.send\(encoded\);\r?\n      \}\r?\n    \}/;
if (!re.test(s)) { console.error("no match cursor"); process.exit(1); }
s = s.replace(re, `const versusActive = this.room?.phase === "playing" && this.room?.config.mode === "versus";
    const senderTeam = versusActive ? this.room?.teams[playerId] : undefined;
    for (const ws of this.ctx.getWebSockets()) {
      if (ws !== sender && ws.readyState === WebSocket.READY_STATE_OPEN) {
        if (versusActive && senderTeam) {
          const attached = ws.deserializeAttachment() as { playerId?: string } | null;
          const peerId = attached?.playerId ?? null;
          if (peerId && this.room && this.room.teams[peerId] !== senderTeam) continue;
        }
        ws.send(encoded);
      }
    }`);
if (!s.includes("delete room.packVotes[playerId];\n    delete room.teams")) {
  s = s.replace("delete room.packVotes[playerId];", "delete room.packVotes[playerId];\n    delete room.teams[playerId];");
}
s = s.replace("await this.resolvePackVotesIfDue();\n    await this.reconcileGhosts();", "await this.resolvePackVotesIfDue();\n    await this.resolveTimeoutIfDue();\n    await this.reconcileGhosts();");
s = s.replace("await this.resolvePackVotesIfDue();\r\n    await this.reconcileGhosts();", "await this.resolvePackVotesIfDue();\r\n    await this.resolveTimeoutIfDue();\r\n    await this.reconcileGhosts();");
fs.writeFileSync("worker/src/room.ts", s);
console.log("ok2");
