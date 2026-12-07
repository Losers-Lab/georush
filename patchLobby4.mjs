import fs from "node:fs";
let n = fs.readFileSync("client/src/ui/lobbyScreen.ts", "utf8").replace(/\r\n/g, "\n");
const o = `  hintsCheck.checked = true;
  hintsToggle.append(hintsCheck, el("span", undefined, "Show hints after 3 misses"));`;
const nn = `  hintsCheck.checked = true;
  hintsToggle.append(hintsCheck, el("span", undefined, "Show hints after 3 misses"));
  hintsCheck.addEventListener("change", () => {
    deps.client.setConfig({ hints: hintsCheck.checked });
  });`;
if (!n.includes(o)) { console.error("MISS hints"); process.exit(1); }
n = n.replace(o, nn);
fs.writeFileSync("client/src/ui/lobbyScreen.ts", n.replace(/\n/g, "\r\n"));
console.log("ok");
