import fs from "node:fs";
function rw(path, fn) {
  let n = fs.readFileSync(path, "utf8").replace(/\r\n/g, "\n");
  n = fn(n);
  fs.writeFileSync(path, n.replace(/\n/g, "\r\n"));
  console.log("ok " + path);
}
rw("client/src/map/mapView.ts", (n) => {
  const o = `  setFound(
    ids: readonly string[],
    missesByRegion: Record<string, number> = {},
    foundBy: Record<string, string> = {},
    players: ReadonlyMap<string, { name: string; avatar: string | null }> = new Map(),
  ): void {
    const next = new Set(ids);
    for (const [id, parts] of this.regions) {
      const isFound = next.has(id);
      if (isFound !== this.foundIds.has(id)) {
        parts.path.classList.toggle("found", isFound);
      }
      const tier = heatTier(missesByRegion[id] ?? 0);
      for (const cls of ["heat-clean", "heat-warm", "heat-hard"]) {
        parts.path.classList.toggle(cls, isFound && cls === tier);
      }
    }`;
  const nn = `  setFound(
    ids: readonly string[],
    missesByRegion: Record<string, number> = {},
    foundBy: Record<string, string> = {},
    players: ReadonlyMap<string, { name: string; avatar: string | null }> = new Map(),
    mode: string = "coop",
    teams: Record<string, string> = {},
  ): void {
    const versus = mode === "versus";
    const next = new Set(ids);
    for (const [id, parts] of this.regions) {
      const isFound = next.has(id);
      if (isFound !== this.foundIds.has(id)) {
        parts.path.classList.toggle("found", isFound);
      }
      if (versus) {
        const team = teams[foundBy[id] ?? ""];
        parts.path.classList.toggle("team-red", isFound && team === "red");
        parts.path.classList.toggle("team-blue", isFound && team === "blue");
        for (const cls of ["heat-clean", "heat-warm", "heat-hard"]) {
          parts.path.classList.toggle(cls, false);
        }
      } else {
        parts.path.classList.toggle("team-red", false);
        parts.path.classList.toggle("team-blue", false);
        const tier = heatTier(missesByRegion[id] ?? 0);
        for (const cls of ["heat-clean", "heat-warm", "heat-hard"]) {
          parts.path.classList.toggle(cls, isFound && cls === tier);
        }
      }
    }`;
  if (!n.includes(o)) throw new Error("miss setFound");
  n = n.replace(o, nn);
  n = n.replace("this.renderBadges(foundBy, players);", "this.renderBadges(foundBy, players, versus ? teams : undefined);");
  // renderBadges team tint
  const ro = `  private renderBadges(
    foundBy: Record<string, string>,
    players: ReadonlyMap<string, { name: string; avatar: string | null }>,
  ): void {`;
  const rn = `  private renderBadges(
    foundBy: Record<string, string>,
    players: ReadonlyMap<string, { name: string; avatar: string | null }>,
    teams?: Record<string, string>,
  ): void {`;
  if (!n.includes(ro)) throw new Error("miss badges sig");
  n = n.replace(ro, rn);
  const so = `    const signature = [...this.foundIds]
      .map((id) => {
        const player = foundBy[id] ? players.get(foundBy[id]) : undefined;
        return player ? \`\${id}:\${player.name}:\${player.avatar ?? ""}\` : "";
      })`;
  const sn = `    const signature = [...this.foundIds]
      .map((id) => {
        const player = foundBy[id] ? players.get(foundBy[id]) : undefined;
        const team = teams?.[foundBy[id] ?? ""] ?? "";
        return player ? \`\${id}:\${player.name}:\${player.avatar ?? ""}:\${team}\` : "";
      })`;
  if (!n.includes(so)) throw new Error("miss badge sig2");
  n = n.replace(so, sn);
  const do_ = `      } else {
        const dot = createElement<SVGCircleElement>("circle");
        dot.classList.add("badge-dot");`;
  const dn = `      } else {
        const dot = createElement<SVGCircleElement>("circle");
        dot.classList.add("badge-dot");
        const bteam = teams?.[foundBy[id] ?? ""];
        if (bteam === "red" || bteam === "blue") dot.classList.add(bteam === "red" ? "team-red" : "team-blue");`;
  if (!n.includes(do_)) throw new Error("miss badge dot");
  n = n.replace(do_, dn);
  return n;
});
