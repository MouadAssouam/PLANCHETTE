# Simulation runs through a calibrated range

Generated from `src/board/simulation-runs.calibrated.test.ts` and `src/sim/fixtures.test.ts` (spec camera-calibration, task 10; Requirement 9.6). The Dwell_Sweep itself (`dwell-sweep.md`) runs at the Default_Range; this is the same Requirement 23 check through the half-range fixture, which is what a small-range patient would use.

## The fixtures

| fixture | yaw | pitch | neutral | what it stands for |
|---|---|---|---|---|
| default-range | 10° each way | 8° each way | 0°, 0°, 0° | the board with no calibration: first-slice's every run |
| half-range | 5° each way | 4° each way | 3° right, 1° down, rolled 1.5° | half the Default_Range with an off-centre rest |

The half-range neutral keeps every absolute goal inside the smallest Ghost_Profile's own range (small-range: 8° each way, 6° up, 5° down), so the simulator never clamps an aim. Every Target in the Layout_Table maps to its own centre and back through both fixtures (`src/sim/fixtures.test.ts`).

## The Requirement 23 checks through the half-range fixture

Default Dwell_Time (1500 ms), seeds from each profile, summed over Levels 1 to 3. The Rest_Run is 60 simulated minutes and the Active_Use_Run 10, per Level.

| profile | Accidental_Selections in Rest_Runs | Accidental_Selections in Active_Use_Runs | all Selections in Rest_Runs | all Selections in Active_Use_Runs | the same at the Default_Range (accidental in active use, all selections) |
|---|---|---|---|---|---|
| dozing-roll | 0 | 0 | 0 | 393 | 0, 407 |
| face-leaves-frame | 0 | 0 | 0 | 451 | 0, 451 |
| fatigue | 0 | 0 | 0 | 414 | 0, 456 |
| slow-drift | 0 | 22 | 0 | 41 | 71, 102 |
| small-range | 0 | 0 | 0 | 442 | 21, 436 |
| tremor | 0 | 0 | 0 | 268 | 0, 294 |

Every check passes: no Rest_Run selects anything, and no Active_Use_Run starts an Alert without its Confirm_Target. The Fatigue_Reach_Run through the half-range fixture selects CALL, YES CALL, CAN'T BREATHE and YES CAN'T BREATHE each within 10 s on every Level (`src/board/reach-calibrated.saf-1.test.ts`, 200 runs).

## What the first run showed

The first pass through the half-range fixture failed: slow-drift's Rest_Runs made 3 Accidental_Selections and the tremor profile selected nothing at all. Following those numbers found four defects, three in first-slice's own code, all fixed in task 10. The full account is in `docs/evidence/counterexamples.md`, "The simulated fixtures at calibrated values".

- The soft neutral estimate's lag was tuned in Board units for one range; it now scales with the calibrated range.
- The one-euro filter's speed coefficient likewise.
- Head_Still was a spread, so a tremor patient was never still and one guard trip locked them out of every Target; it is now judged on a 250 ms moving average.
- The neutral estimate learned from every dwell hold; it now learns only from a head still for 3 s.

## What the numbers say about small ranges

- **Level 1 is unaffected by a small range.** Every profile but slow-drift selects 143 to 160 of its Level 1 aims with no Accidental_Selection, at the Default_Range and at half of it.
- **slow-drift is the exception, and it is the drift, not the range.** A 2°/min drift through a 5° range crosses the patient's whole range in two and a half minutes. The Rest_Run still selects nothing; active use selects fewer aims (41 against 102).
- **The tremor profile needs Level 1 or 2 at any range.** A 2° tremor at 6 Hz selects 160 of 160 Level 1 aims, 105 of 160 on Level 2 and 29 of 160 on Level 3 at the Default_Range. At half the range: 160, 97 and 11.
- **The Usable_Floor holds for Level 1.** Measured down to 4° of yaw and 3° of pitch, the tremor profile still selects every Level 1 aim with no Accidental_Selection. Below Level 2 (at the floor) it selects 32 of 160 on Level 2 and 11 of 160 on Level 3.

These are simulation measurements on six profiles, not volunteer data (tech.md). The recommendation (Requirement 8.1) compares angles and nothing else; whether a half-range patient is better served by Level 1 than the recommended Level 2 is a question for the nurse review of the next spec.
