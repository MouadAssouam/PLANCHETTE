// Pointer mapper (design, "Pointer mapping and drift"; spec camera-calibration, Requirement 9): head pose ↔
// Board position, with a range. Pure: no DOM, no clock. The Board width in Board_Units is an input.
//
// The range is asymmetric, because a patient's range usually is: calibration measures the turn to the right and to
// the left, the lift and the lowering, each on its own (Requirement 7). Each direction maps to its own Board edge.
// With no range given, the Default_Range applies and every result is exactly first-slice's, so no slice-1 caller or
// test changes.
//
// The pose is relative to neutral: with a calibration, the caller subtracts the Calibrated_Neutral (yaw, pitch and
// roll) before mapping, so a resting head maps to the Rest_Zone's centre (9.1). Roll is never used here.

import type { HeadPose } from '../tracking/pose.ts';
import { clamp } from './clamp.ts';
import type { BoardPosition } from './sample.ts';

/** Board height in Board_Units. 1 unit = 1% of the Shorter_Side, so the height is always 100. */
export const BOARD_HEIGHT_UNITS = 100;

/** Vertical centre of the Board in Board_Units (the Rest_Zone centre line). */
export const BOARD_CENTRE_Y = BOARD_HEIGHT_UNITS / 2;

/**
 * The Default_Range (TUNE): the head-pose range that maps to the full Board while
 * calibration does not exist. 10° of yaw each way and 8° of pitch each way.
 */
export const DEFAULT_RANGE_DEG = { yawDeg: 10, pitchDeg: 8 } as const;

/** A head-pose range, one value per direction, in degrees. Yaw is + to the patient's right; pitch is + up. */
export type RangeDeg = {
  readonly leftDeg: number;
  readonly rightDeg: number;
  readonly upDeg: number;
  readonly downDeg: number;
};

/** The Default_Range as a RangeDeg: the same to each side. */
export const DEFAULT_RANGE: RangeDeg = {
  leftDeg: DEFAULT_RANGE_DEG.yawDeg,
  rightDeg: DEFAULT_RANGE_DEG.yawDeg,
  upDeg: DEFAULT_RANGE_DEG.pitchDeg,
  downDeg: DEFAULT_RANGE_DEG.pitchDeg,
};

/** The reach that applies to a relative angle: the right or left range by its sign, and never zero. */
function reach(angleDeg: number, positive: number, negative: number): number {
  const reachDeg = angleDeg >= 0 ? positive : negative;
  // A range of 0 in a direction would divide by zero; a degree of reach keeps the mapping finite.
  return reachDeg > 0 ? reachDeg : 1;
}

/**
 * Maps a head pose to a Board position. Yaw moves x, pitch moves y (up is toward y = 0). A pose beyond the range
 * clamps to the Board edge. Roll is not used here.
 */
export function mapPoseToBoard(pose: HeadPose, boardWidthUnits: number, range: RangeDeg = DEFAULT_RANGE): BoardPosition {
  const centreX = boardWidthUnits / 2;
  const yawFraction = clamp(pose.yawDeg / reach(pose.yawDeg, range.rightDeg, range.leftDeg), -1, 1);
  const pitchFraction = clamp(pose.pitchDeg / reach(pose.pitchDeg, range.upDeg, range.downDeg), -1, 1);
  return {
    x: centreX + yawFraction * centreX,
    y: BOARD_CENTRE_Y - pitchFraction * BOARD_CENTRE_Y,
  };
}

/**
 * The inverse of mapPoseToBoard, used by the simulation runner to turn a target's
 * centre into a goal pose. Positions off the Board clamp to the Board edge first.
 * The returned pose has zero roll, because the mapper never moves the pointer with roll.
 */
export function poseForPosition(position: BoardPosition, boardWidthUnits: number, range: RangeDeg = DEFAULT_RANGE): HeadPose {
  const centreX = boardWidthUnits / 2;
  const x = clamp(position.x, 0, boardWidthUnits);
  const y = clamp(position.y, 0, BOARD_HEIGHT_UNITS);
  const yawFraction = (x - centreX) / centreX;
  const pitchFraction = (BOARD_CENTRE_Y - y) / BOARD_CENTRE_Y;
  return {
    yawDeg: yawFraction * (yawFraction >= 0 ? range.rightDeg : range.leftDeg),
    pitchDeg: pitchFraction * (pitchFraction >= 0 ? range.upDeg : range.downDeg),
    rollDeg: 0,
  };
}
