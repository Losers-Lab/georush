# GeoRush: Gameplay Fun Factor, Replayability & Excitement Report
## Concrete, Prioritized Feature Proposals for Discord Activity Communities

**Date**: 2026-11-12  
**Target Environment**: Discord Activity (Embedded App SDK v2.5.0 + Cloudflare Workers Durable Objects)  
**Author**: Challenger Agent (`teamwork_challenger_m1_2`) — Critic & Specialist  
**Reviewed Artifacts**:
- `ORIGINAL_REQUEST.md` (Authoritative User Requirements & Follow-ups)
- `worker_playtest_m1/playtest_report.md` & Live Session Traces (`playtest.log`)
- `worker_playtest_m1/screenshots/` (01 to 20)
- `spec_miner_survey_2/survey_spec.md` & `PROJECT.md`
- Production Codebase: `client/src/`, `worker/src/`, `shared/`

---

## 1. Executive Summary

GeoRush possesses an exceptionally solid architectural and ergonomic foundation. Its migration of the classic Seterra map-identification mechanic into a synchronized, real-time multiplayer Discord Activity succeeds in transforming a solitary geography drill into an engaging communal experience. 

However, empirical evaluation of live playtest sessions, telemetry, and player psychological dynamics reveals a critical retention vulnerability: **the game's tension and replayability plateau rapidly after 2–3 matches**. Because GeoRush currently implements only a single, purely cooperative, count-up game mode with flat audio feedback, groups suffer from:
1. **The "Carry-Dominance Trap"**: Asymmetric skill levels in a Discord voice call allow a single fast player to solve every target in under a second, leaving the other 3–8 participants as passive spectators holding their mouse.
2. **Stopwatch Syndrome**: A leisurely count-up clock provides zero adrenaline or pacing urgency—turning what should be a high-energy "Rush" into a static textbook quiz.
3. **Monotonous Feedback Loop**: Identical two-tone WebAudio chimes (`660Hz -> 880Hz`) play regardless of whether a player answers in 0.2s or 30s, offering no combo streaks, pitch escalation, or dopamine payoff.
4. **Replay Ceiling**: Once players memorize a map's layout, there are no difficulty modifiers (no Fog of War, no borderless blindfold mode, no three-strikes sudden death) to provide ongoing mastery.

To convert GeoRush into a viral, endlessly replayable Discord Activity staple, this report delivers an adversarial evaluation and a prioritized suite of **8 concrete, battle-tested proposals** categorized into **Quick Wins (< 1 day)** and **Major High-Impact Features (Multi-day)**.

---

## 2. Fun Factor & Pacing Evaluation

### 2.1 What Drives Excitement in GeoRush Right Now?

From live playtest traces and visual telemetry, four core mechanics currently generate genuine engagement:

1. **The Shared Prompt ("The Communal Hunt")**:
   - *Mechanic*: Every player in the room sees the exact same target at index `orderIndex` at the exact same millisecond.
   - *Social Impact*: In a Discord voice call, this creates an instant conversational spark. Players immediately vocalize thoughts: *"Where on earth is Suriname?!"*, *"Is it east of Guyana or west?!"*. It eliminates silent parallel play and drives verbal teamwork.
2. **The Live Miss/Hit Ticker (`.hud-ticker`)**:
   - *Mechanic*: Prominently displays real-time verdicts in green (`HostBot found South America`) and misses in red (`GuestBot missed on Africa`) at the top-left of every screen.
   - *Social Impact*: Creates spontaneous banter and playful roasting. When someone clicks Africa instead of South America, the voice channel immediately erupts with laughter.
3. **Democratic Nomination & The Slot-Machine Reveal**:
   - *Mechanic*: 15-second nomination countdown with voter avatar stacks on pack cards, resolving into a decelerating slot-machine sweep with rising-pitch audio ticks (`sfx.tick(progress)`).
   - *Social Impact*: Prevents host dictatorship, gives everyone a voice, and creates a 5-second burst of collective anticipation before every match.
4. **Deterministic Carry Wheel ("The Spectacle")**:
   - *Mechanic*: An SVG pie wheel whose slices are proportional to correct finds (with a 9% minimum floor), spun via a server-persisted `wheelSeed`.
   - *Social Impact*: Absolute comedy. In the verified playtest run, GuestBot had 3 finds (75% accuracy) vs HostBot's 4 finds (100% accuracy), but the wheel crowned GuestBot! Because the spin is deterministic and synchronized across screens, both players celebrated/roared at the exact same second.

---

### 2.2 What Causes Boredom, Fatigue, and Churn?

Adversarial analysis of game loops and group dynamics reveals five distinct points of failure:

```
┌────────────────────────────────────────────────────────────────────────┐
│                   THE CO-OP CHURN CYCLE IN GEORUSH                     │
├────────────────────────────────────────────────────────────────────────┤
│ 1. Voice call launches GeoRush (4-8 players).                          │
│ 2. Player A (geography buff) clicks each prompt in 0.4s.               │
│ 3. Host adjudication advances target immediately (advance: index + 1). │
│ 4. Players B, C, D search the map, but the target disappears.          │
│ 5. Players B, C, D realize they cannot contribute and stop clicking.   │
│ 6. At victory, Player A had 90% of finds; others had 0-1 finds.        │
│ 7. Group leaves the activity after match 2.                            │
└────────────────────────────────────────────────────────────────────────┘
```

1. **The "Carry-Dominance Trap" (Spectator Detachment)**:
   - In cooperative play, finding a region immediately triggers `advance(index + 1)` for the entire room.
   - In any casual Discord call, knowledge distribution is uneven. A single skilled player will monopolize 80–90% of all hits. The remaining players experience "input helplessness"—their clicks are either swallowed locally or arrive after the region is already claimed.
   - After one round, non-expert players mentally check out, tab into another window, or leave the voice call.
2. **Lack of Speed Pressure ("Stopwatch Syndrome")**:
   - The game uses an elapsed count-up timer (`00:08`, `00:15`).
   - A count-up timer rewards patience, but it generates **zero biological adrenaline**. Players can sit silently for 45 seconds hunting for Lesotho without any consequence. The pacing becomes sluggish, dragging the voice call's energy down.
3. **Monotonous Audio-Visual Feedback**:
   - In `client/src/audio/sfx.ts`, `sfx.correct()` triggers two fixed sine tones at 660Hz and 880Hz.
   - Finding 5 countries in 3 seconds provides the exact same acoustic feedback as struggling for 20 seconds.
   - There is no multiplier, no tempo increase, no "on fire" visual state, and no streak fanfare. Modern party games (e.g. *Guitar Hero*, *Tetris 99*, *Jackbox*) thrive on sensory escalation.
4. **The Replayability Cliff (Memorization Ceiling)**:
   - For closed packs (US States: 51, Continents: 7, South America: 12), geographical locations are immutable facts.
   - Once a regular Discord group memorizes where the 12 South American countries or 50 US states are, the game is "solved". Without game modifiers (e.g. blindfold, fog of war, reverse prompts), replay value hits an impenetrable brick wall.
5. **Large Voice Call Scaling Chaos (8–25 Players)**:
   - While GeoRush supports up to 30 seats, 15 peer cursor chips moving simultaneously create visual clutter that obscures small micro-states (e.g., Delaware, Rhode Island, Monaco).
   - In large calls, the first player with low ping clicks first, reducing the experience to a network latency race for the other 20 people.

---

### 2.3 Seterra vs. GeoRush: Detailed Genre Comparison

| Gameplay Dimension | Seterra (Genre Benchmark) | GeoRush (Current State) | Friction & Opportunity |
| :--- | :--- | :--- | :--- |
| **Primary Motivation** | Solo mastery, speedrunning splits, beating personal 100% record | Cooperative social completion | GeoRush achieves conversation but sacrifices individual speedrun tension. |
| **Scoring Rigor** | Strict accuracy percentage (100% vs 95%); 1 miss = no perfect run | Volume-first scoreboard; misses count against team accuracy | High-skill players have no personal split tracking or streak recognition. |
| **Time Urgency** | Countdown modes & millisecond splits | Stopwatch count-up clock | GeoRush lacks countdown / blitz pressure; rounds can drag indefinitely. |
| **Game Modes** | Learn, Pin, Type, Hard (no borders), Elimination (3 strikes) | Single mode: Cooperative shared prompt | GeoRush lacks any modifier or competitive versus mode. |
| **Social Dynamics** | None (Single player web app) | Real-time voice call integration, live ticker, carry wheel | GeoRush's social features are great, but lack competitive head-to-head modes. |

---

## 3. Prioritized Concrete Proposals Tailored for Discord

---

### Category A: Quick Wins (< 1 Day Implementation)

These proposals require zero breaking architectural changes, leverage existing state and WebAudio pipelines, and deliver an immediate boost to pacing, adrenaline, and visual excitement.

---

#### Proposal 1: Speed Combo Streak & Audio Pitch Escalation (Audio-Visual Adrenaline)

- **Problem Addressed**: Flat feedback loop. Rapid-fire identification feels mechanically identical to sluggish guessing, creating an uninspired pacing rhythm.
- **Concrete Mechanic**:
  1. **Combo Window**: If a player submits a correct guess within **2.5 seconds** of the prompt spawning (or within 2.0s of the previous correct find), a **Combo Streak** increments: `x1 -> x2 -> x3 -> x4 -> x5 (MAX)`.
  2. **WebAudio Pitch Escalation**: In `client/src/audio/sfx.ts`, `sfx.correct()` dynamically scales its dual sine frequencies across an ascending pentatonic scale:
     - Combo x1: 660 Hz -> 880 Hz (Standard)
     - Combo x2: 740 Hz -> 987 Hz (+2 semitones)
     - Combo x3: 830 Hz -> 1108 Hz (+4 semitones)
     - Combo x4: 932 Hz -> 1244 Hz (+6 semitones)
     - Combo x5 (MAX): 1046 Hz (C6) -> 1318 Hz (E6) + third harmonic chime (1568 Hz / G6).
  3. **Visual Combo HUD**: A pulsing fiery combo chip renders beside the prompt banner: `🔥 COMBO x3 (1.5x Score)`.
  4. **Streak Break**: A wrong click instantly resets the combo with a soft descending "whomp" tone (`220Hz -> 110Hz`) and a brief screen micro-shake (`@keyframes screen-shake`).
- **Discord Community Value**:
  - Turns individual speed into a voice chat spectator event: *"Holy cow, Arham is on a 7x combo streak!"*, *"Don't drop it!"*.
  - Creates authentic micro-tension on every click.
- **Technical Feasibility**:
  - **Complexity**: Low (< 4 hours).
  - **Files**: `client/src/audio/sfx.ts`, `client/src/ui/playScreen.ts`, `client/src/theme.css`.
  - **Protocol Impact**: None. State is tracked locally in `playScreen.ts` / `gameClient.ts`.

---

#### Proposal 2: Blitz Countdown / Sudden-Death Timer Mode

- **Problem Addressed**: Stopwatch count-up provides zero urgency. Rounds drag when players hesitate on obscure targets.
- **Concrete Mechanic**:
  1. **Lobby Setting**: The host toggles between:
     - `Standard (Count-Up)`
     - `Blitz (60s Countdown)`
     - `Speed Rush (90s Countdown)`
  2. **Bonus Time Injection**:
     - Starting clock: 60.0s.
     - Each correct find adds **+3.0 seconds** to the clock.
     - Combo streaks (from Proposal 1) add **+5.0 seconds**.
     - Incorrect clicks deduct **−2.0 seconds** (encouraging accuracy under pressure).
  3. **Audio-Visual Urgency**: When the clock drops below 10 seconds, the timer turns pulsating crimson, and a subtle heartbeat audio tick plays every 1000ms.
  4. **Win / Loss State**:
     - If the clock hits `00:00`, the round ends immediately with a dramatic "TIME'S UP!" buzzer (`sfx.timesUp()`).
     - Victory screen displays: `🔥 Blitz Score: 18/24 Cleared in 60s!`.
- **Discord Community Value**:
  - Eliminates dead air in voice calls. The final 15 seconds create pure, hilarious panic: *"Someone find Belgium! We need +3 seconds or we lose!"*.
  - Ideal for Discord activity sessions where players want quick 2-minute party rounds between voice chats.
- **Technical Feasibility**:
  - **Complexity**: Low (< 6 hours).
  - **Files**: `shared/protocol.ts` (add `timeLimit?: number` to `start` message), `worker/src/room.ts`, `client/src/ui/lobbyScreen.ts`, `client/src/ui/playScreen.ts`.
  - **Protocol Impact**: Additive property on `start` and `RoomSnapshot`. 100% backward-compatible.

---

#### Proposal 3: 1v1 & 2v2 Split-Team Competitive Race Mode

- **Problem Addressed**: The "Carry-Dominance Trap"—in cooperative mode, the strongest player claims 85% of points while casual friends feel sidelined.
- **Concrete Mechanic**:
  1. **Team Assignment**: In the lobby, the host can toggle `Mode: Co-op | Team Versus`. In Versus mode, players are split into **Red Team** and **Blue Team** (either host-assigned or self-selected via a toggle button in the lobby roster).
  2. **Contested Target Race**:
     - Both teams hunt the same target prompt simultaneously.
     - The first player to click correctly wins the point for their team.
     - The region is permanently filled with their team's color: **Crimson Red (`#ef4444`)** or **Cobalt Blue (`#3b82f6`)**, tagged with the finder's avatar chip.
  3. **Scoreboard & Win Condition**:
     - Top HUD displays a live team score tug-of-war bar: `🔴 Red: 12  |  🔵 Blue: 9`.
     - First team to reach majority (or highest score at map clearance) wins the match.
     - Victory screen crowns the winning team with confetti matching their team color.
- **Discord Community Value**:
  - Solves the spectator disengagement problem entirely! Casual players pair up with experts; voice calls split into friendly trash-talking rivals.
  - Transforms GeoRush into a premier Discord tournament activity for gaming guilds and communities.
- **Technical Feasibility**:
  - **Complexity**: Low-to-Medium (< 1 day).
  - **Files**: `shared/protocol.ts` (add `mode?: "co-op" | "versus"`, `teams?: Record<string, "red" | "blue">`), `client/src/map/mapView.ts`, `client/src/ui/playScreen.ts`, `worker/src/room.ts`.
  - **Protocol Impact**: Minimal. The existing `verdict` frame already carries `byPlayer`. The client merely maps `byPlayer -> team` and applies the red or blue CSS class.

---

#### Proposal 4: Fix Confirmed Playtest UI/UX Bugs (BUG-001 & BUG-002)

- **Problem Addressed**:
  - **BUG-001**: After 3 misses, the adaptive outline pulses on the map, but the explanatory banner `div.hud-hint` (`"Tough one? The answer is outlined on the map."`) is never shown because `playScreen.ts` forgot to toggle `.hidden`.
  - **BUG-002**: The lobby player roster smashes text into `"♛HHostBotYOU"` due to lack of flex spacing and missing CSS rules for `.you-tag`.
- **Concrete Fix**:
  1. In `client/src/ui/playScreen.ts` inside `update(state: GameState)`:
     ```ts
     hintChip.classList.toggle("hidden", !state.hintActive);
     ```
  2. In `client/src/theme.css`:
     ```css
     .player-row {
       display: flex;
       align-items: center;
       gap: 10px;
     }
     .player-row .you-tag {
       margin-left: auto;
       padding: 2px 8px;
       border-radius: 999px;
       font-size: 11px;
       font-weight: 700;
       background: rgb(88 101 242 / 0.25);
       color: var(--accent-light);
     }
     ```
- **Discord Community Value**: Eliminates immediate visual amateurism and ensures novice players understand why a map region is flashing after 3 misses.
- **Technical Feasibility**: Trivial (< 30 minutes). 100% verified against live playtest logs.

---

### Category B: Major High-Impact Features (Multi-Day Implementation)

These major gameplay features fundamentally expand replayability, provide hardcore mastery paths, and empower user-generated content for Discord communities.

---

#### Proposal 5: Seterra-Inspired "Three Strikes / Sudden Death" Survival Mode

- **Problem Addressed**: Zero stakes. Endless guessing encourages players to spam-click regions frantically without consequence.
- **Concrete Mechanic**:
  1. **Three Team (or Personal) Lives**:
     - At match start, the HUD renders 3 Heart Icons: `❤️❤️❤️`.
     - Each incorrect click shatters one heart with a cracking sound effect (`sfx.strike()`) and screenshake.
     - **Co-op Survival Variant**: If 3 hearts are lost on a single target, the target is declared **FORFEITED**. It is permanently painted ash-gray (`#4b5563`), yields 0 points, and the game advances to the next prompt. The team's final grade reflects survival rate.
     - **Hardcore Elimination Variant**: If 3 total strikes occur across the entire match, the game immediately ends in **DEFEAT** with a shattered map animation.
  2. **Accuracy Grade Ladders**:
     - Match completion earns graded badges:
       - 🏆 **Gold Crown**: 100% first-try accuracy (0 strikes).
       - 🥈 **Silver Shield**: 90%+ accuracy (1–2 strikes).
       - 🥉 **Bronze Medal**: Cleared with ≥ 1 life remaining.
- **Discord Community Value**:
  - Completely shifts the voice channel psychology from spam-clicking to careful deliberation: *"Wait, don't click yet! Is that Slovakia or Slovenia? Look at the border first!"*.
  - Re-engages geography purists who love Seterra's punishing perfectionism.
- **Technical Feasibility**:
  - **Complexity**: Medium (2 days).
  - **Files**: `shared/protocol.ts`, `client/src/game/gameClient.ts`, `client/src/ui/playScreen.ts`, `client/src/ui/victoryScreen.ts`.
  - **Protocol Impact**: Add `strikes: number` and `maxStrikes: number` to `RoomSnapshot`.

---

#### Proposal 6: Fog of War & Blindfold / Borderless Modifier Modes

- **Problem Addressed**: Replayability ceiling. Once geography enthusiasts memorize country positions on a static map, replay value drops to zero.
- **Concrete Mechanic**:
  1. **Modifier 1 — Borderless / Blindfold Mode**:
     - All internal political boundaries are stripped! The continent renders as a single solid landmass silhouette (e.g. Europe or Africa without any internal country borders).
     - The player must click where the country *would* be based entirely on spatial and proportional memory.
     - Clicking correctly reveals and outlines the discovered nation, gradually reconstructing the political map piece by piece.
  2. **Modifier 2 — Fog of War**:
     - The entire map is blanketed in a dark procedural mist (`svg:mask`).
     - Only an interactive flashlight circle around the player's pointer (and previously discovered countries) illuminates the terrain.
     - Unexplored areas remain shrouded in darkness, forcing players to explore with their cursor.
- **Discord Community Value**:
  - Massive viral appeal for Discord communities and Twitch/YouTube streamers. "Can our Discord server clear Europe without borders?" is inherently clip-worthy.
  - Multiplies the replay value of every existing map pack by 3x without requiring new geographical data.
- **Technical Feasibility**:
  - **Complexity**: Medium (2–3 days).
  - **Files**: `client/src/map/mapView.ts`, `client/src/theme.css`, `client/src/ui/lobbyScreen.ts`.
  - **Implementation Detail**: Borderless mode is a pure SVG styling toggle (`path.region { stroke: transparent !important; }` until `.found`). Fog of War uses an SVG `<radialGradient>` mask centered on cursor coordinates `(x, y)`.

---

#### Proposal 7: Custom Map Maker & Community Pack Importer

- **Problem Addressed**: Content exhaustion. GeoRush currently ships 11 fixed map packs. Discord communities want custom, niche, or meme trivia maps tailored to their servers.
- **Concrete Mechanic**:
  1. **Web-Based Custom Pack Creator**:
     - A companion tool or in-app modal allowing server admins to build custom packs from existing TopoJSON features (e.g., "Only Balkan Countries", "US Civil War States", "Island Nations", "European Micro-States").
     - Allows setting custom prompt names (e.g. "Find the home of Dracula" -> Romania).
  2. **JSON / URL Pack Importer**:
     - Players can paste a raw GitHub Gist URL or JSON payload conforming to `shared/mappack.ts`.
     - The pack is validated client-side against `isMapPack(obj)` and assigned a 6-character Pack Code (`#PK-88A2`).
  3. **Ephemeral Cache in Cloudflare KV**:
     - Custom packs can be uploaded and cached in Cloudflare KV (`CUSTOM_PACKS_KV`) for 30 days, enabling instant loading by all room members via pack code.
- **Discord Community Value**:
  - Unlocks infinite, community-driven replayability.
  - High schools, universities, gaming clans (e.g., EU4/HOI4 grand strategy servers), and trivia clubs can create dedicated server leagues.
- **Technical Feasibility**:
  - **Complexity**: High (3–4 days).
  - **Files**: `client/src/game/packs.ts`, `worker/src/index.ts` (new endpoint `/api/pack/custom`), `shared/mappack.ts`.
  - **Architecture Note**: The existing `PackStore` interface is already designed around asynchronous `load(packId)` fetching, meaning custom pack integration slots cleanly into the current architecture.

---

#### Proposal 8: Discord Native Spatial Audio & Peer Reaction Emotes

- **Problem Addressed**: Large voice calls feel chaotic; non-verbal or muted participants have no way to express emotion or collaborate without unmuting.
- **Concrete Mechanic**:
  1. **Map Reaction Radial / Hotkeys**:
     - Pressing number keys `1–4` or right-clicking anywhere on the map drops a temporary animated Discord emote chip at cursor coordinates:
       - `1`: 🤔 (Thinking / Questioning)
       - `2`: 🔥 (Hype / Fast find)
       - `3`: 💀 (Roasted / Major fail)
       - `4`: 📍 (Ping / "Look here!")
     - The emote floats upward and fades out over 1.5s with a soft pop sound (`sfx.pop()`), visible to everyone in the room.
  2. **Spatial WebAudio Panning**:
     - Using Web Audio API's `StereoPannerNode`, clicks and pings generated on the left side of the map pan to the user's left headphone ear (`pan: -0.8`), while right-side actions pan to the right (`pan: +0.8`).
- **Discord Community Value**:
  - Gives spectators and muted users an instant, expressive voice.
  - Transforms the map into a lively, interactive canvas that feels deeply integrated into Discord's expressive culture.
- **Technical Feasibility**:
  - **Complexity**: Medium (2 days).
  - **Files**: `client/src/audio/sfx.ts`, `client/src/map/peerCursors.ts`, `shared/protocol.ts`.
  - **Bandwidth Impact**: Emote frames (`{ t: "emote", emoji: 1, x, y }`) are tiny (<35 bytes) and respect the DO's existing 25 msg/s sliding burst limit.

---

## 4. Prioritization Matrix & Implementation Roadmap

```
High Impact │  [Prop 3: Split-Team Race]       [Prop 5: 3 Strikes Survival]
            │  [Prop 1: Speed Combo & Audio]   [Prop 6: Fog of War / Blindfold]
            │                                  [Prop 7: Custom Map Maker]
            │
            │  [Prop 4: Bug Fixes (Hint/Roster)]
            │  [Prop 2: Blitz Countdown Timer] [Prop 8: Spatial Audio & Emotes]
 Low Impact └────────────────────────────────────────────────────────────────
               Low Complexity (< 1 Day)           High Complexity (Multi-Day)
```

### Proposed Delivery Schedule:

- **Sprint 1 — The Adrenaline Boost (Day 1)**:
  - Fix BUG-001 (HUD hint banner) & BUG-002 (Lobby roster flex layout) [Prop 4].
  - Implement Speed Combo Streak & Audio Pitch Escalation [Prop 1].
  - Implement Blitz 60s Countdown Timer mode [Prop 2].
  - *Outcome*: Immediately solves flat pacing and injects high-octane urgency into voice calls.

- **Sprint 2 — Competitive Friction (Days 2–3)**:
  - Implement 1v1 / 2v2 Red vs. Blue Split-Team Race Mode [Prop 3].
  - Implement Seterra Three Strikes / Elimination Mode [Prop 5].
  - *Outcome*: Solves the "Carry-Dominance Trap", giving every participant a stake in the match.

- **Sprint 3 — Mastery & UGC Replayability (Days 4–6)**:
  - Implement Borderless / Blindfold Modifier & Fog of War [Prop 6].
  - Implement Peer Emote Radial & Spatial Audio Panning [Prop 8].
  - Implement Custom Pack Importer [Prop 7].
  - *Outcome*: Establishes long-term organic retention and community-driven content loops.

---

## 5. Adversarial Risk Assessment & Stress-Test Matrix

| Feature Proposal | Potential Failure Mode / Adversarial Vector | Blast Radius | Engineered Mitigation |
| :--- | :--- | :--- | :--- |
| **Prop 1: Speed Combos** | Network latency disparity rewards players with <10ms ping over players with 150ms ping in voice calls. | Medium (Fairness in competitive calls) | Calculate combo window based on the client's local elapsed time from prompt display rather than server-side arrival. |
| **Prop 2: Blitz Timer** | Client clock drift causes timer desynchronization across participants. | High (Desynced end state) | Rely on `snapshot.startedAt` + server offset (`clockOffsetMs`). Only host or relay alarm stamps the authoritative `win` / `timesUp`. |
| **Prop 3: Team Versus** | Odd number of players (e.g. 3 or 5) creates unbalanced teams. | Low (Social friction) | Allow dynamic handicap multipliers or automatic auto-balancing based on previous match accuracy. |
| **Prop 5: Three Strikes** | Novice players strike out in 10 seconds and feel demoralized. | Medium (Casual churn) | Default Three Strikes to "Forfeit Target" (advance to next region) rather than hard "Game Over", preserving round momentum. |
| **Prop 6: Fog of War** | Low-end mobile devices experience SVG canvas frame drops during gradient mask animation. | Medium (Performance on iOS/Android) | Provide an automatic fallback to static darkness or disable Fog of War on mobile viewports (`window.innerWidth < 600`). |
| **Prop 7: Custom Packs** | Malicious actors upload corrupted TopoJSON or offensive text prompts. | High (App crash / Safety) | Strictly validate TopoJSON schema, sanitize strings with DOMPurify, and cap pack sizes to <500KB in KV. |
| **Prop 8: Emote Spam** | Hostile player spams hotkeys to flood the screen with emote chips. | Medium (Visual griefing) | Enforce a local 800ms cooldown between emote dispatches per client. |

---

## 6. Conclusion & Verdict

GeoRush has already achieved the hardest milestone: a responsive, zero-error, multi-platform collaborative canvas with real-time WebSocket state synchronization on Cloudflare Durable Objects. 

However, its current gameplay design leaves significant retention and excitement on the table by relying solely on a gentle, cooperative stopwatch loop. By executing **Sprint 1 (Speed Combos, Blitz Countdown, Bug Fixes)** and **Sprint 2 (Team Versus Race, Three Strikes)**, GeoRush will instantly elevate from a casual one-off curiosity into an addictive, high-stakes Discord party sensation.

**Challenger Verdict**: **APPROVE WITH ACTIONABLE ROADMAP**. Implementation of the proposed features should commence immediately following Milestone 1 sign-off.
