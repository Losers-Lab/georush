import fs from "node:fs";
let n = fs.readFileSync("client/src/ui/playScreen.ts", "utf8").replace(/\r\n/g, "\n");
n = n.replace(
`export function createPlayScreen(container: HTMLElement, deps: PlayDeps): Screen {`,
`export type PlayScreen = Screen & { showTimeDelta(deltaMs: number): void };
export function createPlayScreen(container: HTMLElement, deps: PlayDeps): PlayScreen {`);
fs.writeFileSync("client/src/ui/playScreen.ts", n.replace(/\n/g, "\r\n"));
console.log("ok");
