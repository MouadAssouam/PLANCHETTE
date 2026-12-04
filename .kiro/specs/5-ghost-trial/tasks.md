# Implementation Plan: ghost-trial (spec 5)

Gate for every task: `npm run check:task` green. `npm run trial` is never part of check:task.

## Tasks

- [x] 1. The face: rotation, patient generator, ray-marched head (`src/sim/face3d/`)
  - Rotation and matrix from a drawn pose, with the 0.1° round-trip property through `poseFromMatrix`. Seeded patient generator. WebGL2 shader and renderer.
  - _Requirements: GT-1, GT-2, GT-3, GT-5_
- [x] 2. The gate: the real landmarker on rendered frames (`trial/`, `scripts/trial-gate.mjs`)
  - Found in 100% of rest frames and within 0.3° at rest, on the GPU delegate; written to `docs/experiments/ghost-trial-gate.md`.
  - _Requirements: GT-4_
- [x] 3. The patients: ranges, profiles, camera-pass script, contact sheet
  - _Requirements: GT-5, GT-17_
- [x] 4. The camera pass: trace format, runner, tracker error, resume
  - _Requirements: GT-6, GT-7, GT-8_
- [x] 5. The long runs and the fast-path check
  - _Requirements: GT-9, GT-10_
- [x] 6. The measures, maps and fairness tables
  - _Requirements: GT-11, GT-12_
- [x] 7. Fixes: regression tests from seeds, level check, setup advice for unseen faces
  - GT-7a to GT-7g and GT-15 as regression tests from the first run's seeds, each with a row in `docs/evidence/counterexamples.md`; the recommendation reads what the sweep measured and caps the Level; setup speaks in plain lines with tests. The 200-patient check: 0 false alarms that passed confirmation, 1.7% of fast-path draws mispredicted (limit 2%), report and CSV in `docs/experiments/`. The check itself added rows GT-7h, GT-7i and GT-10a.
  - _Requirements: GT-13, GT-14, GT-15_
- [x] 8. `npm run trial`, the report and the CSV
  - _Requirements: GT-16, GT-17, GT-20_
- [x] 9. Show it: `?trial=<seed>` replay
  - _Requirements: GT-18_
- [x] 10. The dev-only pose recorder and replay of recorded traces
  - _Requirements: GT-19_
