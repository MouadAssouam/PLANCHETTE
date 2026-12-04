
# Complete board layouts: three candidates for task 5.1

*Analysis run for task 5.1 of the first-slice spec. Analysis and proposals only; no source, test or spec file was changed. run 2.*

> **Where this sits.** The user chose "Find complete layouts first" after the last run showed that Option 2 plus the nurse's fixes does not fit at 1280×800 (`icu-nurse-layout.md`, `docs/experiments/text-metrics.md`). Run 1 of this file placed the shared frame and the Level 2 need tables for all three candidates, but left SPEAK, MORE/BACK and the Level 3 grids unplaced, and got two points wrong (the slow-roll claim and the Nurse_Handle). This run (run 2) finishes those placements and fixes those two points, using the same validator (`node docs/experiments/layout-candidates-check.mjs`), which now has the checks run 1's own "Method" section promised but never wrote. Finishing the placements uncovered two more problems no earlier pass had checked: the Spelling_Line's headroom on Level 3, and Candidate A's Level 3 alphabet not fitting once the 9%-side floor (Requirement 3.3) is applied to narrow letters rather than to the text alone. Both are reported below. The ICU nurse reviews this next; then the user chooses. Nothing here is implemented yet.

## Summary

Three complete layouts, each resolving the same crowding in a different way. All three keep the shared frame (CALL, CAN'T BREATHE, YES, NO, the two confirms and the rest zone at the rectangles under "What fits" in the task brief), so the reach table is identical across all three — but the slow-roll residual is **not** identical to the original design, and it is **not** "unchanged by the layout" as run 1 said; see "Where a dozing roll lands", corrected below.

- **Candidate A — Even pages.** Level 2 is two pages of six needs at 5vmin, with MORE and BACK now placed (one rectangle per switch, free on both pages, no need moved). Level 3 is meant to be one page of letters at 5vmin, but the validator now finds it **is not**: at the 9-unit floor Requirement 3.3 sets for every tile, including narrow ones like I and J, only 26 of the 29 keys (SPEAK, A–Z, SPACE, DELETE) fit; X, Y and Z have nowhere to go. The Message_Strip keeps its full 8vmin doorway size at all times, which is also why the Spelling_Line cannot reach its own 5vmin floor on Level 3 (Requirement 14.8): the band between YES/NO and the strip is only 7.72 units tall, enough for at most 4.09vmin. Cost: one extra selection (MORE) to reach half the needs, a still-unplaced Level 3 (it now needs a second page too, or a narrower strip just on that screen), and a Spelling_Line that cannot meet its own floor.
- **Candidate B — Front-loaded pages, reader strip.** Level 2 page 1 still holds eight needs at 4.5vmin with MORE and BACK now placed, stacked in the one corridor free on both pages, displacing no need. Level 3's full 29-key grid **does** fit at 5vmin, with room to spare, because B's narrower, lower steady-state strip opens more corner space than A's or C's. The same narrower strip gives the Spelling_Line 17.58 units of headroom (≈10vmin) while composing, clearing its 5vmin floor with room over — the one place this run found B's design choice paying off beyond its original reason. Cost: the steady doorway sentence is smaller, a selection briefly covers lower needs for 8 seconds, and during that same 8 seconds the Spelling_Line is squeezed exactly like Candidate A's (because the strip is briefly back at 8vmin then too).
- **Candidate C — Full 6vmin everywhere.** Level 2 is three pages of four and Level 3 is two pages of letters; the most selections of the three, and two MORE targets to learn. MORE and BACK now have rectangles here too, but they fall short of C's own 6vmin need floor (5.48vmin is the best this run found), so C still owes the nurse a fix here on top of its already-unplaced Level 3 grid.

**The two walls run 1 named still stand, run 1's wording for two more points was wrong, and placing the rest surfaced two further walls:**

1. **Twelve needs never fit one Level 2 screen** (unchanged from run 1; every candidate pages Level 2).
2. **The two unconfirmed notices and an active alert cannot share the bottom band at 4vmin** (unchanged from run 1).
3. **A pause reason and an active Alert cannot share the board at 8vmin.** Run 1 said the pause reason falls back to "up to 6.7vmin" in the top-centre band while an Alert holds the bottom band. The validator's real number, over every pause reason's wording, is **7vmin** — better than run 1 said, but still below the 8vmin floor (Requirement 8.6, 22.2), for every candidate, because the shared frame puts the Alert_Panel and the pause message in the same band.
4. **The Spelling_Line cannot reach 5vmin on Level 3 while the Message_Strip keeps its full 8vmin height.** This was never checked until this run placed the Spelling_Line for real. It fails for Candidate A and Candidate C always, and for Candidate B only during the 8 seconds after a selection.
5. **The slow-roll residual grows, it does not stay the same.** Run 1 said "it is unchanged by the layout and is the same for all three candidates." The validator shows the opposite: widening CAN'T BREATHE from 30 to 44 units (the fix for the nurse's blocker 3, needed so its label reaches 6vmin) nearly quadruples the band of right-roll angles under the 10° Head_Held_Rolled threshold that park the pointer on it, from 0.4° to 1.47° — and this holds at 1280×800 and at the wider 16:9 viewports alike, because the band's size depends on the rectangle's width in Board_Units, not on the viewport. See "Where a dozing roll lands" below.

The recommendation **changes from Candidate A to Candidate B** in this run. Finishing the placements that run 1 left undone is what changes it: Candidate A's Level 3 does not actually fit on one page once the validator is corrected, and its Message_Strip choice is what breaks the Spelling_Line. Candidate B's narrower, lower steady-state strip is what lets both of those close. See "Recommendation" at the end.

---

## Method

Unchanged from run 1. Every width and height below comes from `src/board/text-fit.ts`. The board is authored at the binding viewport 1280×800, where the board is W = 160 Board_Units wide and 100 tall, and anchored on the centre. One plain-Node script recomputes everything; run it from the workspace root:

```
node docs/experiments/layout-candidates-check.mjs
```

It imports only `src/board/text-fit.ts` and `src/copy/index.ts` (Node 26 strips the TypeScript types) and now prints three parts, where run 1 only ever computed Part 1 despite describing all three:

- **Part 1 — the shared frame:** the fixed-target cap heights, the top bar at the three viewports (point 6), and the slow-roll bands (point 5).
- **Part 2 — SPEAK, MORE/BACK and the Level 3 grids:** SPEAK's rectangle and its gaps to every Fixed_Target (2a); MORE's and BACK's rectangles for every candidate, checked against every need on every page they appear on, the Message_Strip and the Rest_Zone (2b); a shelf packer that places SPEAK, SPACE, DELETE and A–Z for Candidates A and B, each tile no narrower than the 9-unit floor even where its own letter is narrower (2c).
- **Part 3 — the two new walls:** the Spelling_Line's headroom between y63 and the Message_Strip's top for every strip state (3a); the pause-reason ceiling while an Alert also holds the bottom band, over every pause reason's wording (3b).

Every line below quoting a size, a gap or a PASS/FAIL is this run's script output, not a hand calculation.

---

## The shared frame (all three candidates)

| Element | Rect (W = 160) | Shown |
|---|---|---|
| CALL | `{2, 9, 44, 25}` | every Level |
| CAN'T BREATHE | `{114, 9, 44, 25}` | every Level |
| Confirm "YES, CALL" | `{48, 9, 48, 25}` | while CALL's offer is open |
| Confirm "YES, CAN'T BREATHE" | `{48, 9, 64, 26}` | while CAN'T BREATHE's offer is open |
| YES | `{39, 37, 25, 26}` | every Level |
| NO | `{96, 37, 25, 26}` | every Level |
| Rest_Zone (REST) | `{66, 37, 28, 26}` | every Level |
| SPEAK | `{62, 9, 36, 18}` | Level 3 (standalone placement; see "SPEAK" below for the tighter one the full Level 3 grid actually uses) |

**Label fit (floor: urgent and confirm labels at the sizes under "What fits", or better):**

| Label | Lines | Cap it gets | Floor | Result |
|---|---|---|---|---|
| CAN'T BREATHE | "CAN'T" / "BREATHE" | 6.01vmin | 6 | PASS |
| CALL | one line | holds 10.9, drawn ≤ CAN'T BREATHE | — | PASS |
| YES / NO | one line | 7.79 / 9.85 | 6 | PASS |
| YES, CALL | one line | 6.11vmin | 6 | PASS |
| YES, CAN'T BREATHE | "YES, CAN'T" / "BREATHE" | 7.00vmin | 6 | PASS |

**Reach (floors: the profile provides at least 7.1° of turn and 5.2° of up-pitch; a target is reachable when it needs no more):**

| Target | Centre | Turn needed | Up needed |
|---|---|---|---|
| CALL | (24, 21.5) | 7.0° | 4.56° |
| CAN'T BREATHE | (136, 21.5) | 7.0° | 4.56° |
| YES, CALL confirm | (72, 21.5) | 1.0° | 4.56° |
| YES, CAN'T BREATHE confirm | (80, 22) | 0° | 4.48° |

All four need no more than 7.0° of turn and 4.56° up, inside the 7.1° and 5.2° floors. This is unchanged from run 1 and is the same frame for all three candidates, so the reach table does not change between them. The small-range profile (8° of turn, 6° up) and the fatigue profile at 30 minutes (13.75° of turn, 6.6° up) both clear it.

### SPEAK (point 1)

Run 1 kept SPEAK at `{70, 4, 20, 14}` for every candidate. Two things were wrong with it: it starts at y = 4, inside the Clock_Line's band (the Clock_Line is now `{13, 0, 88, 8}`, so the two collide, breaking 4.5), and at 20 units wide "SPEAK" only reaches 3.5vmin (`layout-options.md` §2), well under even the 5vmin floor Candidates A and B use for every other Level 3 key.

**Fix, validated:** `{62, 9, 36, 18}`.

```
SPEAK {62, 9, 36, 18}: cap=6.79vmin (floors: A/B 5, C 6) inside=true worstGap=10 (floor 2) -> PASS for every candidate
  gapCall=16 gapCant=16 gapYes=10 gapNo=10 gapRest=10
```

This sits in the top-centre band — the one part of the top band that is not CALL or CAN'T BREATHE — alongside every top-centre need and letter in this document. Like them, it is hidden while a Confirm_Target is shown over it (Requirement 1.11, 10.10); it is clear of CALL, CAN'T BREATHE, YES and NO by at least 10 units, and of the Rest_Zone by 10 (floor 2 for all of them). At 6.79vmin it clears every candidate's letter floor, including C's 6vmin, with room to spare. This is SPEAK sized and placed on its own, which is enough to show it is possible in isolation; building the complete Level 3 grid (next) found a tighter rectangle for SPEAK that still clears the 5vmin floor while also leaving room for every letter — that tighter one, `{48, 9, 27.31, 11.21}`, is what Candidates A and B actually use. Candidate C, whose Level 3 is not placed (below), can use either.

### MORE and BACK (point 2)

Run 1 said MORE and BACK "sit in the top-centre band beside the needs" with no rectangle, which does not hold: on Candidate A's page 1, SUCTION and PAIN already fill x 48–105.23 of the 48–112 band, and a tier-3 switch target in that near slot would sit nearer the Rest_Zone than the tier-2 side needs, breaking 1.9. This run gives each switch target one rectangle, validated against every need on every page it is shown on, the Message_Strip and the Rest_Zone.

**Tier.** MORE and BACK carry no Usage_Tier, for the same reason CALL, CAN'T BREATHE and the Confirm_Targets carry none (Requirement 1.8): they are navigation controls, not items from clinical-context.md's needs list, so the frequency ranking in 1.9 has nothing to rank them against. Placing them at the slot farthest from the Rest_Zone that is free on every page they appear on satisfies 1.9 without inventing a tier for them — a target with no tier cannot be "a more-used tier placed farther than a less-used one" (1.9's actual test), because it is not in the ordering at all.

**Candidate A** — row 3 of each side column, beyond both pages' two used rows:

```
A MORE {0, 85, 27, 15}: cap=5.67vmin (floor 5) worstGap=2.58 -> PASS
A BACK {132.12, 85, 27.88, 15}: cap=6.1vmin (floor 5) worstGap=2 -> PASS
A MORE<->BACK gap: 105.12
```

Neither page's needs move. The nearest neighbours are TOO COLD (page 1, gap 2.58) and TOO HOT (page 1, gap 2.58) on the near side, and the Message_Strip (gap 2.88 for MORE, 2 for BACK) below.

**Candidate B** — both switches stacked in the one corridor that is free on both pages, beside TOO HOT, because page 1 already uses all eight of its need slots and leaves no room on the far side for a second switch:

```
B MORE {18.76, 70, 27, 14}: cap=5.67vmin (floor 4.5) worstGap=2 -> PASS
B BACK {18.76, 86, 27, 14}: cap=5.89vmin (floor 4.5) worstGap=2 -> PASS
B MORE<->BACK gap: 2
```

This was the harder fit: a first attempt mirroring Candidate A (one switch per side, beside TOO HOT and beside TOILET) found the right-hand corridor beside TOILET only 16.23 units wide, enough for BACK at just 3.25vmin — below every floor in this document. Stacking both switches on the left, where B's free corridor beside TOO HOT is both wide (27+ units) and tall enough for two rows once the gap to TOO COLD above is respected, closes it without moving TOILET, THE TUBE or any other need. **No need is displaced from either page; Candidate B still reaches eight of twelve needs with no MORE**, which run 1 claimed but never actually placed a switch target to check.

**Candidate C** — the same row-3 slot as Candidate A, one row lower (C's needs run taller at 6vmin, so the free band below them is thinner):

```
C MORE {0, 88, 27, 12}: cap=5.48vmin (floor 6) worstGap=2.29 -> FAIL (below C's own floor)
C BACK {132.12, 88, 27.88, 12}: cap=5.48vmin (floor 6) worstGap=25 -> FAIL (below C's own floor)
```

Both rectangles are geometrically clear of every need on all three pages, the Rest_Zone, YES and NO, with margin to spare — the FAIL is only against C's own 6vmin need floor, which the leftover band (12 units tall, boxed in between the lowest tier-3 needs and the board edge) cannot quite reach. C would need to borrow height from somewhere else to bring its switches up to 6vmin, which this run did not find a free source for. Since C's Level 3 is already left unplaced below, this is recorded as one more open item for C rather than solved here.

### The Level 3 grids for Candidates A and B (point 3)

Run 1 never built a Level 3 table, so its own "Method" section's promised strict validator never ran on one. This run does, with a shelf packer: it places SPEAK, SPACE and DELETE first (the three widest items) in the wide top-centre band, then A–Z fill the rest of that band and the two side columns in reading order. Every tile's width is the larger of its own letter's text width and the 9-unit floor Requirement 3.3 sets for every Level 3 key — run 1's implicit assumption (uniform tile size set by the widest letter, "W") happened to clear this floor for every letter; building a real per-letter grid to pack more keys in less space does not, unless the floor is enforced explicitly, which this run now does.

**Candidate B (and Candidate A, below the strip's position) — both at 5vmin:**

```
Candidate B (steady) @ 5vmin: placed 29/29 (SPEAK, A-Z, SPACE, DELETE), min tile side 9 (floor 9), gaps ok: true -> PASS
  SPEAK{48,9,27.31,11.21} SPACE{77.31,9,27.31,11.21} DELETE{48,22.21,30.83,11.21}
  A{80.83,22.21,9,11.21} B{91.83,22.21,9,11.21} C{102.83,22.21,9,11.21}
  D{0,36,9,11.21} E{11,36,9,11.21} F{22,36,9,11.21} G{0,49.21,9,11.21} H{11,49.21,9,11.21} I{22,49.21,9,11.21}
  J{0,62.42,9,11.21} K{11,62.42,9,11.21} L{22,62.42,9,11.21}
  M{123,36,9.9,11.21} N{134.9,36,9,11.21} O{145.9,36,9,11.21} P{123,49.21,9,11.21} Q{134,49.21,9,11.21} R{145,49.21,9,11.21}
  S{123,62.42,9,11.21} T{134,62.42,9,11.21} U{145,62.42,9,11.21}
  V{0,80.58,9,11.21} W{11,80.58,10.25,11.21} X{23.25,80.58,9,11.21} Y{34.25,80.58,9,11.21} Z{113.89,80.58,9,11.21}
```

All 29 keys fit with their own letter's text held at 5vmin, every gap at least the 2-unit floor, and room left over (B's third side-column row, at y62.42, is a row Candidate A's narrower corner never reaches). This confirms Candidate B's own earlier claim ("no second page is needed") for the first time — it was never actually checked before this run.

**Candidate A — the same packer, the same 5vmin floor, Candidate A's strip position:**

```
Candidate A @ 5vmin: placed 26/29 (SPEAK, A-Z, SPACE, DELETE), min tile side 9 (floor 9), gaps ok: true -> FAIL
  SPEAK{48,9,27.31,11.21} SPACE{77.31,9,27.31,11.21} DELETE{48,22.21,30.83,11.21}
  A{80.83,22.21,9,11.21} B{91.83,22.21,9,11.21} C{102.83,22.21,9,11.21}
  D{0,36,9,11.21} E{11,36,9,11.21} F{22,36,9,11.21} G{0,49.21,9,11.21} H{11,49.21,9,11.21} I{22,49.21,9,11.21}
  J{123,36,9,11.21} K{134,36,9,11.21} L{145,36,9,11.21} M{123,49.21,9.9,11.21} N{134.9,49.21,9,11.21} O{145.9,49.21,9,11.21}
  P{0,70.72,9,11.21} Q{11,70.72,9,11.21} R{0,83.93,9,11.21} S{11,83.93,9,11.21}
  T{132.12,70.72,9,11.21} U{143.12,70.72,9,11.21} V{132.12,83.93,9,11.21} W{143.12,83.93,10.25,11.21}
  -- X, Y, Z have no rectangle left.
```

Candidate A's side columns end at y 98, 27.28 units below the strip's top (70.72), which holds exactly two rows of 9-unit tiles (2 × 11.21 + 2 = 24.42) and no more; Candidate B's strip starts 9.86 units later (80.58), which is enough for a third row on each side. That third row is the only difference between the two packings, and it is exactly the three letters A is short. **Candidate A's own claim that Level 3 needs no second page does not hold once the 9-unit floor is checked for real.** The fix is either a second Level 3 page (with its own MORE/BACK, undoing A's "simplest to build" case) or borrowing Candidate B's narrower, lower Level-3-only strip — which would also fix the Spelling_Line wall below, for the same underlying reason.

Candidate C's Level 3 is **not placed** in this run. It needs: two pages of letter and spelling-key tiles at 6vmin (run 1's text already says this is expected, citing `layout-options.md`'s finding that 22 letters and SPEAK fit one 6vmin page, with the rest needing a second one); a MORE/BACK pair sized and placed for those two pages (not attempted here); the Spelling_Line and its interaction with C's full-time 8vmin strip (which fails the same way Candidate A's does, below); and the overlay states (confirm, alert, pause, drawer) re-checked once the above exist. None of this was built or validated in this run.

### The Spelling_Line (point 3, continued)

Placing the Level 3 grid required placing the Spelling_Line too, which run 1's text asserted a rectangle for (`{34, 64, 92, 7}`) without checking it against the Message_Strip. It does not fit:

```
A and C (strip stays 8vmin on L3, top 70.72): y63 to strip top = 7.72 units -> Spelling_Line cap <= 4.09vmin (floor 5, Req 14.8) -> FAIL
B steady (strip 5vmin on L3, top 80.58): y63 to strip top = 17.58 units -> Spelling_Line cap <= 10.09vmin (floor 5, Req 14.8) -> PASS
B swelled for 8s after a selection (strip 8vmin, top 70.72): y63 to strip top = 7.72 units -> Spelling_Line cap <= 4.09vmin (floor 5, Req 14.8) -> FAIL
```

The band between YES/NO's bottom edge (63) and the Message_Strip's top is only 7.72 units wherever the strip is held at its full 8vmin height — Candidate A and Candidate C at all times on Level 3, and Candidate B for the 8 seconds right after a selection. Even with zero padding on either side that band holds at most 4.09vmin, below Requirement 14.8's 5vmin floor for the Spelling_Line. Candidate B's steady state, where the strip drops to 5vmin, opens 17.58 units — enough for almost 10vmin, nearly twice the floor. This is a genuine requirement gap for Candidate A and Candidate C, not a preference: as placed, neither can show what the patient is spelling at a legible size while they are spelling it. The fix available to every candidate is the same one Candidate B already uses: shrink the Message_Strip specifically on Level 3 to its 5vmin size while the Spelling_Line holds text, swelling only after SPEAK is pressed (when the Spelling_Line is empty again and has nothing to show).

### Nurse controls at the three viewports (point 6)

Run 1 said the Nurse_Handle "widens to about 15 units" at 1280×800 and 1366×768 to fit "Nurse menu" on one line, which overlaps the Clock_Line (which starts at x 13). That claim was already wrong when run 1 was written — the validator's own top-bar check, which run 1 never quoted, already passed with the handle at its accessibility-floor size, two lines ("Nurse" / "menu"), not widened:

```
top bar 1280x800  W=160: PASS | handle {0, 0, 9.2, 8.5} hint {9.7, 0.2, 35.2, 7.6} clock {45.4, 0.2, 88.3, 7.6} banner {134.2, 0.2, 16.8, 7.6} plainLook {151.7, 0, 8.3, 8.5}
top bar 1366x768  W=177.86: PASS | handle {0, 0, 9.2, 8.5} hint {18.63, 0.2, 35.2, 7.6} clock {54.33, 0.2, 88.3, 7.6} banner {143.13, 0.2, 16.8, 7.6} plainLook {169.56, 0, 8.3, 8.5}
top bar 1920x1080 W=177.78: PASS | handle {0, 0, 9.2, 8.5} hint {18.59, 0.2, 35.2, 7.6} clock {54.29, 0.2, 88.3, 7.6} banner {143.09, 0.2, 16.8, 7.6} plainLook {169.48, 0, 8.3, 8.5}
```

The Nurse_Handle is `{0, 0, 9.2, 8.5}` — 73.6 × 68 px at 1280×800, 70.66 × 65.3 px at 1366×768 (the tightest viewport), both above the 44 × 44 px floor, holding "Nurse" over "menu" (69.81 px wide, well inside the handle) rather than "Nurse menu" on one line (which would need about 117 px = 14.67–15.29 units, the figure run 1's "about 15 units" actually describes — the one-line form, not the two-line form the frame uses). The Plain look button mirrors it at the right edge, `{151.7, 0, 8.3, 8.5}` at W = 160, shifting to the right edge at wider W. The hint, clock and banner sit between them with at least a 0.5-unit gap to every item and to CALL and CAN'T BREATHE at every viewport. Nothing here needed a fix; run 1's own script already proved this, and run 1's markdown just never quoted it.

### Where a dozing roll lands (coupling 0.6 yaw, 0.3 pitch per degree of roll, from task 11.1) (point 5)

Run 1 said the slow-roll residual "is unchanged by the layout and is the same for all three candidates," citing only the 1500 ms-dwell framing. That is not what the validator finds when it is asked the question point 5 actually asks: the band of right-roll angles *below* the 10° Head_Held_Rolled threshold that still park the pointer on CAN'T BREATHE, compared between the original rectangle and the widened frame.

```
CAN'T BREATHE current {114, 4, 30, 28}: right roll on it 9.6-13.33 deg | below 10 deg: 9.6-10 | 10 deg to the edge (16.67): 10-13.33
CAN'T BREATHE frame {114, 9, 44, 25}: right roll on it 8.53-16.25 deg | below 10 deg: 8.53-10 | 10 deg to the edge (16.67): 10-16.25
CAN'T BREATHE frame at W=177.86 (1366x768, 1920x1080): 8.53-14.62 | below 10: 8.53-10 | 10 to edge: 10-14.62
```

| Rectangle | Below the 10° pause threshold | Span | 10° to the board edge | Span |
|---|---|---|---|---|
| Current `{114, 4, 30, 28}` | 9.6°–10° | 0.4° | 10°–13.33° | 3.33° |
| Frame `{114, 9, 44, 25}`, 1280×800 | 8.53°–10° | **1.47°** | 10°–16.25° | **6.25°** |
| Frame `{114, 9, 44, 25}`, 1366×768 / 1920×1080 | 8.53°–10° | **1.47°** | 10°–14.62° | **4.62°** |

The *below-10°* band — the one the Head_Held_Rolled pause does not catch, because it needs 10° held for 2 s — is **not** the same size. Widening CAN'T BREATHE from 30 to 44 units (the fix needed so its label reaches 6vmin, the nurse's blocker 3) moves its inner edge from x 114 to x 114 too (unchanged) but its *outer* edge from x 144 to x 158, and that outer-edge shift is what grows the band: the pointer now sits on CAN'T BREATHE from a smaller roll than before. The band nearly quadruples, from 0.4° to 1.47°, at every viewport. The *10°-to-the-edge* band — caught by the 2-second Head_Held_Rolled pause, not by the dwell timer — also grows, roughly doubling.

This does not mean the shared frame is unsafe: the same three layers run 1 named (the Sideways_Roll guard, the Head_Held_Rolled pause at 2 s, Re_Arm needing the pointer back in the Rest_Zone) still hold for every roll that reaches 10°, which is most of the growth. What changes is the size of the one gap product.md's own success measure cares about — a slow roll under 10° that a dwell timer alone cannot see — and it is a real, quantified cost of the shared frame's fix for the label-size blocker, not an unchanged one. It belongs in the comparison table below, because every candidate uses this frame.

---

## The walls every candidate meets

### Wall 1 — twelve needs do not fit one Level 2 screen

Unchanged from run 1: at the 15-unit floor with 2-unit gaps, a shelf packer fits at most eight of the twelve needs on one Level 2 screen; paging is unavoidable, and every candidate does it.

### Wall 2 — the notices and an alert cannot share the bottom band at 4vmin

Unchanged from run 1: "CAN'T BREATHE selected, not confirmed" plus "CALL selected, not confirmed" need 111.78 × 14.14 at 4vmin, which only fits the full bottom band, where the Alert_Panel already lives. Above it, the top-centre holds both only at about 3.6vmin.

### Wall 3 — a pause and an alert cannot stack in the bottom band, and the pause reason that moves to the top-centre does not reach 8vmin either (corrected)

Run 1 found that an 8vmin pause reason cannot stack with the Alert_Panel in the 33-unit bottom band (41.06 needed, 33 available), so the reason moves to the top-centre instead — correct so far. Run 1 then said this gives "up to 6.7vmin" there. The validator's real number, checked against every pause reason's actual wording wrapped to two lines, is lower:

```
"Screen too narrow."        -> cap=7 lines=["Screen too","narrow."]
"No pointer is on."         -> cap=7 lines=["No pointer","is on."]
"Face out of view."         -> cap=7 lines=["Face out","of view."]
"Head below range."         -> cap=7 lines=["Head below","range."]
"Head tilted to one side."  -> cap=7 lines=["Head tilted","to one side."]
"Paused for care."          -> cap=7 lines=["Paused","for care."]
```

Every pause reason reaches exactly **7vmin** in the top-centre band, not 6.7 and not 8. This is still below Requirement 8.6's and 22.2's 8vmin floor, for every candidate, because the shared frame is what puts the Alert_Panel and the pause message in the same 160 × 36 bottom band. There is no layout fix within the shared frame that raises this to 8vmin while an Alert is active: the top-centre band is fixed at 64 × 26 by CALL and CAN'T BREATHE on the sides and the Rest_Zone below, and a pause reason wrapped to two lines needs more height than that band gives at 8vmin (two lines at 8vmin need about 29.3 units of height before padding; the band's inner height is 23).

**Proposed wording**, since no candidate closes this without relaxing a size: add to Requirement 8.6 — "WHILE an Alert_Panel also needs the bottom band, THE Board SHALL show the reason line in the top-centre band instead, at a cap height of at least 7vmin (TUNE)" — and the matching exception to Requirement 22.2's "...and the reason line of pause messages and the Alert_Panel at least 8vmin (TUNE)": "...or at least 7vmin (TUNE) for a pause reason shown in the top-centre band while an Alert_Panel holds the bottom band." This is listed in every candidate's "What it gives up" below, because it is a cost of the shared frame, not of any one candidate's choices.

### Wall 4 — the Nurse_Drawer during an alert

Unchanged from run 1: the drawer opens over the Alert_Panel; CALL, CAN'T BREATHE, YES, NO and any shown confirm stay uncovered.

### Wall 5 — the Spelling_Line cannot reach 5vmin while the Message_Strip keeps its full 8vmin height (new in this run)

See "The Spelling_Line" above. This wall is specific to Level 3, and it is closed only by Candidate B's choice to shrink the strip on that screen; Candidate A and Candidate C, as placed in this document, do not close it.

---

## Candidate A — Even pages, full doorway strip

Level 2 is two pages of six needs at 5vmin. Page 1 holds the four most-used needs (tier 2) plus TOO HOT and TOO COLD; page 2 holds the other six. Level 3 was meant to be one page of 28 letter and spelling tiles at 5vmin; this run finds it is not (see "The Level 3 grids" above — 26 of 29 keys fit). The Message_Strip keeps its full 8vmin size at all times.

### Level 1
Only the frame: YES, NO, CALL, CAN'T BREATHE, the rest zone, the clock, the visitor line and (in a demo) the banner. The Message_Strip at `{29.88, 70.72, 100.24, 29.28}`.

### Level 2 — page 1 (validator: PASS, 5vmin, 15-unit floor)

| Need | Tier | Rect | Lines | Dist. from rest centre |
|---|---|---|---|---|
| SUCTION | 2 | `{48, 9, 34.75, 15}` | SUCTION | 36.6 |
| PAIN | 2 | `{84.75, 9, 20.48, 15}` | PAIN | 36.7 |
| MOUTH DRY | 2 | `{0, 37, 30.34, 19.42}` | MOUTH / DRY | 64.9 |
| MOVE ME | 2 | `{123, 37, 24.02, 19.42}` | MOVE / ME | 55.1 |
| TOO COLD | 3 | `{0, 63, 22.99, 19.42}` | TOO / COLD | 72.2 |
| TOO HOT | 3 | `{132.12, 63, 18.28, 19.42}` | TOO / HOT | 65.3 |

Tier order holds: the farthest tier-2 centre (MOUTH DRY, 64.9) is nearer than the nearest tier-3 centre (TOO HOT, 65.3), and YES/NO (30.5) is nearer than every need. The margin between MOUTH DRY and TOO HOT is only 0.4 units, so a future wording change to MOUTH DRY or TOO HOT should re-run the validator.

### Level 2 — page 2 (validator: PASS, 5vmin)

| Need | Tier | Rect | Lines |
|---|---|---|---|
| TOILET | 3 | `{48, 9, 28.08, 15}` | TOILET |
| LIGHTS | 3 | `{79, 9, 28.87, 15}` | LIGHTS |
| GLASSES | 3 | `{0, 37, 36.71, 15}` | GLASSES |
| HEARING AID | 3 | `{123, 37, 35.53, 19.42}` | HEARING / AID |
| NOISE | 3 | `{0, 63, 24.95, 15}` | NOISE |
| THE TUBE | 3 | `{132.12, 63, 22.2, 19.42}` | THE / TUBE |

### MORE and BACK (placed; see above)

| Target | Rect | Cap | Validator |
|---|---|---|---|
| MORE | `{0, 85, 27, 15}` | 5.67vmin | PASS, worst gap 2.58 |
| BACK | `{132.12, 85, 27.88, 15}` | 6.1vmin | PASS, worst gap 2 |

One rectangle each, free on both pages, no need moved. No Usage_Tier (see "MORE and BACK" above). The switch acts on one selection, so reaching a page-2 need costs one extra selection over Level 1/page-1 needs.

### Level 3 (validator: FAIL — 26 of 29 keys placed; see "The Level 3 grids" above)
SPEAK, A–W, SPACE and DELETE fit at 5vmin; X, Y and Z do not. SPEAK sits in the top-centre band at `{48, 9, 27.31, 11.21}`, beside SPACE. The Spelling_Line also fails its own floor here (Wall 5). Level 3 is therefore **not actually a single page** for Candidate A as this run finds it: it needs either a second page (with its own MORE/BACK — a cost run 1 never counted for A) or Candidate B's fix of shrinking the strip on this one screen.

### Overlay states (W = 160)
- **Confirm offer:** the confirm shows in the top-centre (`{48, 9, 48, 25}` or `{48, 9, 64, 26}`), covering the top-centre need/letter tiles, SPEAK and the MORE/BACK switch targets are unaffected (they sit outside the top-centre band). CALL, CAN'T BREATHE, YES, NO stay shown and selectable.
- **Alert (one or both):** the Alert_Panel fills the bottom band, `{0, 64, 160, 36}`, covering the needs/letters there and the strip; names at 8vmin (both names 125.82 wide, CAN'T BREATHE first), the start time(s), the Acknowledge line and the call-system line at 3vmin, using 27.92 of 33 inner units. Protected targets uncovered (11.6).
- **Pause:** the pause message fills the bottom band; reason at 8vmin, "Selection is off." and the fix or resume time at 5vmin.
- **Pause with an alert:** the Alert_Panel keeps the bottom band; the pause reason shows across the top-centre at **7vmin** (corrected; Wall 3), still below its own 8vmin floor.
- **Unconfirmed notices:** both shown in the top-centre at 3.6vmin (CAN'T BREATHE first), plus the handle mark; they persist through alerts because they do not need the bottom band. **During a confirm offer the top-centre is covered, so the notices fall to the handle mark and the drawer line for those seconds** — a real gap in coverage, not just a display detail, because the nurse's one on-board cue for an unconfirmed urgent selection disappears for as long as the patient is deciding whether to confirm a different, unrelated target.
- **Drawer, and drawer during an alert:** the drawer fills the bottom band over the needs/letters or over the Alert_Panel; protected targets uncovered (wall 4).

### At W = 177.8
Every rectangle shifts right by 8.89 units (anchored on the centre); the side columns gain margin, nothing leaves the board, and the 15° right roll moves off CAN'T BREATHE (but the slow-roll residual below 10° is still 1.47°, not 0.4° — see "Where a dozing roll lands"). Caps are unchanged. MORE, BACK and the Level 3 grid shift the same way; the Level 3 shortfall (X, Y, Z) is unchanged, because it is a height problem, not a width one.

### What it gives up
- **One extra selection** to reach any page-2 need, and two new switch targets (MORE, BACK), now placed and validated.
- **Needs at 5vmin and letters at 5vmin**, below the 6vmin label ideal (the sanctioned "letters down to 5vmin, needs never below 4.5vmin" lever).
- **Notices at 3.6vmin**, below the nurse's 4vmin ask, and hidden entirely during a confirm offer, falling back to the handle mark and the drawer.
- **A pause reason capped at 7vmin, not 8, while an Alert is active** (Wall 3, shared with every candidate).
- **The slow-roll band under the Head_Held_Rolled threshold grows from 0.4° to 1.47°** at every viewport (shared with every candidate, a cost of the shared frame's fix for CAN'T BREATHE's label size).
- **Level 3 does not fit on one page.** Only 26 of 29 keys (SPEAK, A–W, SPACE, DELETE) have a rectangle; X, Y and Z do not. This was claimed closed by run 1 and is not.
- **The Spelling_Line cannot reach its own 5vmin floor on Level 3** (Wall 5): the band it has to work in is 7.72 units tall, enough for at most 4.09vmin, because the Message_Strip holds its full 8vmin height on every screen, Level 3 included.
- **Requirement change — paging (shared by all candidates).** Requirement 2.3 reads: "WHILE Level 2 is shown, THE Board SHALL show the Fixed_Targets and MOUTH DRY, PAIN, SUCTION, MOVE ME, TOO HOT, TOO COLD, TOILET, LIGHTS, NOISE, GLASSES, HEARING AID and THE TUBE." Proposed: "WHILE Level 2 is shown, THE Board SHALL show the Fixed_Targets and one page of Level 2 needs, and SHALL offer a MORE target that shows the next page and a BACK target that shows the previous one, each in one selection; across its pages Level 2 SHALL show all twelve needs, each at one rectangle (LAY-1)." A matching note is needed on 2.4 for the switch targets, and on 1.9 so the tier order is read per page.
- **Requirement note — notices.** Requirement 17.11 sets no size; the 4vmin figure is the nurse's (review item 2). Proposed: the Nurse_Handle shows both notice lines, CAN'T BREATHE first, at a cap height of at least 3.5vmin.
- **Requirement note — the pause-reason exception.** See Wall 3's proposed wording for 8.6 and 22.2.

### At the bedside
The patient sees a calm board: four big targets, then six needs, with MORE for the rarer six. The family sees the one visitor line and reads any spoken sentence in a strip that stays large. The nurse at the door reads every sentence at 8vmin at all times, reads a pause reason at 7vmin when an alert is also up (not the 8vmin the rest of the board promises), and sees an unconfirmed call named on the handle — except for the seconds a confirm offer is open, when that cue disappears. On Level 3, the patient cannot yet reach X, Y or Z, and cannot read what they have spelled so far at a legible size while spelling it.

---

## Candidate B — Front-loaded pages, reader strip, 4vmin notices

Level 2 page 1 holds eight needs at 4.5vmin, so only the four rarest need MORE. The Message_Strip sits at 5vmin and swells to 8vmin for eight seconds after each selection, then shrinks back. Shrinking the steady strip frees the bottom band, so the two unconfirmed notices keep their full 4vmin size whenever no alert is up.

### Level 2 — page 1, eight needs (validator: PASS, 4.5vmin)

| Need | Tier | Rect | Lines |
|---|---|---|---|
| MOUTH DRY | 2 | `{48, 9, 42.36, 15}` | MOUTH DRY |
| PAIN | 2 | `{92.36, 9, 18.74, 15}` | PAIN |
| SUCTION | 2 | `{4, 36, 31.57, 15}` | SUCTION |
| MOVE ME | 2 | `{123, 36, 33.38, 15}` | MOVE ME |
| TOO COLD | 3 | `{0, 53, 36.51, 15}` | TOO COLD |
| LIGHTS | 3 | `{133.72, 53, 26.28, 15}` | LIGHTS |
| TOO HOT | 3 | `{0, 72, 16.76, 17.78}` | TOO / HOT |
| TOILET | 3 | `{132.12, 72, 25.57, 15}` | TOILET |

Tier order holds: the farthest tier-2 centre (SUCTION, 60.6) is nearer than the nearest tier-3 centre (TOO COLD, 62.6). This is the eight-need layout from `text-metrics.md`, re-verified by the validator.

### Level 2 — page 2, the four rarest needs (validator: PASS, 5vmin)

| Need | Tier | Rect | Lines |
|---|---|---|---|
| GLASSES | 3 | `{48, 9, 36.71, 15}` | GLASSES |
| HEARING AID | 3 | `{0, 37, 35.53, 19.42}` | HEARING / AID |
| NOISE | 3 | `{123, 37, 24.95, 15}` | NOISE |
| THE TUBE | 3 | `{132.12, 63, 22.2, 19.42}` | THE / TUBE |

### MORE and BACK (placed; see above)

| Target | Rect | Cap | Validator |
|---|---|---|---|
| MORE | `{18.76, 70, 27, 14}` | 5.67vmin | PASS, worst gap 2 |
| BACK | `{18.76, 86, 27, 14}` | 5.89vmin | PASS, worst gap 2 |

Both stacked in the one corridor free on both pages, beside TOO HOT. **No need moves on either page.** This matters more for Candidate B than for the others, because B's whole case rests on reaching eight needs with no MORE; this run confirms that case for the first time by actually placing the switches rather than asserting a free slot existed.

### Level 3 (validator: PASS — 29 of 29 keys placed; see "The Level 3 grids" above)
All 26 letters, SPACE, DELETE and SPEAK fit at 5vmin, each at its own text width or the 9-unit floor, whichever is larger, with room to spare in the side columns (a third row Candidate A's narrower corner never reaches). SPEAK sits at `{48, 9, 27.31, 11.21}`, beside SPACE, same as Candidate A. The Spelling_Line clears its 5vmin floor comfortably (≈10vmin) while the strip is in its steady 5vmin state — see "The Reader Strip" below for what happens during the 8-second swell.

### The reader strip
Steady, the strip is `{48.11, 80.58, 63.78, 19.42}` (5vmin, two lines), which covers no need on page 1 or page 2 and no letter tile. When a selection is made, the strip swells to `{29.88, 70.72, 100.24, 29.28}` (8vmin) for eight seconds, covering the two to four tiles under it, which stop charging while it is up (1.11); then it shrinks back to 5vmin.

**Fade timing and what the patient sees (point 7, corrected wording).** Both the swell and the shrink are screen changes, so they fall under Requirement 22.4's "fade... over at least 300ms (TUNE)" — but 22.4's own list ("a Level, a Skin, a Confirm_Offer, an Alert_Panel, a pause message, the Candlelight_Offer or the Nurse_Drawer") does not actually name the Message_Strip's size change, so nothing in the requirements currently requires this fade. **Proposed addition to 22.4's list: "or the Message_Strip changing size."** With that fade in place, a tile under the growing strip does not vanish; its border and its charge ring fade out together with it over the same 300ms-or-more, and any charge it was holding resets to zero as it disappears (1.11) rather than at one instant. This is not a flash (22.3: nothing appears or disappears suddenly) and not a countdown (ATT-2: the 8 seconds are a display time only, as 13.14 already says for the doorway-size phase generally). Run 1's own words for this, "blink out," describe a hard cut, not a fade; with the fade this run proposes making mandatory, that phrase stops being accurate and should not be used in copy or review material for Candidate B.

### Overlay states
Confirm, alert, pause, pause-with-alert (now 7vmin, Wall 3), drawer and the W = 177.8 shift are as in Candidate A. The difference is the notices: with no alert, both notices show in the bottom band at the full 4vmin (111.78 × 14.14), above the shrunk strip; while an alert is up, the Alert_Panel takes the band and the notices fall to the handle mark plus a top-centre line at 3.6vmin.

**Notices during a confirm offer (point 8): Candidate B is not affected.** Candidate A's and Candidate C's notices live in the top-centre band, the same band a shown confirm covers, so they disappear for as long as a confirm offer is open. Candidate B's notices (in the calm state) live in the **bottom** band instead, which a confirm offer never covers. A confirm offer in Candidate B therefore leaves the nurse's unconfirmed-selection cue fully visible — the one place this run found a second, independent advantage in B's narrower-strip choice, beyond the one it was built for.

### What it gives up
- **The steady doorway sentence is 5vmin**, not 8vmin; the 8vmin size lasts only the eight seconds after a selection. A nurse arriving later reads the last sentence at 5vmin.
- **A selection briefly covers two to four needs or letters** for eight seconds, now with an explicit fade (point 7): the tiles fade out with the growing strip over at least 300ms rather than disappearing at once, and their charge resets to zero as they go rather than at a single instant.
- **Needs at 4.5vmin on page 1** (denser than A's 5vmin), letters at 5vmin.
- **One extra selection** for the four rarest needs only (fewer trips to MORE than A), with MORE and BACK now placed and validated at no cost to any need's rectangle.
- **A pause reason capped at 7vmin, not 8, while an Alert is active** (Wall 3, shared with every candidate).
- **The slow-roll band under the Head_Held_Rolled threshold grows from 0.4° to 1.47°** at every viewport (shared with every candidate).
- **The Spelling_Line is squeezed for the same 8 seconds the strip is swollen**, back down to ≈4.09vmin, below its 5vmin floor, if the patient resumes spelling before the swell ends. In the steady state it is fine (≈10vmin).
- **Requirement changes.** The paging change to 2.3 (as in Candidate A). Plus Requirement 4.5, which lists the Message_Strip among the lines placed "outside every Target and Confirm_Target rectangle": proposed addition — "except that the Message_Strip MAY cover non-protected Targets while it shows a sentence, and a covered Target SHALL NOT charge (1.11); it SHALL never cover CALL, CAN'T BREATHE, YES, NO or either Confirm_Target." Plus the fade addition to 22.4 above. And Requirement 13.14's "at least 8vmin for 8 seconds, then at least 5vmin" is read as the swell-and-shrink above (no wording change; the strip meets it).

### At the bedside
The patient reaches eight of twelve needs with no MORE, confirmed for the first time by actually placing the switches, and reaches all 29 Level 3 keys on one page, also confirmed for the first time. The nurse at the door sees an unconfirmed call at the full 4vmin when things are calm, and still sees it during a confirm offer (unlike Candidates A and C), but reads a resting sentence at 5vmin rather than 8vmin, and sees the bottom needs fade out for a few seconds after each choice rather than blink out.

---

## Candidate C — Full 6vmin labels, more pages

Every board label keeps 6vmin. The price is paging both crowded levels: Level 2 is three pages of four, Level 3 is two pages of letters.

### Level 2 — three pages of four at 6vmin (validator: all three PASS)

| Page | Need | Rect | Lines |
|---|---|---|---|
| 1 | SUCTION | `{48, 9, 41.1, 15}` | SUCTION |
| 1 | MOUTH DRY | `{0, 37, 35.81, 22.71}` | MOUTH / DRY |
| 1 | MOVE ME | `{123, 37, 28.22, 22.71}` | MOVE / ME |
| 1 | PAIN | `{0, 63, 23.98, 15}` | PAIN |
| 2 | GLASSES | `{48, 9, 43.46, 15}` | GLASSES |
| 2 | LIGHTS | `{0, 37, 34.04, 15}` | LIGHTS |
| 2 | TOILET | `{123, 37, 33.1, 15}` | TOILET |
| 2 | TOO HOT | `{0, 63, 21.34, 22.71}` | TOO / HOT |
| 3 | HEARING AID | `{48, 9, 42.04, 22.71}` | HEARING / AID |
| 3 | NOISE | `{0, 37, 29.34, 15}` | NOISE |
| 3 | THE TUBE | `{123, 37, 26.05, 22.71}` | THE / TUBE |
| 3 | TOO COLD | `{0, 63, 26.98, 22.71}` | TOO / COLD |

At 6vmin, GLASSES, SUCTION and HEARING AID each need the one wide top-centre slot, so they fall on three different pages; the narrower needs wrap to two lines to fit the side columns and corners. A MORE target cycles pages 1→2→3→1 and a BACK target reverses it.

### MORE and BACK (placed, but short of C's own floor)

| Target | Rect | Cap | Validator |
|---|---|---|---|
| MORE | `{0, 88, 27, 12}` | 5.48vmin | FAIL against C's 6vmin need floor (geometry otherwise clear: worst gap 2.29) |
| BACK | `{132.12, 88, 27.88, 12}` | 5.48vmin | FAIL against C's 6vmin need floor (geometry otherwise clear: worst gap 25) |

Both rectangles are free of every need on all three pages, the Rest_Zone, YES and NO, so they are placeable — they simply cannot reach 6vmin in the 12-unit-tall band left over below C's tallest tier-3 needs. Candidate C therefore needs either a taller free band (not found in this run) or to accept MORE and BACK below its own ideal, which it has not yet been asked to approve.

### Level 3 — **not placed**
Run 1 described this in prose only ("two pages of letters at 6vmin... not laid out here because the user may prefer A's single 5vmin letter page") and this run did not build it either, per the task's allowance to leave Candidate C partial. What is missing, specifically:

- the two 6vmin letter-and-spelling-key pages themselves (which keys go on which page, and their rectangles);
- a MORE/BACK pair for those two pages, sized and placed (not attempted — Candidate C's Level 2 switches above already fall short of 6vmin in the one free band this run found, and Level 3's bands are different again because C's letter tiles are taller);
- the Spelling_Line, which fails the same way it does for Candidate A (Wall 5): Candidate C also holds its Message_Strip at the full 8vmin on every screen, so the y63-to-strip-top band is the same 7.72 units, enough for at most 4.09vmin against the 5vmin floor;
- the overlay states (confirm, alert, pause, drawer) for whichever Level 3 layout is eventually built.

### Overlay states
As in Candidate A (full strip, notices in the top-centre at 3.6vmin, pause-with-alert reason in the top-centre now corrected to 7vmin, drawer over the band). **Notices during a confirm offer: Candidate C is affected, the same as Candidate A** (point 8) — its notices live in the top-centre band, which a shown confirm covers. The W = 177.8 shift is the same.

### What it gives up
- **The most selections of the three.** Reaching a page-2 or page-3 need costs one or two MORE presses; a Level 3 letter on the second page costs a MORE press mid-spelling. This works directly against "fewer selections always wins" (clinical-context.md).
- **Two extra switch targets to learn**, on both Level 2 and Level 3, and the Level 2 pair falls short of C's own 6vmin floor (5.48vmin).
- **Notices at 3.6vmin** (as in A), **and hidden entirely during a confirm offer** (as in A; point 8).
- **A pause reason capped at 7vmin, not 8, while an Alert is active** (Wall 3, shared with every candidate).
- **The slow-roll band under the Head_Held_Rolled threshold grows from 0.4° to 1.47°** at every viewport (shared with every candidate).
- **The Spelling_Line cannot reach its own 5vmin floor**, for the same reason as Candidate A (Wall 5) — and Level 3 is not placed at all, so this is not yet even a complete problem statement, only a predictable one.
- **Requirement changes.** The paging change to 2.3 and the note on 2.4 (as in A), extended to Level 3's letter pages (2.4), and the per-page reading of 1.9. No change to the strip or to 4.5. Plus the pause-reason exception (Wall 3) and a decision on whether MORE/BACK below 6vmin is acceptable here.

### At the bedside
Every word is at the size accessibility.md asks for, which helps a patient without glasses most. But a tired patient pages more to find a need or a letter, the nurse teaches two MORE buttons (one of them slightly smaller than every label around it), the unconfirmed-call cue vanishes during a confirm offer, and Level 3 does not exist yet to evaluate at the bedside at all.

---

## Comparison

| | A — Even pages | B — Front-loaded + reader strip | C — Full 6vmin |
|---|---|---|---|
| Level 2 | 2 pages of 6 @ 5vmin | 8 @ 4.5vmin + 4 @ 5vmin | 3 pages of 4 @ 6vmin |
| Level 2 MORE/BACK | placed, PASS, no need moved | placed, PASS, no need moved | placed, but 5.48vmin < C's 6vmin floor |
| Level 3 | **not fully placed**: 26/29 keys fit at 5vmin (X, Y, Z do not) | **fully placed**: 29/29 keys fit at 5vmin, with room to spare | **not placed** (two pages of 6vmin claimed, never built) |
| Needs reachable with no MORE | 6 of 12 | 8 of 12 (now confirmed by placing the switches) | 4 of 12 |
| Message_Strip | full 8vmin always | 5vmin steady, 8vmin for 8 s | full 8vmin always |
| Needs covered by the strip | none | 2–4, for 8 s after a selection, now with a required 300ms+ fade | none |
| Spelling_Line (Level 3) | **FAILS its own 5vmin floor always** (≈4.09vmin max) | PASSES in the steady state (≈10vmin); FAILS for the 8 s after a selection | **FAILS, same as A** (Level 3 not placed, but the strip is the same) |
| Unconfirmed notices | 3.6vmin, top-centre; **hidden during a confirm offer** | 4vmin when calm (bottom band, unaffected by a confirm offer); 3.6vmin, handle, during an alert | 3.6vmin, top-centre; **hidden during a confirm offer** |
| Board label sizes | needs 5, letters 5 | needs 4.5, letters 5 | needs 6, letters 6 |
| Pause reason while an Alert is also active | **7vmin**, not 8 (corrected; shared cost) | **7vmin**, not 8 (shared cost) | **7vmin**, not 8 (shared cost) |
| Slow-roll band below the Head_Held_Rolled threshold | **1.47°**, up from 0.4° (shared cost of the frame) | 1.47° (shared cost) | 1.47° (shared cost) |
| Extra MORE targets | MORE, BACK (Level 2) | MORE, BACK (Level 2) | MORE, BACK on Level 2 (below 6vmin) and Level 3 (not placed) |
| Requirement changes | 2.3/2.4 paging; 17.11 note; 8.6/22.2 pause-reason exception | 2.3/2.4 paging; 4.5 strip overlay; 22.4 strip-fade addition; 17.11 note; 8.6/22.2 exception | 2.3/2.4 paging (both levels); 17.11 note; 8.6/22.2 exception |
| Fully placed and validated here | **no** — Level 3 and the Spelling_Line both fail | **yes** — every level, every switch target and the Level 3 grid pass; only the 8-second swell window is a known, bounded exception | **no** — Level 2 switches fall short of C's own floor, and Level 3 is not built |
| Reach / roll | shared frame; reach identical, slow-roll residual grown (shared cost) | shared frame (shared cost) | shared frame (shared cost) |

## Recommendation

**Candidate B**, changed from Candidate A in run 1. The change follows directly from finishing the placements run 1 left undone: Candidate A's Level 3 does not fit on one page once the 9-unit floor is checked for real (26 of 29 keys), and its full-time 8vmin strip is what breaks the Spelling_Line's own 5vmin floor on that same screen — not a trade-off the nurse was asked to accept, but an unmet requirement (14.8) this run found. Candidate B's narrower, lower steady-state strip, chosen for a different reason (freeing the bottom band for the 4vmin notices), turns out to also be the fix for both of these: its Level 3 grid places all 29 keys with room to spare, and its Spelling_Line clears 10vmin in the state the patient is actually composing in. It also keeps the unconfirmed-notice cue visible through a confirm offer, which Candidate A and Candidate C both lose.

Candidate B's own costs are unchanged from run 1 and are smaller than what it fixes: a 5vmin steady doorway sentence instead of 8vmin, and a few seconds of covered needs after each selection — now specified to fade over at least 300ms rather than cut, so it is neither a flash nor a countdown. Both are the kind of trade-off a nurse can be asked to approve; a 5vmin floor that the board cannot actually reach is not.

**Candidate A** is still worth keeping on the table if the full-time 8vmin doorway sentence is judged worth more than the problems it causes on Level 3 — but only once it borrows Candidate B's fix for that one screen (shrinking the strip to 5vmin while the Spelling_Line holds text), which would also close its Level 3 shortfall, since both failures share the same cause. Doing that converges A toward B for Level 3 while keeping A's full-time strip everywhere else, which may be the best of both candidates, but it is not what run 1's "Candidate A" described and it is not built here. **Candidate C** remains the fallback for a ward where reading every label at 6vmin matters more than selection count, but it now owes the nurse two more decisions on top of its already-known costs: Level 3 is still entirely unbuilt, and its Level 2 switch targets cannot reach 6vmin in the one free slot this run found for them.

## If you want a single-screen Level 2, here is what has to give

Unchanged from run 1. No candidate offers it, because wall 1 is firm. To show all twelve needs on one Level 2 screen you must break at least one item on the "fixed" list, and by this much:

- **The 15-unit need floor (Requirement 3.2, the nurse's hard floor):** even at 10-unit tiles, with the usage-tier order switched off, at most nine of twelve fit. So twelve on one screen needs tiles below about 9 units **and** the tier order dropped together. Ten-unit tiles are about 1.6° of head lift under the Default_Range, inside the tremor profile's 2° wobble, so this is the change the nurse's review argued hardest against.
- **The usage-tier order (Requirement 1.9):** on its own it does not open a single screen either; the room is not there even unordered.

The honest reading is that the board is one target-row short of holding twelve needs with the four fixed targets, the rest zone and a doorway strip, so paging is the right tool, and the choice between the three candidates is really a choice about **where the patient's extra effort goes**: onto a MORE press (A, C), onto a denser first page (B), or onto reading smaller labels (A, B) — now joined by a fourth question this run surfaced: **which candidate actually finishes Level 3 and keeps the Spelling_Line legible while composing** (B, cleanly; A and C, not without borrowing B's fix).
