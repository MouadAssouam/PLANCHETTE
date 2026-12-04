# Design: ghost-trial (spec 5)

## Data flow

```
seed n ─► patientFor(n) ─► { Ghost_Profile, FaceSpec, light, camera }
                │
   camera pass  │  script(n) = timed segments (calibration, calls, aims, doze, gap, rest)
   (browser)    ▼
   ghost pose(t) ⊕ rest pose ⊕ camera angle ─► drawn pose ─► rotation ─► WebGL2 ray-marched head
   ─► canvas ─► real FaceLandmarker (VIDEO) ─► poseFromMatrix ─► real tracker reducer ─► trace frames
                │
   board pass   ▼  (Node, worker_threads)
   trace ─► calibration session on the trace ─► camera sample as main.ts builds it ─► simulate() ─► results
   trace + drawn pose ─► tracker error ─► error model (offset, jitter, loss, jumps, lag)
                │
   long runs    ▼  (Node, no rendering)
   ghost pose(t) ─► error model ─► synthetic trace (same format) ─► the same board-on-trace code
```

## Modules

| path | role | touches DOM |
|---|---|---|
| `src/sim/face3d/rotation.ts` | drawn pose → rotation and 4×4 matrix; the inverse is `poseFromMatrix` | no |
| `src/sim/face3d/patient.ts` | `patientFor(seed)`: face, light, camera, Ghost_Profile | no |
| `src/sim/face3d/script.ts` | the camera-pass script: segments and the drawn pose at each frame time | no |
| `src/sim/face3d/shader.ts` | the GLSL source strings | no |
| `src/sim/face3d/renderer.dom.ts` | WebGL2 renderer: scene uniforms, noise and blur pass | yes |
| `src/sim/trace.ts` | pose-trace format, row codec, validation | no |
| `src/sim/error-model.ts` | measure and apply a patient's tracker error | no |
| `src/board/trial-script.ts` | the camera-pass script: sweep, calls, aims, doze, gap, rest | no |
| `src/board/trial-board.ts` | calibration and board on a trace; scoring of a call and of quiet time | no |
| `src/board/trial-runs.ts` | the camera-pass analysis, the fast-path check, the long runs | no |
| `src/board/trial-measures.ts` | measures, groups, maps, fairness flags, the level check | no |
| `src/pointer/camera-pointer.ts` | the camera's pose to a Pointer_Sample, shared by main.ts and the trial | no |
| `src/trial/replay.dom.ts` | the `?trial=<seed>` replay, loaded by dynamic import only | yes |
| `src/trial/traces/*.json` | saved traces of the worst cases and of recorder files, one lazy chunk each | no |
| `trial/index.html`, `trial/pass.dom.ts` | headed-browser page the camera pass drives (dev only) | yes |
| `trial/record.html`, `trial/record.dom.ts` | the dev-only pose recorder (dev only) | yes |
| `scripts/trial*.mjs` | the CLI (`npm run trial`), the pass, the worker threads, the report, the gate | node |

The board-side trial files sit in `src/board/` because they import the board (the chain runs tracking, pointer, selection, board), and they are
imported by nothing in the patient bundle. `src/sim/face3d/` and `src/trial/` are reached only through dynamic `import()` from `src/main.ts`'s
`?trial=` branch and from the dev pages. `src/trial-bundle.gt-2.test.ts` scans every file for static imports of them and for network calls.

## Conventions the renderer follows

`poseFromMatrix`: yaw = −asin(fx/|f|), pitch = asin(fy/|f|), roll = atan2(−ux, uy), where f is column 2 and u is column 1 of the column-major matrix. The drawn forward axis is therefore f = (−sin yaw, sin pitch, √(1 − sin²yaw − sin²pitch)), the up axis is the one in that frame whose roll is exact, and the renderer uses that matrix. The property test (GT-3) pins this.

## Tracker error and the fast path

Per patient, from the camera pass, over frames where the face was drawn in view:
- offset: a least-squares fit measured = a + B·drawn per axis (this holds the camera angle too);
- jitter: residual standard deviation and lag-1 correlation per axis;
- lost in view: probability of entering and leaving a lost burst, so burst lengths are right;
- jumps: rate and the empirical sizes of residuals beyond 6°;
- lag: the delay in frames that best aligns measured with drawn.

The fast path draws the patient's ghost pose at the patient's frame rate, applies this model, and steps the real tracker reducer, so the flags (low confidence, yaw jump, box jump, slow) come from the same code.

## Board on a trace

Same as the camera path in `src/main.ts`: the pose relative to the calibrated neutral, `mapPoseToBoard` through the calibrated range, `poseAgeMs`, `inputIntervalMs`, `viewChanged` from the tracker flags. Calibration is `stepCalibration` fed the trace's poses. Samples are taken at 30 Hz from the newest trace frame, as the frame loop does.

## Safety

Nothing here weakens a requirement of safety.md. The trial reads the board. It never changes a patient's face, light or camera. A failure becomes a regression test and a fix in the board.
