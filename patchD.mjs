import fs from "node:fs";
function rw(path, fn) {
  let n = fs.readFileSync(path, "utf8").replace(/\r\n/g, "\n");
  n = fn(n);
  fs.writeFileSync(path, n.replace(/\n/g, "\r\n"));
  console.log("ok " + path);
}
// confetti
rw("client/src/ui/confetti.ts", (n) => {
  const o = `// Dependency-free canvas confetti: a short brand-colored shower behind the
// victory panel. Self-cleaning — the canvas removes itself when done — and
// it simply doesn't launch for reduced-motion users.
const COLORS = ["#5865f2", "#98a7f8", "#248046", "#6ee7a0", "#8f7d2c", "#ffffff"];`;
  const nn = `// Dependency-free canvas confetti: a short brand-colored shower behind the
// victory panel. Self-cleaning — the canvas removes itself when done — and
// it simply doesn't launch for reduced-motion users.
const COLORS = ["#5865f2", "#98a7f8", "#248046", "#6ee7a0", "#8f7d2c", "#ffffff"];
export const RED_CONFETTI = ["#dc2626", "#ef4444", "#fca5a5", "#ffffff", "#7f1d1d"];
export const BLUE_CONFETTI = ["#2563eb", "#60a5fa", "#93c5fd", "#ffffff", "#1e3a8a"];`;
  if (!n.includes(o)) throw new Error("miss confetti colors");
  n = n.replace(o, nn);
  const o2 = `export function launchConfetti(durationMs = 3200): void {`;
  const n2 = `export function launchConfetti(durationMs = 3200, palette: readonly string[] = COLORS): void {`;
  if (!n.includes(o2)) throw new Error("miss confetti fn");
  n = n.replace(o2, n2);
  n = n.replace("color: COLORS[Math.floor(Math.random() * COLORS.length)],", "color: palette[Math.floor(Math.random() * palette.length)],");
  return n;
});
// peerCursors
rw("client/src/map/peerCursors.ts", (n) => {
  let o = `  upsert(playerId: string, name: string, avatarUrl: string | null, x: number, y: number): void {
    let peer = this.peers.get(playerId);
    if (!peer || peer.group.dataset.name !== name || peer.group.dataset.avatar !== (avatarUrl ?? "")) {
      peer?.group.remove();
      const group = buildCursorChip(playerId, name, avatarUrl);`;
  let nn = `  upsert(playerId: string, name: string, avatarUrl: string | null, x: number, y: number, team?: string | null): void {
    let peer = this.peers.get(playerId);
    if (!peer || peer.group.dataset.name !== name || peer.group.dataset.avatar !== (avatarUrl ?? "") || peer.group.dataset.team !== (team ?? "")) {
      peer?.group.remove();
      const group = buildCursorChip(playerId, name, avatarUrl, team ?? null);`;
  if (!n.includes(o)) throw new Error("miss peer upsert");
  n = n.replace(o, nn);
  const o2 = `function buildCursorChip(playerId: string, name: string, avatarUrl: string | null): SVGGElement {
  const group = createElement<SVGGElement>("g");
  group.classList.add("cursor-chip");`;
  const n2 = `function buildCursorChip(playerId: string, name: string, avatarUrl: string | null, team?: string | null): SVGGElement {
  const group = createElement<SVGGElement>("g");
  group.classList.add("cursor-chip");
  if (team === "red" || team === "blue") {
    group.classList.add(team === "red" ? "team-red" : "team-blue");
  }
  group.dataset.team = team ?? "";`;
  if (!n.includes(o2)) throw new Error("miss peer chip");
  n = n.replace(o2, n2);
  return n;
});
