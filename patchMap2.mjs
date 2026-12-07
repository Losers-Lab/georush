import fs from "node:fs";
let n = fs.readFileSync("client/src/map/mapView.ts", "utf8").replace(/\r\n/g, "\n");
n = n.replace(
`  updatePeerCursor(playerId: string, name: string, avatarUrl: string | null, x: number, y: number): void {
    this.peerLayer.upsert(playerId, name, avatarUrl, x, y);
  }`,
`  updatePeerCursor(playerId: string, name: string, avatarUrl: string | null, x: number, y: number, team?: string | null): void {
    this.peerLayer.upsert(playerId, name, avatarUrl, x, y, team);
  }`);
fs.writeFileSync("client/src/map/mapView.ts", n.replace(/\n/g, "\r\n"));
console.log("ok");
