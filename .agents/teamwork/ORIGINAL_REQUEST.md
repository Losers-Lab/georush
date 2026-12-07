# Original User Request

## Initial Request — 2026-11-12T05:40:21Z

Play GeoRush using Playwright or Puppeteer to inspect the game for fun factor, replayability, and bugs, and produce actionable ideas to improve player excitement.

Working directory: c:\Users\arham\programs\georush
Integrity mode: development

Target environment: Deployed instance at https://georush.losers-lab.workers.dev/ or local repository dev server (team's choice).

## Requirements

### R1. Automated Playtesting (Single-Player and Multiplayer)
Execute automated playtesting of GeoRush across both single-player and multiplayer modalities using Playwright or Puppeteer (installing the MCP or browser automation tools as needed). For multiplayer testing, use two bots or control two players in the same game session.

### R2. Bug and Quality Inspection
Record and inspect all bugs, glitches, UI/UX breakdowns, and friction points encountered during playtesting, documenting reproduction steps and severity for each.

### R3. Gameplay Evaluation and Excitement Proposals
Analyze the game's fun factor, pacing, and replayability from the perspective of a Discord activity community, and deliver concrete, prioritized proposals for gameplay features or updates to re-engage players.

## Acceptance Criteria

### Playtesting Coverage
- [ ] Automated browser sessions test both single-player and multiplayer modes (with two players/bots interacting in the same multiplayer game).
- [ ] Browser automation scripts run against the game (local or deployed at https://georush.losers-lab.workers.dev/) exercise core player actions including lobby entry/joining, round gameplay, map interaction/guessing, and round completion.
- [ ] Playtesting logs or run traces documenting automated session runs are recorded and saved.

### Bug and Friction Findings
- [ ] Inspection report documents each identified bug or friction point with description, severity (critical/major/minor), steps to reproduce, and observed vs. expected behavior.
- [ ] Any network, rendering, or console errors captured during test sessions are included in the report.

### Excitement and Replayability Proposals
- [ ] Gameplay assessment provides specific analysis of current friction points affecting fun and player retention in both solo and multiplayer play.
- [ ] Deliverable includes a prioritized list of concrete update proposals (quick wins vs larger features) specifically targeted at increasing excitement and replay value for Discord activity players.


## Follow-up — 2026-11-12T05:41:31Z

Additional context from the user to keep in mind during evaluation and proposals:
1) This is primarily a Discord game (Discord Activity).
2) This is inspired by Seterra, though we don't have to strictly adhere to Seterra's mechanics/format.


## Follow-up — 2026-11-12T05:41:41Z

Additional context from the user to keep in mind during evaluation and proposals:
1) This is primarily a Discord game (Discord Activity).
2) This is inspired by Seterra, though we don't have to strictly adhere to Seterra's mechanics/format.

Please incorporate this into your team's evaluation and proposals.


## Follow-up — 2026-11-12T05:48:40Z

Additional guidance from the user:
1) Explore how the game feels from an **ergonomic perspective** (controls, map clicking/panning/zooming, layout, visual clarity, Discord Activity viewport ergonomics, etc.).
2) When evaluating bugs, **do not derive them just from reading code**—derive and verify them from **actual gameplay itself** during the live playtest runs.


## Follow-up — 2026-11-12T05:48:49Z

Additional guidance from the user:
1) Explore how the game feels from an **ergonomic perspective** (controls, map clicking/panning/zooming, layout, visual clarity, Discord Activity viewport ergonomics, etc.).
2) When evaluating bugs, **do not derive them just from reading code**—derive and verify them from **actual gameplay itself** during the live playtest runs.

Please ensure all subagents (especially playtesters, bug auditors, and UX/gameplay evaluators) incorporate this strictly into their work.
