import fs from "node:fs";
let n = fs.readFileSync("client/src/main.ts", "utf8").replace(/\r\n/g, "\n");
n = n.replace(
`import { createPlayScreen } from "./ui/playScreen";`,
`import { createPlayScreen, type PlayScreen } from "./ui/playScreen";`);
fs.writeFileSync("client/src/main.ts", n.replace(/\n/g, "\r\n"));
console.log("ok");
