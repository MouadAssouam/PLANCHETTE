# Ghost-trial fixes: rest-close of the Confirm_Offer, camera pointer pipeline, calibration quality cap

The changes from spec 5-ghost-trial fix three things the trial found. An open Confirm_Offer now closes as not confirmed once the head has rested in the Rest_Zone for `reArmMs` (400 ms), which removes the false alarm seen with patient 32. The camera path in `main.ts` now runs through `createCameraPointer` (neutral subtraction, slow recentre, one-euro smoothing), and learns a neutral from the first still second when calibration was skipped. Calibration measures wobble and lost-face share, and these can lower the recommended Level and add two nurse lines. The rest-close moves in the safe direction for accidental alerts. The neutral learning has a flaw that can pin the pointer without the nurse seeing it, and the rest-close threshold is short enough to drop a confirm a slow patient still meant.

Watch for: (1) the 6 s give-up in `learnNeutral` counts time with no face, so the first face frame after 6 s becomes the neutral (confirmed); (2) a learned neutral is never corrected if it is more than 3° off, and nothing tells the nurse it was learned (confirmed); (3) 400 ms of rest closes a confirm the patient may still be deciding on (likely); (4) the lost-face share that caps the Level also counts frames lost at the turn extremes (likely).

**Verdict**: NEEDS_CHANGES

## High-level view

The rest-close adds one rule to the engine: after an urgent selection opens a confirm, the head resting in the centre for 400 ms ends the offer, logs "not confirmed" and tells the nurse. There is no clock on how long the patient may hover elsewhere, so ATT-2 holds. What changes is that resting is no longer free while a confirm is open, and the 400 ms is shorter than the 1.2 s rest in the bug reproduction.

The camera pointer moves the camera onto the pipeline the simulations already checked. When calibration is skipped, the board is dead (no position, no message) until a still second is found, and then takes whatever pose the head has at 6 s. A neutral taken at a dropped or rolled head, or taken from the first frame of a face that has just come into view, makes the relative pose wrong for the rest of the session. The doze and roll rules read that relative pose.

The calibration changes can only lower the recommended Level, never raise it above what the range allows. Their inputs are measured under conditions that differ from use: wobble on a one-second window, lost share across the whole sweep including the extremes of each turn. The nurse text is calm and literal and holds to tone.md.

<details>
<summary>Issues (8)</summary>

1. **Give-up counts time without a face** (confirmed) — in `camera-pointer.ts` `learn()`, `learnStartMs` is set on the first call whether or not a face is seen, so after 6 s the first face frame becomes the neutral. Start the clock at the first face frame, or count only face-seen time, and add a test with no face for 7 s then a moving head.
2. **Learned neutral can be wrong and is never corrected** (confirmed) — the still test covers yaw and pitch only, and the give-up takes any pose. `updateNeutral` in `smoothing.ts` only learns within `NEUTRAL_NEAR_DEG` (3°) of its estimate, so an error above 3° stays. Reject a learned neutral outside a plausible band (for example beyond the Default_Range pitch/yaw, or with roll beyond the roll gate) and keep waiting, or fall back to a zero neutral.
3. **Learned roll defeats the roll gate** (likely) — `learned = avg` includes `rollDeg` although roll is not in the still test, and `recentre` does not touch roll. A head rolled at that moment becomes the zero for SAF-3 and a dropped head becomes the zero for the SAF-5 below-range pause. Include roll in the still test and in the plausibility check.
4. **Learning is invisible to the nurse** (confirmed) — `CameraPointer.learned` is read nowhere in `src/` except tests and trial scripts, and while learning the sample has `position: null` with no pause reason. For up to 6 s the board takes no input and says nothing; afterwards the nurse cannot tell the neutral was learned. Show a plain line while it learns, and one after it gives up, with a pointer to Recalibrate.
5. **Rest-close threshold of 400 ms** (likely) — `reArmMs` is the only threshold, the "brief pass" test uses 200 ms, and the bug reproduction rests 1.2 s. A fatigued patient pausing 0.4 s between the urgent target and the Confirm_Target loses the offer. SAF-2 is kept (it is logged and the nurse is told), but a meant CAN'T BREATHE needs a second full dwell. Use a longer rest for this rule (about 1 s, TUNE) and add a fast-check property over the small-range, tremor and fatigue profiles that a deliberate confirm still goes through. Also check that no layout needs the head to cross the Rest_Zone between an urgent target and its Confirm_Target.
6. **Lost-face share includes the turn extremes** (likely) — `lostFrames` counts every measuring frame, so a patient who turns far enough that the face leaves the view gets a lower Level and a line blaming the pointer or camera. Count lost frames only in the neutral step, or over frames where the head is within the measured range.
7. **Wobble thresholds were tuned on rendered faces** (possible) — `wobbleForLevel3Deg` 0.8° sits close to the 1° tracker jitter quoted in the config comment, and is measured over about one second. Check what real tracker jitter gives before the numbers ship, or Level 3 may never be recommended.
8. **Preview slot opens for the replay** (possible) — `previewShown` now includes `trialReplay !== null`. Confirm the model still hides the slot on the orientation card and on alert screens (CAM-6), since the replay can run while either shows.

</details>

<details>
<summary>Details</summary>

## Rest-close of the Confirm_Offer (engine.ts, two tests)

The block in `step()` closes the offer when `inRest`, `base.restSinceMs` is set and the rest has lasted `config.reArmMs`. The close goes through `closeNotConfirmed`, so the "not confirmed" log entry and the nurse notice (SAF-2) follow. The change cannot make CALL or CAN'T BREATHE easier to select by accident. It removes the path where a stale Confirm_Target, which covers other targets, took a later dwell.

The cost falls on the patient who means it. Resting is the head's natural state between two aims, and 400 ms is the Re_Arm value. The test for the opposite case rests 200 ms, so nothing pins the threshold between 200 ms and the 1.2 s of the reproduction. The comment says there is no time limit, which holds for hovering and not for stillness: a patient who stops for half a second to recover from effort loses the offer, and the only trace is a notice for the nurse. The patient must repeat the dwell and then the confirm.

The change from 169267 to 158900 in the regression test follows from the rule (the head returns to rest 2.6 s after the offer opens), and the assertions on no `alert-start` and the `unconfirmed` notice are kept.

## Camera pointer and learnNeutral (camera-pointer.ts, main.ts)

While learning, the pointer returns `position: null` with `pose: ZERO`, so the doze and roll rules see a head at rest and nothing can be pointed at.

The give-up is the weak point. `learnStartMs` is set on the first `learn()` call, including frames with no face. If calibration is skipped while the face is not yet in view, or the nurse is moving the camera, `tMs - learnStartMs` passes 6000 and the next frame that has a face sets `avg` and takes it as the neutral in the same tick. The 500 ms gap reset clears `avg` and `ref` but not `learnStartMs`, so a face that keeps going in and out never gets a still second and ends at the same place.

```
skip -> learn clock starts (no face yet) ... 6 s ... first face frame -> learned = that pose
```

A neutral taken at a dropped head (patient dozing when the nurse presses Skip) or at a rolled head is treated as rest. The sample then carries a pose relative to it, so the head drop and roll rules do not fire until the head moves away, and then the pointer runs to a board edge. `updateNeutral` follows only drift within 3° of its estimate, so the estimate does not pull a larger error back. The urgent targets are not below the Rest_Zone (SAF-7) and are among the nearest to it (LAY-3), so a pointer pinned to an edge or to the upper area can dwell on them. The Confirm step still stands between that and an alert, so this is a nuisance and a missed-drop risk, not an alert path.

The nurse has no way to see any of this. The learned value is not exposed to the model, there is no message while learning and none after a give-up.

The test file covers resting, drift and the sample shape. It does not cover learnNeutral at all: no still second, give-up, face gap, or no-face-for-6-s case.

## Calibration quality cap (calibration.ts, model.ts)

The cap cannot recommend above what the range allows: `recommendedLevelFor` ANDs the range test with the steadiness test.

Wobble is taken once, in the neutral step, over the still window of about one second (30 samples), and the lost share is counted over every measuring frame in all direction steps. A patient turning to an extreme can lose the face for reasons that are about the head angle, not the camera, so a good range can be capped and the nurse is told "the pointer is unsteady or the camera loses the face". The thresholds are TUNE values from rendered faces.

## Nurse and patient text (copy/index.ts, model.ts)

The new strings meet tone.md: no "I", no "ghost" or "monitor", and the controls they name exist. "The pointer is unsteady" describes the pointer, which is as far as NEV-3 allows. The catalogue lists only `calibrationLevelCappedLine(1)`, so the Level 2 and 3 variants are not scanned by the tone tests.

</details>

<details>
<summary>File map</summary>

Reviewed in depth:
- `src/selection/engine.ts` (lines 235-247): rest-close of an open Confirm_Offer after `reArmMs` at rest.
- `src/selection/confirm-offer.saf-2.gt-7g.test.ts` (new): regression, deliberate call, 6 s hover, reopen, 200 ms pass.
- `src/board/alert-regression.saf-2.test.ts`: close time 169267 to 158900, test name and comment updated.
- `src/pointer/camera-pointer.ts` (new): camera pipeline and `learnNeutral`.
- `src/board/camera-pointer.gt-7a.test.ts` (new): resting, drift, sample shape; no learnNeutral cases.
- `src/main.ts`: camera path uses `createCameraPointer`; Skip keeps neutral; replay hook (`startTrial`, `previewShown`).
- `src/board/calibration.ts`: 300 ms boxcar still test, wobble and lost-frame counts, quality-capped Level, Skip keeps neutral.
- `src/board/model.ts`, `src/copy/index.ts`: outcome lines, replay captions.

Not reviewed (outside the requested scope): `trial-*`, `switches`, `error-model`, `trial/` and the scripts. Full change set: on branch `testing`.

</details>
