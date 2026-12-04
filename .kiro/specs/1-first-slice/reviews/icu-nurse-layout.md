# ICU nurse review: the board layout and its text sizes

- **Reviewed:** `layout-options.md` Option 2 with the shared frame (§4), plus the user's three gap fixes: CAN'T BREATHE's own label at 6vmin, the Level 3 strip versus the spelling line, and keeping the 15% need minimum.
- **User's decision:** "Apply the nurse's fixes". Task 5.1 implements them; see the task 5.1 report and `src/board/layout.ts`.

The review follows, word for word.

---

1. **At the bedside (proposal item 6, Alert_Panel: disagree):** Only the alert name was fitted. In the frame's 66 × 34 box, "CAN'T" / "BREATHE" at 8vmin uses about 26 of the 31 inner units. That leaves about 5 units for "Started at 03:14.", "Acknowledge in the nurse menu." and "This board does not replace the hospital's call system.", and with both alerts active the three name lines need about 39 units. The chime is the same for CALL and CAN'T BREATHE, so from the glass these words are my only way to tell them apart.
   **Rule:** ALR-1, ALR-2; Req 11.1, 11.2, 11.13, 22.2. See layout-options.md line 140, src/copy/index.ts lines 270–284, and design.md line 445 (one chime pattern).
   **Fix:** Fit the worst case and add it to the text-fit test before approving: both names at ≥ 8vmin with CAN'T BREATHE first, plus each start time, the Acknowledge line and the call-system line at ≥ 3vmin. A 66-unit box can't hold this. The full bottom band, {0, 64, 160, 36}, fits both names on one 8vmin line (about 128 of 157 inner units) and leaves about 20 units below for the rest. **Severity:** BLOCKER.

2. **At the bedside (missed by the proposal):** The patient reaches CAN'T BREATHE and the head drops before the confirm. My only cue at the glass is the handle text "CAN'T BREATHE selected, not confirmed" (17.11, blocker 1 of my last review). The frame gives the Nurse_Handle 12 × 8 units and fills the rest of the top bar, so this text has no rectangle and no size. At 4vmin it is about 110 units wide.
   **Rule:** Req 10.11, 17.11; SAF-2, SAF-8. The strings are in src/copy/index.ts lines 355–358, and layout-options.md lines 124–143 has no entry for them.
   **Fix:** Add the notice text to the frame and to the text-fit test: one line per waiting notice, CAN'T BREATHE first, at ≥ 4vmin (the clock's floor), with both notices shown at once. The top bar is full, so the frame has to say what gives way. The notice must not shrink to fit the handle. **Severity:** BLOCKER.

3. **At the bedside (proposal item 4, agree with a condition):** At 30 units wide, CAN'T BREATHE shows at about 4vmin (7 mm), the smallest words on the board, for the patient who most needs to find them. But if the widened tiles run to the screen edge, they also catch the pointer whenever the head turns past the mapped range with a slight lift, as when the patient turns toward a visitor or the door. Today that pointer rests in the empty gap beside CALL.
   **Rule:** Req 22.2, 23.3; SAF-1, SAF-2. See src/board/layout.ts lines 148–149, design.md lines 329–350, and the 6.2° floor in the notes of src/sim/profiles/small-range.json.
   **Fix:** At W = 160, use CALL {2, 9, 44, 25} and CAN'T BREATHE {114, 9, 44, 25}. The inner edges stay at x 46 and 114 (4.25° of turn, as today), the centres move to 7.0°, and a head turned past the range lands on an empty 2-unit edge. Show CAN'T BREATHE on two lines at about 6vmin and CALL no larger. Re-run the reach table, the small-range notes and 23.3 with the new centres. **Severity:** BLOCKER.

4. **At the bedside (proposal item 1, agree with a condition):** One screen is right for a tired, confused patient. But on the binding 13.3-inch 1280×800 screen (17.9 cm tall, so 1vmin is about 1.8 mm), 4.5vmin is about 8 mm, not 1.1 cm. 6vmin is the size that comes to 1.1 cm, and accessibility.md's 1.5 cm would be about 8.4vmin. The word that sets the size is GLASSES, which a patient without glasses has to read to ask for them.
   **Rule:** Req 22.2, 3.2; accessibility.md "Text size" (TUNE with volunteers who leave their glasses off); clinical-context §1 (readable without glasses; fewer selections).
   **Fix:** Write 8 mm into the decision and treat 4.5vmin as a floor. Approve it only after the complete Level 2 table (12 needs, 15-unit tiles, widened urgent targets) passes the text-fit test. No such table exists yet: layout-options.md lines 175–191 use 11–12-unit tiles and leave HEARING AID and THE TUBE without a rectangle. By my count the frame holds about eight 15-unit-tall needs at 4.5vmin: three per side column and two in the top centre. If it doesn't close, use Option 3 with its verified page A as the first page: MOUTH DRY, PAIN, SUCTION, MOVE ME, TOO HOT and TOO COLD at 6vmin (lines 204–215), and page B at whatever size fits (about 5.3vmin per the analysis). Level 3's 28 keys at 6vmin need the same check. **Severity:** SHOULD.

5. **At the bedside (proposal item 2, agree with a condition):** Under the Default_Range, an 11-unit tile is 1.8° of head lift and a 15-unit tile is 2.4°. Calibrating to a small range in spec 2 makes both smaller. The tremor profile moves the head 2° at 6 Hz, so each unit of height is margin before the pointer slips off and the charge restarts.
   **Rule:** Req 3.2; accessibility.md "Target size": shrink only while volunteers' accidental selections stay at zero and the median time to select stays under 3 s.
   **Fix:** Make 15 units a hard floor in the geometry test (task 5.2). If the needs don't fit at 15, go to Option 3 (entry 4) rather than to shorter tiles. **Severity:** SHOULD.

6. **At the bedside (missed by the proposal):** The patient turns toward a visitor or the door with the head slightly up, and the pointer stays on CALL or CAN'T BREATHE long enough to open a confirm. The confirm then waits with no time limit in the top centre, which is where a slight upward look straight ahead lands. So two ordinary looks, each held for one dwell, can start an alert and say "I can't breathe. Please come now." in front of the family.
   **Rule:** Not covered. SAF-3 covers only head drops and rolls, and no ghost profile or test generator turns the head this way. The nearest rule is product.md's success measure (no urgent alert at rest).
   **Fix:** Add a rest-mode fast-check generator beside 23.12's slow rolls. It turns the head 10–40° to either side with a 0–8° lift, holds 1–10 s, then looks straight ahead with a 0–8° lift. Assert no Alert and no speech, and report the Confirm_Offers and Unconfirmed_Notices it raises with both the old and the new urgent rectangles. **Severity:** SHOULD.

7. **At the bedside (proposal item 6, pause message: agree with a condition):** In the frame's 70 × 34 pause box, "Paused for care." takes two 8vmin lines (about 26 of 31 inner units). That leaves about 5 units for "Selection is off. Resumes by itself at 03:22.", so the resume time I asked for ends up near 1.5vmin. Also, during an alert the Alert_Panel covers x 94–130 of the Message_Strip, so a sentence the patient adds, such as "I need suction.", is cut off.
   **Rule:** Req 8.6, 18.7 (my review item 5), 13.14; SAF-8. See layout-options.md lines 140–141 and src/copy/index.ts lines 244–264.
   **Fix:** Fit the whole message, not just the reason. When no alert is showing, the full bottom band holds "Paused for care." on one 8vmin line (about 87 units) and the rest on one 5vmin line (about 143 units). A sentence said during an alert must stay readable, either in the strip or inside the panel. Test a pause and an alert shown together. **Severity:** SHOULD.

8. **At the bedside (proposal item 5, disagree):** Spelled words are the messages no target offers, and in an isolation room I read them through the glass. At 5vmin (about 9 mm) they are below the 8vmin doorway size, so I have to gown up to find out what was said.
   **Rule:** Req 13.14 (my review item 6), 13.15, 14.4; clinical-context §1 (the nurse may be outside an isolation room).
   **Fix:** On Level 3, show each sentence at the largest size that fits, up to 8vmin for the first 8 s. One 8vmin line in the Level 3 box (about 97 units) holds "Yes.", "No." or a spelled word such as HELLO. SPEAK empties the Spelling_Line (14.4), so the strip can also use that line's band until the next letter is selected. 5vmin stays the floor. **Severity:** SHOULD.

9. **At the bedside (proposal item 3, agree with a condition):** "YES, CAN'T" / "BREATHE" at about 7.3vmin is larger than the CAN'T BREATHE label and ends on the same BREATHE line as that tile. It also never leaves YES alone on a line, where a confused patient could take it for the YES target. "YES," / "CAN'T BREATHE" at 5.4vmin would put the step that starts the alert under the 6vmin label floor.
   **Rule:** Req 10.3, 22.2; my review item 10. design.md lines 259–262 and task 5.1 (tasks.md lines 124–134) still say "YES," over "CAN'T BREATHE".
   **Fix:** Fix the break in the label itself ("YES, CAN'T" / "BREATHE") so the browser never re-wraps it. Keep "YES, CALL" on one line at ≥ 6vmin. Update design.md and task 5.1 to match. **Severity:** SHOULD.

10. **At the bedside (proposal item 6, hint and banner: agree for the hint, agree with a condition for the banner):** A visitor can step up to the screen to read a 2.5vmin hint (about 4.5 mm). The banner is read by me at the door during a demo alert, where "CAN'T BREATHE" shows at 8vmin, the chime sounds like a real one, and "Demo, not the patient." is too small to read.
    **Rule:** SAF-10; Req 4.3, 4.4, 13.12; clinical-context §1 (family).
    **Fix:** Keep both at about 2.5vmin in the top bar. In a demo session, also put "Demo, not the patient." in the Alert_Panel at its detail-line size. **Severity:** NICE.

Fix these three first: 1, 2, 3.

The millimetre sizes assume a 13.3-inch 16:10 screen shown full screen; with the browser toolbar visible, everything is about 10% smaller. Text widths use Arial Bold advance widths with the analysis's padding and line-height rules. I didn't run the analysis's packing search, so the count of about eight needs in entry 4 is my own and should be checked with that search.
