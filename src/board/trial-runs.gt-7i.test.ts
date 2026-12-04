// GT-13 / GT-7i (counterexamples.md): the ghost trial's seed 74 raised the one false alarm of the first 200-patient
// run. Near the end of a 10-minute Active_Use_Run at Level 2, a drift of the resting pose had carried every aim a tile
// to the side: the pointer selected CALL while aiming at MOUTH DRY, the Confirm_Offer stayed open (the rests between
// aims were too short for the pointer to pay its lag and come back to the Rest_Zone, so the offer's rest-close never
// fired), and the next aim at PAIN crossed the covered confirm. The aims now follow the pointer's live neutral
// estimate, the Active_Use_Run rests about as long as a patient does between needs, and the offer closes on a shorter
// rest. This test pins the seed: no alert, and the aims land.
import { describe, expect, it } from 'vitest';
import { patientFor } from '../sim/face3d/patient.ts';
import { activeUseOnFastPath } from './trial-runs.ts';
import type { TrackerError } from '../sim/error-model.ts';
import type { HeadPose } from '../tracking/pose.ts';

// Patient 74 as the trial measured them: seen in every frame, a steady reading (sd about half a degree), no loss —
// and a drift of the resting pose, which is what the old harness could not follow.
const patient = patientFor(74);

const ERROR_74: TrackerError = {
  framesInView: 1458,
  foundRate: 1,
  c: [-3.63, -9.595, 1.962],
  B: [[0.862, -0.098, -0.064], [0.022, 0.669, 0.072], [0.106, 0.044, 0.918]],
  sd: [0.66, 0.514, 0.742],
  rho: [0.963, 0.921, 0.98],
  rawMedian: [3.39, 10.09, 1.41],
  raw95: [7.091, 13.19, 3.47],
  centredMedian: [0.55, 0.42, 0.39],
  centred95: [3.701, 4.051, 2.33],
  pLose: 0,
  pStayLost: 0.5,
  jumpRate: 0,
  jumps: [],
  lagFrames: 0,
  box: { mean: 0.623, sd: 0.004 },
} as TrackerError;

const CALIBRATION_74 = {
  range: { leftDeg: 12.11, rightDeg: 22.88, upDeg: 10.31, downDeg: 10.15 },
  neutral: { yawDeg: -6.09, pitchDeg: -8.35, rollDeg: 4.28 } as HeadPose,
  neutralKnown: true,
};

describe('GT-7i, GT-13 seed 74: the Active_Use_Run of the patient that raised the false alarm', () => {
  it('Level 2, ten minutes: no alert starts, and the aims land', () => {
    const res = activeUseOnFastPath(patient, ERROR_74, CALIBRATION_74, 2, 10);
    expect(res.alertStarts).toBe(0);
    expect(res.unconfirmedAlerts).toBe(0);
    expect(res.aimed).toBeGreaterThan(60);
    // On the Candlelight layout (spec 6 moved the Level 2 targets) this patient reaches about 39% of aims;
    // what the fix pins is that the aims land at a usable rate and no alert starts.
    expect(res.reached / res.aimed).toBeGreaterThan(0.3);
  });
});
