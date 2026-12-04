// Calibration fixtures (spec camera-calibration, task 10; Requirement 9.6).
//
// LAY-2, SAF-1: the fixtures are what a session would measure. The Default_Range fixture is first-slice's board, so
// every recorded run keeps its meaning; the half-range fixture is a small calibrated range with an off-centre neutral.
// Through the half-range fixture, every Target on every Level still maps to its own centre and back (the reach the
// mapping promises), and every goal stays inside every Ghost_Profile's own range, so the simulator never clamps one.
//
// Pure, no DOM, no clock. A property over random poses checks that taking the neutral off and putting it back are
// inverses. Imports sim/, pointer/, tracking/pose and board/layout (for the Targets).

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { HeadPose } from '../tracking/pose.ts';
import { DEFAULT_RANGE, mapPoseToBoard, poseForPosition } from '../pointer/mapper.ts';
import { GHOST_PROFILES } from './profiles.ts';
import { CALIBRATION_FIXTURES, DEFAULT_RANGE_FIXTURE, HALF_RANGE_FIXTURE, absolutePose, fixtureByName, relativePose } from './fixtures.ts';
import type { CalibrationFixture } from './fixtures.ts';
import { LAYOUT_TABLE, REFERENCE_WIDTH_UNITS, targetRect } from '../board/layout.ts';

/** Every Target and Confirm_Target in the Layout_Table, with its centre in Board_Units at the reference width. */
function layoutTargets(): { id: string; centre: { x: number; y: number } }[] {
  return LAYOUT_TABLE.map((entry) => {
    const r = targetRect(entry.id, REFERENCE_WIDTH_UNITS);
    return { id: entry.id, centre: { x: r.x + r.w / 2, y: r.y + r.h / 2 } };
  });
}

describe('calibration fixtures (Requirement 9.6)', () => {
  it('LAY-2: the Default_Range fixture is first-slice\'s board: the Default_Range and a neutral of zero', () => {
    expect(DEFAULT_RANGE_FIXTURE.range).toEqual(DEFAULT_RANGE);
    expect(DEFAULT_RANGE_FIXTURE.neutral).toEqual({ yawDeg: 0, pitchDeg: 0, rollDeg: 0 });
    expect(CALIBRATION_FIXTURES[0]).toBe(DEFAULT_RANGE_FIXTURE);
  });

  it('LAY-2: the half-range fixture is half the Default_Range in every direction, with an off-centre neutral', () => {
    const half = HALF_RANGE_FIXTURE.range;
    expect(half.leftDeg).toBe(DEFAULT_RANGE.leftDeg / 2);
    expect(half.rightDeg).toBe(DEFAULT_RANGE.rightDeg / 2);
    expect(half.upDeg).toBe(DEFAULT_RANGE.upDeg / 2);
    expect(half.downDeg).toBe(DEFAULT_RANGE.downDeg / 2);
    expect(HALF_RANGE_FIXTURE.neutral.yawDeg).not.toBe(0);
    expect(HALF_RANGE_FIXTURE.neutral.pitchDeg).not.toBe(0);
    expect(HALF_RANGE_FIXTURE.neutral.rollDeg).not.toBe(0);
    // The set has a Default_Range fixture and a small one, as 9.6 asks.
    expect(CALIBRATION_FIXTURES.map((f) => f.name)).toEqual(['default-range', 'half-range']);
    expect(fixtureByName('half-range')).toBe(HALF_RANGE_FIXTURE);
    expect(fixtureByName('no such fixture')).toBeUndefined();
  });

  it('LAY-2, SAF-1: through the half-range fixture, every Target in the Layout_Table maps to its own centre and back', () => {
    const W = REFERENCE_WIDTH_UNITS;
    for (const target of layoutTargets()) {
      for (const fixture of CALIBRATION_FIXTURES) {
        const goal = poseForPosition(target.centre, W, fixture.range);
        // What the tracker sees, then what the Board makes of it: the centre again.
        const seen = absolutePose(fixture, goal);
        const mapped = mapPoseToBoard(relativePose(fixture, seen), W, fixture.range);
        expect(mapped.x, `${fixture.name} ${target.id} x`).toBeCloseTo(target.centre.x, 9);
        expect(mapped.y, `${fixture.name} ${target.id} y`).toBeCloseTo(target.centre.y, 9);
        // The relative goal never asks for more than the calibrated range.
        expect(Math.abs(goal.yawDeg), `${target.id} yaw`).toBeLessThanOrEqual(fixture.range[goal.yawDeg >= 0 ? 'rightDeg' : 'leftDeg']);
        expect(Math.abs(goal.pitchDeg), `${target.id} pitch`).toBeLessThanOrEqual(fixture.range[goal.pitchDeg >= 0 ? 'upDeg' : 'downDeg']);
      }
    }
  });

  it('SAF-1: the half-range fixture\'s goals lie inside every Ghost_Profile\'s own range, so the simulator never clamps one', () => {
    for (const target of layoutTargets()) {
      const seen = absolutePose(HALF_RANGE_FIXTURE, poseForPosition(target.centre, REFERENCE_WIDTH_UNITS, HALF_RANGE_FIXTURE.range));
      for (const profile of GHOST_PROFILES) {
        const r = profile.rangeDeg;
        expect(seen.yawDeg, `${profile.name} ${target.id} yaw`).toBeGreaterThanOrEqual(-r.left);
        expect(seen.yawDeg, `${profile.name} ${target.id} yaw`).toBeLessThanOrEqual(r.right);
        expect(seen.pitchDeg, `${profile.name} ${target.id} pitch`).toBeGreaterThanOrEqual(-r.down);
        expect(seen.pitchDeg, `${profile.name} ${target.id} pitch`).toBeLessThanOrEqual(r.up);
      }
    }
  });

  it('LAY-2: a head resting at the neutral maps to the Rest_Zone centre through any fixture', () => {
    const poseArb: fc.Arbitrary<HeadPose> = fc.record({
      yawDeg: fc.integer({ min: -20, max: 20 }),
      pitchDeg: fc.integer({ min: -15, max: 15 }),
      rollDeg: fc.integer({ min: -10, max: 10 }),
    });
    fc.assert(
      fc.property(poseArb, fc.constantFrom(...CALIBRATION_FIXTURES), (neutral, fixture) => {
        const rest: CalibrationFixture = { ...fixture, neutral };
        const resting = absolutePose(rest, { yawDeg: 0, pitchDeg: 0, rollDeg: 0 });
        const mapped = mapPoseToBoard(relativePose(rest, resting), REFERENCE_WIDTH_UNITS, rest.range);
        expect(mapped.x).toBeCloseTo(REFERENCE_WIDTH_UNITS / 2, 9);
        expect(mapped.y).toBeCloseTo(50, 9);
        // Off and back are inverses.
        const anywhere: HeadPose = { yawDeg: neutral.yawDeg + 4, pitchDeg: neutral.pitchDeg - 3, rollDeg: neutral.rollDeg + 2 };
        expect(relativePose(rest, absolutePose(rest, relativePose(rest, anywhere)))).toEqual(relativePose(rest, anywhere));
      }),
      { numRuns: 200 },
    );
  });

  it('LAY-2: every fixture has a name and a description, and the urgent Targets are among those checked', () => {
    for (const fixture of CALIBRATION_FIXTURES) {
      expect(fixture.name).not.toBe('');
      expect(fixture.description).not.toBe('');
    }
    const ids = new Set(layoutTargets().map((t) => t.id));
    for (const urgent of ['call', 'cant-breathe', 'confirm-call', 'confirm-cant-breathe']) {
      expect(ids.has(urgent), urgent).toBe(true);
    }
  });
});
