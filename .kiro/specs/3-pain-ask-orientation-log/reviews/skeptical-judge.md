# Skeptical judge review: slice 3, pain flow, Ask mode, orientation card, bedside log

*The skeptical-judge agent (its role: .kiro/agents/skeptical-judge.md) reviewed the built slice read-only, using the spec (.kiro/specs/3-pain-ask-orientation-log/), src/pain/, src/ask/, src/log/, src/copy/, e2e/clinical-flows.spec.ts, docs/evidence/ and the README. Saved verbatim. The scores are one model's opinion of the repo, not evidence; the findings and risks are what matter. Notes on what was done follow the review.*

---

**Stage One:** PASS. The slice is built in Kiro (spec, one nurse review applied, hooks, property tests). Theme fit is thin for this slice. It is deliberately plain Ward-style clinical work, and the spooky Candlelight design belongs to other slices.

**Not verified:**
- I could not list `.kiro/hooks/`, `.kiro/agents/` or `.kiro/specs/3-pain-ask-orientation-log/reviews/`. I only read `icu-nurse.md`, so a missing a11y or skeptical-judge review for slice 3 is unconfirmed.
- I could not list `docs/evidence/screenshots/`. The first 30 of 57 files show only older slice-1 and slice-2 images, and `tasks.md` says `spec3-*.jpg` exist.
- No video was given, so Presentation is scored from the README and the repo.

| Criterion | Score | Evidence | Holding it back |
|---|---|---|---|
| Potential Impact | 7 | The flow matches what patients need. `src/pain/pain.ts` makes 3 selections for "PAIN 7, CHEST", 0 finishes at once, and a re-check double-skip logs "not answered" and speaks nothing. `src/ask/ask.ts` freezes choices and always adds NOT SURE or SOMETHING ELSE, plus NOT NOW. `src/log/storage.dom.ts` and `log.ts` give a 24-hour expiry and a handover that leaves out Demo entries. | All three `e2e/clinical-flows.spec.ts` tests run with `?mouse=1`, so every entry is a Demo entry. The handover test only checks that Demo entries are absent. No test or screenshot I could see shows a handover with real entries. `window.print` is stubbed and `@media print` is never rendered. The "under 60 s" goal is unmeasured: the README says volunteer timing is not done. |
| Technological Implementation | 7 | `requirements.md`, `design.md` and `tasks.md` exist, and 9 of 9 tasks are ticked. `reviews/icu-nurse.md` lists 17 findings, and `requirements.md` ("Changes after the ICU nurse review") records each as applied. `pain.test.ts` names PAIN-2 and uses fast-check. | The "Spec 3" section of `docs/evidence/counterexamples.md` has three rows, and all say "(none, deterministic)". They came from e2e and screenshots, not from fast-check. The slice has no recorded property-found bug, unlike slices 1 and 2. Spec and code have drifted:<br>• `requirements.md` 3.5 says the strip reads "`<question> — <answer>`". The code and the e2e assertion use a space.<br>• `formatHandover(entries, offset)` in the spec takes a `SessionLog` in `log.ts`.<br>• The spec collapses "sub-minute" pauses. The code counts every `pause-start`, however long.<br>• Only one review (nurse) is visible for slice 3, and the nine tasks are coarse. Task 8 covers the DOM, CSS and `main.ts` together.<br>• `tasks.md` says "11/11 e2e passing" under `clinical-flows.spec.ts`, but that file holds 3 tests. |
| Design | 7 | The nurse review shows real bedside thinking: the duplicate BACK label, the silent double-skip, Acknowledge pinned during an alert, and a two-click Clear log. Screenshots were inspected, and the layout fixes for step 3 and Ask choices under the swollen strip are recorded in `counterexamples.md`. | Pain amount tiles are 13 units tall on a 100-unit shorter side. That is 13%, below the 15% Level-2 floor in `accessibility.md`. The nurse asked for "at least Level 2 scale" (finding 5). The spec instead wrote `w ≥ 13, h ≥ 14` (Req 1.2) with no recorded exception. Pain also opens for a re-check at any level, including Level 1. Ask-mode silently drops the question from the strip when it has a lowercase `x` or `z` or a hyphen (see Risks). The e2e looks for "Demo:" in the log list, while the spec says "[Demo]". |
| Innovation / Idea | 6 | The reorient-forces-Ward rule (`skin.ts`, Req 4.6–4.7) and the rule that a re-check never infers a score are not standard in AAC boards. The immediate `0` and the combined strip text (`pain.ts` step 3) are sensible. | Most of the slice is established practice: a numeric pain scale, a body map, preset questions, a log. Nothing in the repo shows how this differs from existing ICU communication boards beyond the head-dwell input, which belongs to other slices. |
| Presentation | 5 | The README "Clinical flows (slice 3)" bullets state the flows plainly. `KIRO-USAGE.md` is clear and checkable. | The README is text only for this slice. It has no embedded screenshot, no sequence for the nurse to patient to handover story, and no statement of what is demo-only. It uses internal jargon like `>= 6vmin` and `data-target`. `KIRO-USAGE.md` §3 lists slice 3 as "9 tasks" and gives no account of what the nurse review changed in the code. I cannot judge the video. |

**Weakest: Presentation (5).** The slice's evidence is one dense README paragraph. A judge who skims will not see "PAIN 7, CHEST" end to end, or the print view.
1. Show the three-selection pain flow, an Ask question and answer, and a handover page that contains only non-demo entries. Real entries need a non-mouse session or an explicitly labelled one. Expected gain is +2.
2. Put two or three of the slice-3 screenshots next to the README claims (Orientation card, pain step 2, Log tab and print view). Claims with no image earn nothing. Expected gain is +1.
3. Add a "what changed because of the nurse review" table: finding, then what the board does now. This makes the Kiro and clinical story visible in the same place. Expected gain is +1 on Presentation, and it could lift Technological Implementation by about +0.5.

**Risks:**
1. **Ask strip drops the question.** `MEASURED_STRIP_CHAR` in `src/ask/ask.ts` (after line 121) is `/^[A-Za-wy0-9 ',.:?]+$/`. It rejects lowercase `x` and `z`, hyphens and `!`. A question like "Do you feel dizzy?" falls back to the answer alone. A nurse at the glass then sees only "Yes.", which is the failure nurse finding 14 was meant to fix. The fallback can also uppercase and strip the patient's custom choice text in the strip. `counterexamples.md` ("Spec 3", first row) confirms that unmeasured `x` and `z` were the trigger and that the fix was to fall back, not to measure the characters. I did not check the table in `text-fit.ts`.
2. **PAIN-2 wording mismatch.** `safety.md` PAIN-2 and `product.md` item 7 say "BACK" fixes a wrong number. The build uses `CHANGE NUMBER`, and no steering file was amended. The description and video must say CHANGE NUMBER. A judge comparing the safety text with the app sees a mismatch.
3. **Undersized pain targets.** The 13% tile height (see Design) breaks `accessibility.md` with no recorded exception.
4. **Unverified claims.**
   - The "11/11 e2e passing" count and the "spec3-*.jpg" screenshots are stated in `tasks.md`, and I could not confirm either.
   - The README lists slice-4 features as working. Keep those out of any slice-3 pitch.
5. **Print view untested.** `@media print` is never rendered in any test. Judges who print the handover see unchecked output.
6. **Re-check loses a selected score.** In `pain.ts` the location step logs "not answered" on NOT NOW even if the patient already chose, for example, 7. That is defensible because nothing was spoken, but a patient-chosen number is discarded. Document it or log it.
7. **Not slice-specific, but check them:**
   - `.gitignore` does not list `.kiro` (good).
   - The MIT licence appears only in the README. Check that GitHub's About section shows it.
   - Check that `master` is the default branch and the demo stays online until judging ends.
   - Check that the video avoids the board-game trademark.

---

## What was done with the review

Nothing in the code was changed. These are the decisions waiting for the user:
- **Ask strip drops the question** (risk 1): a real defect to fix in `src/ask/ask.ts` and `text-fit.ts`.
- **BACK versus CHANGE NUMBER** (risk 2): either amend `safety.md` and `product.md`, or rename the control.
- **Pain tile height** (risk 3): raise it to the Level-2 floor, or record the exception in the spec.
- **Print view and real entries** (impact, risk 5): needs a non-demo session and a rendered print check.
