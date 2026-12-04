// Calibration fixtures for the simulation (spec camera-calibration, task 10; Requirement 9.6).
//
// A fixture is what a Calibration_Session would hand back for a simulated patient: a calibrated range and the neutral
// the head rests in. The simulation runner maps through a fixture the way the app maps through a session's result, so
// the Fatigue_Reach_Run checks the calibrated path, and the half-range fixture proves that a small calibrated range
// still reaches everything the mapping promises (9.6).
//
// Pure, and free of Vite-only syntax, so scripts/dwell-sweep.mjs can load it in plain Node. It imports pointer/ for
// the range type and the Default_Range, as sim/ghost.ts already imports pointer/clamp.ts.

import type { HeadPose } from '../tracking/pose.ts';
import { DEFAULT_RANGE } from '../pointer/mapper.ts';
import type { RangeDeg } from '../pointer/mapper.ts';

/** A simulated patient's calibration: what the Board maps through. */
export type CalibrationFixture = {
  readonly name: string;
  readonly description: string;
  /** Each direction, in degrees, as the mapper takes it. */
  readonly range: RangeDeg;
  /** The pose the head rests in, in the tracker's own angles. */
  readonly neutral: HeadPose;
};

const NO_NEUTRAL: HeadPose = { yawDeg: 0, pitchDeg: 0, rollDeg: 0 };

/** The Default_Range with a neutral of zero: what the Board assumes with no calibration, and first-slice's every run. */
export const DEFAULT_RANGE_FIXTURE: CalibrationFixture = {
  name: 'default-range',
  description: 'The Default_Range: 10° of yaw and 8° of pitch each way, with the head resting at zero. What the board assumes with no calibration.',
  range: DEFAULT_RANGE,
  neutral: NO_NEUTRAL,
};

/**
 * Half the Default_Range with an off-centre neutral. The neutral keeps every absolute goal inside the smallest Ghost
 * profile's own range (small-range: 8° each way, 6° up, 5° down): 3° right and 1° down leaves 8° right, 2° left, 3° up
 * and 5° down, and the half range needs 5°, 5°, 4° and 4° of them.
 */
export const HALF_RANGE_FIXTURE: CalibrationFixture = {
  name: 'half-range',
  description: 'Half the Default_Range: 5° of yaw and 4° of pitch each way, with the head resting 3° to the right, 1° down and rolled 1.5°.',
  range: { leftDeg: 5, rightDeg: 5, upDeg: 4, downDeg: 4 },
  neutral: { yawDeg: 3, pitchDeg: -1, rollDeg: 1.5 },
};

/** Every fixture, the Default_Range first. */
export const CALIBRATION_FIXTURES: readonly CalibrationFixture[] = [DEFAULT_RANGE_FIXTURE, HALF_RANGE_FIXTURE];

/** The fixture with this name, or undefined. */
export function fixtureByName(name: string): CalibrationFixture | undefined {
  return CALIBRATION_FIXTURES.find((fixture) => fixture.name === name);
}

/** The pose the tracker sees when a head resting at the fixture's neutral has moved `relative` from it. */
export function absolutePose(fixture: CalibrationFixture, relative: HeadPose): HeadPose {
  const n = fixture.neutral;
  return { yawDeg: n.yawDeg + relative.yawDeg, pitchDeg: n.pitchDeg + relative.pitchDeg, rollDeg: n.rollDeg + relative.rollDeg };
}

/** The same pose as the Board sees it: relative to the fixture's neutral (9.1, 9.4). */
export function relativePose(fixture: CalibrationFixture, absolute: HeadPose): HeadPose {
  const n = fixture.neutral;
  return { yawDeg: absolute.yawDeg - n.yawDeg, pitchDeg: absolute.pitchDeg - n.pitchDeg, rollDeg: absolute.rollDeg - n.rollDeg };
}
