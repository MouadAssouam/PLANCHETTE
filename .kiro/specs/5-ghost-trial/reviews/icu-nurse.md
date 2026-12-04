# ICU Nurse Review — Spec 5: ghost-trial

*Saved verbatim from the read-only `icu-nurse` review against `.kiro/specs/5-ghost-trial/requirements.md`.*

1. **At the bedside:** The trial's own first finding is the worst 3 AM failure it can test for: the head brushes `CAN'T BREATHE` on its way past (it sits beside `PAIN`), the `Confirm_Offer` opens, and the head comes back to rest. Nothing cancels the offer, so the next deliberate aim crosses the confirm target — which covers the targets behind it — and dwells there. An alert nobody meant, and it passed the confirm step, so it pages the nurse for an emergency that is not happening. Twice in a shift and the nurse stops running to that room, which is exactly when the real `CAN'T BREATHE` arrives.
   **Rule:** `SAF-2`, `ATT-2` (no time limits, so a timeout is the wrong fix), `product.md` (no urgent alert that was not asked for).
   **Fix:** An open `Confirm_Offer` closes as "not confirmed" (`SAF-2`) once the head has rested in the Rest_Zone for the re-arm time (400 ms). No countdown while the head stays out of the Rest_Zone — a slow patient must never lose their offer (a 5 s timeout was rejected for exactly that reason). Every seed of this class becomes a regression test. **Severity:** BLOCKER

2. **At the bedside:** The calibration sweep asks for a "still" head by watching the raw spread of the pose under a limit for a whole second. An ICU patient does not hold still: tremor of 1–3° and the tracker's own jitter put the raw spread over any such limit, so the neutral is never taken, the sweep spins until it times out, and the nurse watching from the glass concludes the board cannot be set up for this patient. On the first trial run, 39 of the 111 patients the tracker could see never finished calibration.
   **Rule:** `SAF-1` (reachable in one selection, at every level — impossible before a neutral exists), `clinical-context.md` §1 (setup in seconds, not minutes; no training).
   **Fix:** The still test runs on a 300 ms average of the pose; the neutral is still the median of the raw readings, so a tremor does not move the board's centre. The sweep says plainly, in copy, when it gives up and what the patient still gets. **Severity:** BLOCKER

3. **At the bedside:** The Level recommendation used to read only the calibrated range. A patient with a large range and a wobbling, sometimes-lost reading is exactly the patient a wide range produces, and the old rule sent them to Level 3 — letters 9% of the board wide. In the pre-fix run the level check came back "too high" for 50 of 50 patients: every simulated patient was recommended a Level the trial could not show they could use. "Too high" is the dangerous direction: the patient tries, misses the small letters, and is recorded as unable to call.
   **Rule:** `SAF-1`, `clinical-context.md` §1 (one question at a time; never rely on sound alone).
   **Fix:** The recommendation also reads what the sweep measured — wobble and frames lost — and caps the Level. The board says why in plain words (`calibrationLevelCappedLine`). Keep the before/after of the level check as a saved experiment file so the change is visible, not claimed. **Severity:** BLOCKER

4. **At the bedside:** When the sweep is skipped, or times out, the neutral used to stay at zero. A head resting 15° off the tracker's zero then steers a pointer that parks at the board's edge: every aim misses, nothing is ever selected, and a patient who could use the board is recorded as one who cannot.
   **Rule:** `SAF-1`, `SAF-8` (say why in plain words), `CAM-1`.
   **Fix:** Skip and a timed-out sweep keep the neutral the sweep did measure. If none was taken, the pointer learns the neutral from the first still second, on the 300 ms average, and tells the patient and nurse that it is still finding centre. **Severity:** BLOCKER

5. **At the bedside:** The tracker cannot see a third of these patients: in the first run, 18 of 50 (36.0%) had the face found in under half the frames it was drawn in view — distance over 110 cm, dim or night light, a nasal cannula, a taped breathing tube, the darkest skin tones. These are the patients of the unit this board is for. If the trial let them keep a working pointer, the report would bless a board that shows a calm screen and does nothing for exactly the people who need it.
   **Rule:** `SAF-1` ("in every skin"), `GT-12`, `GT-15`, `clinical-context.md` §1.
   **Fix:** A face that is never found is always lost, in the error model as on the camera: such a patient gets no pointer and no invented numbers. The report counts them as their own group — never averaged into reach, never counted as a level-check miss — with their own column in every table. **Severity:** BLOCKER

6. **At the bedside:** "More light, camera closer or straight on" is a menu, not advice. If the face is lost because the camera is 110 cm away, adding light does nothing; the nurse tries each item in order, nothing works, and the board is written off as broken at setup while the patient waits.
   **Rule:** `GT-15`, `clinical-context.md` §1 (under 30 s setup).
   **Fix:** The setup lines tie the advice to what the sweep actually saw, in plain words and one line each: a face seen rarely gets the light/closer line with `Recalibrate` or choose a Level yourself; a capped Level gets its own reason. Each composed line has a test, so the words on screen are the words that were reviewed. **Severity:** SHOULD

7. **At the bedside:** The gate (`GT-4`) certifies a plain face at rest *in daylight*. The hardest use of this board is 3 AM, and the trial's unseen group clustered on night-light and dim light at distance. A daylight proof must never be read as a night proof — on the ward, the night numbers are the ones that decide whether a patient can call for help in the dark.
   **Rule:** `GT-4`, `GT-12`, `GT-20`, `clinical-context.md` §1 (never rely on sound alone; night is when it matters).
   **Fix:** Keep the gate as the floor it honestly is. Split every tracker measure by light in the report's maps, and say in "What this does not show" that the gate never measured night brightness. Setup's advice puts light first for a face seen rarely. **Severity:** SHOULD

8. **At the bedside:** The trial used to feed the board a recentred, smoothed pose, while the real camera path fed the tracker's raw pose straight in. Pass in simulation, wander at the bedside: on the baseline run the real path reached 0.5% of aims while every simulation looked healthy. No nurse can see this difference from the glass — it just looks like the patient "fails" at random.
   **Rule:** `GT-10`, `tech.md` (measure the thing that ships).
   **Fix:** One camera pointer — recentre, one-euro smoothing, a learned neutral — used by `src/main.ts` and by the trial alike, so the pipeline the trial scores is the pipeline the patient has. **Severity:** BLOCKER

9. **At the bedside:** The pointer's neutral estimate was fed raw readings, so its centre followed the tracker's jitter: a patient holding perfectly still watched their aim drift across targets and learned to over-correct, which reads at the bedside as "the patient is agitated" when the patient is doing everything right.
   **Rule:** `SAF-4` (the rest zone selects nothing — only true if the centre is honest), `ATT-2` (no surprise motion).
   **Fix:** The neutral estimate takes the 300 ms average, not raw readings, so the centre holds still when the head holds still. **Severity:** SHOULD

10. **At the bedside:** "0 false alarms" computed over a group where nothing can happen is a claim about nothing. With a third of patients unseen, the quiet ones deflate every safety number: of course they produced no false alarms — they produced nothing at all. The headline must not be able to look safe because the hardest patients were invisible in the average.
    **Rule:** `GT-11`, `GT-12`, `product.md` (zero accidental output in 60 minutes of rest).
    **Fix:** False-alarm-zero is claimed on the patients the tracker saw, with every seed listed; unseen patients are excluded from level-check misses and carry their own column and their own headline; and every false alarm that does appear becomes a regression test from its seed, with the cause fixed and a row in `docs/evidence/counterexamples.md` (`GT-13`). **Severity:** BLOCKER

11. **At the bedside:** Demos happen on the same laptop at the bedside. `?trial=<seed>` draws a simulated face exactly where the live preview lives; if anyone can read it as the patient's camera, a judging demo becomes "the board watched a patient who was not there", and that is a trust failure no table repairs.
    **Rule:** `GT-18`, `SAF-10` (Demo is never the patient).
    **Fix:** Replay only in a Demo_Session, labelled "Simulated patient <seed>. No camera.", mirrored like the preview, never covering a Target, the alert or a safety text, paused while the tab is hidden, and never opening a real camera. **Severity:** SHOULD

12. **At the bedside:** The pose recorder is a dev page that watches a patient. If it could ever leave a frame on disk, a patient's face leaves the room inside a JSON nobody audited. Angles and tracker flags are the only thing it may store — no video, no image, by construction, not by promise.
    **Rule:** `GT-19`, `clinical-context.md` §1 (minimum data).
    **Fix:** The recorder saves only head angles and flags per frame, is absent from the production build, and the replay feeds a recorded trace through the board exactly as it feeds a camera-pass trace, with a test over what the recorder is allowed to touch. **Severity:** SHOULD

Fix these three first: 1, 2, 3.
