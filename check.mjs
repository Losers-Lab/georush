import fs from "node:fs";
let s = fs.readFileSync("worker/src/room.ts", "utf8");
console.log("imports:", (s.match(/roundConfig/g) || []).length);
console.log("has blitzStreak:", s.includes("blitzStreak"));
console.log("has set-config:", s.includes("set-config"));
