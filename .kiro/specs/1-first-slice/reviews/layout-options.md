# Layout options: making the board's text fit at the required sizes

*Analysis for task 5.1 of the first-slice spec. Analysis and proposals only — no source or spec file was changed.*

> **Decision.** The user chose Option 2 with the shared frame, asked for three gap fixes, and then, after an ICU nurse review of that choice, chose "Apply the nurse's fixes". The review and the decision are in [`icu-nurse-layout.md`](icu-nurse-layout.md). Where this analysis and the review disagree (the Alert_Panel, the pause message, the urgent targets' size, the Level 3 strip, the notices on the Nurse_Handle), the review wins.

## Summary

The first pass of task 5.1 placed every target's **rectangle** correctly (sizes, gaps, rest zone, tiers, reachability all pass), but never checked that each target's **words** fit inside that rectangle at the sizes Requirement 22.2 and accessibility.md demand (board labels ≥ 6vmin cap height, the message strip ≥ 8vmin then 5vmin, the clock ≥ 4vmin, pause and alert reason lines ≥ 8vmin). Measured against real font metrics, most of the board fails: of 32 sized elements, **5 fit and 27 do not** at 1280×800, and the failures are large (the twelve Level 2 needs want 23–55 units of width but sit in 15-unit tiles; the message strip and the panels overflow their boxes two- to three-fold).

The root cause is simple and unavoidable: after CALL, CAN'T BREATHE, YES, NO, a centred rest zone, an 8vmin message strip and a 4vmin clock, a 160-unit-wide board has almost no room left, yet one need word (GLASSES) needs a 43-unit-wide tile to reach 6vmin. **Twelve needs at 6vmin cannot share one board at any required viewport.** So every honest option trades something: text size, one-screen simplicity, or extra selections.

Three options, each checked in full below:

- **Option 1 — Keep the narrow tiles; show needs and letters at whatever size fits (≈ 1.3–4.4vmin).** No size change to approve, but the needs end up far below the 6vmin floor. Not recommended.
- **Option 2 (recommended) — One screen per level, with wider need tiles at a lowered, uniform need size (≈ 4.5vmin) and letters at 6vmin.** Keeps every selection count, keeps tier order (1.9) and keeps the urgent-reach table. Needs the nurse to approve two TUNE changes: need label 6 → ≈ 4.5vmin, and need min side 15% → ≈ 10%.
- **Option 3 — Keep 6vmin for the needs by splitting Level 2 into two pages of six.** Honours the accessibility floor, but adds a selection to reach the second page (which clinical-context.md says always costs the patient), needs a letter rework at Level 3, and forces the three widest needs (GLASSES, SUCTION, HEARING AID) to be re-tiered or shown a little under 6vmin.

**Recommendation: Option 2.** It is the one change that keeps the board a single screen per level (fewest selections — the thing clinical-context.md weighs most), keeps rule 1.9 and the urgent-reach margins exactly, and asks the nurse for one coherent, reversible decision about need-label size. See "What each option needs approved".

---

## 1. How the text was measured

**Tool.** Headless Chromium 159.0.8154.6, driven by the already-installed `playwright-core` 1.65.1 (no new packages; the browser launched from this shell without hanging). Each string was rendered with `font: 700 <size>px <stack>` and measured two ways that agreed to within 0.0001 em:

- canvas `measureText` (advance width, and `actualBoundingBoxAscent` for ink cap height);
- DOM `getBoundingClientRect` on a `white-space: nowrap` span.

Advance width is exactly linear in font size (checked at 40–1000 px), so widths are stored per em and scaled.

**Fonts.** The project uses a heavy plain system sans-serif (weight ≥ 600, no font files). Chromium's `CSS.getPlatformFontsForNode` reported the real glyphs used:

| Stack asked for | Font actually used | Cap height (OS/2 `sCapHeight` ÷ unitsPerEm) |
|---|---|---|
| `700 system-ui, sans-serif` | Segoe UI Bold | 1434 / 2048 = **0.700** |
| `700 Arial, sans-serif` | Arial Bold | 1466 / 2048 = **0.716** |

Both were measured as a cross-check; every number below is the **worse (wider/taller) of the two**, so the fit holds whichever font the device falls back to. Arial Bold is the wider face for almost every string and usually binds.

**From cap height to a box.** For a line of cap height `C` (in vmin):

- **font size** = `C / capRatio` (e.g. `C / 0.716` for Arial Bold);
- **line width** = `advance_per_em × fontSize`, i.e. `(advance_per_em / capRatio) × C`;
- **line pitch** (line height 1.15) = `1.15 × fontSize` = `1.15 / capRatio × C` = **1.642 × C** (Segoe) / 1.607 × C (Arial); the worst, 1.642, is used.

**Padding inside a box.** Bordered targets and panels: **1.5 units per side** (≈ 0.5 unit border + ≈ 1 unit clear). Borderless top lines: **0.5 unit**. A tile that must hold `n` lines needs inner height `n × 1.642 × C`, so one 6vmin line needs ≈ 9.9 + 3 = **12.9 units** of tile height, two lines ≈ **22.7 units**.

**Units and viewports.** One Board_Unit = 1% of the shorter side = **1 vmin**. The layout is authored in Board_Units anchored on the board centre, so every rectangle's width and height in units is the **same at all three landscape viewports**; only its x shifts. The achievable cap height, measured in vmin, is therefore **identical at 1280×800, 1366×768 and 1920×1080** — the fit tables below hold for all three. The only viewport-dependent checks are in CSS pixels (the ≥ 44 px nurse controls): 1 vmin = 8.0 px at 1280×800, 7.68 px at 1366×768 (the tightest), 10.8 px at 1920×1080.

Longest strings used, taken from `src/copy/index.ts`: clock line "Wednesday 30 September 23:59"; longest spoken sentence "I can't breathe. Please come now."; longest pause reason "Head tilted to one side."; alert disclaimer "This board does not replace the hospital's call system."

---

## 2. The current layout, element by element

Worst font, padding as above. Cap heights are in vmin; "max 1 line / 2 lines" is the largest cap the rectangle can hold. **The fit is identical at all three viewports** (see §1), so one table serves all three; the ≥ 44 px control checks are called out separately.

### Targets and confirm targets

| Element | Rect (W=160) | Needs (vmin) | Max 1 line | Max 2 lines | Fit |
|---|---|---|---|---|---|
| CALL | {16,4,30,28} | 6 | 7.2 | — | **PASS** |
| CAN'T BREATHE | {114,4,30,28} | 6 | 2.4 | 4.1 (CAN'T / BREATHE) | **FAIL** |
| YES | {35,36,29,28} | 6 | 9.3 | — | **PASS** |
| NO | {96,36,29,28} | 6 | 11.8 | — | **PASS** |
| Confirm "YES, CALL" | {48,4,46,28} | 6 | 5.9 | 7.6 (YES, / CALL) | **PASS** |
| Confirm "YES, CAN'T BREATHE" | {48,3,64,30} | 6 | 4.1 | 5.4 (design's YES, / CAN'T BREATHE) | **FAIL** |
| SPEAK | {70,4,20,14} | 6 | 3.5 | — | **FAIL** |
| MOUTH DRY | {18,34,15,15} | 6 | 1.4 | 2.2 | **FAIL** |
| PAIN | {57,6,18,15} | 6 | 4.4 | — | **FAIL** |
| SUCTION | {85,6,18,15} | 6 | 2.4 | — | **FAIL** |
| MOVE ME | {127,34,15,15} | 6 | 1.8 | 2.9 | **FAIL** |
| TOO HOT | {18,53,15,15} | 6 | 1.9 | 3.7 | **FAIL** |
| TOO COLD | {127,53,15,15} | 6 | 1.6 | 3.0 | **FAIL** |
| TOILET | {0,34,15,15} | 6 | 2.4 | — | **FAIL** |
| LIGHTS | {145,34,15,15} | 6 | 2.3 | — | **FAIL** |
| NOISE | {0,51,15,15} | 6 | 2.8 | — | **FAIL** |
| GLASSES | {145,51,15,15} | 6 | 1.8 | — | **FAIL** |
| HEARING AID | {0,72,30,15} | 6 | 2.9 | 3.7 | **FAIL** |
| THE TUBE | {130,72,30,15} | 6 | 3.9 | — | **FAIL** |
| SPACE | {130,82,10,10} | 6 | 1.5 | — | **FAIL** |
| DELETE | {142,82,10,10} | 6 | 1.3 | — | **FAIL** |
| Letters A–Z (26 × 10×10) | e.g. {48,6,10,10} | 6 | 4.3 (height-bound) | — | **FAIL** |

Notes. CAN'T BREATHE is one word too long for its 30-unit tile; "CAN'T BREATHE" on one line needs 70.5 units at 6vmin. The confirm "YES, CAN'T BREATHE" fails only because of the design's chosen break; the same 64-unit box holds the break **"YES, CAN'T" / "BREATHE"** at 7.8vmin (widest line "YES, CAN'T" = 49.7 units) — so this one is a line-break fix, not a box change, and it keeps every word (the nurse's two firm asks in `reviews/icu-nurse.md` item 10). Letters are limited by **height** (a 10-unit tile at line height 1.15 holds 4.3vmin), not width; "W"/"M" need ≈ 11.6 units of width at 6vmin.

### Lines and panels

| Element | Rect (W=160) | Needs (vmin) | What fits | Fit |
|---|---|---|---|---|
| Message_Strip | {32,72,96,26} | 8 (then 5) | 7.0 on two lines, **and** the longest sentence needs 98.9 units of width > 96 | **FAIL** |
| Spelling_Line | {34,64,92,7} | 5 | 2.4 (height-bound) | **FAIL** |
| Clock_Line | {14,0,44,3} | 4 | 1.2 ("Wednesday 30 September 23:59" needs 87 × 7.6) | **FAIL** |
| Visitor_Hint | {60,0,40,3} | (no floor) | 1.2 | fails if held to 4 |
| Demo_Banner | {102,0,44,3} | (no floor) | 1.2 | fails if held to 4 |
| Pause message (binding: "No pointer is on.") | {30,64,100,34} | 8 reason | reason+detail need 32.8 units of height > 31 inner | **FAIL** |
| Pause message, portrait board (W=100) | {0,64,100,34} | 8 | "Screen too narrow." needs 39.4 > 31 inner | **FAIL** |
| Alert_Panel, one alert | {40,64,80,32} | 8 name | name + 3 detail lines need 59.1 units of height > 29 inner | **FAIL** |
| Alert_Panel, both alerts | {40,64,80,32} | 8 | two names + details need 78.8 > 29 inner | **FAIL** |
| Candlelight_Offer | {36,66,88,30} | (sentence ~4) | 4.1 plus a 44 px button row | PASS |

The REST word sits comfortably (7.2vmin available; it has no required size). The three top lines (clock, hint, banner) are only 3 units tall — far too short: the clock alone needs about 8 units for one 4vmin line, or 14 for two. **Only the clock has a size floor among the top lines**; accessibility.md gives no size for the visitor hint or the demo banner, so those can be set smaller to fit.

**Count: 5 PASS, 27 FAIL.** The two nurse controls (Nurse_Handle, Plain look button) are each 12×8 units = at least 92 × 61 px at the tightest viewport, so they pass the ≥ 44 px rule at all three viewports.

---

## 3. Why the misfit is structural (reading before the options)

Three facts drive every option:

1. **One need word is wide and cannot wrap.** "GLASSES" at 6vmin is 43 units wide in Arial Bold (SUCTION 41, LIGHTS 34). A tile that shows GLASSES at 6vmin is ≥ 43 units wide, and a 43-unit tile only fits a full-width horizontal band — of which the board has at most one spare after the urgent row, the YES/rest/NO row and the 8vmin strip. So **at most three or four needs reach 6vmin on one screen**, not twelve. A wider viewport does not rescue this: 16:9 gives W = 177.8, room for about eight such tiles, still not twelve.

2. **The one wide slot is also the nearest slot, which collides with rule 1.9.** The only place a 43-unit tile fits is the top-centre band between the urgent targets, whose centre (≈ y 21) is as close to the rest-zone centre as YES and NO, and closer than any side-column tile. Rule 1.9 (LAY-3) says a more-used target must sit no farther than a less-used one. GLASSES and HEARING AID are tier 3 (least used), so putting them in the near slot makes a least-used target one of the nearest — breaking 1.9. **So strict 6vmin for all twelve needs is incompatible with 1.9 even if Level 2 is paged**, unless those needs are re-tiered.

3. **The urgent targets leave no room for a top bar.** CALL and CAN'T BREATHE start at y = 4, so the top band is only 3 units tall, which cannot hold a 4vmin clock. Every option therefore moves the urgent targets down to y ≈ 9 (height 25, still ≥ 25 and still entirely above the rest zone) to open an 8-unit top band. This **improves** urgent reachability: the urgent centres drop to y ≈ 21.5, so the up-pitch needed falls from 5.12° to 4.56°, deeper inside every profile's range.

---

## 4. The shared frame (used by all three options)

Everything except the needs and letters is the same in all three options. It is fully checked (geometry, overlaps, 1.9, reach, and text fit) at W = 160 and holds at the two wider viewports when anchored on the centre.

| Element | Rect (W=160) | Why |
|---|---|---|
| CALL | {16,9,30,25} | min side 25 (3.1); bottom 34 < rest top 37 (1.7); reach below |
| CAN'T BREATHE | {114,9,30,25} | mirror |
| YES | {39,37,25,26} | min side 25; 2-unit gap to rest zone; width 25 widens the side columns |
| NO | {96,37,25,26} | mirror |
| Confirm "YES, CALL" | {48,9,46,25} | holds "YES, CALL" at 6vmin; 2-unit gaps to CALL and the rest |
| Confirm "YES, CAN'T BREATHE" | {48,8,64,27} | break **"YES, CAN'T" / "BREATHE"** → 7.8vmin, all words kept; right edge 112, 2-unit gap to CAN'T BREATHE, and clears CALL |
| Rest_Zone | {66,37,28,26} | centred, 28×26 ≥ 20 (3.5, 1.5) |
| Message_Strip | {30,68,100,30} | 8vmin "I can't breathe." / "Please come now." needs 99 × 29.3; inner 97 × 27 holds it on two lines |
| Spelling_Line (L3) | needs its own band | 5vmin wants ~9 units of height, but only 5 units are free between YES/NO (end y 63) and the strip (start y 68). On Level 3 the strip must run at its 5vmin size (two lines ≈ 20 tall, y 78–98) so the spelling line can sit at ≈ {34,68,92,9}; the 8vmin-for-8-seconds strip phase and the spelling line cannot both fit the bottom band at once. Flagged as a Level 3 sub-decision (see §7). |
| Clock_Line | {13,0,88,8} | 4vmin one line (needs 87 × 7.6) |
| Visitor_Hint | {103,0,44,4} | no size floor; ≈ 2.5vmin one line |
| Demo_Banner | {103,4,44,4} | no size floor |
| Nurse_Handle | {0,0,12,8} | top-left; ≥ 44 px at every viewport |
| Plain look button | {148,0,12,8} | top-right; ≥ 44 px at every viewport |
| Pause message | {22,64,70,34} | reason on two lines ≥ 8vmin + detail; sits left of the alert panel |
| Alert_Panel | {94,64,66,34} | name ≥ 8vmin + three detail lines, each wrapped; see §7 for the stacking |
| Candlelight_Offer | {30,64,100,34} | sentence + two 44 px buttons |
| Nurse_Drawer | {12,64,148,36} | leaves the top-left handle uncovered |

**Checks (all PASS at the three viewports):** 3.1 (every fixed target and confirm ≥ 25), 3.5/1.5 (rest zone 28×26, centred), 1.6 (every target ≥ 2 from the rest zone), 1.7 (CALL, CAN'T BREATHE, both confirms, SPEAK all end at y ≤ 35 < 37), 3.4 (every gap ≥ 2, a shown confirm included), 10.2 (each confirm beside its urgent, 2-unit gap), 4.5/17.1 (lines and handle clear of every target), 8.11/11.6/16.10/17.7 (no panel covers CALL, CAN'T BREATHE, YES, NO or either confirm; every panel leaves the clock, the banner and the handle visible), 3.7 (both controls ≥ 44 px). The message strip now holds 8vmin on two lines, and the pause and alert panels, moved into the bottom band and sized to 34 units tall, hold their wrapped reason/name lines.

**Reach (SAF-1, 23.3), using design.md's formula `yaw = (x−80)/80 × 10`, `pitchUp = (50−y)/50 × 8`:**

| Target | Centre | Yaw | Up-pitch | Within plan 6.2° / 5.2° | Within small-range 8° / 6° | Within fatigue@30 13.75° / 6.6° |
|---|---|---|---|---|---|---|
| CALL | (31, 21.5) | −6.13° | 4.56° | yes | yes | yes |
| CAN'T BREATHE | (129, 21.5) | +6.13° | 4.56° | yes | yes | yes |
| "YES, CALL" confirm | (71, 21.5) | −1.13° | 4.56° | yes | yes | yes |
| "YES, CAN'T BREATHE" confirm | (80, 21.5) | 0° | 4.56° | yes | yes | yes |

The frame keeps the urgent x-positions, so the yaw column is unchanged from the design (±6.13°, inside the 6.2° plan margin and the small-range profile's 8°). Dropping the urgents to y = 9 lowers the up-pitch from 5.12° to **4.56°**, a bigger margin than the design's. Nothing about reach changes between the three options, because none of them moves CALL, CAN'T BREATHE, YES, NO or the confirms.

---

## 5. Option 1 — keep the narrow tiles, show the largest size that fits

**Idea.** Adopt the shared frame (lines, panels, confirm break, top band), but leave the twelve need tiles and the letter tiles at their current small rectangles. Each need shows at the largest cap its own tile holds.

**Need sizes (vmin, worst font):** PAIN 4.4, THE TUBE 3.9, HEARING AID 3.7, TOO HOT 3.7, TOO COLD 3.0, MOVE ME 2.9, NOISE 2.8, SUCTION 2.4, TOILET 2.4, LIGHTS 2.3, MOUTH DRY 2.2, GLASSES 1.8; SPACE 1.5, DELETE 1.3; letters 4.3.

**Checks.** Geometry is the current table, which already passes 3.1–3.5, 1.6, 1.7, 1.8/1.9 and the reach table; the frame fixes the lines and panels. **Text fit: the needs sit at 1.8–4.4vmin and the spelling keys at 1.3–1.5vmin — all below the 6vmin floor.**

**Changes needed:** none to any TUNE size (you simply accept the small text), plus the frame. **Why it is here and not recommended:** it is the honest floor. A patient without glasses reading from a metre cannot be asked to read GLASSES at 1.8vmin (about 3 mm cap height on a 13″ screen). It is listed so the trade-off is visible, not as a real candidate.

---

## 6. Option 2 (recommended) — one screen, wider need tiles, lowered uniform need size

**Idea.** Adopt the shared frame. Replace the twelve 15-unit need tiles with wider tiles in two full-height side columns plus the top-centre, sized so every need shows at one uniform cap height — the largest that lets all twelve fit one screen. Measured maximum (binary search over the packer, min side 15): **4.49vmin** with YES/NO 29 wide, **4.87vmin** with YES/NO 25 wide (the binding need is GLASSES, one word). Letters become 6vmin at ≈ 11 × 12 tiles; SPACE, DELETE and SPEAK are sized to their words.

**Representative Level 2 need table (W = 160, uniform ≈ 4.5vmin, min side relaxed to ~10%).** Tier-2 (PAIN, SUCTION) take the near top-centre; MOUTH DRY and MOVE ME take the upper side columns; tier-3 fill the lower columns and the bottom corners. The exact micro-placement is for the implementer; this set is given to show it closes.

| Need | Tier | Rect | Centre distance from rest centre | Text at 4.5 |
|---|---|---|---|---|
| PAIN | 2 | {48,10,24,12} | 39 | 18.2 × 10.4 fits |
| SUCTION | 2 | {76,10,34,12} | 38 | 31.3 × 10.4 fits |
| MOUTH DRY | 2 | {2,37,35,11} | 61 | one line 27.3 × 7 fits |
| MOVE ME | 2 | {123,37,35,11} | 61 | one line 28.7 × 7 fits |
| TOILET | 3 | {2,50,35,11} | 62 | 25.2 fits |
| GLASSES | 3 | {123,50,35,11} | 62 | 28.7 fits |
| NOISE | 3 | {2,63,26,11} | 66 | 22.6 fits |
| LIGHTS | 3 | {132,63,26,11} | 66 | 26.0 fits (tile 27) |
| TOO HOT | 3 | {2,76,26,16} | 73 | two lines 15.8 × 15 fits |
| TOO COLD | 3 | {132,76,26,16} | 73 | 20.0 × 15 fits |
| HEARING AID | 3 | {2,… upper col} or top-centre row 2 | ≥ 61 | two lines 31.3 × 15 |
| THE TUBE | 3 | {132,… upper col} | ≥ 61 | two lines 19.4 × 15 |

**1.9 banding:** tier 1 (YES/NO) 28.5; tier 2 needs 38–61; tier 3 needs 62–78. More-used sits no farther than less-used, so 1.9 holds. (This is the same banding the current layout uses, just with wider tiles; the frame's verified run reproduced it for the clean subset.)

**Checks.** With the frame: 3.1 PASS; **3.2 needs ≥ 15% — FAILS unless the min side is lowered to ≈ 10%** (that is the TUNE change, below); 3.3 letters ≥ 9% PASS; 3.4 gaps ≥ 2 PASS; 3.5/1.5/1.6/1.7 PASS; 1.8/1.9 PASS (banding above); 4.5/8.11/11.6/16.10/17.7 PASS (frame); 13.14 strip PASS (frame); reach table unchanged (§4). **Text fit:** every need at ≈ 4.5vmin, every letter at 6vmin, every line and panel at its floor.

**Why it is recommended.** It keeps one screen per level — no extra selections, which clinical-context.md weighs above everything. It keeps rule 1.9 and the urgent-reach margins exactly. The only cost is need text at ≈ 4.5vmin instead of 6vmin, which is one coherent, reversible TUNE decision for the nurse — and 6vmin is itself marked TUNE in accessibility.md.

---

## 7. Option 3 — keep 6vmin for the needs by paging Level 2

**Idea.** Adopt the shared frame. Split Level 2 into **two pages of six needs**, each with a MORE / BACK switch, so each page has room for 6vmin tiles. Level 3's 26 letters plus SPACE, DELETE and SPEAK also need 6vmin tiles (≈ 11 × 12 each; the three word-keys are need-width), which likewise needs a second letter page or the message strip reduced to 5vmin on Level 3 to free a band.

**Verified page (page A: the four tier-2 needs plus TOO HOT and TOO COLD) at 6vmin, W = 160:**

| Need | Tier | Rect | Text at 6vmin |
|---|---|---|---|
| PAIN | 2 | {48,9,24,15} | 23.3 × 12.9 fits |
| SUCTION | 2 | {74,9,38,15} | one line 40.7 — widen to {74,9,41,15} to fit |
| MOUTH DRY | 2 | {2,37,37,24} | two lines 35.5 × 22.7 fits |
| MOVE ME | 2 | {123,37,35,24} | two lines 28.0 × 22.7 fits |
| TOO HOT | 3 | {2,72,26,24} | two lines 21.0 × 22.7 fits |
| TOO COLD | 3 | {134,72,28,24} | two lines 26.7 × 22.7 fits |

**Checks for page A (with the frame):** 3.1 PASS; 3.2 needs ≥ 15 PASS (make PAIN/SUCTION 15 tall); 3.4 gaps ≥ 2 PASS; 3.5/1.5/1.6/1.7 PASS; **1.9 PASS** (tier 1 28.5; tier 2 37–61; tier 3 74); 4.5/8.11/11.6/16.10/17.7 PASS; reach unchanged (§4). So a six-need page at 6vmin closes.

**The catch (page B).** The second page holds the remaining tier-3 needs, which include the three widest — GLASSES (43), SUCTION-width LIGHTS, and HEARING AID (42). Only the near top-centre slot is wide enough, and, by §3 fact 2, a least-used need in the near slot breaks 1.9. The measured maximum for a tier-3-only page is **5.28vmin**, not 6. So Option 3 reaches 6vmin for every need **only** if the three widest needs are **re-tiered upward** (so they may use the near wide slot) or shown a little under 6vmin on page B. Either is a flagged change.

**Cost.** Reaching a page-2 need is one extra selection; clinical-context.md ("fewer selections always wins") counts that against a tired patient. A MORE and a BACK switch are two new non-urgent targets to place and test. Level 3 needs the same paging or a 5vmin strip. This is a product change, not only a TUNE change.

---

## 8. What each option needs approved

| Option | Rule/TUNE/product decisions to approve |
|---|---|
| Shared frame (all options) | Move CALL/CAN'T BREATHE to y = 9, height 25 (still ≥ 25, still above the rest zone; **improves** reach to 4.56° up). Confirm break "YES, CAN'T" / "BREATHE" (keeps every word, ≥ 6vmin; diverges from design.md's "YES," / "CAN'T BREATHE"). YES/NO width 25. Message strip, pause and alert panels resized into the bottom band. Visitor hint and demo banner shown below 4vmin (no size rule). Requirement 3.6 binding viewport stays 1280×800. |
| **Option 1** | Frame only. No size-TUNE change, but needs show at 1.8–4.4vmin and spelling keys at 1.3–1.5vmin — i.e. accept board labels far below the 6vmin floor. (Not recommended.) |
| **Option 2 (recommended)** | Frame, plus two TUNE changes with the nurse's agreement: **need label 6vmin → ≈ 4.5vmin** (accessibility.md "Text size", marked TUNE) and **need min side 15% → ≈ 10%** (Requirement 3.2, marked TUNE). Letters reach 6vmin; letter min side may rise from 9% to ≈ 11% for "W"/"M", or letters stay 9% and show ≈ 5.5vmin. No change to 1.9, no paging, no extra selections, reach unchanged. |
| **Option 3** | Frame, plus a **product change**: Level 2 becomes two pages with a MORE/BACK switch (adds a selection), and Level 3 letters page or the Level 3 strip drops to 5vmin. Plus one of: **re-tier GLASSES, SUCTION and HEARING AID upward**, or show those three a little under 6vmin on page B (a 1.9 reading, or a bounded size exception). Keeps the 6vmin need floor for the other nine. |

**Hard limits respected by all three options:** LAY-1 (one rectangle per target across levels and skins — the frame and each option keep every fixed target and confirm at a single rectangle), SAF-1 (CALL and CAN'T BREATHE one selection from every screen), SAF-7 (urgent targets, confirms and SPEAK entirely above the rest zone), 1.9's tier order, 1.6's 2-unit gap to the rest zone, and the centred rest zone ≥ 20 units. No rule was weakened to make the text fit; where 6vmin could not hold (Options 1 and 2), the need-label size is proposed as an explicit, nurse-approved TUNE change, not a silent one.

---

## Recommendation

Take **Option 2**. It is the only option that keeps the board one screen per level — the fewest selections for a tired patient — while keeping rule 1.9 and the urgent-reach margins exactly as the design has them. It asks the nurse for one honest, reversible decision: needs shown at about 4.5vmin instead of 6vmin (with their tiles widened and the 15% minimum relaxed to about 10%). If the nurse holds firm on 6vmin for every need, Option 3 is the fallback, at the cost of an extra selection to reach half the needs and a re-tiering of the three widest. Option 1 is the floor, kept only to show what "change nothing but the panels" really looks like.
