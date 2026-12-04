# icu-nurse review: candlelight-costume (spec 6)

Reviewer: ICU nurse walkthrough, 3 AM isolation-room test.
Scope: the 11 shipped-build screenshots listed for CND-30 (7 Candlelight, 3 Ward, 4 contrast), held against clinical-context.md, safety.md, tone.md and requirements.md. design.md was consulted where it documents intent. Most serious first. 12 findings.

---

1. **At the bedside:** The Candlelight recalibration screen ("STILL / Rest your head. Look at the board. / This takes about 20 seconds", contrast-costume-mist) shows the planchette parked on CALL with the label dimmed under the lens, and no line says "Selection is off." (the Ward board's pause panel does say it). If selection stays live during the sweep, the instructed look to the top corners charges CALL, the "YES, CALL" confirm plate rises in the top-centre slot, and the same sweep crosses and confirms it — a false alert from routine recalibration. The pictures cannot prove selection is paused here, and this is the one screen that tells the patient to rest.
   **Rule:** SAF-8, SAF-5, CND-16. **Fix:** Pause selection for the whole Recalibrate/Adjust flow, add "Selection is off." to the STILL panel, keep the pointer visual off the urgent plates during the sweep, and add a test that dwells CALL while recalibration runs. **Severity:** BLOCKER

2. **At the bedside:** Not one screenshot shows what the patient said. No message strip, no ivory slip (CND-13/14), no spelled line with letters in it — in either skin. The drawer says "Speech is not available on this device. Sentences show on screen only", so the strip is the patient's only voice: standing outside the room I cannot read my patient's sentence, and I cannot check it stays plain in Candlelight.
   **Rule:** SKN-3, CND-13, CND-14; CND-29's screenshot list omits this state. **Fix:** Add a doorway-distance screenshot of a completed sentence ("My mouth is dry.") in both skins to the CND-29 set. **Severity:** BLOCKER

3. **At the bedside:** The "YES, CALL" confirm plate (contrast-confirm) sits top-centre — the slot where Level 2 keeps MOUTH DRY and PAIN and Level 3 keeps SPEAK, DELETE and SPACE. Measured on the stills, its rectangle covers SPEAK and SPACE fully and half of DELETE on L3, MOUTH DRY and half of PAIN on L2. No still shows the confirm on L2/L3, so I cannot tell whether those tiles are suppressed while the confirm is up or two targets share one spot while an anxious patient aims.
   **Rule:** CND-3, LAY-1, SAF-2. **Fix:** Screenshot the confirm state on Level 2 and Level 3; if it overlaps a tile, hide that tile while the confirm is active. **Severity:** SHOULD

4. **At the bedside:** In contrast-drawer the planchette parks on the date — "TUESDAY 1 DE…" is under the lens. The day and time are what keep a delirious patient oriented, and the same top strip borders MOUTH DRY and PAIN on Level 2, so a patient looking straight up parks the pointer beside a need tile with nothing marking that zone as different from the rest zone.
   **Rule:** ATT-4. **Fix:** Clip the planchette below the top bar so it can never cover the date, and re-shoot contrast-drawer. **Severity:** SHOULD

5. **At the bedside:** Level 3 letters run as an arch: A–O climb the left leg bottom-to-top, P–Z descend the right leg top-to-bottom (design.md documents why the arcs failed). Scanning any row gives gibberish; a family member who has never seen the board cannot find "W" to help their person spell. The order is deliberate, but nothing on the board, the printed board or the family line teaches it.
   **Rule:** CND-1, clinical-context §1 (family: understandable without training). **Fix:** Add a Level-3-only second line under "Ask a yes or no question. Watch the board.": "Letters: A to O up the left side, P to Z down the right", and time an untrained volunteer finding a named letter. **Severity:** SHOULD

6. **At the bedside:** The costume evidence set never shows the plain moments in this shipped build: no orientation card after Candlelight has been offered, no night-mode wake (must return Ward, SKN-2), no "Paused for care" screen, no PAIN 7 CHEST flow, and the ?ghost=fatigue still shows a healthy board with the pointer at rest — it demonstrates nothing about fatigue. The pictures say nothing about the moments a confused patient actually lives through.
   **Rule:** SKN-2, SKN-5, SAF-8, CND-29. **Fix:** Add costume-build screenshots: orientation card, wake from night mode, care pause with resume time, the end of the pain flow, and a fatigue frame where tracking has visibly degraded. **Severity:** SHOULD

7. **At the bedside:** On Level 2, MOUTH DRY and TOO COLD (and, per design.md, HEARING AID and THE TUBE on later pages) wrap onto two lines. CND-4 says every label fits one line; design.md argues one line for all eight equal tiles cannot fit. At the bedside the two-line labels read fine, but the requirement the judge holds and the shipped build disagree.
   **Rule:** CND-4. **Fix:** Amend CND-4 to permit the measured two-line break (same rule as CAN'T BREATHE) or adopt the seven-one-line layout — pick one, make design.md and the tests agree. **Severity:** SHOULD

8. **At the bedside:** In contrast-drawer the drawer's status lines ("Previous bedside log entries are still on this device…", the prototype disclaimer) render clearly under 16 px. I read them leaning over the bed; the 16 px floor exists for nurse text at arm's length, with gloves, at 3 AM.
   **Rule:** CND-21. **Fix:** Raise every line in the drawer to 16 px or more. **Severity:** SHOULD

9. **At the bedside:** The paused screenshot (candlelight-costume-rest) loses the family line "Ask a yes or no question. Watch the board." — tone.md puts that one line on every board screen. A family member walking in sees only "Face out of view." and no invitation.
   **Rule:** tone.md (family text); SAF-8 itself is met. **Fix:** Keep the family line in the top bar while the board is paused. **Severity:** NICE

10. **At the bedside:** CND-15's doorway cue (moon brightens, candles burn low) is invisible in the evidence: the rest still and the L1 still show the same moon and the same flame sizes. The plain text panel carries the pause alone, which works, but the costume's promised half of the cue cannot be verified from any shipped picture.
    **Rule:** CND-15. **Fix:** Publish a paired active/rest frame at the same level in which the moon-and-candle difference is measurable from the doorway. **Severity:** NICE

11. **At the bedside:** The alert panel and the pause panel share one look — same bottom panel, same type, same dark board behind them. Calm is right and "Acknowledge in the nurse menu." names the stop, but from the corridor "CALL / Started at 23:58." and "Face out of view." read as the same state until I am close to the glass.
    **Rule:** ALR-1/ALR-2/ALR-3 met; glance-distinction not covered. **Fix:** Give the alert panel one static accent (a heavier border weight) — no flashing, no sound change. **Severity:** NICE

12. **At the bedside:** The demo mirror (candlelight-costume-fatigue) fills the top-centre slot. On Level 1 it hides only the sun; on Level 2 that slot holds MOUTH DRY and PAIN and on Level 3 SPEAK, DELETE and SPACE, and no mirror-on-L2/L3 frame exists. Patient sessions never see it (CND-20), but the demo is what trains the nurse and family.
    **Rule:** CND-19/20 met for patients; the demo view is not covered. **Fix:** Shoot a demo Level 3 frame with the mirror up; if it covers keys, shrink or move the mirror clear of the tile band. **Severity:** NICE

---

Fix these three first: 1, 2, 3
