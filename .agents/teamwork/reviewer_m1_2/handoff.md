# Ergonomics, Discord Activity Viewports & UX Review Handoff

**Reviewer**: `teamwork_reviewer` (`reviewer_m1_2`)  
**Parent Orchestrator**: `4772057b-9c76-4215-a658-6a0916d2a844`  
**Milestone**: M1 Quality & Ergonomics Gate  
**Verdict**: **REQUEST_CHANGES**  

---

## 1. Observation

1. **Mobile Webview (390x844) Prompt Truncation**:
   - In `client/src/theme.css`, lines 907-930:
     ```css
     .prompt {
       display: flex;
       align-items: baseline;
       gap: 10px;
       min-width: 0;
       flex: 1;
     }
     .prompt-name {
       font-size: 30px;
       font-weight: 800;
       letter-spacing: 0.01em;
       white-space: nowrap;
       overflow: hidden;
       text-overflow: ellipsis;
     }
     ```
   - In `client/src/theme.css`, lines 1279-1288 (`@media (max-width: 700px)`): `.hud-top` has `flex-wrap: wrap;` but `.prompt` does NOT have `flex-basis: 100%` or `width: 100%`.
   - Live inspection run via `scripts/inspect-ergonomics.mjs` on viewport `390x844` returned:
     ```json
     "mobile390x844": {
       "promptBar": { "height": 54, "top": 790, "bottom": 844, "wrapped": false },
       "promptName": { "width": 7.78125, "height": 30 },
       "stats": { "width": 182.390625, "height": 32 },
       "menuBtn": { "width": 65.953125, "height": 35 },
       "sfxBtn": { "width": 41.859375, "height": 37 }
     }
     ```
   - Target name was `"California"`, but `.prompt-name` rendered with width `7.78px`, cutting off the text to `"FIND C"` (captured in `active_mobile_390x844.png`).

2. **Sub-44pt Tap Targets**:
   - In `client/src/theme.css`, lines 1045-1055:
     ```css
     .zoom-controls button {
       width: 40px;
       height: 40px;
       ...
     }
     ```
   - Live inspection metrics confirmed `zoomIn: { width: 40, height: 40 }`, `zoomOut: { width: 40, height: 40 }`, `zoomReset: { width: 40, height: 40 }`.
   - Menu button rendered `height: 35.0px`, Mute button rendered `41.86px x 37.0px`, and Seterra helper circles rendered `33.15px` diameter.
   - All are below the Apple HIG and WCAG 2.5.5 minimum touch standard of 44x44pt.

3. **Statically Anchored Region Label Pill (`.click-label`)**:
   - In `client/src/theme.css`, lines 229-236:
     ```css
     .click-label {
       position: absolute;
       top: 64px;
       left: 50%;
       transform: translateX(-50%);
       ...
     }
     ```
   - When any feature is clicked (e.g. Antarctica, South America, Oceania), the label pill displays at `top: 64px, left: 50%` directly over Scandinavia / Northern Europe, as observed in screenshots `04_solo_miss_flash.png`, `05_solo_hint_active.png`, and `06_solo_midgame.png`.

4. **Dormant Hint Banner (BUG-001)**:
   - In `client/src/ui/playScreen.ts`, line 48: `const hintChip = el("div", "hud-hint hidden");`
   - In `client/src/ui/playScreen.ts`, lines 96-141: `update(state: GameState)` never touches `hintChip`. It remains `.hidden` even when `state.hintActive === true`.

5. **Desktop & Compact Viewports & Gesture Robustness**:
   - Desktop 1280x720: Prompt bar at `y: 659px` successfully clears the top 60-80px Discord voice call chrome.
   - Mouse wheel zoom smoothly centers on cursor.
   - Drag threshold `DRAG_SLOP_PX = 4` prevents accidental guess dispatches during panning.
   - Lifting a finger during pinch-zoom smoothly transitions to single-finger drag with `moved: true` preserved, avoiding false clicks.

---

## 2. Logic Chain

1. **Step 1 (Mobile Usability)**: Observation 1 proves that on mobile portrait screens (390px width), the combined width of `.hud-stats` (182px), `.menu-btn` (66px), and `.sfx-btn` (42px) plus margins/paddings is 334px. Because `.prompt` is not forced to wrap (`flex-basis: 100%`), flexbox shrinks `.prompt-name` to 7.78px.
2. **Step 2 (Playability Impact)**: If a player cannot read the target name, they cannot play the game. In a Discord Activity primarily targeting users on mobile and desktop voice calls, this is a critical barrier to core gameplay.
3. **Step 3 (Ergonomic Standard Compliance)**: Observation 2 proves that four interactive touch controls fail the 44x44pt touch target standard, leading to tap fatigue and misclicks on mobile devices.
4. **Step 4 (Geographic Confusion)**: Observation 3 proves that `.click-label` appears at `top: 64px, left: 50%` regardless of click position, misleading users into associating southern landmass names with northern coordinates.
5. **Step 5 (Feature Incompleteness)**: Observation 4 proves that the designed hint guidance banner is completely broken in code.

---

## 3. Caveats

- **Device Diversity**: Testing was conducted using Playwright Core with Google Chrome on Windows 11 simulating mobile viewports (390x844, 400x800, 800x600, 1280x720). Physical capacitive touch on real iOS/Android devices may have subtle differences in tap precision.
- **Discord Desktop Embed vs Standalone**: In standalone browser mode, no top header chrome exists. The bottom HUD design is advantageous for Discord voice overlays, but on standalone browser desktop it leaves the top screen empty.

---

## 4. Conclusion

GeoRush features outstanding cartographic rendering, responsive Seterra-style heat tinting, and robust pointer gesture handling. However, due to:
1. **Critical Finding 1**: Complete illegibility of the prompt target name on mobile webviews (squashed to 7.78px width).
2. **Major Finding 2**: Touch target sizes violating 44x44pt accessibility standards.
3. **Major Finding 3**: Misleading static placement of `.click-label` pill over Scandinavia.
4. **Major Finding 4**: Dormant `.hud-hint` explanatory banner in `playScreen.ts`.

The formal review verdict is **REQUEST_CHANGES**.

---

## 5. Verification Method

To independently verify the observations:
1. **Prompt Truncation Verification**:
   Execute the inspection script:
   ```powershell
   node scripts/inspect-ergonomics.mjs
   ```
   Inspect `INSPECTION_RESULTS.mobile390x844.promptName.width` and view `active_mobile_390x844.png`.
2. **Tap Target Verification**:
   Inspect `theme.css` lines 1046-1047 (`.zoom-controls button { width: 40px; height: 40px; }`) and `mapView.ts` line 29 (`HELPER_CIRCLE_PX = 18`).
3. **Label Positioning Verification**:
   Inspect `theme.css` line 230 (`.click-label { position: absolute; top: 64px; left: 50%; }`).
4. **Hint Banner Verification**:
   Inspect `client/src/ui/playScreen.ts` lines 48 and 96-141. Confirm `hintChip` has no update bindings.

---

## Invalidation Conditions
This verdict is invalidated if:
- Fixes are committed to `theme.css` assigning `.prompt { flex-basis: 100%; width: 100%; }` under `@media (max-width: 700px)`.
- Control buttons are resized to minimum 44x44pt.
- `.click-label` is dynamically positioned near the click coordinates.
- `hintChip.classList.toggle("hidden", !state.hintActive)` is implemented in `playScreen.ts`.
