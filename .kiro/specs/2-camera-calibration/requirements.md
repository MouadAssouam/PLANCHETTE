# Requirements Document — Spec 2: camera and calibration

## Introduction

This spec covers slice 2 of the build order in product.md: the camera and calibration, so the patient drives the board with their own head instead of a mouse or a simulated patient. Slice 1 (first-slice) is done and stays as it is except where this spec says otherwise.

The slice contains:
- head tracking on the device with MediaPipe Face Landmarker, producing a HeadPose per video frame;
- the camera permission flow and its five states, each with calm wording and a fix;
- calibration to the patient's own range of head movement, with a one-click skip and a one-click recalibrate, and a recommended level;
- the Calibrated_Range replacing the Default_Range in the pointer mapper, the below-range pause and the neutral roll;
- the camera-on sign, the preview rules and the weak-tracking message;
- privacy: frames never stored, sent or processed outside the video element and the GPU;
- end-to-end tests with Chromium's fake camera.

Not in this spec: the pain flow, Ask mode, the orientation card, the log screen (slice 3); night mode, the Nurse link, languages other than English, AI suggestions, offline reload (slice 4). Mouse mode and the demo pointer stay exactly as they are, so every slice-1 test keeps running.

PLANCHETTE is a prototype. It is not a medical device and does not replace the hospital's call system.

Numbers marked TUNE are starting values. Rule IDs in **Covers** lines refer to .kiro/steering/safety.md. Every requirement that tests a safety rule names its ID.

## Glossary

New terms:

- **Calibrated_Range**: the head-pose ranges measured for this patient at calibration: yaw to the left and to the right, pitch up and down, in degrees. The Pointer_Mapper maps it — or the usable floor of Requirement 7.6 where the measurement is below that floor — to the full Board. It replaces the Default_Range everywhere a range is used.
- **Calibrated_Neutral**: the head pose measured while the patient rests, eyes on the board, as the first step of every calibration (Requirement 7.1): yaw, pitch and roll. The Pointer_Mapper's neutral, the Head_Below_Range reference and the Head_Held_Rolled reference all come from it.
- **Usable_Floor**: the smallest range per direction that still steers, set above the simulated tremor: 4° of yaw and 3° of pitch (TUNE). A direction measured below its floor maps at the floor.
- **Calibration_Session**: one run of the calibration flow (Requirement 7), from the nurse's Calibrate press to the measured range being shown and accepted, skipped or redone.
- **Tracking_State**: the camera's state in this session: not asked, denied, no camera, busy, lost, off, or on.
- **Weak_Tracking**: the tracker produces no head pose, or a pose it marks low-confidence, for more than 500 ms (TUNE). The Board pauses selection, as Face_Out_Of_View does today.
- **Head_Parked**: the pointer has stayed outside the Rest_Zone for more than 8 s (TUNE) without a Selection (Requirement 17). While it holds, no Urgent_Target and no Confirm_Target charges.

Changes to slice-1 terms:

- **Default_Range**: unchanged as a value (10° of yaw and 8° of pitch, TUNE), but it is now only the range used when the nurse skips calibration (LAY-2) and in the deterministic simulation fixtures.
- **Pointer_Mapper**: maps the Calibrated_Range to the full Board instead of the Default_Range, with its neutral from the Calibrated_Neutral (Requirement 9).
- **Head_Below_Range**: the pitch is more than 8° (TUNE) below the neutral pitch of the Calibrated_Neutral — a fixed doze-sized drop from where the head rests, not from the calibration reach — and never below the patient's measured down reach (Requirement 9.3, from nurse blocker 4).
- **Head_Held_Rolled**: the roll has stayed at least 3° (TUNE) from the Calibrated_Neutral's roll — not from 0° — for 2 s (TUNE). The roll gate of first-slice task 11.9 is unchanged.
  **TUNE finding, threshold held at 3°:** a field tester was read as tilted three times in one evening — a real webcam's constant roll bias read every straight sit as a tilt until a clean calibration absorbed it. Loosening to 8° (`PLAUSIBLE_NEUTRAL.rollDeg`) was tried and **rejected by Property 32 (SAF-3b, spec 1)**: a slow roll through 4–7° selected a Target before any pause engaged. The neutral stays the fix: recalibration re-anchors the gate's reference and, since the 7.9 amendment of the same evening, can no longer be interrupted by this very pause. Proposed for the next review: re-anchor the neutral from a Rest_Zone rest.
- **Face_Out_Of_View**: the Pointer_Stream from the camera carries no head pose for more than 500 ms (TUNE), because the tracker lost the face — the same pause reason the demo pointer exercises today.
- **Head_Drop_Guard**: extended with a yaw discontinuity: the yaw changing by more than 20° (TUNE) within one frame interval holds a Pause with the reason "camera view changed" (Requirement 16), because the tracker has acquired a different face.
- **SAF-1's fatigue clause**: read against the Calibrated_Range (Requirement 9), as first-slice's Requirement 23.3 already anticipated ("In spec 2 the run should use the calibrated range").

## Requirements

### Requirement 1: Head tracking on the device

**Covers:** CAM-1 to CAM-6 (the tracker beneath them); SAF-5 (the real face-loss pause); tech.md "Stack and why", "Performance budgets", "Camera handling"

**User Story:** As a patient, I want my head movement to move the pointer, so that I can use the board without my hands.

#### Acceptance Criteria

1. THE tracking module (src/tracking/) SHALL be the only module that opens the camera or runs the face-landmark model. Every other module receives `HeadPose` values as inputs.
2. THE tracker SHALL run MediaPipe Face Landmarker from the self-hosted files in public/models/ (FilesetResolver.forVisionTasks('/models/wasm'), `runningMode: 'VIDEO'`, `numFaces: 1`, `delegate: 'GPU'` with a CPU fallback), and SHALL load nothing from a CDN.
3. THE tracker SHALL call `detectForVideo(video, now)` at most once per new video frame, from the frame loop, and SHALL skip a frame rather than queue it.
4. WHILE tracking is on, THE tracker SHALL produce a HeadPose (yaw, pitch, roll in degrees) for each detected face frame, with the sign conventions of tracking/pose.ts.
5. THE tracker SHALL meet the budgets at 640×480 on a 5-year-old laptop (TUNE, measured in a dev overlay with performance.now()): tracking at ≥ 20 frames per second, and camera frame to pointer paint ≤ 100 ms.
6. WHEN tracking is weak (Weak_Tracking), THE tracker SHALL report the loss, and THE Board SHALL hold the Face_Out_Of_View pause it already holds for the demo pointer, with no change to the engine.
7. THE tracker SHALL mark a pose low-confidence rather than inventing one when the face is partly out of frame or the landmarks are unstable (the MediaPipe confidence thresholds, TUNE), so that a doubtful frame counts as no pose.

### Requirement 2: The camera starts only from the nurse

**Covers:** CAM-1, CAM-2

**User Story:** As a patient, I want the camera to start only when my nurse decides, so that nothing watches me without a person choosing it.

#### Acceptance Criteria

1. THE Board SHALL make the first camera request of a session only after the nurse presses the camera button, shown with the text "The camera only follows head movement. Nothing is recorded or sent anywhere." from the Copy_Module.
2. THE camera button SHALL be offered in the Nurse_Drawer, and never as a Target (17.6 applies to it as to every nurse control).
3. IF the page is not served over https:// or from localhost, THEN THE Board SHALL show a calm message with the fix instead of requesting the camera, and the camera button SHALL be unavailable.
4. THE Board SHALL request the camera with `getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' } })` (TUNE) and no audio.

> **Amendment (the ICU nurse's review of the one-skin board, finding 5):** 2.1 is kept, and its sentence is now shown wherever the button is: on the wake-up card's way in (spec 6, CND-37 and CND-50), in the Nurse_Drawer under Start camera and Stop camera, and on the pause panel's Start camera row (spec 1, 8) — 16 CSS px or larger, 4.5:1 or more on the painted glass (22.1). Until this amendment the sentence was in the Copy_Module and on no screen. 2.2 is widened: the camera button is also offered on the wake-up card, on a simulated-patient link and on a session that is not the patient's while nothing steers (spec 3, 4.5), never as a Target. Proven in `e2e/first-screen.spec.ts` and the battery (`docs/evidence/contrast/contrast.md`).

### Requirement 3: The camera's five states, each with a fix

**Covers:** CAM-3; SAF-5 (the states that pause selection); SAF-8 (the words shown)

**User Story:** As a nurse, I want the board to tell me plainly what happened to the camera and what to do, so that I can fix it in seconds.

#### Acceptance Criteria

1. THE Board SHALL map every camera outcome to one Tracking_State: `NotAllowedError` → denied; `NotFoundError` or `OverconstrainedError` → no camera; `NotReadableError` or `AbortError` → busy; the track's `ended` event → lost; before any request → not asked; after a granted request → on.
2. WHILE the Tracking_State is not on, THE Board SHALL show that state's calm message and fix from the Copy_Module, with this starting wording:
   - not asked: "The camera is off. Press Start camera when the patient is ready."
   - denied: "Camera access is blocked. Click the camera icon in the address bar, choose Allow, then press Start camera."
   - no camera: "No camera found. Plug one in, or use mouse mode."
   - busy: "Another app is using the camera. Close it, then press Start camera."
   - lost: "The camera stopped. Check the cable, then press Start camera."
3. WHILE the Tracking_State is denied, no camera, busy or lost in a session the nurse started, THE Board SHALL retry `getUserMedia` with the same device, backing off at 5 s, then 15 s, then 60 s (TUNE), and SHALL stop retrying after that, showing the state's message meanwhile.
4. WHILE the Tracking_State is anything but on or off, THE Selection_Engine SHALL hold a Pause, and THE Board SHALL show that camera state's message — never the generic "no input" message — because the fix is about the camera, not about a missing pointer.
5. WHILE the Tracking_State is denied, no camera, busy or lost in a session the nurse started (the patient's session), THE Nurse_Handle SHALL show its notice mark and THE Nurse_Drawer SHALL show the line "The camera stopped. The patient cannot call with the board.", and THE Board SHALL show a doorway line at 8vmin or more: "The board cannot call. Use the call button." (SAF-8; nurse blocker 1).
6. WHILE a camera session holds any camera Pause, THE Board SHALL NOT offer Mouse mode as the on-screen fix — the "or use mouse mode" clause of the no-camera message shows only before a camera session has started — because a demo input excludes the patient's words from the handover (nurse blocker 1). Mouse mode stays available in the Nurse_Drawer, where the nurse chooses it deliberately.
7. WHEN the camera returns to on after lost or busy, THE Board SHALL restart tracking without a page reload, and the session continues.
8. THE Board SHALL NOT retry the denied state at all: only the nurse can change a browser permission, and a retry loop cannot (nurse blocker 6).

> **Amendment (the ICU nurse's review of the one-skin board, findings 4 and 7):**
> - 3.2 (wording): each line is the state, then "Selection is off.", then its fix, so that a camera state reads as a pause like every other (spec 1, 8.6). Not asked and off: "The camera is off. Selection is off. Press Start camera when the patient is ready." Denied: "Camera access is blocked. Selection is off. Click the camera icon in the address bar, choose Allow, then press Start camera." No camera: "No camera found. Selection is off. Plug one in, or use mouse mode.", and in a patient's session "No camera found. Selection is off. Plug one in." (3.6). Busy: "Another app is using the camera. Selection is off. Close it, then press Start camera." Lost: "The camera stopped. Selection is off. Check the cable, then press Start camera."
> - 3.5 (extended to a refused Start camera): the notice at the Nurse_Handle names the state — "Camera blocked", "No camera found", "Camera in use" or "Camera lost" — and the drawer's line for it says what to do: "Camera access is blocked. Click the camera icon in the address bar, choose Allow, then press Start camera again.", "No camera was found. Plug one in, then press Start camera again.", "Another app is using the camera. Close it, then press Start camera again." and "The camera stopped. Check the cable, then press Start camera again." Until this amendment one wording served every state.
> - The card yields, and comes back: a Start camera from the wake-up card makes it yield for the camera (spec 3, 4.5), and when the camera never comes on the card returns as it was, with the pointer that steered before (spec 6, CND-41).
> - Start camera from the Nurse_Drawer hands the pointer over as the card's does (spec 1, 5.1; spec 6, CND-56): the mouse or the simulated pointer steps aside, the calibration stays the nurse's to start, and a refusal gives the pointer back.
>
> Proven in `src/copy/copy.test.ts`, `e2e/camera-denied.spec.ts` and `e2e/camera.spec.ts`.

### Requirement 4: The camera picker

**Covers:** CAM-4

**User Story:** As a nurse, I want to pick which camera the board uses, so that it watches my patient and not the room.

#### Acceptance Criteria

1. WHEN the nurse presses Choose camera, THE Board SHALL list the video input devices from `enumerateDevices()`, by label where the browser gives labels (labels appear after permission).
2. WHEN the nurse picks a device, THE Board SHALL restart the camera with that device and SHALL remember the choice in localStorage, and on the next session SHALL request that device first.
3. IF a remembered device is not present any more, THEN THE Board SHALL request the default camera and SHALL show the no-camera state's message if that fails.
4. THE camera picker SHALL be a Nurse_Drawer control, never a Target.

### Requirement 5: The camera-on sign

**Covers:** CAM-5; SAF-8 (readable from the doorway)

**User Story:** As a patient or visitor, I want to know when the camera is on, so that I am never watched without knowing.

#### Acceptance Criteria

1. WHILE the camera is on, THE Board SHALL show a sign that says "Camera on" on every screen, with a cap height of at least 7vmin (TUNE), placed so it reads from the doorway (the pause reason's doorway standard; nurse blocker 2).
2. WHILE the camera is off in every state, THE Board SHALL show no camera sign.

### Requirement 6: The preview and weak tracking

**Covers:** CAM-6; SAF-5, SAF-8 (weak tracking pauses and says so)

**User Story:** As a patient, I want my face shown only when someone is adjusting the camera, so that seeing myself with a breathing tube never upsets me.

#### Acceptance Criteria

1. THE Board SHALL show the live preview only during calibration and while the nurse presses Adjust camera, and SHALL never open it by itself.
2. THE Board SHALL show no preview on an alert screen, and (when slice 3 adds it) never on the orientation card.
3. WHEN the preview appears or hides, THE Board SHALL say why, with this starting wording: "Showing the camera so it can be adjusted. It will hide again."
4. WHILE tracking is weak, THE Board SHALL show the words "Tracking is weak. Press Adjust camera." and not the face, and THE Selection_Engine SHALL hold the Face_Out_Of_View pause.
5. THE preview SHALL be closed by the same control that opened it, and by a Pause for care.
   **Amendment (the owner, on the build of the night before: "when you click the nurse mode the face … gone or hidden — this exactly with the real person's camera"):** WHILE the Nurse_Drawer is open and the camera is on, THE Board SHALL show the live preview, with the reason line "Showing the patient while the nurse menu is open. It hides when it closes.", and it SHALL close with the drawer. A nurse at the board is at the board to adjust it: the story's "only when someone is adjusting the camera" holds for the rest of the session, and the preview still never opens by itself. An adjustment or a running session that asked for the preview keeps its own reason line. The refusals of 6.2, 6.5 and CAM-6 hold for it unchanged: no preview on an Alert screen, during a Pause for care, on the Orientation_Card or in Night_Mode. On a simulated-patient link the same thing is done by the mirror (spec 6, CND-19 as amended). Proven in `src/board/model.test.ts` and `e2e/camera.spec.ts`.
   **Amendment (the owner, on a ward-board screenshot: the camera's picture stood over MOVE ME and LIGHTS — "check the camera hidden important places, can we fix it?"):** THE Board SHALL never show the preview on a Pain_Flow or Ask_Session screen — there the patient is answering, and the picture stood over the pain scale's top and an ask choice, exactly the answers being asked for. An adjustment left running waits on the board and comes back when the board does. And the preview's rectangle SHALL cover the least the board allows: the board has no free rectangle of usable size above the doorway band (the needs column, the letters' legs, YES, NO and REST fill every band of y 36..64), so the picture sits on the right column's first row — on Level 2 page 1 MOVE ME and on page 2 THE TUBE (one need per page), on Level 3 the letters P, Q, U, V and Z (the right leg's first two rows), and nothing on Level 1 — keeping LIGHTS, TOILET, every other need and letter, every protected Target, every coexisting panel, the Rest_Zone and its mirror clear, and stopping 0.25 above LIGHTS' row (shrinking further to free Q and V would leave a picture about seven units tall, too small to aim a camera with). Proven in `src/board/mirror.cnd.test.ts` (the covered set, pinned exactly) and `src/board/model.test.ts` (the pain and ask refusals).

### Requirement 7: Calibration to the patient's own range

**Covers:** LAY-2 (calibration); SAF-1 (reach at the patient's range); clinical-context.md rule 4 ("Calibrate to the patient's own range; never assume a full range of motion")

**User Story:** As a patient whose head movement is small, slow or one-sided, I want the board measured to my own range, so that every target is reachable for me.

#### Acceptance Criteria

1. WHEN the nurse presses Calibrate, THE Board SHALL run a Calibration_Session whose first step captures the Calibrated_Neutral: the patient rests, eyes on the board, and the Board records the resting yaw, pitch and roll (nurse blocker 4). The direction steps follow, one at a time in this order: yaw to the patient's right, yaw to the left, pitch up, pitch down. Each step shows a large arrow and one short word at the pause-message size (8vmin or more), names the patient's own side ("your right"), and shows the nurse the sentence to say aloud in the same view; a patient who cannot follow the prompts may be guided by the nurse's demonstration, and skipping is legitimate (nurse SHOULD 10, recorded for the user's decision alongside).
2. DURING each direction step, THE Board SHALL record a robust extreme of the tracker's yaw or pitch — a value held for at least 500 ms (TUNE), not a single sample — and SHALL show the measured number growing, with no countdown and no time limit (nurse SHOULD 8, applied with its blocker-4 companion).
3. EACH step SHALL end by itself when the pose has not grown by 0.5° (TUNE) for 500 ms, and THE Board SHALL show "Thank you. Let your head rest." and move to the next step, so no patient holds a maximum turn until someone says stop (nurse SHOULD 8).
4. WHEN a direction measures below its Usable_Floor, THE Board SHALL say so in plain words and offer one repeat of that step; IF the repeat also measures below the floor, or the patient cannot move that direction at all, THEN THE Board SHALL use the Usable_Floor for that direction, recommend Level 1 (Requirement 8), and tell the nurse in one plain line that the board is set to the patient's range with only the middle targets precise (nurse blocker 5).
5. WHEN all steps are done, THE Board SHALL hold the measured Calibrated_Range (each direction at the larger of its measurement and its Usable_Floor) and the Calibrated_Neutral for the rest of the session, in memory only, and THE Board SHALL show them to the nurse with the recommended level (Requirement 8).
6. WHEN the nurse presses Skip calibration, THE Board SHALL use the Default_Range and show Level 1, with that one click and no other step (LAY-2), and SHALL tell the nurse in one plain line that the board is set for a wide range the patient may not have, with Calibrate as the one-click answer (nurse SHOULD 9, recorded for the user's decision alongside).
7. WHEN the nurse presses Recalibrate in the Nurse_Drawer, THE Board SHALL start a new Calibration_Session with one click, replacing the session's Calibrated_Range when it finishes.
8. THE Calibrated_Range and Calibrated_Neutral SHALL never be written to storage or sent anywhere; they live in memory for the session only.
9. WHILE a Calibration_Session runs, THE Board SHALL keep CALL, CAN'T BREATHE and the Rest_Zone working as they do on every screen: the session's prompts are Board text, never Targets, and an urgent selection during calibration pauses the session, shows its Confirm_Offer as usual, and holds the session at "Continue calibration?" — one click to resume, never a self-resume (nurse SHOULD 7, applied with its interruption rule).
   **Amendment (found live at the desk, in the icu-nurse second pass period):** of the camera pauses, only the ones that take the head out of measurement interrupt the session — Face_Out_Of_View, Head_Below_Range, Camera_View_Changed, Paused_For_Care and the rest. A **Head_Held_Rolled pause does not interrupt a running calibration**: the sweep's own first step (the neutral rest, 7.1) is what re-anchors the Calibrated_Neutral that the roll gate reads from (SAF-3), so interrupting on that pause made every recalibration die before the new neutral could be learned — a head resting away from a stale neutral could never recalibrate at all. A held roll does not spoil the sweep's windows (the sweep measures directions, not rest), and selection already holds while a calibration runs (SAF-8). Proven in `src/board/calibration.test.ts` (`interruptsCalibration`); the machine's own interrupt input is unchanged.
   **Amendment, later the same night (found on the simulated patient, spec 6 CND-62):** a **Head_Below_Range pause does not interrupt the DOWN step**. That pause holds when the pitch is more than 3° below the range in force (9.3), and the DOWN step is the head lowered past that very line: a patient whose comfortable lower reach lay 3° or more past the range in force held the sweep at "Continue calibration?" each time the head came back down, and could not finish the step without the nurse. On the DOWN step the pause's message also yields the band to the prompt ("Lower your head" with its degrees, not "Head below range." for the whole step). On every other step the pause interrupts and its message shows as before: there a head below range is a head that dropped, not one being measured. The pause itself is unchanged and still holds selection throughout. Proven in `src/board/calibration.test.ts` (`interruptsCalibration`, second test) and `e2e/simulated-session.spec.ts` (a 12° lower reach, every step in order, none held).
   **Amendment (found on five of the six simulated patients, spec 6 CND-62 as amended):** the pause's message keeps off the band **through the DOWN step's thank-you as well**. The step ends with the head where the step put it — under the line for any lower reach past 11° — and the pause holds until the head is up; with the sweep over, "Head below range. Selection is off." answered "Thank you. Let your head rest." at once, and stayed two seconds. A head still down after the thank-you is told so as before. Proven in `src/board/model.test.ts`. Recorded for the nurse, not changed: a finished sweep shows no thank-you at all (the view returns nothing for a finished session).
10. THE nurse SHALL be able to stop a Calibration_Session with one click at any step, landing on the Default_Range and Level 1 with the preview closed; and THE session SHALL end by itself, closing the preview, after 60 s (TUNE) with no step advancing (nurse SHOULD 7).
11. WHEN a Calibration_Session runs, THE live preview SHALL be shown (Requirement 6.1), with the reason line of 6.3, and it closes when the session ends or stops.

### Requirement 8: The recommended level

**Covers:** LAY-2 (the recommendation); clinical-context.md rule 8

**User Story:** As a nurse, I want the board to suggest the right level for my patient's range, so that setup takes one click.

#### Acceptance Criteria

1. WHEN a Calibration_Session finishes, THE Board SHALL recommend a Level from the Calibrated_Range: Level 3 if the calibrated range is at least the Default_Range (10° yaw, 8° pitch, TUNE); Level 2 if it is at least half of that; Level 1 otherwise.
2. THE Board SHALL show the recommendation as one control ("Use Level 2") beside the level controls, and one click on it SHALL show that level (2.6 applies).
3. THE recommendation SHALL be advice only: the nurse picks the level, and the Board SHALL NOT assess the patient (NEV-3) — the recommendation compares two angles, nothing more.
4. THE Board SHALL show the recommendation once, at the end of a Calibration_Session, and never again until the next one.

### Requirement 9: The Calibrated_Range drives the board

**Covers:** LAY-2, SAF-1 (the fatigue clause at the calibrated range); the glossary changes above

**User Story:** As a patient, I want my calibrated range to be the whole board, so that I never have to reach past what is comfortable.

#### Acceptance Criteria

1. THE Pointer_Mapper SHALL map the Calibrated_Range to the full Board: the calibrated left and right yaw to the Board's left and right edges, the calibrated down and up pitch to the bottom and top edges, with the Calibrated_Neutral's yaw and pitch mapping to the Rest_Zone's centre.
2. Poses outside the Calibrated_Range SHALL clamp to the Board edge, as the Default_Range does today.
3. THE Head_Below_Range pause SHALL hold when the pitch is more than 8° (TUNE) below the Calibrated_Neutral's pitch — a fixed doze-sized drop from where the head rests. Where that angle lies inside the patient's measured down reach, the neutral reference wins: a mobile patient's doze still trips it, and a stiff patient's rest does not (nurse blocker 4).
4. THE Head_Held_Rolled pause and roll gate SHALL measure the roll from the Calibrated_Neutral's roll, and never hold in Mouse_Mode (8.13 unchanged).
5. WHEN no calibration has run in the session, THE Board SHALL use the Default_Range and a neutral roll of 0°, exactly as first-slice does, so every slice-1 test and demo keeps its meaning.
6. THE simulation checks of Requirement 23 (first-slice) SHALL be re-run at the Calibrated_Range values the fixtures record: the Fatigue_Reach_Run uses each fixture's calibrated range, and the fixture set includes at least one small calibrated range (half the Default_Range) alongside the Default_Range fixture.

### Requirement 10: Frames never leave the device

**Covers:** NEV-4 (the camera part); clinical-context.md section 4 ("Store or send camera frames" — never)

**User Story:** As a patient, I want my camera frames to stay in my device, so that nothing about me is recorded or sent.

#### Acceptance Criteria

1. THE Board SHALL NOT call `toDataURL`, `toBlob` or `getImageData` on camera frames, and SHALL NOT use MediaRecorder.
2. THE Board SHALL keep camera frames in the video element and the GPU only, and SHALL store, log or send no frame, no landmark and no pose value: the Session_Log rules of first-slice (15.5, NEV-4a) continue to apply to the tracker's output.
3. THE Board SHALL include no analytics and SHALL make no network request except loading the self-hosted model files listed in Requirement 1.2 (first-slice's NEV-6a scan extends to the tracking module).
4. WHEN an error occurs in tracking, THE Board SHALL report the error's state name, never its frame data.

### Requirement 11: One face, and care in front of the camera

**Covers:** SAF-5, SAF-6 (pause for care with the tracker on); tech.md "Camera handling" (numFaces note)

**User Story:** As a nurse doing care, I want my face in front of the camera to change nothing, so that care movements say nothing.

#### Acceptance Criteria

1. THE tracker SHALL track one face only (`numFaces: 1`).
2. WHILE a Pause for care holds, THE Board SHALL keep the camera and tracker running but SHALL select nothing, as today; an active Alert keeps chiming (18.5 unchanged). THE Board SHALL start no camera retry while care holds (Requirement 15.3).
3. THE Board SHALL NOT try to tell the nurse's face from the patient's (NEV-3): pause for care is the nurse's own control, and this spec adds no face-matching. A face that changes abruptly is caught by the discontinuity pause of Requirement 16 instead.
4. THE Board SHALL show a Pause for care control at the screen edge beside the Nurse_Handle, one click, at least 44 × 44 CSS px, never carrying a `data-target` (17.6 applies), so care can pause selection without opening the drawer (nurse blocker 2).

### Requirement 12: A camera session starts in Ward

**Covers:** SKN-2 (the camera part); first-slice conflict 6

**User Story:** As a nurse, I want a camera session to start plain, so that a patient who has just been watched by a camera never starts on a dark, unusual screen.

#### Acceptance Criteria

1. WHEN a session uses the camera, THE Skin_Manager SHALL start in Ward, whatever the address carries.
2. WHERE the address carries `?skin=candlelight` and the session's input is the camera, THE Board SHALL start in Ward and SHALL ignore the switch.
3. Everything else about Candlelight is unchanged: the nurse offers it, the patient or family chooses it, "Plain look" returns in one click, and an Alert forces Ward (16, 11.7, 11.11 unchanged).


   **Amendment (the owner's decision):** the three criteria above are superseded. A camera session starts in the Breathing Window like every other; `?skin=` is accepted and ignored; there is no offer, no plain look and no Ward to return to (spec 1, Requirement 16). Proven in `src/skins/skin.skn-2.test.ts` and `e2e/judge-path.spec.ts`.

### Requirement 13: End-to-end tests with the fake camera

**Covers:** CAM-7; tech.md "End-to-end"

**User Story:** As the team, I want the camera flow tested end to end without a real camera, so that CI proves the slice.

#### Acceptance Criteria

1. THE end-to-end tests SHALL use Chromium's fake camera flags (`--use-fake-ui-for-media-stream`, `--use-fake-device-for-media-stream`, and `--use-file-for-fake-video-capture=<clip>.y4m` where a clip exists).
2. Recorded head-movement clips SHALL come from consenting volunteers only, SHALL live in e2e/clips/ (kept out of the project's files), and the tests SHALL run without clips too, in mouse mode and with the ghost pointer, as they do today.
3. THE end-to-end set SHALL add at least: the camera-permission path (button, grant, sign appears), a calibration run driven by a clip or by the ghost pointer standing in for the patient, and the denied path (fake UI blocks permission, message shows, board still usable in mouse mode).

### Requirement 14: Setup stays under half a minute

**Covers:** clinical-context.md section 1 ("Setup must take under 30 seconds, with no login, no install and no account")

**User Story:** As a nurse with seconds, I want setup to be a handful of clicks, so that the board is ready before I finish settling my patient.

#### Acceptance Criteria

1. THE camera-plus-calibration setup path SHALL need at most four nurse interactions from opening the page to the first patient selection with the recommended level: Start camera, Calibrate, the calibration holds (the patient's, not the nurse's — each ends by itself on a plateau, 7.3), Use recommended level. The first calibration prompt states the budget: a whole Calibration_Session takes about 20 s (TUNE) (nurse SHOULD 9).
2. THE Board SHALL add no login, no account and no install step (24.1 unchanged).
3. THE setup time SHALL be measured twice with volunteers set up like a patient (clinical-context.md section 7): skipped calibration and full calibration, each a median of 5 setups under 30 s (TUNE target; a manual measure, recorded in the write-up, not in CI).

### Requirement 15: Stop camera

**Covers:** CAM-1 (only a person chooses the camera); clinical-context.md section 4 ("nothing watches me without a person choosing it")

**User Story:** As a patient, I want the camera to stop when I say so, and as a nurse I want it to stay stopped, so that nothing watches us during care or against our wishes.

#### Acceptance Criteria

1. THE Nurse_Drawer SHALL offer a Stop camera control, and THE Board SHALL offer no other way to keep the camera running once it is pressed.
2. WHEN the nurse or the patient presses Stop camera, THE Board SHALL end the camera track, SHALL hold the Tracking_State at off, SHALL keep the session's Calibrated_Range and level, and SHALL show no camera sign.
3. WHILE the Tracking_State is off, or a Pause for care holds, THE Board SHALL run no camera retry; the retries of Requirement 3.3 stop until the nurse presses Start camera again.
4. WHILE the Tracking_State is off, THE Board SHALL show the camera-stopped doorway line and the Nurse_Handle's notice of Requirement 3.5: the patient cannot call with the board.
5. THE camera-off state SHALL behave like every other non-on state for selection: no pose, so the Face_Out_Of_View pause holds and nothing selects.

### Requirement 16: A changed face pauses selection

**Covers:** SAF-6 (nothing is spoken unless the patient selected it); SAF-3 (the discontinuity guard); NEV-3 (this is not face-matching)

**User Story:** As a patient, I want a different face in front of the camera to select nothing, so that my nurse's or a visitor's head never speaks for me.

#### Acceptance Criteria

1. WHEN the tracked pose changes abruptly between two consecutive frames — the yaw changing by more than 20° (TUNE), or the face's position in the frame jumping by more than 20% of the frame's width (TUNE), or the tracker re-acquiring a face after a loss shorter than the Face_Out_Of_View gap — THEN THE Head_Drop_Guard SHALL hold a Pause with the new Pause_Reason "camera view changed".
2. THE pause's message SHALL read "Camera view changed. Selection is off." and SHALL be shown and logged like every Pause_Reason (8.5 to 8.10 apply).
3. THE pause SHALL end when the pose has been still for Head_Still's window (1000 ms, TUNE), and Re_Arm applies afterwards (9.6 unchanged): nothing charges until the pointer has rested in the Rest_Zone.
4. THE check SHALL use discontinuity only — sizes, speeds and jumps of the tracked face — and SHALL NOT identify, match or remember any face (NEV-3).
5. WHERE the Pointer_Stream carries no head pose (Mouse_Mode, the demo pointer), the pause SHALL never hold.

### Requirement 17: A parked head is not an aim

**Covers:** SAF-2 (an urgent call needs a deliberate confirm); SAF-6 (nothing spoken unless selected); clinical-context.md rule 5

**User Story:** As a patient, I want looking at my daughter or my nurse for a while to say nothing, so that a conversation or a look can never become a call.

#### Acceptance Criteria

1. WHILE the pointer has stayed continuously outside the Rest_Zone for more than 8 s (TUNE) without a Selection, THE Selection_Engine SHALL charge no Urgent_Target and no Confirm_Target (Head_Parked).
2. WHEN Head_Parked starts, any open Confirm_Offer SHALL close as not confirmed, with its Unconfirmed_Notice (10.8, 10.9, 10.11 apply), and no offer SHALL open while Head_Parked holds.
3. Head_Parked SHALL end when the pointer returns to the Rest_Zone, and Re_Arm applies as after every pause (9.6).
4. Head_Parked SHALL hold in Mouse_Mode and with the demo pointer too, because a parked pointer is a parked pointer whatever moves it; first-slice's simulation checks re-run with it.
5. Non-urgent Targets keep charging as they do today; this requirement narrows only the urgent flow.
6. WHERE the pointer is outside the Rest_Zone because the patient is mid-reach (a reach that ends in a Selection within the 8 s), the rule changes nothing: a Selection resets the park clock.

### Requirement 18: Stale frames hold the charge

**Covers:** SAF-4, SAF-6 (a charge may only grow on fresh input); tech.md "Performance budgets"; nurse SHOULD 11

**User Story:** As a patient on a slow laptop, I want the pointer to stop the moment my tracking stops updating, so that nothing is selected from a picture of where I used to be.

#### Acceptance Criteria

1. WHEN the newest head pose is older than two measured frame intervals (from the tracker's own rolling frame rate), THE Selection_Engine SHALL hold the Charge without growing it, as it does for a lost face inside the 500 ms gap (8.4).
2. THE Face_Out_Of_View gap SHALL be capped by the measured frame rate: no pose for more than the larger of 500 ms (TUNE) and two frame intervals holds the pause.
3. WHEN the measured tracking rate falls below 15 frames per second (TUNE), THE Board SHALL show "The camera is running slowly." with the Adjust camera line as the fix, in the camera notices.
4. THE rule SHALL hold for Mouse_Mode too: a pointer sample older than two input intervals holds the Charge, so a stalled mouse cannot select from a frozen position.
5. THE thresholds SHALL come from the tracker's measured rate at runtime, not from a fixed table, so a slow device degrades honestly instead of selecting from stale frames.

## Coverage

| safety.md ID | Requirements | Status | Why |
|---|---|---|---|
| SAF-1 | 7, 8, 9, 14 | Partly (now fully for the camera clause) | The fatigue clause reads against the Calibrated_Range; reach is preserved by mapping the patient's range to the whole board, with the Usable_Floor below it. |
| SAF-2 | 17 | In scope (extended) | A parked head can no longer walk into a confirm: Head_Parked closes the offer and blocks urgent charging until the pointer rests. |
| SAF-3 | 9, 16 | In scope (extended) | The roll gate and Head_Held_Rolled measure from the Calibrated_Neutral's roll; the guard gains a yaw discontinuity for a changed face. |
| SAF-5 | 1, 3, 6, 11, 15, 16 | In scope (now fully) | Face_Out_Of_View comes from the real tracker; the camera states, camera off and camera-view-changed pause selection like every other reason. |
| SAF-6 | 16, 17 | In scope (extended) | A changed face and a parked head can select nothing. |
| SAF-8 | 3, 5, 6 | In scope | Each camera state's message, the doorway "cannot call" line, the 7vmin camera-on sign and the weak-tracking message are Board text from the Copy_Module. |
| SAF-9 | (first-slice 19) | Unchanged | The wake lock keeps working with the camera on. |
| LAY-2 | 7, 8 | In scope (now fully) | Calibration, the recommendation, one-click skip and recalibrate. |
| SKN-2 | 12 | In scope | A camera session starts Ward. |
| NEV-3 | 8, 11, 16 | In scope | The recommendation compares angles; the face check is a discontinuity check; no face-matching and no clinical assessment anywhere. |
| NEV-4 | 10 | In scope (now fully) | Frames, landmarks and poses are never stored, logged or sent. |
| NEV-6 | 10 | In scope (unchanged) | The model is self-hosted; no other network use. |
| CAM-1 to CAM-7 | 2, 3, 4, 5, 6, 13, 15 | In scope | |
| PAIN, NGT, ATT-1/3, SKN-1/5, AI, LNG-2 | none | Out of scope | Slices 3 and 4. |

## Changes after the ICU nurse review

The icu-nurse agent reviewed the draft (saved verbatim in reviews/icu-nurse.md) and found 11 gaps: 6 blockers and 5 SHOULDs. Following first-slice's pattern, the blockers are applied as listed below; the SHOULDs wait for the user's decision.

**Blocker 1 (camera loss must read as a lost call), applied.** Requirement 3 gains criteria 5, 6 and 8: the Nurse_Handle's notice and the drawer line "The camera stopped. The patient cannot call with the board."; a doorway line at 8vmin or more, "The board cannot call. Use the call button."; the camera state's message shown instead of the generic "no input" message; and no Mouse mode offered as the on-screen fix while a camera session is the patient's input.

**Blocker 2 (the camera looks at whoever leans in), applied.** New Requirement 16, the "camera view changed" pause (a yaw or face-position discontinuity holds selection and Re_Arm follows; never face-matching); Requirement 5's camera-on sign moves to the doorway standard at 7vmin or more; Requirement 11.4 adds a one-click Pause for care beside the Nurse_Handle.

**Blocker 3 (a parked head is not an aim), applied.** New Requirement 17 (Head_Parked): more than 8 s outside the Rest_Zone without a Selection blocks urgent and confirm charging, closes an open offer as not confirmed, and ends when the pointer rests.

**Blocker 4 (the doze reference is where the head rests, not how far it reached), applied.** Calibration's first step captures the Calibrated_Neutral (7.1); Requirement 9.3 reads Head_Below_Range as a fixed 8° drop from the neutral pitch, with the neutral reference winning inside the measured reach; the roll gate reads from the neutral roll (9.4).

**Blocker 5 (a 2° range must not map to a 2° tremor), applied.** The Usable_Floor (glossary; 4° yaw, 3° pitch, TUNE) with the mapping rule in 7.5: each direction maps at the larger of its measurement and its floor; the repeat-and-outcome rule of 7.4 replaces the old single-repeat criterion; the outcome is the floor, a Level 1 recommendation and one plain line to the nurse.

**Blocker 6 (no way to stop the camera), applied.** New Requirement 15: a camera-off state with a one-click Stop camera that ends the track, keeps the calibration, stops all retries, and shows the cannot-call line; Requirement 3.3's retries back off (5 s, 15 s, 60 s, then stop) and never run for denied, after Stop camera, or during care (15.3).

**SHOULD findings 7 to 11, recorded for the user's decision, and partially pre-applied where a blocker carried them:** SHOULD 7 (Stop calibration, the 60 s no-progress end, the "Continue calibration?" hold) is applied as 7.9 and 7.10 because blocker-adjacent preview exposure was its harm; SHOULD 8 (robust extremes, plateau-ended steps) is applied as 7.2 and 7.3 because blocker 4's neutral and blocker 5's floor both depend on robust measurements; SHOULD 9's post-skip line is applied as 7.6 with its 20 s budget in 14.1; SHOULD 10's arrow-plus-word prompts and nurse speak-aloud line are applied as 7.1's prompt design, with its "skipping is legitimate" line recorded; SHOULD 11 (stale frames hold the Charge, the frame-rate-capped face gap, the running-slowly message) is **not applied** — it is an engine timing change that touches first-slice's tested rules, and waits for the user with the other SHOULDs.

## Review outcome on the open questions

1. **The calibration steps' wording** — answered by nurse SHOULD 10, applied as 7.1 (arrow plus word, "your right", the nurse's speak-aloud line).
2. **A range too small to steer** — answered by nurse blocker 5, applied as the Usable_Floor and 7.4 (floor, Level 1 recommendation, one plain line).
3. **The recommendation thresholds** — unchanged (8.1 stays TUNE); blocker 5 adds only the Level 1 recommendation at the floor.
4. **The retry loop** — answered by nurse blocker 6, applied as 3.3's backoff and 3.8 (denied never retries) and 15.3 (never after Stop camera or care).
5. **The camera sign's place** — answered by nurse blocker 2, applied as 5.1 (doorway standard, 7vmin or more).
6. **The video element during care** — still open; the review kept the camera running through care (11.2) and asked only that retries stop. The stricter default (frames stop while care holds) remains a design decision.

## Notes and open questions

### Conflicts and decisions this spec makes

1. **The mapper maps the Calibrated_Range to the whole board.** Any range, however small, reaches every target; what calibration changes is how much head movement a full board crossing costs, and how precisely the pointer sits. The level recommendation (8.1) is about precision, not reach: a small range still reaches Level 3, but each letter is a fraction of a degree, so the board recommends Level 1 for it.
2. **Calibration is session-only.** The Calibrated_Range is never persisted (7.7): a reload recalibrates or skips. Persisting it (localStorage) would make reloads faster but stores the patient's biometric range on the device; deferred to a later decision.
3. **The recommendation's thresholds** (8.1: Default_Range → Level 3, half → Level 2) are TUNE and deliberately simple: two comparisons of angles, no scoring, no assessment.
4. **The ghost profiles keep their absolute degrees.** A fixture's calibrated range is recorded next to it, and the runner maps through it (9.6), so slice-1's numbers stay reproducible while the checks exercise the calibrated path.
5. **Dwell_Time per patient** (first-slice open question 10): calibration is the natural moment to set it, but this spec does not add it — the nurse drawer change and its wording tests grow the slice. Recorded for spec 3's scope decision.
6. **`?skin=candlelight` with the camera** starts Ward (12.2): SKN-2's letter ("Candlelight from the address needs a Demo_Session") and first-slice conflict 6 ("a session with camera input must always start in Ward") would otherwise conflict; 12.2 resolves it in SKN-2's favour.
7. **The preview during calibration** shows the face with the reason line of 6.3; this is the one deliberate exception to "never show the face by itself", made by CAM-6 itself (setup is nurse-driven).

### Open questions for the icu-nurse review

*The icu-nurse review (reviews/icu-nurse.md) has answered or carried most of these; the outcome of each is recorded below.*

1. **The calibration steps' wording** (7.1) — **answered** by nurse SHOULD 10, applied as 7.1 (arrow plus word at 8vmin, "your right", the nurse's speak-aloud line in the same view).
2. **A range too small to steer** (the old 2° floor) — **answered** by nurse blocker 5, applied as the Usable_Floor (Requirement 7.4 to 7.5): floor, one repeat, then the floor stands with a Level 1 recommendation and a plain line to the nurse.
3. **The recommendation thresholds** (8.1) — unchanged; the review added only the Level 1 recommendation at the floor. Still TUNE.
4. **The retry loop** (3.3) — **answered** by nurse blocker 6, applied as the backoff (5 s, 15 s, 60 s, then stop), no retry for denied, and no retry after Stop camera or during care.
5. **The camera sign's place** (5.1) — **answered** by nurse blocker 2, applied as 5.1 (doorway standard, 7vmin or more).
6. **Pause for care and the tracker** (11.2) — still open: the review kept the camera running through care and asked only that retries stop during it (15.3). Whether the video element itself should pause (frames stop) while care holds remains a design decision.

### Open to the user (the review's SHOULD findings)

*Status at task approval: the requirements gate passed without answers, and the build continues on the user's standing delegation ("do your best job"). The remaining SHOULD findings are therefore **applied** as requirements — each is clinically motivated and testable:*

1. **Should 11 (stale frames), applied as Requirement 18:** a pose older than two measured frame intervals holds the Charge instead of growing it; the Face_Out_Of_View gap is capped by the measured frame rate; below 15 fps the Board shows "The camera is running slowly." with the Adjust camera line.
2. **Should 10's remainder, applied as 7.1's last sentence:** the Skip calibration control itself carries the line "You can skip this at any time.", so skipping is labelled legitimate on the screen.
3. **Should 9's remainder:** the budget line is applied (14.1); measuring and publishing the skipped-vs-calibrated setup times stays a write-up decision for the user before the deadline.
