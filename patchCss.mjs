import fs from "node:fs";
let n = fs.readFileSync("client/src/theme.css", "utf8").replace(/\r\n/g, "\n");
const anchor = `.hidden {
  display: none !important;
}`;
const css = `.hidden {
  display: none !important;
}

/* --- Phase 2: Team Versus + Blitz --------------------------------------- */

.region.found.team-red {
  fill: #dc2626;
  stroke: #fca5a5;
  stroke-width: 1.2;
  vector-effect: non-scaling-stroke;
}

.region.found.team-blue {
  fill: #2563eb;
  stroke: #93c5fd;
  stroke-width: 1.2;
  vector-effect: non-scaling-stroke;
}

.badge-dot.team-red { fill: #dc2626; }
.badge-dot.team-blue { fill: #2563eb; }

.cursor-chip.team-red .cursor-dot { fill: #dc2626; stroke: #fecaca; }
.cursor-chip.team-red .cursor-rim { stroke: #dc2626; }
.cursor-chip.team-blue .cursor-dot { fill: #2563eb; stroke: #bfdbfe; }
.cursor-chip.team-blue .cursor-rim { stroke: #2563eb; }

.ticker-row .who.team-red { color: #fca5a5; }
.ticker-row .who.team-blue { color: #93c5fd; }

.config-bar {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 8px 0 4px;
  padding: 12px;
  border-radius: var(--radius);
  background: rgb(255 255 255 / 0.04);
}

.config-row { display: flex; flex-direction: column; gap: 6px; }
.config-label { font-size: 11px; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--text-muted); }

.segmented { display: flex; gap: 6px; flex-wrap: wrap; }
.seg-btn {
  min-height: 44px;
  padding: 8px 14px;
  border-radius: 999px;
  border: 1.5px solid rgb(255 255 255 / 0.14);
  background: rgb(255 255 255 / 0.05);
  color: var(--text);
  font: inherit;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
}
.seg-btn.active { border-color: var(--accent-light); background: rgb(88 101 242 / 0.25); }
.seg-btn:disabled { opacity: 0.4; cursor: not-allowed; }

.config-summary { font-size: 13px; font-weight: 600; color: var(--text-muted); }

.team-pill {
  min-height: 40px;
  min-width: 44px;
  display: inline-flex;
  align-items: center;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1.5px solid transparent;
  font-size: 12px;
  font-weight: 800;
  background: rgb(255 255 255 / 0.06);
  color: var(--text);
}
.team-pill.red { border-color: #dc2626; color: #fca5a5; }
.team-pill.blue { border-color: #2563eb; color: #93c5fd; }
button.team-pill { cursor: pointer; }

.balance-btn {
  min-height: 44px;
  padding: 6px 12px;
  border-radius: var(--radius);
  border: 1px solid rgb(255 255 255 / 0.14);
  background: rgb(255 255 255 / 0.06);
  color: var(--text);
  font: inherit;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
}

.versus-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 12px;
  border-radius: var(--radius);
  background: rgb(35 39 42 / 0.85);
  font-size: 13px;
  font-weight: 700;
}
.versus-side { white-space: nowrap; opacity: 0.7; }
.versus-side.mine { opacity: 1; text-decoration: underline; }
.versus-side.red { color: #fca5a5; }
.versus-side.blue { color: #93c5fd; }
.versus-track {
  flex: 1;
  display: flex;
  height: 10px;
  border-radius: 999px;
  overflow: hidden;
  background: rgb(255 255 255 / 0.08);
}
.versus-fill.red { background: #dc2626; transition: width 300ms ease; }
.versus-fill.blue { background: #2563eb; transition: width 300ms ease; }

.hud.versus .hud-ticker { top: calc(56px + max(env(safe-area-inset-top, 0px), var(--chrome-top))); }

.stat.time.urgent {
  color: #ff6b6b;
  animation: blitz-pulse 1s ease-in-out infinite;
}

@keyframes blitz-pulse {
  0%, 100% { transform: scale(1); }
  50% { transform: scale(1.12); }
}

.time-delta {
  position: absolute;
  top: -26px;
  left: 50%;
  transform: translateX(-50%);
  font-size: 14px;
  font-weight: 800;
  animation: delta-float 750ms ease-out forwards;
  pointer-events: none;
  white-space: nowrap;
}
.time-delta.bonus { color: #6ee7a0; }
.time-delta.combo { color: #ffd166; }
.time-delta.penalty { color: #ff6b6b; }

@keyframes delta-float {
  from { opacity: 1; transform: translate(-50%, 0); }
  to { opacity: 0; transform: translate(-50%, -18px); }
}

@media (max-width: 700px) {
  .hud.versus .hud-ticker { top: calc(64px + max(env(safe-area-inset-top, 0px), var(--chrome-top))); }
}

@media (prefers-reduced-motion: reduce) {
  .stat.time.urgent,
  .time-delta,
  .versus-fill.red,
  .versus-fill.blue {
    animation: none;
  }
}`;
if (!n.includes(anchor)) throw new Error("miss css anchor");
n = n.replace(anchor, css);
fs.writeFileSync("client/src/theme.css", n.replace(/\n/g, "\r\n"));
console.log("css ok");
