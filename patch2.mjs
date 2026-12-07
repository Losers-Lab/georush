import fs from "node:fs";
const path = "worker/src/room.ts";
let s = fs.readFileSync(path, "utf8");
function rep(oldStr, newStr) {
  if (!s.includes(oldStr)) { console.error("MISS: " + oldStr.slice(0,120)); process.exit(1); }
  s = s.replace(oldStr, newStr);
}

// relayCursor team filter
rep(
`    for (const ws of this.ctx.getWebSockets()) {
      if (ws !== sender && ws.readyState === WebSocket.READY_STATE_OPEN) {
        ws.send(encoded);
      }
    }
  }`,
`    const versusActive = this.room?.phase === "playing" && this.room?.config.mode === "versus";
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
    }
  }`
);

// removeSeat: delete team
rep(
`    room.lobbyVotes = room.lobbyVotes.filter((id) => id !== playerId);
    delete room.packVotes[playerId];`,
`    room.lobbyVotes = room.lobbyVotes.filter((id) => id !== playerId);
    delete room.packVotes[playerId];
    delete room.teams[playerId];`
);

// alarm: add blitz timeout resolution
rep(
`    // The alarm may have been set to a nomination deadline rather than the
    // regular heartbeat; settle the roll before resuming the cadence.
    await this.resolvePackVotesIfDue();
    await this.reconcileGhosts();`,
`    // The alarm may have been set to a nomination deadline rather than the
    // regular heartbeat; settle the roll before resuming the cadence.
    await this.resolvePackVotesIfDue();
    await this.resolveTimeoutIfDue();
    await this.reconcileGhosts();`
);

fs.writeFileSync(path, s);
console.log("phase2 patched");
