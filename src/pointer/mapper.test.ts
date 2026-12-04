import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { HeadPose } from '../tracking/pose.ts';
import { DEFAULT_RANGE_DEG, mapPoseToBoard, poseForPosition } from './mapper.ts';

// Board widths in Board_Units: 1280×800 gives 160, 1366×768 about 177.9, 1920×1080 about 177.8.
const boardWidth = fc.double({ min: 100, max: 250, noNaN: true, noDefaultInfinity: true });
const boardX = (w: number) => fc.double({ min: 0, max: w, noNaN: true, noDefaultInfinity: true });
const boardY = fc.double({ min: 0, max: 100, noNaN: true, noDefaultInfinity: true });
const degrees = (limit: number) => fc.double({ min: -limit, max: limit, noNaN: true, noDefaultInfinity: true });
const anyPose = fc
  .record({
    yawDeg: fc.double({ min: -60, max: 60, noNaN: true, noDefaultInfinity: true }),
    pitchDeg: fc.double({ min: -60, max: 60, noNaN: true, noDefaultInfinity: true }),
    rollDeg: fc.double({ min: -60, max: 60, noNaN: true, noDefaultInfinity: true }),
  });

const RUNS = { numRuns: 200 };

describe('mapPoseToBoard', () => {
  it('SAF-4 neutral pose (0° yaw, 0° pitch) maps to the Rest_Zone centre (W/2, 50) for every board width', () => {
    fc.assert(
      fc.property(boardWidth, (w) => {
        const neutral: HeadPose = { yawDeg: 0, pitchDeg: 0, rollDeg: 0 };
        const p = mapPoseToBoard(neutral, w);
        expect(p.x).toBeCloseTo(w / 2, 9);
        expect(p.y).toBeCloseTo(50, 9);
      }),
      RUNS,
    );
  });

  it('SAF-1 the edges of the Default_Range map to the edges of the Board', () => {
    fc.assert(
      fc.property(boardWidth, (w) => {
        const { yawDeg, pitchDeg } = DEFAULT_RANGE_DEG;
        expect(mapPoseToBoard({ yawDeg, pitchDeg: 0, rollDeg: 0 }, w).x).toBeCloseTo(w, 9);
        expect(mapPoseToBoard({ yawDeg: -yawDeg, pitchDeg: 0, rollDeg: 0 }, w).x).toBeCloseTo(0, 9);
        // Up is toward y = 0, so +pitch is the top edge.
        expect(mapPoseToBoard({ yawDeg: 0, pitchDeg, rollDeg: 0 }, w).y).toBeCloseTo(0, 9);
        expect(mapPoseToBoard({ yawDeg: 0, pitchDeg: -pitchDeg, rollDeg: 0 }, w).y).toBeCloseTo(100, 9);
      }),
      RUNS,
    );
  });

  it('SAF-1 poses outside the Default_Range clamp to the Board edge', () => {
    fc.assert(
      fc.property(
        boardWidth,
        fc.double({ min: 10, max: 90, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: 8, max: 90, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: 0, max: 1, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: 0, max: 1, noNaN: true, noDefaultInfinity: true }),
        (w, yawBeyond, pitchBeyond, sideYaw, sidePitch) => {
          const yaw = (sideYaw < 0.5 ? -1 : 1) * yawBeyond;
          const pitch = (sidePitch < 0.5 ? -1 : 1) * pitchBeyond;
          const outside = mapPoseToBoard({ yawDeg: yaw, pitchDeg: pitch, rollDeg: 0 }, w);
          const edge = mapPoseToBoard(
            {
              yawDeg: Math.sign(yaw) * DEFAULT_RANGE_DEG.yawDeg,
              pitchDeg: Math.sign(pitch) * DEFAULT_RANGE_DEG.pitchDeg,
              rollDeg: 0,
            },
            w,
          );
          expect(outside.x).toBeCloseTo(edge.x, 9);
          expect(outside.y).toBeCloseTo(edge.y, 9);
        },
      ),
      RUNS,
    );
  });

  it('SAF-1 any pose maps inside the Board', () => {
    fc.assert(
      fc.property(boardWidth, anyPose, (w, pose) => {
        const p = mapPoseToBoard(pose, w);
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.x).toBeLessThanOrEqual(w);
        expect(p.y).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeLessThanOrEqual(100);
      }),
      RUNS,
    );
  });

  it('ignores roll, so a rolled pose maps the same as its unrolled pose', () => {
    fc.assert(
      fc.property(boardWidth, anyPose, (w, pose) => {
        const unrolled = mapPoseToBoard({ ...pose, rollDeg: 0 }, w);
        expect(mapPoseToBoard(pose, w)).toEqual(unrolled);
      }),
      RUNS,
    );
  });
});

describe('poseForPosition', () => {
  it('SAF-4 the Rest_Zone centre maps back to the neutral pose', () => {
    fc.assert(
      fc.property(boardWidth, (w) => {
        const neutral = poseForPosition({ x: w / 2, y: 50 }, w);
        expect(neutral.yawDeg).toBeCloseTo(0, 9);
        expect(neutral.pitchDeg).toBeCloseTo(0, 9);
        expect(neutral.rollDeg).toBe(0);
      }),
      RUNS,
    );
  });

  it('SAF-1 the Board corners map to the edges of the Default_Range', () => {
    fc.assert(
      fc.property(boardWidth, (w) => {
        const topRight = poseForPosition({ x: w, y: 0 }, w);
        expect(topRight.yawDeg).toBeCloseTo(DEFAULT_RANGE_DEG.yawDeg, 9);
        expect(topRight.pitchDeg).toBeCloseTo(DEFAULT_RANGE_DEG.pitchDeg, 9);
        const bottomLeft = poseForPosition({ x: 0, y: 100 }, w);
        expect(bottomLeft.yawDeg).toBeCloseTo(-DEFAULT_RANGE_DEG.yawDeg, 9);
        expect(bottomLeft.pitchDeg).toBeCloseTo(-DEFAULT_RANGE_DEG.pitchDeg, 9);
      }),
      RUNS,
    );
  });

  it('SAF-1 map(poseForPosition(p)) gives back p for every point on the Board', () => {
    fc.assert(
      fc.property(
        boardWidth.chain((w) => fc.tuple(fc.constant(w), boardX(w), boardY)),
        ([w, x, y]) => {
          const back = mapPoseToBoard(poseForPosition({ x, y }, w), w);
          expect(back.x).toBeCloseTo(x, 6);
          expect(back.y).toBeCloseTo(y, 6);
        },
      ),
      RUNS,
    );
  });

  it('SAF-1 poseForPosition stays inside the Default_Range for every point on the Board', () => {
    fc.assert(
      fc.property(
        boardWidth.chain((w) => fc.tuple(fc.constant(w), boardX(w), boardY)),
        ([w, x, y]) => {
          const pose = poseForPosition({ x, y }, w);
          expect(Math.abs(pose.yawDeg)).toBeLessThanOrEqual(DEFAULT_RANGE_DEG.yawDeg + 1e-9);
          expect(Math.abs(pose.pitchDeg)).toBeLessThanOrEqual(DEFAULT_RANGE_DEG.pitchDeg + 1e-9);
        },
      ),
      RUNS,
    );
  });

  it('SAF-1 positions off the Board clamp to the Board edge before inverting', () => {
    fc.assert(
      fc.property(
        boardWidth,
        fc.double({ min: 1, max: 500, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: 1, max: 500, noNaN: true, noDefaultInfinity: true }),
        (w, dx, dy) => {
          const right = poseForPosition({ x: w + dx, y: 50 }, w);
          expect(right.yawDeg).toBeCloseTo(DEFAULT_RANGE_DEG.yawDeg, 9);
          const above = poseForPosition({ x: w / 2, y: -dy }, w);
          expect(above.pitchDeg).toBeCloseTo(DEFAULT_RANGE_DEG.pitchDeg, 9);
        },
      ),
      RUNS,
    );
  });

  it('SAF-1 maps degree inputs inside the range back to themselves', () => {
    fc.assert(
      fc.property(
        boardWidth,
        degrees(DEFAULT_RANGE_DEG.yawDeg),
        degrees(DEFAULT_RANGE_DEG.pitchDeg),
        (w, yaw, pitch) => {
          const pose = poseForPosition(mapPoseToBoard({ yawDeg: yaw, pitchDeg: pitch, rollDeg: 0 }, w), w);
          expect(pose.yawDeg).toBeCloseTo(yaw, 6);
          expect(pose.pitchDeg).toBeCloseTo(pitch, 6);
        },
      ),
      RUNS,
    );
  });
});
