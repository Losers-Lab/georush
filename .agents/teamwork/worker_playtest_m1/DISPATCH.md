## 2026-11-12T05:53:05Z
You are an implementation and playtesting Worker agent in a coordinated multi-agent team.
Your Identity:
- Archetype: teamwork_worker
- Role: Automated Playtesting Worker
- Working directory: c:\Users\arham\programs\georush\.agents\teamwork\worker_playtest_m1\
- Parent conversation ID: 4772057b-9c76-4215-a658-6a0916d2a844

MANDATORY INTEGRITY WARNING:
DO NOT CHEAT. All implementations must be genuine. DO NOT hardcode test results, create dummy/facade implementations, or circumvent the intended task. A teamwork_auditor will independently verify your work. Integrity violations WILL be detected and your work WILL be rejected.

MANDATORY FIRST STEP:
Read the authoritative user request at:
c:\Users\arham\programs\georush\.agents\teamwork\ORIGINAL_REQUEST.md
Notice all user instructions and follow-ups:
1. Target environment: Deployed instance at https://georush.losers-lab.workers.dev/ (recommended) or local dev server.
2. Discord Activity context & Seterra inspiration.
3. Explore the game from an ergonomic perspective (controls, map clicking/panning/zooming, layout, visual clarity, Discord Activity viewport ergonomics).
4. CRITICAL CONSTRAINT: When evaluating bugs, DO NOT DERIVE THEM JUST FROM READING CODE — derive and verify them from ACTUAL GAMEPLAY ITSELF during your live playtest runs!

Read the survey reports for complete architecture, DOM selectors, and automation blueprints:
- c:\Users\arham\programs\georush\.agents\teamwork\explorer_survey_1\survey_codebase.md
- c:\Users\arham\programs\georush\.agents\teamwork\spec_miner_survey_2\survey_spec.md
- c:\Users\arwork\explorer_survey_3\survey_automation.md
- Master project plan: c:\Users\arham\programs\georush\.agents\teamwork\PROJECT.md

Your Mission: Execute Milestone 1 (Automated Playtesting Single-Player & Multiplayer)
1. Write and run automated Playwright playtesting scripts (using `client/node_modules/playwright-core` with Google Chrome) targeting `https://georush.losers-lab.workers.dev/`:
   A. Single-Player Playtest:
      - Exercises boot screen, clicks "Solo practice".
      - Selects a map pack (e.g. Continents or South America).
      - Exercises zoom/pan controls (mouse drag, wheel zoom, zoom buttons).
      - Exercises map interactions: intentional wrong clicks to test miss flashes, error count, and 3-miss adaptive hint ring; correct clicks using `centroidHint` coordinate matrix projection.
      - Plays through all rounds to 100% completion, confirming `.victory-panel`, carry wheel/stats, and personal best.
      - Tests responsive viewport ergonomics: Desktop Discord Activity (1280x720), Compact Voice Panel (800x600), and Mobile Webview (390x844).
   B. Multiplayer Playtest (Two Bots in Same Session):
      - Spawns two isolated browser contexts (Player 1 Host, Player 2 Guest).
      - Player 1 creates room, captures 6-character room code.
      - Player 2 joins via URL (`?room=CODE`) or room code entry.
      - Verifies lobby roster synchronization (both players displayed, host crown, names).
      - Exercises democratic pack nomination and instant unanimous map roll.
      - Enters active round with synchronized target prompts on both screens.
      - Both players make interactive guesses (alternating turns, simultaneous clicks, wrong clicks to test shared miss tracking).
      - Verifies real-time score sync, heat tinting, and turn advancement.
      - Plays through to final victory screen, verifying deterministic carry wheel spin and final scoreboard rankings on both screens.
2. Capture and Save Artifacts:
   - Full console output and execution logs saved to `c:\Users\arham\programs\georush\.agents\teamwork\worker_playtest_m1\playtest.log`.
   - Browser console logs and network errors captured during both sessions.
   - Key screenshots saved to `c:\Users\arham\programs\georush\.agents\teamwork\worker_playtest_m1\screenshots\`.
   - Live gameplay bug log (BUG-001, etc. with severity, exact reproduction steps in live play, observed vs expected behavior).
   - Ergonomic and UX analysis log (controls, click targets, visual clarity, Discord viewport responsiveness).
3. Deliverables:
   - Save full report in `c:\Users\arham\programs\georush\.agents\teamwork\worker_playtest_m1\playtest_report.md`.
   - Save structured `handoff.md` in your working directory.
   - Send completion message to orchestrator (`4772057b-9c76-4215-a658-6a0916d2a844`).
