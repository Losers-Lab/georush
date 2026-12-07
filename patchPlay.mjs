import fs from "node:fs";
let n = fs.readFileSync("client/src/ui/playScreen.ts", "utf8").replace(/\r\n/g, "\n");
function must(label, o, nn) {
  o = o.replace(/\r\n/g, "\n"); nn = nn.replace(/\r\n/g, "\n");
  if (!n.includes(o)) { console.error("MISS " + label); process.exit(1); }
  n = n.replace(o, nn);
  console.log("ok " + label);
}
must("hud-versus",
`export function createPlayScreen(container: HTMLElement, deps: PlayDeps): Screen {
  const hud = el("div", "hud");`,
`export function createPlayScreen(container: HTMLElement, deps: PlayDeps): Screen {
  const hud = el("div", "hud");
  const versusBar = el("div", "versus-bar hidden");
  const redSide = el("span", "versus-side red");
  const track = el("div", "versus-track");
  const redFill = el("div", "versus-fill red");
  const blueFill = el("div", "versus-fill blue");
  track.append(redFill, blueFill);
  const blueSide = el("span", "versus-side blue");
  versusBar.append(redSide, track, blueSide);`);
must("hud-append",
`  // Prompt bar lives at the BOTTOM of the stack: mobile embeds lose the top
  // of the viewport to platform chrome, and the target name is the one thing
  // every player must always see.
  hud.append(hintChip, ticker, zoomControls, top);`,
`  const timeWrap = el("span", "time-wrap");
  timeWrap.style.position = "relative";
  timeWrap.style.display = "inline-flex";
  // Prompt bar lives at the BOTTOM of the stack: mobile embeds lose the top
  // of the viewport to platform chrome, and the target name is the one thing
  // every player must always see.
  hud.append(versusBar, hintChip, ticker, zoomControls, top);`);
must("update-start",
`  return {
    update(state: GameState): void {
      const pack = deps.packOf();
      setText(promptName, state.target !== null ? featureName(pack, state.target) : "…");
      setText(foundStat, \`\${state.foundIds.length} / \${state.orderLength}\`);
      setText(timeStat, formatClock(state.elapsedSeconds));`,
`  let lastHeartbeatSec: number | null = null;
  function showTimeDelta(deltaMs: number): void {
    const pill = el("span", deltaMs > 4000 ? "time-delta combo" : deltaMs > 0 ? "time-delta bonus" : "time-delta penalty");
    pill.textContent = deltaMs > 0 ? \`+\${Math.round(deltaMs / 1000)}s\` : \`\${Math.round(deltaMs / 1000)}s\`;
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
      hud.classList.toggle("versus", versus);
      versusBar.classList.toggle("hidden", !versus);
      if (versus) {
        const red = state.teamScores.red;
        const blue = state.teamScores.blue;
        const total = Math.max(1, red + blue);
        redFill.style.width = red + blue === 0 ? "50%" : \`\${(red / total) * 100}%\`;
        blueFill.style.width = red + blue === 0 ? "50%" : \`\${(blue / total) * 100}%\`;
        setText(redSide, \`🔴 Red \`);
        const rs = el("strong", undefined, String(red));
        redSide.replaceChildren(document.createTextNode("🔴 Red "), rs);
        blueSide.replaceChildren();
        const bs = el("strong", undefined, String(blue));
        blueSide.append(bs, document.createTextNode(" Blue 🔵"));
        redSide.classList.toggle("mine", state.yourTeam === "red");
        blueSide.classList.toggle("mine", state.yourTeam === "blue");
      }
      setText(promptName, state.target !== null ? featureName(pack, state.target) : "…");
      setText(foundStat, \`\${state.foundIds.length} / \${state.orderLength}\`);
      const secs = blitz ? (state.remainingSeconds ?? 0) : state.elapsedSeconds;
      setText(timeStat, formatClock(secs));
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
      }`);
must("ticker-team",
`      ticker.replaceChildren(
        ...state.ticker.map((entry) => {
          const row = el(
            "div",
            \`ticker-row \${entry.correct ? "good" : "bad"}\`,
          );
          const who = el("span", "who", playerName(state, entry.byPlayer));`,
`      ticker.replaceChildren(
        ...state.ticker.map((entry) => {
          const row = el(
            "div",
            \`ticker-row \${entry.correct ? "good" : "bad"}\`,
          );
          const entryTeam = state.teams[entry.byPlayer] ?? null;
          const who = el(
            "span",
            state.config.mode === "versus" && entryTeam ? \`who team-\${entryTeam}\` : "who",
            playerName(state, entry.byPlayer),
          );`);
fs.writeFileSync("client/src/ui/playScreen.ts", n.replace(/\n/g, "\r\n"));
console.log("play ok");
