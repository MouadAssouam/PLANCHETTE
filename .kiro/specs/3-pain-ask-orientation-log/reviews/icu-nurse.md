# ICU Nurse Review — Spec 3: pain-ask-orientation-log

*Saved verbatim from the read-only `icu-nurse` review against `.kiro/specs/3-pain-ask-orientation-log/requirements.md` (with `src/board/layout.ts`, `src/board/model.ts`, `src/copy/index.ts`, and `src/log/log.ts`).*

1. **At the bedside:** On Pain_Flow step 2 (`location`), two targets on the same screen are both labelled `BACK` (the body region and the step-back button), so a patient reporting `7/10` back pain can wipe out their score, or a patient fixing a wrong `9/10` score can accidentally speak and log `"My pain is 9 out of 10. It's in my back."`
   **Rule:** `PAIN-1`, `PAIN-2`, `SAF-6`, `NEV-2`; `clinical-context.md` §1 (no surprises) and §3 rules 5, 18, 19.
   **Fix:** Rename the step-2 navigation target from `BACK` to `CHANGE NUMBER` in `src/copy/index.ts` and keep `BACK` strictly for the body region (Open Question 3). **Severity:** BLOCKER.

2. **At the bedside:** When the nurse starts a Pain re-check (`"How is your pain now?"`) and a tired or confused patient dwells `SKIP` on step 1 and `SKIP` on step 2, Requirement 1.6 speaks `"I'm in pain."` and logs a pain report even though the patient never reported pain.
   **Rule:** `SAF-6`, `NEV-2`, `PAIN-1`, `PAIN-3`; `clinical-context.md` §3 rules 5, 18, 20.
   **Fix:** Speak `"I'm in pain."` on double-skip only when the patient selected `PAIN`; on a nurse Pain re-check, skipping both steps or dwelling `NOT NOW` must speak nothing, log `"not answered"`, and return to `'board'`. **Severity:** BLOCKER.

3. **At the bedside:** Opening the page at 3 AM puts the Orientation_Card on screen before the camera is started or calibrated, while Requirement 4.4 blocks the live preview on that card and `OK` cannot be dwelt without an active calibrated pointer—stalling setup past 30 seconds or trapping an uncalibrated patient on the opening card.
   **Rule:** `SKN-5`, `CAM-1`, `CAM-6`, `LAY-2`; `clinical-context.md` §1 (setup under 30 seconds; calibrate to patient range).
   **Fix:** Keep the Orientation_Card at session start in all sessions including demos and e2e (Open Question 2: never skip via URL switches), let `Start camera`, `Adjust camera`, and `Calibrate` temporarily yield the card so setup and preview work cleanly, and land on the Ward Orientation_Card once calibration finishes or is skipped. **Severity:** BLOCKER.

4. **At the bedside:** Requirement 4.2 permits `"Look at OK to start."` on the Orientation_Card, which instructs eye movement on a head-tracked board so the pointer never moves; worse, a single `OK` placement below `REST` lets a dropping head dismiss the card unread, while placement on a weak side traps a patient with one-sided movement.
   **Rule:** `SAF-4`, `SAF-7`; `clinical-context.md` §1 (small, slow, one-sided head movement; no eye tracking per `product.md`).
   **Fix:** Lock the copy to `"Move your head to OK to start."` (never `"Look at"`), place `OK` clear of the zone below `REST`, and ensure it stays within calibrated reach alongside the nurse's one-click `"Close orientation"` control. **Severity:** BLOCKER.

5. **At the bedside:** Pain_Flow step 1 puts 11 numeric targets (`0`–`10`) plus `SKIP` and `CANCEL` at `≥ 9%` size (Level 3 density), dropping Level 1 (`≥ 25%`) and Level 2 (`≥ 15%`) patients—including during a nurse Pain re-check—onto tiny targets where `10` cannot reach 6vmin cap height and weak or tremulous patients select the wrong score.
   **Rule:** `LAY-2`, `PAIN-1`; `clinical-context.md` §1 (small range, readable without glasses; `accessibility.md` ≥ 15% Level 2, ≥ 6vmin labels).
   **Fix:** Size `0`–`10` large enough for `10` to render at ≥ 6vmin (at least Level 2 scale or a two-page / Level-1-safe range option), keep `0` physically separated from `10`, and place no pain score directly below the `Rest_Zone`. **Severity:** BLOCKER.

6. **At the bedside:** In `model.ts` and `layout.ts`, `Camera on` (`y = 64..78`), `Message_Strip` (`y = 69.72..100`), `Cannot_Call`, and `Confirm_Offer` (`x = 48..112, y = 9..35`) are overlays that disable charging on overlapping targets, yet Requirements 1, 3, 4, and 6 never reserve those bands—so targets that pass mouse-mode tests silently stop charging when the camera runs or collide with `YES, CAN'T BREATHE`.
   **Rule:** `SAF-1`, `SAF-2`, `SAF-8`, `CAM-5`; `clinical-context.md` §3 rules 1, 2.
   **Fix:** Constrain every Pain_Flow, Ask_Session, and Orientation_Card target outside `Camera on`, the steady `Message_Strip`, and urgent rectangles, and explicitly hide and disable any mode target or prompt covered by an open `Confirm_Offer`. **Severity:** BLOCKER.

7. **At the bedside:** Adding `Pain re-check`, 6+ Ask presets, 5 text inputs, orientation place editing, and a 24-hour log viewer into the existing 36%-tall `Nurse_Drawer` (288 px at 1280×800, already holding 20+ controls) creates a scrolled wall where gloved hands miss targets and `Acknowledge` can scroll off-screen during a `CAN'T BREATHE` alarm.
   **Rule:** `ALR-1`, `ALR-3`; `clinical-context.md` §1 (gloves on, seconds not minutes, every nurse control in ≤ 2 clicks; `accessibility.md` ≥ 44×44 px).
   **Fix:** Pin `Acknowledge` in a non-scrolling top bar whenever an Alert is active, and organize the drawer into one-click tabs (`Board`, `Ask`, `Log`, `Camera`) with `Pain re-check` on the default tab so frequent controls stay reachable in two clicks without scrolling. **Severity:** BLOCKER.

8. **At the bedside:** After 3 selections (`PAIN` → `7` → `CHEST`), the patient is stranded on step 3 (`SHARP`, `BURNING`, `ACHING`, `PRESSURE`, `DONE`) with `YES`, `NO`, and `SUCTION` hidden and no nurse button to exit Pain_Flow, forcing a 4th movement (`DONE`) just to return; if the patient selects `PRESSURE`, the strip overwrites `"My pain is 7 out of 10. It's in my chest."` with `"It feels like pressure."`, hiding the score and site from a nurse at the glass.
   **Rule:** `SAF-6`; `clinical-context.md` §1 (tires fast, fewer selections wins); `icu-nurse.md` (visible from outside the room).
   **Fix:** Add a one-click `"Close pain"` control in the Nurse_Drawer, and on step 3 speak only `"It feels like pressure."` while displaying the full combined sentence (`"My pain is 7 out of 10. It's in my chest. It feels like pressure."`) in the Message_Strip. **Severity:** BLOCKER.

9. **At the bedside:** Selecting `0` on step 1 still advances to step 2 (`location`) and step 3 (`kind`), forcing 1–2 pointless movements during a pain re-check and risking confusing output like `"My pain is 0 out of 10. It's in my chest."`
   **Rule:** `PAIN-2` (needs an explicit carve-out for `0`); `clinical-context.md` §1 (every extra movement costs something, no surprises).
   **Fix:** When the patient selects `0`, immediately speak `"My pain is 0 out of 10."`, log `amount: 0, location: null`, and return directly to `'board'` without asking location or kind (Open Question 1). **Severity:** SHOULD.

10. **At the bedside:** Leaving Ask_Session or mid-Pain_Flow open across a 10-minute `Pause for care` (suctioning, turning, IV pain meds) means auto-resume traps the patient on a stale question or completes a pre-medication pain score after analgesia was already given.
    **Rule:** `SAF-5`, `PAIN-1`, `ATT-1`; `clinical-context.md` §1 (no surprises).
    **Fix:** Keep Pain_Flow and Ask_Session open with dwell cleared (`SAF-5`) across brief involuntary pauses (`face-out-of-view`, `head-below-range`, `head-held-rolled`), but close both cleanly when `Pause for care` starts or an Alert confirms (Open Question 4). **Severity:** SHOULD.

11. **At the bedside:** The 8 body regions (`HEAD`, `THROAT`, `CHEST`, `STOMACH`, `BACK`, `ARMS`, `LEGS`, `EVERYWHERE`) leave no target for Foley catheter/groin pain, infiltrated hand IVs, or surgical incisions, and none of the three Pain_Flow steps offer `NOT SURE`, `SOMETHING ELSE`, or `NOT NOW`.
    **Rule:** `ATT-3`; `clinical-context.md` §3 rule 12 (every question offers `NOT SURE` or `SOMETHING ELSE`, and `NOT NOW`).
    **Fix:** Keep the 8 plain regions to protect target size, add `OTHER PLACE` (`"It's somewhere else."`) on step 2 so the nurse knows to check lines, catheters, and wounds, and offer `NOT NOW` (and `NOT SURE` on steps 1 and 3) instead of bare `CANCEL` (Open Question 3). **Severity:** SHOULD.

12. **At the bedside:** A gloved miss-click on a one-click `"Clear log"` button wipes 18 hours of pain scores and alerts with no undo, while forgetting to clear `localStorage` between room transfers silently mixes the prior patient's entries into the next patient's handover printout.
    **Rule:** `clinical-context.md` §1 (gloves on, ≤ 2 clicks) and §6 (device-local log privacy and handover).
    **Fix:** Make `"Clear log"` an inline two-click confirm (`"Clear log"` → `"Press again to clear"`, resetting if dismissed) and show a calm drawer notice on load whenever prior non-demo entries already sit in `localStorage` (Open Question 5). **Severity:** SHOULD.

13. **At the bedside:** When a patient who previously opted into Candlelight wakes up confused at 3 AM and selects `WHERE AM I`, Requirement 4.7 restores Candlelight as soon as they dwell `OK`, putting a newly disoriented patient back into dark wood and candle glow without nurse reassessment.
    **Rule:** `SKN-1`, `SKN-2`; `clinical-context.md` §3 rule 15 (Candlelight only when awake, oriented and recovering).
    **Fix:** Stay in Ward after the Orientation_Card closes from start, `WHERE AM I`, or `"Show orientation card"` until the nurse offers Candlelight again, matching `SKN-2` after alerts and night wake. **Severity:** SHOULD.

14. **At the bedside:** After Ask mode returns to `'board'`, the Message_Strip shows only `"Yes."` so a nurse at the isolation glass cannot see which question was answered; Requirement 3.1 also sets no character limit on custom questions or choices, omits an `"or"` warning for yes/no questions, and invites untrained family into the Nurse_Drawer beside `Stop camera`, `Clear log`, and `Acknowledge`.
    **Rule:** `ATT-1`; `clinical-context.md` §1 (family understandable without training, readable without glasses); `tone.md` (no `"or"` in yes/no questions; `accessibility.md` ≥ 6vmin).
    **Fix:** Show the question and answer together in the Message_Strip (e.g. `"Ready to sit up? — Yes."`), cap custom question/choice length so labels stay ≥ 6vmin, warn the nurse if a yes/no question contains `"or"` or a name, and keep Ask mode strictly a nurse control. **Severity:** SHOULD.

15. **At the bedside:** Leaving `VISITOR_HINT` (`"Ask a yes or no question. Watch the board."`) visible during Pain_Flow, Ask_Session, and Orientation_Card tells a scared visitor to ask a yes/no question while `YES` and `NO` are not on screen.
    **Rule:** `clinical-context.md` §1 (anything family-facing must be understandable without training).
    **Fix:** Hide `VISITOR_HINT` whenever `Board_Mode !== 'board'`, matching how `model.ts` already hides it during a pause. **Severity:** SHOULD.

16. **At the bedside:** `src/log/log.ts` records every brief `pause-start`, `pause-end`, and `alert-repeat` as flat entries and Requirement 5.1 omits a log kind for step-3 pain `kind`, so printing 24 hours of non-demo entries buries pain trends and urgent alerts under pages of technical pause chatter.
    **Rule:** `PAIN-1`, `PAIN-3`, `ALR-3`, `SAF-8`, `SAF-10`; `clinical-context.md` §6 (printable for shift handover).
    **Fix:** Define the full pain/re-check/kind log schema and print a scannable patient communication, pain, and alert timeline first, collapsing routine sub-minute pause chatter so handover fits on 1–2 pages. **Severity:** SHOULD.

17. **At the bedside:** Relying on the `4vmin` top-bar `Clock_Line` on the Orientation_Card is hard to read without glasses, letting nurses free-type `"You are in the ICU."` introduces patient-side abbreviations or accidental patient names, and Requirements 1, 3, and 4 do not require every new label and sentence to live in `src/copy/index.ts`.
    **Rule:** `ATT-4`, `LNG-1`, `SKN-3`; `clinical-context.md` §1 (readable without glasses) and §2 (no medical jargon on patient side).
    **Fix:** Render day, date, and time at `≥ 6vmin` inside the Orientation_Card, replace free-text place editing with plain one-click presets (`"You are in the hospital."`, `"You are in intensive care."`), and put every new fixed label and sentence in `src/copy/index.ts` under `copyCatalogue()`. **Severity:** NICE.

Fix these three first: 1, 2, 3.
