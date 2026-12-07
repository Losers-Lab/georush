import fs from "node:fs";
let n = fs.readFileSync("client/src/ui/playScreen.ts", "utf8").replace(/\r\n/g, "\n");
n = n.replace(`  const timeWrap = el("span", "time-wrap");
  timeWrap.style.position = "relative";
  timeWrap.style.display = "inline-flex";
`, ``);
fs.writeFileSync("client/src/ui/playScreen.ts", n.replace(/\n/g, "\r\n"));
console.log("ok");
