# Implementation Plan: camera and calibration (spec 2)

## Overview

The tasks build slice 2 on top of the finished first slice. Pure modules come first (the camera machine, the tracker reducer, the mapper generalisation, the engine's three new rules, calibration), then the DOM layer and the wiring, then the fake-camera end-to-end tests and the audit. The slice-1 suite must stay green after every task.

The user approved this spec's requirements on the requirements gate (with the ICU nurse's 6 blockers applied and the SHOULD findings adopted). The design's ten decisions in design.md's "Decisions that need your approval" were approved by the user's instruction to complete the project in Kiro's way ("do it as Kiro will do it, complete this project once and for all"), which delegated the choices to the build.

## Rules for every task

- Every task and sub-task is required, tests included.
- Each top-level task leaves `npm run check:task` green; the task-gate hook blocks the next task otherwise.
- No new npm packages (`@mediapipe/tasks-vision` is already a dependency). A task that finds it needs one stops and asks the user.
- Test names carry the safety.md ID they check; property tests follow first-slice's format (200 runs, seed on failure, `// Feature: camera-calibration, Property <id>: <label> <title>`), and counterexamples become named regressions plus a row in docs/evidence/counterexamples.md.
- Pure code takes `now` as an input; only `*.dom.ts` files touch browser APIs; `main.ts` wires only.
- Every string a patient, family member or nurse sees or hears comes from `src/copy/`.
- Tests stay inside the one-way chain: `tracking → pointer → selection → board → speech, log, alert`; a test imports only modules at or before its folder's place.

## Tasks

- [x] 0. Self-host the model files (orchestrator step)

- [x] 1. Copy additions for the camera and calibration
  - Every new string as named exports: the five camera state messages (tone.md's starting wording), the camera-on sign, "The board cannot call. Use the call button.", "The camera stopped. The patient cannot call with the board.", "Camera view changed. Selection is off.", the calibration prompt view (arrow word + patient line + nurse speak-aloud line, per direction and neutral), "Thank you. Let your head rest.", "Continue calibration?", "You can skip this at any time.", "The camera is running slowly.", Stop camera / Start camera / Choose camera controls, the recommended-level control ("Use Level 2"), the small-range nurse line. The existing wording tests must stay green (no exclamation marks, no "I", no forbidden topics).

- [x] 2. The camera state machine
  - `src/tracking/camera-states.ts`: the pure `Tracking_State` reducer over the design's inputs, with RETRY_BACKOFF_MS as data (5 s, 15 s, 60 s, stop), care suspending a scheduled retry, Stop camera clearing every schedule, denied never scheduling.
  - `src/tracking/camera-states.test.ts`: Property C1 (CAM-2a) per the design, plus scripted tests for each fixed rule.

- [x] 3. The tracker reducer
  - `src/tracking/tracker.ts`: the pure TrackerState reducer (rolling frame-interval median, confidence floor, staleness, yaw-jump and box-jump flags).
  - `src/tracking/tracker.test.ts`: determinism of the window, the confidence floor, the discontinuity flags at their TUNE boundaries, the slow-camera flag at 15 fps.

- [x] 4. The mapper generalisation
  - `src/pointer/mapper.ts` gains optional `{ range, neutral }` parameters with first-slice defaults; `poseForPosition` inverts with them. No slice-1 call site changes.
  - `src/pointer/mapper-range.test.ts`: Property C6 (MAP-1a) per the design.

- [x] 5. The engine: camera view changed
  - `src/selection/engine.ts` + `types.ts`: the guard reads a yaw jump (`yawJumpDeg`); the new `camera-view-changed` Pause_Reason with the full pause behaviour (charge zero, logged, closes an offer as not confirmed, ends on Head_Still, Re_Arm); never without a pose.
  - `src/selection/guard-camera-view.test.ts`: Property C3 (SAF-3b2) per the design.

- [x] 6. The engine: Head_Parked
  - `parkedSinceMs` in `EngineState`, `parkedMs` in `EngineConfig`; urgent and confirm targets return not chargeable after 8 s outside rest without a Selection; an open offer closes as not confirmed at the crossing; ends on rest with Re_Arm; holds in Mouse_Mode and for the demo pointer.
  - `src/selection/parked.saf-2.test.ts`: Property C4 (SAF-2b2) per the design.

- [x] 7. The engine: stale input holds the charge
  - `lastPoseAgeMs` on the sample path; the Charge holds past `frameIntervalsFresh × interval`; the Face_Out_Of_View gap becomes `max(faceGapMs, 2 × interval)`; Mouse_Mode staleness included.
  - `src/selection/stale.saf-4.test.ts`: Property C5 (SAF-4b) per the design.

- [x] 8. Checkpoint: run `npm run check:task` and `npm run test:safety`; the whole slice-1 suite must be green unchanged; stop and ask the user if anything is red.

- [x] 9. Calibration
  - `src/board/calibration.ts`: the Calibration_Session reducer per the design (neutral median step, robust extremes, plateau ends, Usable_Floor, interruptions and "Continue calibration?", Stop calibration, the 60 s no-progress end, the recommendation).
  - `src/board/calibration.test.ts`: Property C2 (CAL-1a) and the recommendation block of Property C7 (LAY-2a2).

- [x] 10. Simulated-patient fixtures at calibrated values
  - `src/sim/fixtures.ts`: the Default_Range fixture and a half-range fixture with their neutrals; `src/board/sim-runner.ts` maps through them; the Fatigue_Reach_Run and the sweep re-run and the recorded numbers updated if any differ.

- [x] 11. The camera and tracker adapters
  - `src/tracking/landmarker.dom.ts`: the self-hosted landmarker, the video element, `getUserMedia` (640×480, facingMode user), one `detectForVideo` per new frame from the frame loop, GPU with CPU fallback; feeds the tracker reducer.
  - `src/tracking/camera.dom.ts`: the state machine's adapter over `navigator.mediaDevices` (request, retries from the machine's outputs, track `ended`), exposing the video element; every state change reported for the log.
  - No Node tests (browser modules take their browser objects as arguments for later fakes); correctness is the end-to-end set.

- [x] 12. The board model and renderer additions
  - `src/board/model.ts`: the camera sign (7vmin+), the cannot-call doorway line, the camera notices on the handle and drawer, the calibration prompt view (arrow, word, nurse line, the growing number), the recommended-level control, the small-range and slow-camera notices; overlays extended; every new piece tested in `src/board/model.test.ts` with the existing helpers.
  - `src/board/board.dom.ts`: draws the new pieces; the calibration prompt uses the pause-message typography.

- [x] 13. Wire the app
  - `src/main.ts`: builds the landmarker, camera adapter and tracker; routes pose, freshness and discontinuity into the engine; routes the camera machine's outputs to the log (`LogKind` gains `'camera'`) and the notices; starts and routes the Calibration_Session; the camera button, Stop camera, Choose camera, Recalibrate and Use recommended level as nurse controls; a camera session starts Ward (12.2); the Pause-for-care edge control beside the handle.
  - `src/log/log.ts`: the `'camera'` LogKind; the engine's pause events already log camera-view-changed.

- [x] 14. Checkpoint: run `npm run check:task` and `npm run test:safety`; stop and ask the user if anything is red.

- [x] 15. The privacy scan
  - `src/nev-4.camera-scan.test.ts`: no `toDataURL`, `toBlob`, `getImageData`, `MediaRecorder` anywhere under `src/` (the ?raw scan pattern of nev-6), and the first-slice network scan extended to the new tracking files.

- [x] 16. End-to-end tests with the fake camera
  - `e2e/camera.spec.ts`: the permission path (button, grant, sign appears), a calibration run (clip if present, otherwise the ghost pointer standing in), the denied path (fake UI blocks; message shows; mouse mode still works). Playwright config gains the fake-camera flags on this project only. Run `npm run e2e`.

- [x] 17. README and the write-up
  - README's What works / What doesn't lists updated for the camera; the Kiro write-up's timeline gains the spec-2 build; the setup-time measure (14.3) recorded as a manual note if volunteers were used, otherwise marked pending.
- [x] 18. Final audit
  - The a11y-auditor agent re-audits the camera and calibration screens (the camera sign, the cannot-call line, the calibration prompts at 8vmin, the preview's reason line) and its table is saved to `.kiro/specs/2-camera-calibration/reviews/a11y.md`; every FAIL gets its own fix sub-task and a re-audit, as in first-slice task 18.
- [x] 19. A Head_Held_Rolled pause no longer interrupts a running calibration (found live, amendment in Requirement 7.9)
  - The sweep's own neutral step re-anchors the roll gate's reference (SAF-3); interrupting on the roll pause deadlocked recalibration for a head resting away from a stale neutral. The machine's interrupt input is unchanged; only `src/main.ts`'s pause-start wiring narrows, and the interruption test stands.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["0"] },
    { "id": 1, "tasks": ["1"] },
    { "id": 2, "tasks": ["2", "3", "4"] },
    { "id": 3, "tasks": ["5", "6", "7"] },
    { "id": 4, "tasks": ["8"] },
    { "id": 5, "tasks": ["9"] },
    { "id": 6, "tasks": ["10"] },
    { "id": 7, "tasks": ["11"] },
    { "id": 8, "tasks": ["12"] },
    { "id": 9, "tasks": ["13"] },
    { "id": 10, "tasks": ["14"] },
    { "id": 11, "tasks": ["15"] },
    { "id": 12, "tasks": ["16"] },
    { "id": 13, "tasks": ["17"] },
    { "id": 14, "tasks": ["18"] }
  ]
}
```
