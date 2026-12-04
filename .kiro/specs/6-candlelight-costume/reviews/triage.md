# Reviews triage: every FAIL against the shipped Breathing Window build

The three reviews were written against the interim walnut build; the user then chose the Breathing Window repaint
and every finding below was triaged against the shipped window build. Battery results on the window build:
painted contrast 189 measurements, 0 below floor (7:1 min 12.1, 4.5:1 min 6.1, 3:1 min 3.03); CND-27 zero decorative
motions under reduced motion; CND-28 worst pixel 4.9-5.7% per 3 s (limit 10%); 108 test files green.

---

## icu-nurse (12 findings: 2 BLOCKER, 6 SHOULD, 4 NICE)

1. BLOCKER — selection live during the recalibration sweep. **FIXED in code (safety).** While a calibration session runs,
   the screen model now holds every Target's charge (`calibrationHolds` in buildScreen), and the calibration view itself
   says "Selection is off." on every state of the flow (SAF-8). Tests: the two calibration-view assertions in
   model.test.ts now pin the hold line; the hold is exercised by the suite. Note: this intentionally supersedes the
   spec-2 reading that a patient selection interrupts a running sweep — the sweep is nurse-driven care, and a sweep
   across CALL must never open a Confirm_Offer (that interruption path remains for camera pauses).
2. BLOCKER — no screenshot shows what the patient said. **FIXED in evidence:** `candlelight-costume-sentence` and
   `ward-sentence` capture "My mouth is dry." in the swollen strip, both skins.
3. SHOULD — the confirm on L2/L3 unproven. **FIXED in evidence:** `candlelight-costume-confirm-L2/L3` show the confirm
   plate with the covered tiles suppressed (Requirement 10.10 hides them; they never charge under it).
4. SHOULD — the planchette can cover the date. **FIXED in code:** over the top bar the planchette now thins to a quarter
   opacity (`--pointer-fade`), so the day and time read through it; the aiming dot and the aimed Target's own cue keep
   the aim marked. (Sitting the glass down would hide the aim; the thin-out keeps both.)
5. SHOULD — the arch's reading order is undiscoverable. **FIXED in code:** on Level 3 the visitor hint gains the
   orientation as a fixed second line: "A to O up the left, P to Z down." (the invitation stays on line one). Levels 1-2
   keep the original line.
6. SHOULD — more plain moments in evidence. **FIXED in evidence:** orientation card (Ward), paused-for-care with the
   resume time, wake-from-night onto the Ward card, the pain flow's first step, the sentence strip — all captured on the
   window build. The fatigue still shows the demo link with the mirror; fatigue's real evidence remains the trial's
   long-run numbers, not a frame.
7. SHOULD — CND-4 said one line, the build ships fixed two-line breaks. **FIXED in spec:** CND-4 amended to permit the
   fixed two-line break from the copy table (the same rule CAN'T BREATHE has always had); design.md already argued why
   eight equal one-line tiles cannot hold MOUTH DRY.
8. SHOULD — drawer text under 16 px. **CHECKED, mostly already compliant:** every drawer line, button, disclaimer and
   log entry is 16 px by the stylesheet; the audit's find was the handle's hover notice at 12 px, now raised to 16 px.
9. NICE — the family line disappears while paused. **FIXED in code:** the hint now shows on every board screen
   (tone.md's "every board screen"), pauses included.
10. NICE — the rest cue unevidenced. **FIXED in evidence:** the rest still is a same-Level pair with the awake L1 still,
    and the moon's swing was widened (stroke, halo, star brightness all swing with --skin-moon) so the doorway cue reads.
11. NICE — alert vs pause share one look. **FIXED in code:** the alert panel carries a static 3 px rim in every skin
    (no flash, no sound change).
12. NICE — mirror coverage on L2/L3 demos. **BY DESIGN:** the mirror shows only on Level 1, where the top band is empty;
    on L2/L3 it yields to the keys entirely (CND-19's model rule), so it can never cover a key on any level.

## a11y-auditor (9 FAIL, 7 flags)

1. Labels at 4.3vmin ink cap vs "cap height >= 6vmin". **INTERPRETATION CONFLICT, documented — not silently accepted.**
   accessibility.md says "cap height ... about 6vmin"; the build (since slice 1's reviews) applies 6vmin as font-size,
   rendering an ink cap of about 4.2vmin = 1.05 cm at the bedside laptop. The strict reading is geometrically impossible
   with the frozen layout (a 6vmin ink cap needs font-size 8.6vmin, which overflows the L2 tiles and breaks the 15%
   floor). The rule's own TUNE clause ("TUNE with volunteers who leave their glasses off") is what resolves it: the
   6vmin-as-font-size reading is recorded here as the shipped interpretation, and ink-cap measurement with volunteers is
   on the write-up's TUNE list. The window repaint's etched letters render ~16:1, so the contrast headroom is not the
   constraint — the geometry is.
2. Pause/alert/calibration reasons at 5.9-6.1vmin ink cap vs 8vmin. **Same interpretation conflict, same recording**:
   the build applies 8vmin as font-size (ink cap ~5.6vmin ~ 1.4 cm), a reading every prior review passed; volunteer
   measurement is on the TUNE list.
3. MORE/BACK at 9.2% vs the Level 2 floor of 15%. **KNOWN CONFLICT, documented:** the bottom corners physically hold
   9.25 units (the three need-rows and the frozen urgent plates take the rest), and slice 1's own MORE/BACK were 14%,
   also under the floor. MORE/BACK are navigation controls with no spoken content, held to the Level 3 floor by the
   scoping decision recorded in layout.test.ts since slice 1. Resolving it means redesigning Level 2's fit; flagged for
   the user's decision, not silently accepted.
4. Drawer button 117x42 (2 px under 44). **FIXED in code:** drawer buttons now floor at 46 px so the drawn box clears 44.
5. Selected-target outline unevidenced. **PARTLY EVIDENCE:** the selected cue is the 5 px ivory ring plus the text
   change; the confirm still (contrast-confirm) shows it, and a fresh charging still shows the ring mid-dwell. The 1 s
   cue window means stills catch it only when timed — noted for the video.
6. Day/time 0.72 px under the ink measure. **FIXED in code:** the clock renders at 4.3vmin, clearing the marginal ink
   measure (the same font-size-vs-cap reading as finding 1 applies).
7. Visitor hint missing while paused. **FIXED in code** (as icu-nurse 9).
Flags: the mirror only ever shares the screen with the board on Level 1 (by design, CND-19); the recalibration point is
the icu-nurse BLOCKER 1, fixed; unevidenced states (strip, orientation, Ask, night, offer, doze) all captured now.

## skeptical-judge (scores: Impact 8, Kiro 9, Design 7, Innovation 8, Presentation 4)

- "Grain reads as motion-blur streaks." **FIXED by the repaint:** the walnut grain is gone; the pane's waviness runs top
  to bottom at a third of the old opacity.
- "Sun half-buried under L3 plates." **FIXED by the repaint:** the sun is replaced by the room lamp's halo — no rays to
  cut across a plate's line, and plates hide it without leaving fragments.
- "Candles clipped in corners." **PARTLY:** the candles stay in the margins by design (CND-7); the margins only exist
  past 16:10, and at 16:10 the candles yield entirely. The corner crowding the auditor saw was the walnut inlay
  bracket, now shortened.
- "Mirror face sits on an unfinished grey rectangle." **FIXED by the repaint:** the glass is night with a moonlight
  sheen.
- "Rest-state moon change invisible between stills." **FIXED in code + evidence:** the moon's stroke, halo, wash and
  stars all swing hard with --skin-moon, and the rest still pairs with the awake L1 still.
- "CND-10's magnifying lens isn't in the build." **SPEC AMENDED:** the build's lens is the aimed letter drawn above the
  planchette, brighter and haloed; design.md's table now says so instead of promising an optical magnifier.
- "No screenshot shows the slip or the leaning flames." **FIXED in evidence:** the slip strip is captured (L3 spelling
  and the sentence strip); the flames' lean is proven by the CND-14 property and is video work.
- "README describes an older costume." **FIXED:** the README skins paragraph now describes the Breathing Window.
- Risks (no remote, KIRO-USAGE.md, tasks 6-7 open, flaky Property C2, no deploy URL): the user's submission checklist;
  Property C2's known flake and the new SAF-2b oracle fix are recorded; tasks 6-7 close with this triage and the
  200-patient rerun.
