# ICU Nurse Review — Spec 4: night-language-ai-offline

*Saved verbatim from the read-only `icu-nurse` review against `.kiro/specs/4-night-language-ai-offline/requirements.md`.*

1. **At the bedside:** At 3:15 AM, if the USB camera disconnects or tracking dies while `Night_State === 'asleep'`, `'night-asleep'` hides the doorway pause banner (Requirement 1.3), so the nurse walking past the glass sees a calm dark screen while the patient cannot even wake `WAKE` to reach `CALL` or `CAN'T BREATHE`.
   **Rule:** `SAF-8`, `CAM-3`, `NGT-3`, `clinical-context.md` rule 23.
   **Fix:** Suppress the doorway banner only for `'night-asleep'` itself; if the camera enters `lost`, `no-camera`, `denied`, or `busy` during sleep, leave `'asleep'` (or show `"The board cannot call. Use the call button."` at doorway size plus the `Nurse_Handle` notice) while retrying every 5 s. **Severity:** BLOCKER

2. **At the bedside:** Adding `'night-asleep'` to `Pause_Reason` clashes with `src/selection/engine.ts`: an active pause blocks all charging (including `WAKE`), and ending a pause triggers `Re_Arm`, forcing a breathless patient to go `WAKE` (2 s) → back to `REST` (0.4 s) → `CAN'T BREATHE` (1.5 s) → `YES, CAN'T BREATHE` (1.5 s).
   **Rule:** `NGT-2`, `NGT-3`, `SAF-1`, `SAF-5`, `clinical-context.md` rule 23.
   **Fix:** Specify that while asleep only `WAKE` may charge (without being blocked by the `'night-asleep'` pause), and that completing `WAKE` lands on the `Orientation_Card` with `CALL` and `CAN'T BREATHE` immediately chargeable without a `REST` return trip. **Severity:** BLOCKER

3. **At the bedside:** (Open question 2) Placing Level 3 `Completion_Strip` in `x: 39..121, y: 82..98` puts selectable tiles straight through the head-drop zone below `REST` (`x: 66..94, y >= 63`), overlaps `letter-y` (`x: 34.25..43.25, y: 82..93.21`) and `letter-z` (`x: 113.89..122.89, y: 82..93.21`) in `src/board/layout.ts`, and covers the steady `Message_Strip` (`x: 48.11..111.89, y: 80.08..100`) so a dozing patient inserts random words and the nurse cannot read the last sentence.
   **Rule:** `LAY-1`, `SAF-3`, `clinical-context.md` rules 6 and 7.
   **Fix:** Keep `x: 66..94, y >= 63`, `letter-y`, `letter-z`, and the `Message_Strip` clear of `Completion_Strip` (split slots to the sides or relocate above/beside without overlap) and gate completion tiles behind `Head_Drop_Guard` plus a 60-minute doze simulation. **Severity:** BLOCKER

4. **At the bedside:** (Open question 3) When the board switches to `Français` or `Español` and the patient selects `SUCTION` or `CAN'T BREATHE`, Requirement 4.4 changes both the `Message_Strip` and spoken output to that language, leaving an English-speaking 3 AM nurse at the glass unable to tell what the patient asked for or read the handover log.
   **Rule:** `LNG-1`, `ALR-1`, `clinical-context.md` §1 (nurse outside the room, patient does not speak staff's language).
   **Fix:** Keep `Nurse_Drawer` in English, keep `Alert_Panel` urgent names bilingual (`<patient label> / CAN'T BREATHE`), and when `lang !== 'en'`, always display the patient's sentence alongside the fixed-table English sentence in `Message_Strip` and `Session_Log`. **Severity:** BLOCKER

5. **At the bedside:** Requirement 4.1 translates only `TargetId`, `WAKE`, and `OK`, so a French- or Spanish-speaking patient still wakes to an English `Orientation_Card` and `Clock_Line`, enters an English `Pain_Flow` (`"Where does it hurt?"`, `CHEST`, `CHANGE NUMBER`), sees English `Ask_Mode` fallbacks (`NOT SURE`, `NOT NOW`) and `Visitor_Hint`, and can crash or shrink labels below readable-without-glasses size because `src/board/text-fit.ts` has no metrics for accented characters (`é`, `è`, `ñ`, `ç`, `¿`).
   **Rule:** `LNG-1`, `LAY-1`, `ATT-3`, `ATT-4`, `clinical-context.md` §1 (no glasses, family without training).
   **Fix:** Put all patient- and family-facing static copy (`Orientation_Card`, `Clock_Line` weekdays/months, `Pain_Flow`, `Ask_Mode` presets/fallbacks, `WHERE AM I`/`WHAT DAY IS IT`, `Visitor_Hint`) in `src/copy/locales.ts`, measure accented glyphs in `text-fit.ts`, and prove every `fr`/`es` label fits its fixed box at >= 4.5–6vmin. **Severity:** BLOCKER

6. **At the bedside:** (Open question 1) Glossary line 25 says `'check-failed' (warning to nurse with cancel/override)`, which contradicts Requirement 3.3 and would let a rushed nurse force night mode with a blind camera, leaving the patient unable to wake `CALL` or `CAN'T BREATHE` in the dark.
   **Rule:** `NGT-3`, `NGT-4`, `SAF-1`, `clinical-context.md` rule 23.
   **Fix:** Disallow any blind-camera override—remove `override` from the `Night_State` glossary and offer only `"Keep screen awake"` and `"Try night mode again"` (after adding soft room light) on `'check-failed'`. **Severity:** BLOCKER

7. **At the bedside:** Requirement 6 adds `kind: 'ask-options'` to `src/api/suggest.ts` but writes zero acceptance criteria for how the nurse previews, edits, or approves AI-suggested Ask-mode choices in the `Ask` tab before pressing `"Send question"`, or what happens if `/api/suggest` returns after the nurse has already sent the question.
   **Rule:** `AI-2`, `AI-3`, `ATT-1`, `clinical-context.md` §1 (every nurse control reachable in two clicks or fewer).
   **Fix:** Add explicit Ask-mode criteria requiring AI or local suggestions to appear first in the `Ask` tab for nurse review, reach the patient only on `"Send question"` (one click), and drop any in-flight `/api/suggest` response once sent so patient choices never change. **Severity:** BLOCKER

8. **At the bedside:** Level 3 only produces uppercase `A–Z` and `SPACE` with no periods (`src/selection/engine.ts`), so `Name_Stripper` rules looking for `"Dr. ..."` or `"call <CapitalizedName>"` (Requirement 6.5) either leak `"CALL SARAH"` / `"DR PATEL"` to `/api/suggest` or strip `"CALL NURSE"`, and Requirement 5.2's parenthetical implies auto-uploading spelled text before the nurse even asks to translate.
   **Rule:** `AI-4`, `NEV-5`, `clinical-context.md` §5.
   **Fix:** Match name-introduction and title patterns case-insensitively with optional periods across `en`/`fr`/`es` (`MY NAME IS`, `DR`, `MR`, `MRS`, `MS`, `JE M APPELLE`, `ME LLAMO`, `DOCTEUR`, `SENOR`) without relying on title case, and send spelled text to `/api/suggest` `translate` only when the nurse explicitly presses `"Translate spelled text"`. **Severity:** BLOCKER

9. **At the bedside:** (Open question 4) `WAKE` (`x: 48..112, y: 10..34`) is 64 units wide and sits only 3 units above `REST`, while `Head_Drop_Guard` only catches downward pitch drops—a sleeping patient lying at 30–45° whose chin tilts slightly back onto the pillow will hold inside `WAKE` for 2 s and repeatedly flash bright Ward light into a dark room all night.
   **Rule:** `NGT-2`, `ATT-2`, `clinical-context.md` §1 (sleep protection / delirium) and `product.md` (zero accidental output in 60 min rest).
   **Fix:** Add an upward-pillow-tilt sleep profile to ghost-patient tests alongside `small-range` and `fatigue`, and narrow `WAKE` horizontally and widen its gap above `REST` (or tune `Wake_Dwell_Time`) until 60 min of sleep tilt triggers zero wakes while fatigued patients still reach it. **Severity:** SHOULD

10. **At the bedside:** Requirement 6.2–6.4 leaves a race between instant `Local_Predictor` tiles and the 2 s `/api/suggest` timeout: showing local completions immediately means a 400 ms AI reply must be dropped (`AI-3`), whereas waiting up to 2 s pops new targets under a moving pointer mid-word, and one accidental dwell on a long completion forces 6–10 single-letter `DELETE` selections to undo.
    **Rule:** `AI-3`, `ATT-2`, `clinical-context.md` §1 (no surprises, fewer selections always wins).
    **Fix:** Keep Level 3 `Completion_Strip` strictly local and instant (never swap visible tiles on a late `/api/suggest` reply; reserve `/api/suggest` for nurse-side Ask-mode and on-demand translation), and consider letting one `DELETE` immediately after a completion undo the inserted word. **Severity:** SHOULD

11. **At the bedside:** When a gloved nurse clicks `"Night mode"` on the bedside laptop (Requirement 3.1), the nurse's own face or hand can block the camera during the 2 s brightness check (causing a false `'check-failed'`, or worse, passing on the nurse's face while the patient's dimmer face fails), and Requirement 1.2 does not say what happens to an open `Confirm_Offer` if night mode starts mid-confirm.
    **Rule:** `NGT-4`, `SAF-2`, `clinical-context.md` §1 (seconds, not minutes, with gloves on).
    **Fix:** Close any open `Confirm_Offer` as `"not confirmed"` (`SAF-2`) when night mode starts, show a calm line during `'checking'` (`"Checking face tracking at night brightness. Step clear of the camera."`), and validate tracking against the patient's calibrated range. **Severity:** SHOULD

12. **At the bedside:** Hospital laptops offline at 3 AM frequently lack local French or Spanish `speechSynthesis` voices; switching language (Requirement 4.4) without checking installed voices either speaks French/Spanish in an unintelligible English accent or fails silently while shrinking the `Message_Strip` back to 5vmin after 8 s.
    **Rule:** `clinical-context.md` §1 (never rely on sound alone), `tone.md` (`speech-unavailable`).
    **Fix:** Check `speechSynthesis.getVoices()` for a voice matching the selected `Language_Code`; if missing, keep the `Message_Strip` at 8vmin (as with `speech-unavailable`) and show a calm `Nurse_Drawer` notice (`"No voice for this language on this device. Sentences show on screen only."`). **Severity:** SHOULD

13. **At the bedside:** Requirement 7.2 only runtime-caches `/assets/` built JS/CSS bundles rather than pre-caching all built chunks on install, so if Wi-Fi drops before the nurse presses `"Start camera"` or switches languages, any lazy-loaded chunk fails and leaves the board broken offline.
    **Rule:** `NEV-6`, `clinical-context.md` §1 (under 30 s setup, no internet required for core board).
    **Fix:** Pre-cache all built Vite JS/CSS entry and lazy chunks (or bundle core camera/locale modules eagerly) in `public/sw.js`, and extend Requirement 7.3's offline Playwright test to start the fake camera and switch languages after `setOffline(true)` + reload. **Severity:** SHOULD

14. **At the bedside:** Opening `?night=1` (Requirement 2.4) without `?demo=1` or an active camera starts in `'asleep'` with no pointer input (`CAM-1`), while `'night-asleep'` hides the doorway `"The camera is off"` / `"No pointer is on"` notice—making a dead screen look like working night mode.
    **Rule:** `CAM-1`, `SAF-8`, `NGT-4`.
    **Fix:** Limit `?night=1` to a `Demo_Session` (matching `?skin=candlelight`), or display the camera-off / no-input notice visibly whenever `'asleep'` has no active input source. **Severity:** SHOULD

15. **At the bedside:** Requirement 5.2 displays `"<original> / <translation>"` without marking which half is machine-translated, does not log the translation alongside the verbatim original for 7 AM shift handover, and Requirement 4.4 drops the accents on `"Francais"` and `"Espanol"` in `Nurse_Drawer`.
    **Rule:** `LNG-2`, `NEV-2`, `clinical-context.md` §6.
    **Fix:** Stack exact patient text on line 1 with `"Translation: <text>"` on line 2, log both verbatim original and marked translation in `Session_Log` when translated, and spell the drawer controls `"Français"` and `"Español"`. **Severity:** NICE

Fix these three first: 1, 2, 4.
