# GeoRush Ergonomics, Discord Activity Viewports & UX In-Depth Review

**Milestone**: M1 Review & Adversarial Quality Gate  
**Reviewer**: `teamwork_reviewer` (`reviewer_m1_2`)  
**Verdict**: **REQUEST_CHANGES**  
**Overall Risk Assessment**: **HIGH**  
**Review Scope**: Controls & Navigation, Map Interaction & Visual Clarity, Discord Activity Viewports (Desktop 1280x720, Compact Voice Panel 800x600, Mobile Webview 390x844), Apple HIG / WCAG Tap Targets, Safe-Area Inset Handling.

---

## 1. Executive Summary & Verdict

GeoRush demonstrates exceptional foundational engineering for a Discord Activity. Its bottom-docked prompt HUD layout brilliantly solves Discord's desktop voice header occlusion; its Seterra-inspired hit detection, offshore helper anchors, and multi-tier heat colorations faithfully reproduce the beloved geography trivia experience; and its Web Audio procedural synthesis and deterministic carry wheel deliver punchy social engagement.

However, an adversarial audit and live browser evaluation across real-world Discord Activity viewports revealed **one Critical game-breaking usability flaw**, **three Major ergonomic defects**, and **two Minor friction points** that prevent approval:
1. **[CRITICAL] Mobile Webview (390x844) Prompt Name Squeezed to Illegibility (7.78px)**: On portrait mobile screens, the flex layout does not wrap `.prompt` onto its own row. As a result, the target name is squashed down to ~7.8px width. In live testing on iPhone 13/14 viewport, the prompt `"FIND California"` was truncated to `"FIND C"`, leaving players completely unaware of what region they must identify.
2. **[MAJOR] Touch Tap Targets Fail Minimum Accessibility Standards (<44x44pt)**: Zoom buttons (`40x40px`), Menu button (`height: 35px`), Mute toggle (`41.86x37px`), and Seterra helper circles (`33.15px` diameter) all violate Apple Human Interface Guidelines and WCAG 2.5.5 minimum touch dimensions.
3. **[MAJOR] Misleading Top-Centered Label Pill (`.click-label`)**: The feedback pill displayed upon clicking any landmass is hardcoded to `position: absolute; top: 64px; left: 50%`. When a player clicks Antarctica or South America, the name appears directly over Scandinavia/Northern Europe, creating severe geographic confusion.
4. **[MAJOR] Dormant HUD Hint Explanatory Banner (`.hud-hint.hidden`)**: The explanatory banner explaining that a region has been outlined after 3 misses remains permanently hidden in `client/src/ui/playScreen.ts`.

Consequently, the formal verdict is **REQUEST_CHANGES**.

---

## 2. In-Depth Evaluation by Review Dimension

### Dimension A: Controls & Navigation

#### 1. Zoom Controls (+, −, ⌂)
- **Implementation**: Located in `client/src/ui/playScreen.ts` and styled in `client/src/theme.css` (lines 1033-1061).
- **Desktop Reachability**: Anchored at `right: 16px; bottom: calc(72px + env(safe-area-inset-bottom, 0px))`, immediately stacked above the prompt bar. This minimizes cursor movement between reading targets and manipulating zoom.
- **Factor Step**: Zoom In steps by factor `1.5`, Zoom Out steps by `1 / 1.5`, Reset View restores initial camera framing (`tweenView(initialCamera(), 0)`).
- **Ergonomic Deficiency**: Zoom button dimensions are explicitly set to `width: 40px; height: 40px;`. This falls short of Apple HIG's 44x44pt minimum touch target, increasing the likelihood of missed taps on touch screens.

#### 2. Mouse Wheel & Drag-to-Pan
- **Implementation**: In `client/src/map/mapView.ts` (`onWheel`, `onPointerDown`, `onPointerMove`, `onPointerUp`).
- **Focal Zoom**: Mouse wheel zooming dynamically anchors on the cursor location via `clientToView(event.clientX, event.clientY)`. The formula `Math.exp(-delta * WHEEL_SENSITIVITY)` provides smooth exponential zoom response without jarring jumps.
- **Drag Slop & Guess Disambiguation**: GeoRush uses a `DRAG_SLOP_PX = 4` threshold. If the pointer travels > 4px between `pointerdown` and `pointerup`, `drag.moved` is set to `true`. On `pointerup`, if `drag.moved` is true, the event is consumed as pan and discarded; if `!drag.moved`, it resolves as a valid guess click. This completely prevents accidental misclicks when the player intends to pan.
- **Pan Clamping**: `clampPan()` allows dragging at all zoom levels while keeping at least 25% of the canvas visible (`minVisible = 0.25`), preventing players from getting lost in open empty space.

#### 3. Touch Gestures & Mobile Ergonomics
- **Multi-Touch Pinch-to-Zoom**: Implemented via pointer tracking map `this.pointers`. When two touch pointers are active, `beginPinch()` anchors zoom at the touch midpoint, allowing simultaneous zoom and two-finger pan.
- **Pinch-to-Drag Hand-off**: When one finger lifts from a pinch gesture, the remaining pointer automatically inherits the drag state with `moved: true` (lines 867-882 of `mapView.ts`). This is a remarkable ergonomic detail that prevents accidental guess dispatches on finger lift.
- **Keyboard Fallbacks**: Keyboard shortcuts (`Arrow` keys for 60px panning, `+`/`-` for zoom, `Home` for reset) provide full accessibility for players without a mouse or touch screen.

---

### Dimension B: Map Interaction & Visual Clarity

#### 1. Seterra-Style Polygon Identification & Hit Detection
- **Visual Styling**:
  - Unclaimed landmasses: Slate blue-grey (`--map-fill: #66738c`) with dark contrast borders (`stroke: #23272a; stroke-width: 0.7`).
  - Ocean background: Discord dark (`#23272a`), creating strong figure-ground contrast.
  - Hover state: Accent lavender (`--map-hover: #8ea1e1`), giving immediate hover confirmation on desktop.
- **Seterra Heat Tinting**:
  Found regions correctly encode error history in lightness and hue:
  - Clean (0 misses): Emerald green (`fill: #248046; stroke: #57cf87`).
  - Warm (1-2 misses): Amber / olive (`fill: #8f7d2c; stroke: #d9b545`).
  - Hard (3+ misses): Terracotta red (`fill: #a34f42; stroke: #ef8264`).
  Because borders share the heat tier color with screen-constant stroke width (`vector-effect: non-scaling-stroke`), the tier remains easily distinguishable even when covered by player avatar badges.

#### 2. Offshore Helper Circles & Micro-Region Halos
- **Micro-Region Halos**:
  - In `mapView.ts`, features with minimum dimension `< 26 units` receive an invisible fat-stroke halo (`.hit-area`) with `stroke-width: (26 - minDim) * 2 + 8`, capped at `HALO_MAX_SCREEN_PX = 90`.
  - Micro-islands are additionally drawn enlarged around their centroid (`enlargeTransformForBounds`, scaling up to `4x`).
- **Offshore Helper Anchors**:
  - Packs specify helper coordinates for tiny enclaves and islands (e.g., Rhode Island, Delaware, DC in US States; Malta, Andorra, Liechtenstein, Monaco, Vatican in Europe).
  - Translucent circles (`r = 18 / (scale * k)`) float in adjacent waters connected by leader lines (`.helper-line`) pointing to the feature centroid.
  - **Ergonomic Flaw**: Helper circles render at ~33.15px diameter on screen (`results.helpersEurope.firstCircle.width = 33.15px`), failing the 44x44pt touch standard.

#### 3. Hit Flashes, Hint Outlines & Text Readability
- **Correct Hit Flash**: Green pop animation (`region-pop` 360ms) + 660Hz->880Hz sine chime + ticker notification.
- **Miss Flash**: Red shake animation (`region-shake` 480ms) + `#d83c3e` fill + 150Hz buzz + red ticker attribution.
- **Hint Outline**:
  - After 3 misses on a target, the region path receives `.region.hint` (`stroke: var(--accent-light); stroke-dasharray: 7 5; animation: hint-pulse 1.4s infinite;`).
  - Tiny regions receive `.hint-ring` and camera auto-zooms to the feature.
  - **Defect (BUG-001)**: The text chip `div.hud-hint` ("Tough one? The answer is outlined on the map.") is hardcoded with `.hidden` and never revealed.
- **Readability**:
  - Prompt name: 30px ultra-bold white (`#ffffff`) on blurred dark surface (`color-mix(in srgb, var(--surface) 88%, transparent)`).
  - Ticker rows: Dark pill background (`rgb(35 39 42 / 0.82)`) with high-contrast text.
  - Peer cursors: Dark 3px outline (`paint-order: stroke`) ensures cursor names are readable over oceans, dark landmasses, and bright green found regions.

---

### Dimension C: Discord Activity Viewport Ergonomics

#### 1. Desktop Discord Activity (1280x720, 16:9)
- **Top Chrome Clearance**: In Discord's desktop client, voice channel header chrome occupies the top 60-80px. Placing the GeoRush prompt bar at the bottom (`.hud-top` with `margin-top: auto`) completely avoids occlusion.
- **Layout Breathing Room**: A 6% margin (`viewMarginX = 0.06 * width`) ensures coastal regions (e.g., Alaska, Kamchatka, New Zealand) never press directly against the viewport borders.
- **Verdict**: Outstanding desktop ergonomics.

#### 2. Compact Voice Panel (800x600, 4:3)
- **Aspect Ratio Adaptation**: In compact voice docked panels, 16:9 and 2:1 world projections are letterboxed top and bottom by clean `#23272a` bands.
- **Prompt Fit**: On 800px width, prompt name (`width: 195px`), stats (`width: 182px`), Menu button (`width: 66px`), and Mute button (`width: 42px`) fit comfortably on a single line (`promptBar.height = 61px`).
- **Victory Screen**: The 3-column `.stat-grid` fits within the panel height without triggering scrollbars (`compactStatsOverflow = false`).
- **Verdict**: Solid compact voice panel presentation.

#### 3. Mobile Webview (390x844, 9:19.5 — iPhone 13/14)
- **Auto-Scaling Algorithm**:
  $$\text{fill} = \min\left(1 + \left(\frac{H_{\text{contain}}}{W_{\text{contain}}} - 1\right) \times 0.7, \; 1.8\right)$$
  Calculates `k = 1.8` on 390x844, preventing the map from shrinking into a microscopic horizontal strip.
- **[CRITICAL DEFECT] Prompt Squeezing / Word Truncation**:
  - Total container width is `390px`.
  - `.hud-stats` (`182.4px`), `.menu-btn` (`66.0px`), and `.sfx-btn` (`41.9px`) are all marked `flex-shrink: 0`.
  - Together with padding and gaps (`20px + 24px`), fixed controls occupy **334.3px**.
  - This leaves only **55.7px** for `.prompt`.
  - Inside `.prompt`, `.prompt-label` ("FIND") takes 40px and gap takes 10px.
  - As a result, `.prompt-name` is constrained to **7.78px width**!
  - In our live inspection of "California", the target rendered as `"FIND C"` (only the vertical stem of the "C" was visible).
  - On longer state/country names, the target is 100% illegible.
- **Peripheral Cropping Trade-Off**:
  At `k = 1.8`, peripheral landmasses (Antarctica, Greenland, Alaska) are cropped off-screen. While pan allows reaching them, players receive zero visual cues indicating that features exist off-screen.
- **Safe Area Inset Compliance**:
  - Bottom padding utilizes `calc(8px + env(safe-area-inset-bottom, 0px))` and `--hud-clear-bottom: calc(60px + env(safe-area-inset-bottom, 0px))`.
  - Prevents overlap with iOS home indicators.

---

## 3. Findings Register

### [Critical] Finding 1: Mobile Webview Prompt Name Squashing (7.78px Width)
- **What**: The target region name in the bottom HUD is squeezed into an unreadable 7.8px sliver on mobile viewports (390px width and narrower).
- **Where**: `client/src/theme.css`, lines 907-930 (`.prompt`, `.prompt-name`) and lines 1279-1297 (`@media (max-width: 700px)`).
- **Why**: In `.hud-top`, `.prompt` has `flex: 1; min-width: 0;` while its siblings (`.hud-stats`, `.menu-btn`, `.sfx-btn`) have `flex-shrink: 0`, requiring 334px. Even though `.hud-top` has `flex-wrap: wrap`, `.prompt` does not have `flex-basis: 100%`, so flexbox refuses to wrap it onto its own line.
- **Live Evidence**: Verified during live headless Chrome run on 390x844: `targetText: 'California'`, `promptNameWidth: 7.78px`, `promptWidth: 55.8px`. Rendered screenshot `active_mobile_390x844.png` displays `"FIND 1"` / `"FIND C"`.
- **Suggestion**: Under `@media (max-width: 700px)`, assign `.prompt { flex-basis: 100%; width: 100%; margin-bottom: 4px; }`. This cleanly places the prompt name on the top row and wraps stats, menu, and mute buttons to the row below.

---

### [Major] Finding 2: Sub-44pt Tap Targets on Mobile Controls
- **What**: Core interactive touch targets on the game screen fail Apple HIG (44x44pt) and WCAG 2.5.5 minimum dimensions.
- **Where**:
  - `client/src/theme.css`: Zoom control buttons `lines 1046-1047` (`width: 40px; height: 40px;`).
  - `client/src/theme.css`: Menu button `line 609` (`padding: 8px 14px;` -> rendered height `35.0px`).
  - `client/src/theme.css`: SFX button `line 620` (`padding: 8px 10px;` -> rendered `41.86px x 37.0px`).
  - `client/src/map/mapView.ts`: Helper circles `line 29` (`HELPER_CIRCLE_PX = 18` -> rendered diameter `33.15px`).
- **Why**: Small tap targets lead to tap fatigue and misclicks, particularly on mobile touchscreens during fast-paced voice chat gaming.
- **Suggestion**:
  - Increase `.zoom-controls button` to `width: 44px; height: 44px;`.
  - Increase button vertical padding or set `min-height: 44px; min-width: 44px;` on `.btn-ghost.menu-btn` and `.btn-ghost.sfx-btn`.
  - Increase `HELPER_CIRCLE_PX` from `18` to `22` (rendering ~44px on screen).

---

### [Major] Finding 3: Misleading Static Centering of Region Label Pill (`.click-label`)
- **What**: The label pill that reveals the clicked region's name is anchored to a fixed viewport coordinate (`top: 64px; left: 50%`) rather than appearing over or near the clicked landmass.
- **Where**: `client/src/theme.css`, lines 229-236 (`.click-label`), and `client/src/main.ts`, line 622.
- **Why**: When a player clicks a southern feature (e.g., Antarctica, Australia, South America), the label appears at the top center of the screen over Scandinavia/Northern Europe. Players instinctively assume the pill points to the landmass immediately beneath it, leading to incorrect geography associations.
- **Suggestion**: Position `.click-label` dynamically using the client coordinates of the click event (`clientX, clientY`) with a vertical offset (`transform: translate(-50%, -120%)`), or anchor it to the SVG centroid of the clicked feature.

---

### [Major] Finding 4: Dormant HUD Hint Explanatory Banner (`.hud-hint.hidden`)
- **What**: The explanatory banner informing players that a target has been outlined on the map after 3 misses remains permanently hidden.
- **Where**: `client/src/ui/playScreen.ts`, lines 48-49 and lines 96-141.
- **Why**: `hintChip` is appended with class `hud-hint hidden`, but is never referenced or updated in `playScreen.ts`'s `update(state)` routine.
- **Suggestion**: In `playScreen.ts`, add `hintChip.classList.toggle("hidden", !state.hintActive);` inside `update()`.

---

### [Minor] Finding 5: Peripheral Cropping on Mobile 1.8x Auto-Zoom Without Off-Screen Indicators
- **What**: In tall portrait viewports (9:19.5), 1.8x auto-zoom crops northern and southern peripheral regions (e.g. Antarctica) outside the screen without visual indication that content exists outside the view.
- **Where**: `client/src/map/mapView.ts`, lines 513-518 (`initialCamera()`).
- **Why**: Players on mobile who do not realize the map is auto-zoomed may believe peripheral regions are missing from the map pack.
- **Suggestion**: Add a subtle edge pulse or mini pan compass indicator when the initial view scale exceeds 1.2x.

---

### [Minor] Finding 6: Solo Practice Instantiates Carry Wheel in DOM
- **What**: The multiplayer "Who Carried" wheel container is mounted in the victory screen DOM during solo practice runs, relying entirely on `.hidden`.
- **Where**: `client/src/ui/victoryScreen.ts`, line 34.
- **Why**: Dead DOM elements introduce minor clutter and memory overhead.
- **Suggestion**: Conditionally mount the carry wheel container only when `state.players.length > 1`.

---

## 4. Adversarial Challenge & Stress Test Report

### Challenge 1: The "Small Phone Target Blindness" Attack
- **Assumption Challenged**: The UI assumes that flex-wrapping on `.hud-top` guarantees prompt visibility on mobile devices.
- **Attack Scenario**: Player launches GeoRush inside Discord Mobile on an iPhone 13 (390x844) or Google Pixel (412x915). Pack is US States or World Countries. Target is "Democratic Republic of the Congo" or "California".
- **Stress Test Result**: **FAIL**. Target text was squashed to 7.78px width (`active_mobile_390x844.png`). Player cannot see what country to find and cannot play the game without guessing blindly.

### Challenge 2: Rapid Drag vs. Click Race Condition
- **Assumption Challenged**: Rapid touch interactions might mistake a quick pan flick for an accidental guess click on a wrong country.
- **Attack Scenario**: Fast pan swipe (> 4px pointer movement within 40ms).
- **Stress Test Result**: **PASS**. `DRAG_SLOP_PX = 4` cleanly sets `drag.moved = true`. On pointer up, the guess handler is suppressed.

### Challenge 3: Extreme Multi-Touch Pinch Inversion
- **Assumption Challenged**: Lifting one finger during a pinch-zoom could cause the remaining finger to register a false click or cause a camera teleport.
- **Attack Scenario**: Two fingers pinch out, Finger 1 lifts while Finger 2 remains in contact with the screen.
- **Stress Test Result**: **PASS**. Code smoothly transitions to single-finger drag with `moved: true` preserved (lines 867-882 of `mapView.ts`). Zero false clicks or camera jumps.

### Challenge 4: Desktop Chrome Occlusion Stress Test
- **Assumption Challenged**: Does Discord's voice call overlay ever occlude GeoRush HUD elements at 1280x720?
- **Attack Scenario**: Simulate Discord overlay bar occupying `y: 0` to `y: 80px`.
- **Stress Test Result**: **PASS**. GeoRush bottom-docks all active interactive controls (`.hud-top` at `y: 659px`, zoom controls at `y: 516px`). Only the secondary ticker rows occupy top-left (`y: 10px`), where they are non-interactive and expendable.

---

## 5. Verified Claims & Test Matrix

| Claim / Requirement | Verification Method | Status | Notes |
| :--- | :--- | :--- | :--- |
| **All Unit Tests Pass** | `npm test` | **PASS** | 44/44 tests pass in 221ms |
| **Zoom Button Functionality** | Playwright live click | **PASS** | Scale steps from 1.03 -> 1.55 -> 1.03 -> reset |
| **Mouse Wheel Zoom Anchoring** | Wheel event dispatch | **PASS** | Anchored on cursor coordinates |
| **Micro-region Click Halos** | DOM inspection | **PASS** | `stroke-width` expanded on features `< 26 units` |
| **Seterra Heat Tinting** | Playwright miss test | **PASS** | Green (0 misses), Amber (1-2), Red (3+) |
| **Discord Desktop Chrome Avoidance** | Viewport measurement | **PASS** | Prompt bar docked at `y = 659px` (1280x720) |
| **Mobile 44x44pt Tap Targets** | Computed geometry | **FAIL** | Zoom (40x40), Menu (35px), Mute (41x37), Helper (33px) |
| **Mobile Prompt Legibility** | Headless Chrome 390x844 | **FAIL** | Target squashed to 7.78px width |
| **HUD Hint Banner Display** | Class & visibility query | **FAIL** | `.hud-hint` remains `.hidden` |
| **Click Label Pill Positioning** | Coordinate inspection | **FAIL** | Statically fixed at `top: 64px, left: 50%` |

---

## 6. Coverage Gaps & Unexplored Areas

- **Unexplored Area 1: Ultra-compact Smartwatch / Embeds (<320px width)**: Risk: Low. Discord Activity minimum supported client width is 360px.
- **Unexplored Area 2: Android Physical Back Button / Gesture Navigation**: Risk: Medium. Discord embedded webviews on Android sometimes fire window popstate when swiping back. Recommended for post-M1 QA.

---

## 7. Actionable Recommendations for Development Team

1. **Fix Mobile Flexbox Wrapping (Priority: Immediate)**:
   In `client/src/theme.css`:
   ```css
   @media (max-width: 700px) {
     .prompt {
       flex-basis: 100%;
       width: 100%;
       margin-bottom: 6px;
     }
   }
   ```
2. **Expand Tap Targets to Minimum 44x44pt (Priority: High)**:
   - Update `.zoom-controls button` to `width: 44px; height: 44px;`.
   - Update `.menu-btn` and `.sfx-btn` to `min-height: 44px; min-width: 44px;`.
   - Update `HELPER_CIRCLE_PX` in `mapView.ts` to `22` (or set `minDim = 44`).
3. **Anchor `.click-label` to Interaction Coordinates (Priority: High)**:
   Move `.click-label` dynamically to the click position or region centroid rather than fixing it to `top: 64px; left: 50%`.
4. **Unhide `.hud-hint` Banner on 3 Misses (Priority: High)**:
   In `client/src/ui/playScreen.ts`, add `hintChip.classList.toggle("hidden", !state.hintActive)` in `update()`.
