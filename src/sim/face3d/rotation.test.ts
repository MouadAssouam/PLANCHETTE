// GT-3: the rotation a head is drawn with, passed to poseFromMatrix, gives the drawn pose back within 0.1°.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { poseFromMatrix } from '../../tracking/landmarker.dom.ts';
import { axesForPose, matrixForPose, rotation3ForPose } from './rotation.ts';

const pose = fc.record({
  yawDeg: fc.double({ min: -45, max: 45, noNaN: true }),
  pitchDeg: fc.double({ min: -30, max: 30, noNaN: true }),
  rollDeg: fc.double({ min: -40, max: 40, noNaN: true }),
});

describe('GT-3 drawn rotation round-trips through poseFromMatrix', () => {
  it('GT-3: every drawn pose is read back within 0.1 degrees', () => {
    fc.assert(
      fc.property(pose, (p) => {
        const back = poseFromMatrix(matrixForPose(p));
        expect(back).not.toBeNull();
        expect(Math.abs((back?.yawDeg ?? 99) - p.yawDeg)).toBeLessThan(0.1);
        expect(Math.abs((back?.pitchDeg ?? 99) - p.pitchDeg)).toBeLessThan(0.1);
        expect(Math.abs((back?.rollDeg ?? 99) - p.rollDeg)).toBeLessThan(0.1);
      }),
      { numRuns: 500 },
    );
  });

  it('GT-3: the axes are orthonormal and right-handed', () => {
    fc.assert(
      fc.property(pose, (p) => {
        const { right, up, forward } = axesForPose(p);
        const dot = (a: readonly number[], b: readonly number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
        expect(dot(right, right)).toBeCloseTo(1, 9);
        expect(dot(up, up)).toBeCloseTo(1, 9);
        expect(dot(forward, forward)).toBeCloseTo(1, 9);
        expect(dot(right, up)).toBeCloseTo(0, 9);
        expect(dot(up, forward)).toBeCloseTo(0, 9);
        // right × up = forward for a right-handed frame (x × y = z)
        const cx = right[1]! * up[2]! - right[2]! * up[1]!;
        const cy = right[2]! * up[0]! - right[0]! * up[2]!;
        const cz = right[0]! * up[1]! - right[1]! * up[0]!;
        expect(cx).toBeCloseTo(forward[0]!, 9);
        expect(cy).toBeCloseTo(forward[1]!, 9);
        expect(cz).toBeCloseTo(forward[2]!, 9);
      }),
      { numRuns: 200 },
    );
  });

  it('GT-3: rest is the identity, and the 3×3 holds the same axes', () => {
    const rest = { yawDeg: 0, pitchDeg: 0, rollDeg: 0 };
    const m = matrixForPose(rest).map((x) => x + 0);
    expect(m.slice(0, 3)).toEqual([1, 0, 0]);
    expect(m.slice(4, 7)).toEqual([0, 1, 0]);
    expect(m.slice(8, 11)).toEqual([0, 0, 1]);
    expect(rotation3ForPose(rest).map((x) => x + 0)).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  });

  it('GT-3: +yaw swings the nose to image left, +pitch lifts it, +roll tips the crown to image left', () => {
    const yaw = axesForPose({ yawDeg: 20, pitchDeg: 0, rollDeg: 0 });
    expect(yaw.forward[0]).toBeLessThan(0);
    const pitch = axesForPose({ yawDeg: 0, pitchDeg: 20, rollDeg: 0 });
    expect(pitch.forward[1]).toBeGreaterThan(0);
    const roll = axesForPose({ yawDeg: 0, pitchDeg: 0, rollDeg: 20 });
    expect(roll.up[0]).toBeLessThan(0);
  });
});
