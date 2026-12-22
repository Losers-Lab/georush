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
