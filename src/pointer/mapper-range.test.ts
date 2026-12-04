// Feature: camera-calibration, Property C6: MAP-1a — the calibrated mapper is the Default_Range mapper, generalised
//
// Requirement 9: the Pointer_Mapper maps the Calibrated_Range to the full Board, each direction to its own edge,
// with poses outside it clamping to the Board edge (9.1, 9.2), and with no range given it is exactly first-slice's
// mapper (9.5), so every slice-1 test keeps its meaning.
//
// For all ranges, neutrals and poses: mapping with the Default_Range equals the slice-1 formulas exactly; each
// direction's reach maps to its Board edge; the mapping is continuous and clamps outside the range; and
// poseForPosition inverts mapPoseToBoard for every point on the Board. fast-check runs 200 times and prints the seed
// on failure. Pure: no DOM, no clock. Imports pointer/ and tracking/pose only, so it stays inside the chain.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { HeadPose } from '../tracking/pose.ts';
import { BOARD_CENTRE_Y, DEFAULT_RANGE, DEFAULT_RANGE_DEG, mapPoseToBoard, poseForPosition } from './mapper.ts';
import type { RangeDeg } from './mapper.ts';

const WIDTHS = [160, 177.78, 100] as const;
const NUM_RUNS = 200;

const deg = fc.double({ min: 0.5, max: 45, noNaN: true });
const rangeArb: fc.Arbitrary<RangeDeg> = fc.record({ leftDeg: deg, rightDeg: deg, upDeg: deg, downDeg: deg });
const poseArb: fc.Arbitrary<HeadPose> = fc.record({
  yawDeg: fc.double({ min: -40, max: 40, noNaN: true }),
  pitchDeg: fc.double({ min: -40, max: 40, noNaN: true }),
  rollDeg: fc.double({ min: -45, max: 45, noNaN: true }),
});

/** The slice-1 mapper, copied as it was, so the default is compared with the old code and not with itself. */
function sliceOneMap(pose: HeadPose, boardWidthUnits: number): { x: number; y: number } {
  const centreX = boardWidthUnits / 2;
  const yawFraction = Math.min(1, Math.max(-1, pose.yawDeg / DEFAULT_RANGE_DEG.yawDeg));
  const pitchFraction = Math.min(1, Math.max(-1, pose.pitchDeg / DEFAULT_RANGE_DEG.pitchDeg));
  return { x: centreX + yawFraction * centreX, y: BOARD_CENTRE_Y - pitchFraction * BOARD_CENTRE_Y };
}

describe('MAP-1: the calibrated mapper', () => {
  it("MAP-1, 9.5: with no range, the mapper is exactly first-slice's, at every Board width", () => {
    fc.assert(
      fc.property(poseArb, fc.constantFrom(...WIDTHS), (pose, widthUnits) => {
        expect(mapPoseToBoard(pose, widthUnits)).toEqual(sliceOneMap(pose, widthUnits));
        expect(mapPoseToBoard(pose, widthUnits, DEFAULT_RANGE)).toEqual(sliceOneMap(pose, widthUnits));
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('MAP-1, 9.5: poseForPosition with no range is exactly first-slice\'s inverse', () => {
    fc.assert(
      fc.property(
        fc.record({ x: fc.double({ min: -20, max: 220, noNaN: true }), y: fc.double({ min: -20, max: 120, noNaN: true }) }),
        (position) => {
          const w = 160;
          const cx = w / 2;
          const x = Math.min(w, Math.max(0, position.x));
          const y = Math.min(100, Math.max(0, position.y));
          expect(poseForPosition(position, w)).toEqual({
            yawDeg: ((x - cx) / cx) * DEFAULT_RANGE_DEG.yawDeg,
            pitchDeg: ((BOARD_CENTRE_Y - y) / BOARD_CENTRE_Y) * DEFAULT_RANGE_DEG.pitchDeg,
            rollDeg: 0,
          });
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it('MAP-1, 9.1: each direction\'s reach maps to its own Board edge, for any range', () => {
    fc.assert(
      fc.property(rangeArb, fc.constantFrom(...WIDTHS), (range, widthUnits) => {
        const cx = widthUnits / 2;
        expect(mapPoseToBoard({ yawDeg: range.rightDeg, pitchDeg: 0, rollDeg: 0 }, widthUnits, range).x).toBeCloseTo(widthUnits, 8);
        expect(mapPoseToBoard({ yawDeg: -range.leftDeg, pitchDeg: 0, rollDeg: 0 }, widthUnits, range).x).toBeCloseTo(0, 8);
        expect(mapPoseToBoard({ yawDeg: 0, pitchDeg: range.upDeg, rollDeg: 0 }, widthUnits, range).y).toBeCloseTo(0, 8);
        expect(mapPoseToBoard({ yawDeg: 0, pitchDeg: -range.downDeg, rollDeg: 0 }, widthUnits, range).y).toBeCloseTo(100, 8);
        // A neutral pose is the Rest_Zone's centre, whatever the range.
        expect(mapPoseToBoard({ yawDeg: 0, pitchDeg: 0, rollDeg: 0 }, widthUnits, range).x).toBeCloseTo(cx, 8);
        expect(mapPoseToBoard({ yawDeg: 0, pitchDeg: 0, rollDeg: 0 }, widthUnits, range).y).toBeCloseTo(BOARD_CENTRE_Y, 8);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('MAP-1, 9.2: a pose beyond the range clamps to the Board edge, and roll never moves the pointer', () => {
    fc.assert(
      fc.property(rangeArb, poseArb, fc.double({ min: 1.01, max: 4, noNaN: true }), fc.constantFrom(...WIDTHS), (range, pose, times, widthUnits) => {
        const far = mapPoseToBoard({ yawDeg: pose.yawDeg * times, pitchDeg: pose.pitchDeg * times, rollDeg: 0 }, widthUnits, range);
        expect(far.x).toBeGreaterThanOrEqual(0);
        expect(far.x).toBeLessThanOrEqual(widthUnits);
        expect(far.y).toBeGreaterThanOrEqual(0);
        expect(far.y).toBeLessThanOrEqual(100);
        // The same pose with any roll lands on the same point.
        const rolled = mapPoseToBoard({ ...pose, rollDeg: pose.rollDeg * times }, widthUnits, range);
        expect(rolled).toEqual(mapPoseToBoard({ ...pose, rollDeg: 0 }, widthUnits, range));
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('MAP-1, 9.1: the mapping is continuous: a small change of pose moves the pointer a small distance', () => {
    fc.assert(
      fc.property(rangeArb, poseArb, fc.constantFrom(...WIDTHS), (range, pose, widthUnits) => {
        const epsilon = 1e-6;
        const a = mapPoseToBoard(pose, widthUnits, range);
        const b = mapPoseToBoard({ ...pose, yawDeg: pose.yawDeg + epsilon, pitchDeg: pose.pitchDeg + epsilon }, widthUnits, range);
        // One degree of yaw is at most half a Board when the range is at least half a degree, so 1e-6° is tiny.
        expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeLessThan(0.01);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('MAP-1, 9.1: poseForPosition inverts mapPoseToBoard for every point on the Board, for any range', () => {
    fc.assert(
      fc.property(
        rangeArb,
        fc.constantFrom(...WIDTHS),
        fc.record({ x: fc.double({ min: 0, max: 1, noNaN: true }), y: fc.double({ min: 0, max: 1, noNaN: true }) }),
        (range, widthUnits, unit) => {
          const position = { x: unit.x * widthUnits, y: unit.y * 100 };
          const back = mapPoseToBoard(poseForPosition(position, widthUnits, range), widthUnits, range);
          expect(back.x).toBeCloseTo(position.x, 6);
          expect(back.y).toBeCloseTo(position.y, 6);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it('MAP-1: a small range spreads the Board over small movements, a one-sided range keeps the neutral centred', () => {
    const small: RangeDeg = { leftDeg: 4, rightDeg: 4, upDeg: 3, downDeg: 3 };
    // Four degrees to the right is the whole right half of the Board.
    expect(mapPoseToBoard({ yawDeg: 4, pitchDeg: 0, rollDeg: 0 }, 160, small).x).toBeCloseTo(160, 8);
    // A patient who turns 20° to the left but only 5° to the right: each side still reaches its edge, and neutral
    // stays in the middle.
    const oneSided: RangeDeg = { leftDeg: 20, rightDeg: 5, upDeg: 8, downDeg: 8 };
    expect(mapPoseToBoard({ yawDeg: 5, pitchDeg: 0, rollDeg: 0 }, 160, oneSided).x).toBeCloseTo(160, 8);
    expect(mapPoseToBoard({ yawDeg: -20, pitchDeg: 0, rollDeg: 0 }, 160, oneSided).x).toBeCloseTo(0, 8);
    expect(mapPoseToBoard({ yawDeg: 0, pitchDeg: 0, rollDeg: 0 }, 160, oneSided).x).toBeCloseTo(80, 8);
    // Half a degree past the 5-degree reach is already clamped at the edge.
    expect(mapPoseToBoard({ yawDeg: 5.5, pitchDeg: 0, rollDeg: 0 }, 160, oneSided).x).toBeCloseTo(160, 8);
  });
});
