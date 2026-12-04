# Design Document — Spec 2: camera and calibration

## Overview

This design adds the camera and calibration to the board built in first-slice, so the patient drives it with their own head. It keeps every slice-1 rule working untouched where it can, and changes the engine only where the ICU nurse's review found a real gap: a changed face, a parked head and stale frames.

Three ideas carry the design, the same three as first-slice:

1. **Everything new is a pure state machine first.** The camera's states, the calibration session and the stale-frame clock are pure reducers over inputs and time, testable in Node with fakes; the `*.dom.ts` adapters carry them to the browser. The tracker itself is the one module that touches the camera.
2. **The engine learns three rules, not a subsystem.** "Camera view changed" is one more Pause_Reason driven by a yaw discontinuity in the existing guard; Head_Parked is one charging restriction with its own clock; stale frames reuse the charge-hold rule the lost face already has. No new subsystem enters the selection engine.
3. **Calibration only fills in numbers.** The mapper, the below-range pause and the roll gate already take their range and neutral as inputs; calibration measures them. With no calibration the values are exactly first-slice's, so every slice-1 test and demo keeps its meaning.

PLANCHETTE is a prototype. It is not a medical device and does not replace the hospital's call system.

### How this design maps to the requirements

Every section below names the requirement criteria it satisfies. The Correctness Properties section gives one property per new or changed safety rule, and the Testing Strategy says where each test lives. Numbers marked TUNE are starting values; they are collected in the TUNE table.

---

## Architecture

### Module and file list

The one-way chain gains its head: **tracking → pointer → selection → board → speech, log, alert**. `tracking/` stops being a type-only folder and becomes the camera device module. `copy/`, `skins/` and `sim/` stay outside the chain.

| File | Job | May import |
|---|---|---|
| `src/tracking/pose.ts` | unchanged (`HeadPose`) | nothing |
| `src/tracking/tracker.ts` | PURE tracker reducer: inputs (poses with frame times and face boxes, now) → output (latest pose or null, low-confidence flag, measured frame interval, staleness, discontinuity flags). Holds the rolling frame-rate window and the freshness rule of Requirement 18. | tracking/pose |
| `src/tracking/landmarker.ts` | `*.dom.ts`: loads the self-hosted MediaPipe Face Landmarker (FilesetResolver `/models/wasm`, VIDEO mode, numFaces 1, GPU with CPU fallback), owns the `<video>` element and `getUserMedia`, runs `detectForVideo` once per new frame from the renderer's frame loop, and feeds the reducer. The only module that opens the camera. | tracking/* |
| `src/tracking/camera-states.ts` | PURE camera state machine: `Tracking_State` reducer over requests, grants, failures, track-end, Stop camera, care, and retry-backoff ticks, with the retry schedule (5 s, 15 s, 60 s, stop) as data. The wake-lock pattern. | nothing |
| `src/tracking/camera.dom.ts` | `*.dom.ts`: the adapter that carries the state machine to `navigator.mediaDevices` (request, retry timers from the machine's outputs, track `ended`), and exposes the video element. | tracking/camera-states |
| `src/board/calibration.ts` | PURE Calibration_Session reducer: steps (neutral, right, left, up, down), robust extremes (values held ≥ 500 ms), plateau end (no growth ≥ 0.5° for 500 ms), Usable_Floor application, the interruption holds, and the recommended level. No DOM, time as input. | tracking/pose |
| `src/board/mapper-range.ts` | The mapper's range parameter made explicit: `mapPoseToBoard(pose, { range, neutral, widthUnits })` where `range` defaults to the Default_Range and `neutral` to 0°/0°. `src/pointer/mapper.ts` keeps its exported signatures for the slice-1 callers and gains these optional parameters, so no slice-1 call site changes. | pointer/mapper |
| `src/selection/engine.ts` | Changed in place: the guard reads a yaw discontinuity; the new `camera-view-changed` Pause_Reason; `Head_Parked`; the stale-pose charge hold. All still pure, all driven by inputs the caller passes. | (as before) |
| `src/selection/types.ts` | `PauseReason` gains `'camera-view-changed'`; `EngineState` gains `parkedSinceMs: number | null` and `poseFreshMs: number \| null` inputs are carried on `EngineConfig`; `EngineConfig` gains `yawJumpDeg` (20), `parkedMs` (8000), `frameIntervalsFresh` (2). | (as before) |
| `src/copy/index.ts` | Every new string: camera state messages (tone.md's wording), "Camera on", "The board cannot call. Use the call button.", "The camera stopped. The patient cannot call with the board.", "Camera view changed. Selection is off.", calibration prompts (arrow word + nurse speak-aloud line), "Thank you. Let your head rest.", "Continue calibration?", "You can skip this at any time.", "The camera is running slowly.", the Stop camera control, the recommended-level control, the small-range nurse line. The wording tests scan them (SKN-4, NEV-3, NEV-7 apply unchanged). | nothing |
| `src/board/model.ts` | Changed in place: the camera sign, the cannot-call doorway line, the camera notices, the calibration prompt view (arrow, word, nurse line, measured number), the recommended-level control, the slow-camera notice; overlays extended. The pure model stays the only thing the renderer draws. | (as before) |
| `src/board/board.dom.ts` | Changed in place: draws the new model pieces; the calibration prompt uses the pause-message typography. | (as before) |
| `src/main.ts` | Changed wiring only: builds the tracker and camera adapters, feeds the reducer outputs to the engine, routes the camera state machine's outputs to the log and notices. No browser API beyond what the dom modules expose. | everything |
| `src/log/log.ts` | No change: camera state changes are Pause_Reason starts and ends; Stop camera and Start camera are `input-source`-shaped entries — `LogKind` gains `'camera'` for them. | (as before) |
| `src/sim/fixtures.ts` | NEW: per-fixture calibrated ranges and neutrals (the Default_Range fixture and a half-range fixture), read by the runner so the simulation checks of 9.6 run at calibrated values. | sim/pose-types |
| `src/board/sim-runner.ts` | Changed in place: takes the fixture's range and neutral into the mapper when simulating, so 9.6's checks exercise the calibrated path. | (as before) |
| `e2e/camera.spec.ts` | NEW: the fake-camera end-to-end paths (Requirement 13). | — |

Files not created in this slice: `src/ask/`, the pain flow, the orientation card, night mode, `api/`.

### Dependency direction

The chain head is the one new dependency edge: `tracking/*` may import `pointer/clamp.ts` and nothing later; `pointer/` and `selection/` never import `tracking/` — poses and freshness flags arrive as data on the samples, exactly as first-slice's injection pattern does. `board/calibration.ts` sits in `board/` because its prompts read the model's typography constants; its reducer is as pure as the engine's. `landmarker.dom.ts` and `camera.dom.ts` are the only browser-touched files, per structure.md.

```mermaid
flowchart LR
  cam["tracking/landmarker.dom (camera, model)"] --> red["tracking/tracker (pure)"]
  cs["tracking/camera-states (pure)"] --> cad["tracking/camera.dom"]
  red -->|"pose, freshness, discontinuity as data"| sel["selection/engine"]
  red --> ptr["pointer/mapper-range"]
  cal["board/calibration (pure)"] -->|"range, neutral as data"| ptr
  cal --> mdl["board/model"]
  cad --> main["main.ts (wiring)"]
  main --> sel
  main --> mdl
```

---

## Data Models

```ts
// tracking/tracker.ts
export type TrackerInput = {
  nowMs: number;
  pose: HeadPose | null;          // from detectForVideo, or null when no face
  confidence: number;             // the landmarker's 0..1
  faceBoxWidthFraction: number;   // the face's width as a fraction of the frame
};
export type TrackerState = {
  pose: HeadPose | null;          // the pose to sample with, or null
  poseMs: number | null;          // when the newest confident pose arrived
  frameIntervalMs: number;        // rolling median of the frame gaps (TUNE window: 20 frames)
  lowConfidence: boolean;         // below the confidence floor
  yawJump: boolean;               // Requirement 16's discontinuity flag, consumed by the engine this tick
  boxJump: boolean;               // the 20%-of-frame face-box jump
  slow: boolean;                  // measured rate < 15 fps (TUNE)
};

// tracking/camera-states.ts
export type CameraState =
  | 'not-asked' | 'denied' | 'no-camera' | 'busy' | 'lost' | 'off' | 'on';
export type CameraInput =
  | { kind: 'start-request' } | { kind: 'granted' } | { kind: 'denied' } | { kind: 'no-camera' }
  | { kind: 'busy' } | { kind: 'lost' } | { kind: 'stop' } | { kind: 'start' }   // start: Start camera again
  | { kind: 'care-on' } | { kind: 'care-off' } | { kind: 'retry-tick'; nowMs: number };
export type CameraMachine = {
  state: CameraState;
  nextRetryAtMs: number | null;   // null: no retry scheduled (never for denied, off, care)
  retryIndex: number;             // into RETRY_BACKOFF_MS = [5000, 15000, 60000]
};

// board/calibration.ts
export type CalibrationStep =
  | 'neutral' | 'yaw-right' | 'yaw-left' | 'pitch-up' | 'pitch-down'
  | 'done' | 'interrupted' | 'stopped';
export type CalibrationState = {
  step: CalibrationStep;
  neutral: HeadPose | null;                    // captured in the neutral step
  extremes: { rightDeg: number; leftDeg: number; upDeg: number; downDeg: number };
  currentMaxDeg: number;                       // the growing number shown during a step
  holdSinceMs: number | null;                  // the robust extreme's 500 ms hold window
  plateauSinceMs: number | null;               // no growth ≥ 0.5° for 500 ms ends the step
  lastProgressMs: number;                      // the 60 s no-progress end (SHOULD 7)
  usableFloorApplied: Partial<Record<'left' | 'right' | 'up' | 'down', boolean>>;
  interrupted: boolean;                        // holds at "Continue calibration?" — never self-resumes
};
export type CalibrationResult = {
  range: { leftDeg: number; rightDeg: number; upDeg: number; downDeg: number };  // after Usable_Floor
  neutral: HeadPose;
  floorApplied: boolean;                       // any direction at its floor
  recommendedLevel: 1 | 2 | 3;                 // Requirement 8.1
};

// selection/types.ts (changes)
export type PauseReason =
  | 'paused-for-care' | 'no-input' | 'face-out-of-view' | 'head-below-range' | 'screen-hidden'
  | 'screen-too-narrow' | 'head-held-rolled'
  | 'camera-view-changed';        // Requirement 16 (new)
export type EngineConfig = {
  // ...all first-slice fields...
  yawJumpDeg: number;           // 20 (TUNE): the guard's yaw discontinuity, within rollWindowMs
  parkedMs: number;             // 8000 (TUNE): Head_Parked (Requirement 17)
  frameIntervalsFresh: number;  // 2 (TUNE): Requirement 18's staleness rule
};
export type EngineState = {
  // ...all first-slice fields...
  parkedSinceMs: number | null;         // when the pointer's out-of-rest stretch began (17)
  lastPoseAgeMs: number | null;         // the newest pose's age, set by the caller each tick (18)
};
```

The PointerSample gains no fields: freshness and discontinuity ride in the tracker's state, and the caller turns them into the engine's inputs (`lastPoseAgeMs`, a pose of null when the tracker says not confident) — the injection pattern that keeps `selection/` free of `tracking/`.

---

## The camera state machine (Requirement 3, 15)

One pure reducer drives everything, and its outputs say what the adapter does:

- `start-request` → requesting; the adapter calls `getUserMedia` (640×480, facingMode user).
- `granted` → `on`; the machine clears any retry schedule.
- a failure maps to denied / no-camera / busy / lost per Requirement 3.1. For busy, no-camera and lost, the machine schedules a retry at `nowMs + RETRY_BACKOFF_MS[retryIndex]`, advancing the index; after the last entry it stops and stays in the failure state with no schedule. `denied` never schedules. `lost` and `busy` retry; `no-camera` backs off too (a plugged-in camera should be found).
- `stop` → `off` from any state; the adapter ends the track; the machine clears the schedule. `start` from `off` behaves like `start-request`.
- `care-on` suspends any scheduled retry (it is remembered, not cancelled, and resumes at `care-off`) — Requirement 15.3.
- `retry-tick` at `nowMs ≥ nextRetryAtMs` re-issues the request from the failure state.

The adapter (`camera.dom.ts`) also mirrors the machine to the log outputs: every state change writes a `camera` log entry (`on`, `off`, `denied`, `lost`, and so on), and the `on` transition after `off` or a failure shows "Camera on" the instant the track returns (Requirement 15, blocker 6).

## The tracker's freshness and discontinuity rules (Requirements 16, 18)

`tracker.ts` is a reducer over `TrackerInput`s:

- **Frame rate.** A rolling median of the last 20 frame gaps gives `frameIntervalMs`. `slow` is `1000 / frameIntervalMs < 15` (TUNE).
- **Confidence.** A pose below the confidence floor (TUNE 0.5, the landmarker's own scale) is `lowConfidence` and is passed to the engine as no pose, so a doubtful frame counts as a lost frame (Requirement 1.7).
- **Discontinuity.** `yawJump` when the yaw changes by more than `yawJumpDeg` (20°) across consecutive confident poses; `boxJump` when the face box moves more than 20% of the frame width. Both clear after one tick. The engine turns either into the `camera-view-changed` pause, which ends on Head_Still and Re_Arms — the same shape as the Sideways_Roll path (Requirement 16).
- **Staleness.** The caller passes `lastPoseAgeMs` each tick; the engine holds the Charge while it exceeds `frameIntervalsFresh × frameIntervalMs`, and the Face_Out_Of_View gap becomes `max(faceGapMs, 2 × frameIntervalMs)` (Requirement 18). In Mouse_Mode the same rule uses the pointer sample's age, so a stalled mouse also cannot select from a frozen position.

## Calibration (Requirements 7, 8)

`calibration.ts` runs the session as a reducer; `main.ts` feeds it tracker outputs each frame and the model renders its prompt view.

- **Neutral first.** The neutral step waits until the pose has been still (Head_Still's window) and records the median of that window as the Calibrated_Neutral — a resting measurement, not an extreme (blocker 4).
- **Direction steps.** For each of right, left, up, down: `currentMaxDeg` tracks the extreme in that direction relative to neutral; a value counts toward the record only when it holds ≥ 500 ms (the robust extreme); the step ends on the plateau rule (no growth ≥ 0.5° over 500 ms), showing "Thank you. Let your head rest." and moving on. That rule arms at the step's first growth: before it the step waits for the patient to start, up to 5 s (TUNE, the start grace), and no step is shorter than 3 s (TUNE). A step where nothing grows ends there, small, and the repeat is the nurse's second go. (Build, task 9: the first draft ran the plateau clock from the step's first frame, which cut off a patient slow to start with nothing measured; see docs/evidence/counterexamples.md.) The 60 s no-progress rule ends the whole session the way Stop does: Default_Range, Level 1, preview closed, with one line saying so (7.10; the build corrected an earlier line here that sent it to `interrupted`, which would have kept the preview up). It counts from the step's own start, and runs while a step measures, while the repeat is offered, and while the session holds interrupted.
- **The floor.** After all steps, each direction takes `max(measured, Usable_Floor)`; `floorApplied` records which, driving the Level 1 recommendation and the nurse's plain line (blocker 5).
- **Interruptions.** An urgent selection or a camera Pause during a step moves the session to `interrupted` with "Continue calibration?" — one click resumes the step it was on; nothing self-resumes. Stop calibration lands on the Default_Range and Level 1 with the preview closed.
- **The recommendation.** `recommendedLevel` is 3 when every direction ≥ the Default_Range's, 2 when every direction ≥ half of it, else 1 (Requirement 8.1) — two comparisons of angles, nothing more.

The preview shows during the session (CAM-6's one exception), with the reason line of 6.3, and closes when the session ends, stops or is interrupted.

## Mapper changes (Requirement 9)

`mapPoseToBoard` gains optional `{ range, neutral }` parameters, defaulting to the Default_Range and 0°/0°:

```ts
x = widthUnits/2 + clamp((yaw − neutral.yawDeg) / range.yawDeg, −1, 1) × widthUnits/2
y = 50 − clamp((pitch − neutral.pitchDeg) / range.pitchDeg, −1, 1) × 50
```

`poseForPosition` inverts with the same parameters. The neutral roll rides on the sample for the engine's roll gate. With no calibration the parameters are first-slice's, so the slice-1 call sites and tests are unchanged; the runner passes fixture values when simulating (9.6).

## Engine changes (Requirements 16, 17, 18)

Three changes, each reusing an existing shape:

1. **The guard reads yaw.** `isDropOrRoll` also fires when the yaw changes by ≥ `yawJumpDeg` within `rollWindowMs`. The pause reason is the new `camera-view-changed`, which behaves like every Pause: charge zero, logged, closes an open offer as not confirmed, ends on Head_Still, and Re_Arm follows. In Mouse_Mode it never holds (no pose).
2. **Head_Parked.** The engine tracks `parkedSinceMs` while the pointer is outside the Rest_Zone, resetting it on any Selection or rest entry. While `now − parkedSinceMs ≥ parkedMs`, urgent ids and confirm ids return "not chargeable" from the pointed-target rule, and an open offer closes as not confirmed at the moment the threshold crosses. It holds in Mouse_Mode and for the demo pointer alike, and it ends on rest entry with Re_Arm (Requirement 17). It adds no Pause_Reason and no message: the nurse asked only that a parked head select nothing urgent.
3. **Staleness.** While `lastPoseAgeMs` exceeds `frameIntervalsFresh × frameIntervalMs`, the Charge holds (8.4's existing path); the caller derives the value from the tracker's state, so the engine stays pure (Requirement 18).

The three interact with the roll gate and Re_Arm exactly as the existing rules do; the property tests below pin the combinations.

---

## Correctness Properties

*One property per new or changed rule, in first-slice's format. Every test name carries its safety.md ID; fast-check runs ≥ 200 times and prints the seed on failure; counterexamples become named regressions and rows in docs/evidence/counterexamples.md.*

### Property C1: CAM-2a — the camera state machine never surprises

*For all* sequences of camera inputs (start, grant, each failure, stop, start again, care on/off, retry ticks at random times), replayed through `camera-states.ts`: the state matches an independent oracle; a retry is scheduled only for busy, no-camera and lost, never for denied, off or during care; the backoff advances 5 s → 15 s → 60 s → stop; Stop camera clears every schedule; and `on` after any failure shows the camera-on sign.

- **Validates:** Requirements 3, 15 (CAM-1 to CAM-3; blocker 6)
- **File:** `src/tracking/camera-states.test.ts`

### Property C2: CAL-1a — calibration measures what the patient showed

*For all* generated pose streams during a Calibration_Session (including tremor, coughs as single-frame spikes, and a direction that never passes its floor): each recorded extreme is a value the pose held ≥ 500 ms; every step ends by plateau, never by time; the neutral is the still-window median; each direction maps at `max(measured, floor)`; and the recommended level follows 8.1 from the floor-applied range.

- **Validates:** Requirement 7 (blockers 4 and 5; SHOULD 8)
- **File:** `src/board/calibration.test.ts`

### Property C3: SAF-3b2 — a changed face selects nothing

*For all* pose streams with an injected discontinuity (a yaw jump ≥ 20° within one frame interval, a face-box jump ≥ 20%, or a re-acquisition after a sub-500 ms loss): the `camera-view-changed` pause holds from the jump until Head_Still, no Selection and no `speak` occur during it or before the Re_Arm completes, and it never holds without a pose (Mouse_Mode, the demo pointer).

- **Validates:** Requirement 16 (blocker 2); SAF-3, SAF-6
- **File:** `src/selection/guard-camera-view.test.ts` (pure engine property, own rectangles)

### Property C4: SAF-2b2 — a parked head never completes an urgent flow

*For all* pointer streams that park outside the Rest_Zone for 8 s to many minutes, at any Level, in Mouse_Mode and with pose: after the 8 s, CALL, CAN'T BREATHE and any shown Confirm_Target return not chargeable, an open offer closes as not confirmed with exactly one Unconfirmed_Notice, nothing urgent charges until the pointer rests, and a reach that selects within the 8 s is untouched.

- **Validates:** Requirement 17 (blocker 3); SAF-2, SAF-6
- **File:** `src/selection/parked.saf-2.test.ts`

### Property C5: SAF-4b — stale input holds the charge

*For all* sample streams whose pose ages past two frame intervals (and Mouse streams past two input intervals): the Charge holds exactly while the staleness holds, the Face_Out_Of_View gap equals `max(500 ms, 2 × interval)`, and no Selection fires from a stale position.

- **Validates:** Requirement 18 (SHOULD 11); SAF-4, SAF-6
- **File:** `src/selection/stale.saf-4.test.ts`

### Property C6: MAP-1a — the calibrated mapper is the Default_Range mapper, generalised

*For all* ranges, neutrals and poses: mapping with `{ range: Default_Range, neutral: 0 }` equals the slice-1 mapper exactly; the calibrated mapping is continuous, clamps outside the range, and `poseForPosition` inverts `mapPoseToBoard` for every in-range point.

- **Validates:** Requirement 9 (5.4, 5.5 unchanged)
- **File:** `src/pointer/mapper-range.test.ts`

### Property C7: LAY-2a2 — the recommendation is two comparisons

*For all* calibrated ranges at or across the thresholds: the recommended level is 3 only when every direction ≥ the Default_Range, 2 only when every direction ≥ half and not 3, else 1; and it never depends on anything but the four numbers.

- **Validates:** Requirement 8 (LAY-2; NEV-3)
- **File:** `src/board/calibration.test.ts` (the recommendation block)

### Where a property is not the right tool

- **The camera e2e paths** (Requirement 13) are Playwright: the permission path with the fake UI, a calibration run driven by a clip, the denied path with the board still usable in mouse mode.
- **The privacy scan** (Requirement 10) extends first-slice's NEV-6a source scan with the forbidden calls (`toDataURL`, `toBlob`, `getImageData`, `MediaRecorder`) — a source scan, `src/nev-4.camera-scan.test.ts`.
- **The budgets** (Requirement 1.5) are a manual dev-overlay measure recorded in the write-up, as tech.md specifies.

---

## Testing Strategy

**Pure first.** The camera machine, the tracker reducer and the calibration reducer are tested with fakes in Node, exactly like the wake lock; the engine changes are fast-check properties C3 to C5 beside first-slice's engine tests; the mapper generalisation is property C6.

**The slice-1 suite must stay green.** Every slice-1 test keeps passing unchanged: the new engine rules are additive (a new pause reason that only fires on discontinuities, a charging restriction, a freshness hold), `pausedMs` is 8 s so no slice-1 stream crosses it accidentally, and the mapper's defaults are the slice-1 values. The one deliberate exception: simulation-runs and the sweep re-run with `parkedMs` active, and the expected numbers are re-recorded if any run crosses 8 s outside rest (the Rest_Runs cannot; the Active_Use_Runs' rest segments are 1 s each).

**Fake camera e2e.** `e2e/camera.spec.ts` runs the three Requirement 13 paths with Chromium's fake device; clips stay in e2e/clips/ and the specs run without clips in mouse mode.

**Ghost fixtures.** `src/sim/fixtures.ts` records each fixture's calibrated range and neutral; the runner maps through them (9.6), so Fatigue_Reach_Run checks the calibrated path, and the half-range fixture proves a small range still reaches everything the mapping promises.

**The green bar.** `npm run check:task` stays green throughout; the task-gate hook blocks a red task, as in first-slice.

---

## TUNE table (starting values, none final)

| Value | Starting | Where |
|---|---|---|
| Usable_Floor | yaw 4°, pitch 3° | Requirement 7, above the 2°/6 Hz tremor fixture |
| Doze drop (Head_Below_Range below neutral) | 8° | Requirement 9.3 (blocker 4) |
| Camera-view yaw jump | 20° within one frame interval | Requirement 16 |
| Face-box jump | 20% of frame width | Requirement 16 |
| Head_Parked | 8000 ms | Requirement 17 |
| Retry backoff | 5 s, 15 s, 60 s, then stop | Requirement 3.3 |
| Calibration no-progress end | 60 s | Requirement 7 (SHOULD 7) |
| Robust-extreme hold / plateau | 500 ms / 0.5° for 500 ms | Requirement 7 (SHOULD 8) |
| Shortest calibration step / start grace / thanks line | 3000 ms / 5000 ms / 1500 ms | Requirement 7.3 (build, task 9) |
| Head_Still level average (`stillLevelMs`) | 250 ms | first-slice 9, amended (build, task 10) |
| Neutral estimate learning stillness (`NEUTRAL_STILL_MS`) | 3000 ms (was 1000) | first-slice pointer, amended (build, task 10) |
| Pointer constants through a calibrated range | tau and beta × (range / Default_Range), never above 1 | Requirement 9.6 (build, task 10) |
| Confidence floor | 0.5 (the landmarker's scale) | Requirement 1.7 |
| Slow camera | < 15 fps | Requirement 18 |
| Recommendation thresholds | Default_Range → 3, half → 2 | Requirement 8.1 |
| Budgets | tracking ≥ 20 fps; camera→pointer ≤ 100 ms | Requirement 1.5, dev-overlay measured |

---

## Decisions that need your approval

**Status: approved on** The user passed the gate with the instruction to complete the project in Kiro's way, which delegated the choices to the build. Every one was taken as written and is reversible by editing this list. Two amendments were made while building and are recorded in tasks.md: the WASM runtime is copied from `node_modules` at dev and build time rather than kept in the tree (task 0), and any later amendment is noted on its task.

1. **Head_Parked at 8 s narrows the urgent flow everywhere,** including mouse mode and the demo pointer (Requirement 17.4). It is the nurse's blocker 3 as listed. Alternative: exempt Mouse_Mode so demos are unaffected. Cost of the chosen option: a demo that rests the pointer on a target for 8 s without selecting stops being able to confirm — the demo scripts aim and select well within 8 s, so the demo paths are unaffected in practice.
2. **The camera-off state keeps the calibration and the level** (Requirement 15.2) rather than resetting the session to no-input's bare state, so Stop camera → Start camera does not recalibrate. Cost: the Calibrated_Range outlives the camera it was measured with; the alternative (reset) makes Stop camera destructive for no safety gain.
3. **The recommendation is pure angle arithmetic** (Requirement 8.1), shown once per session, with no memory of past sessions. Alternatives (a scoring scale, a remembered recommendation) were rejected as NEV-3-adjacent.
4. **Calibration is session-only, never persisted** (Requirement 7.8). Persisting the Calibrated_Range in localStorage would speed up reloads but stores a biometric measurement on the device; deferred until someone asks for it.
5. **`?skin=candlelight` with camera input starts Ward** (Requirement 12.2), resolving first-slice conflict 6 in SKN-2's favour. The nurse can still offer Candlelight in the session.
6. **The retry schedule stops after 60 s** (Requirement 3.3) rather than retrying forever, on the nurse's blocker 6: a camera that has been gone a minute needs a person, not a loop. The state's message stays up with the cannot-call line.
7. **The landmarker's confidence floor (0.5) treats a doubtful frame as no pose** (Requirement 1.7). Cost: a genuinely tracked but low-confidence face reads as Face_Out_Of_View after 500 ms, pausing selection — the safe direction of error, and the same pause the demo pointer exercises.
8. **The engine's new fields (`parkedSinceMs`, `lastPoseAgeMs`) extend `EngineState` and `EngineConfig`** rather than introducing a wrapper, keeping the engine's pure signature. Three first-slice test files gain the new config fields in their fixture configs.
9. **The camera sign sits at the pause reason's doorway standard (7vmin+), not beside the Clock_Line** (Requirement 5.1, blocker 2). Its exact rectangle is a layout task (task list, wave 3) validated by the geometry tests like every overlay.
10. **No dwell-per-patient control in this slice** (requirements, conflicts 5): calibration measures the range only; the Dwell_Time stays global at the sweep's 1500 ms until a later spec adds the control.

Amendments made while building (task 10), each reversible by editing the named constant. They came from re-running the simulation checks through the half-range fixture, as Requirement 9.6 asks; the evidence is in docs/evidence/counterexamples.md, "The simulated fixtures at calibrated values".

11. **Head_Still is judged on a 250 ms moving average of each axis** (`stillLevelMs`, `src/selection/engine.ts`), not on the pose. On the pose, a 2° tremor was never still, and one Head_Drop_Guard trip locked a tremor patient out of every Target until the tremor paused. The test on the level is first-slice's own (top minus bottom over 1000 ms, under 2°). Cost: the guard and the camera-view pause are recognised up to a quarter second later than in first-slice. First-slice's glossary carries the amendment.
12. **Two pointer constants scale with the calibrated range** (`smoothingConfigFor`, `src/pointer/smoothing.ts`): the neutral estimate's time constant and the one-euro filter's speed coefficient, both by range / Default_Range and never above 1. Both were tuned in Board units through the Default_Range; through a half range the same lag rested the pointer on NO's edge and the same tremor swept a Level 1 Target from edge to edge. At the Default_Range the config is first-slice's, unchanged.
13. **The neutral estimate learns only from a head still for 3 s** (`NEUTRAL_STILL_MS`, was 1000 ms). With 1000 ms, every Selection taught it 500 ms of its Target's direction; at the Default_Range that was unseen, through a half range it put the pointer's rest point 11 Board_Units off centre. Measured effect on first-slice's runs: slow-drift's Active_Use selections 108 → 102 and its Accidental_Selections 80 → 71; every other row unchanged but tremor's, which decision 11 raised from 163 to 294.
