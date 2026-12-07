import fs from "node:fs";
let n = fs.readFileSync("client/src/ui/lobbyScreen.ts", "utf8").replace(/\r\n/g, "\n");
function must(label, o, nn) {
  o = o.replace(/\r\n/g, "\n"); nn = nn.replace(/\r\n/g, "\n");
  if (!n.includes(o)) { console.error("MISS " + label); process.exit(1); }
  n = n.replace(o, nn);
  console.log("ok " + label);
}
must("startWith",
`  const startWith = async (packId: string): Promise<void> => {
    const loaded = await deps.store.load(packId);
    deps.client.startGame(loaded.pack, hintsCheck.checked);
  };`,
`  const startWith = async (packId: string): Promise<void> => {
    const loaded = await deps.store.load(packId);
    const cfg = lastState?.config;
    if (cfg) {
      deps.client.startGame(loaded.pack, { mode: cfg.mode, timer: cfg.timer, timeLimitSec: cfg.timeLimitSec, hints: hintsCheck.checked });
    } else {
      deps.client.startGame(loaded.pack, hintsCheck.checked);
    }
  };`);
must("armAutoStart",
`      setTimeout(() => {
        if (lastState?.phase !== "lobby") {
          return;
        }
        void deps.store
          .load(packId)
          .then((loaded) => deps.client.startGame(loaded.pack, hintsCheck.checked))`,
`      setTimeout(() => {
        if (lastState?.phase !== "lobby") {
          return;
        }
        void deps.store
          .load(packId)
          .then((loaded) => {
            const cfg = lastState?.config;
            if (cfg) deps.client.startGame(loaded.pack, { mode: cfg.mode, timer: cfg.timer, timeLimitSec: cfg.timeLimitSec, hints: hintsCheck.checked });
            else deps.client.startGame(loaded.pack, hintsCheck.checked);
          })`);
must("renderPlayers",
`  function renderPlayers(state: GameState): void {
    playerList.replaceChildren(
      ...state.players.map((player) => {
        const row = el("li", "player-row");
        if (player.isHost) {
          const crown = el("span", "crown", "♛");
          crown.title = "Host";
          crown.setAttribute("aria-label", "Host");
          row.append(crown);
        }`,
`  function renderPlayers(state: GameState): void {
    const versus = state.config.mode === "versus";
    playerList.replaceChildren(
      ...state.players.map((player) => {
        const row = el("li", "player-row");
        if (player.isHost) {
          const crown = el("span", "crown", "♛");
          crown.title = "Host";
          crown.setAttribute("aria-label", "Host");
          row.append(crown);
        }
        if (versus) {
          const team = state.teams[player.id] ?? "red";
          const pill = el("button", team === "red" ? "team-pill red" : "team-pill blue");
          pill.type = "button";
          pill.textContent = team === "red" ? "🔴 Red" : "🔵 Blue";
          const clickable = player.isYou || state.isHost;
          pill.disabled = !clickable;
          if (clickable) {
            pill.title = "Switch team";
            pill.addEventListener("click", () => {
              deps.client.setTeam(team === "red" ? "blue" : "red", player.id);
            });
          } else {
            pill.title = state.teams[player.id] ? (team === "red" ? "Red team" : "Blue team") : "";
          }
          row.append(pill);
        }`);
fs.writeFileSync("client/src/ui/lobbyScreen.ts", n.replace(/\n/g, "\r\n"));
console.log("lobby part1 ok");
