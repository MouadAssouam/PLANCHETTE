// Tests for the ghost simulator (task 11.1, Requirements 6.2 to 6.5). Pure: no DOM, no mocks. Every profile comes
// from the six real files in src/sim/profiles/, loaded through profiles.ts. Where a test needs a variant (a head drop
// or a left roll instead of the right roll the file gives), it copies the profile and changes one field.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { HeadPose } from '../tracking/pose.ts';
import { pose, ROLL_TO_PITCH, ROLL_TO_YAW } from './ghost.ts';
import type { GhostProfile } from './pose-types.ts';
import { GHOST_PROFILES, getGhostProfile } from './profiles.ts';

const MIN = 60_000;
const NEUTRAL: HeadPose = { yawDeg: 0, pitchDeg: 0, rollDeg: 0 };

function named(name: string): GhostProfile {
  const profile = getGhostProfile(name);
  if (profile === undefined) throw new Error(`no profile named ${name}`);
  return profile;
}

function poseAt(profile: GhostProfile, tMs: number): HeadPose {
  const result = pose(profile, profile.seed, 'rest', null, tMs);
  if (result === null) throw new Error(`expected a pose at ${tMs} ms`);
  return result;
}

const headPoseArb = fc.record({
  yawDeg: fc.double({ min: -60, max: 60, noNaN: true }),
  pitchDeg: fc.double({ min: -40, max: 40, noNaN: true }),
  rollDeg: fc.double({ min: -30, max: 30, noNaN: true }),
});

describe('Requirement 6.3: the same profile, seed, goals and times give the same poses', () => {
  it('for every profile, seed, mode, goal and time, two calls give the same pose, and rest ignores the goal', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...GHOST_PROFILES),
        fc.integer({ min: 0, max: 2 ** 31 - 1 }),
        fc.constantFrom('rest', 'aim') as fc.Arbitrary<'rest' | 'aim'>,
        headPoseArb,
        fc.integer({ min: 0, max: 3_600_000 }),
        (profile, seed, mode, goal, tMs) => {
          const first = pose(profile, seed, mode, mode === 'aim' ? goal : null, tMs);
          const second = pose(profile, seed, mode, mode === 'aim' ? goal : null, tMs);
          expect(second).toEqual(first);
          if (mode === 'rest') {
            expect(pose(profile, seed, 'rest', goal, tMs)).toEqual(pose(profile, seed, 'rest', null, tMs));
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe('Requirement 6.2 and SAF-3: dozing, with the head rolled or dropped', () => {
  // dozing-roll: a 15 degree right roll for 60 seconds, starting at minute 8, then every 8 minutes.
  const dozingRoll = named('dozing-roll');

  it('SAF-3 the roll reaches its full size within 500 ms of a doze starting, holds, and goes at the end', () => {
    expect(poseAt(dozingRoll, 0).rollDeg).toBe(0);
    expect(poseAt(dozingRoll, 8 * MIN - 100).rollDeg).toBe(0);
    expect(poseAt(dozingRoll, 8 * MIN + 250).rollDeg).toBeCloseTo(7.5, 9);
    expect(poseAt(dozingRoll, 8 * MIN + 500).rollDeg).toBeCloseTo(15, 9);
    expect(poseAt(dozingRoll, 8 * MIN + 30_000).rollDeg).toBeCloseTo(15, 9);
    expect(poseAt(dozingRoll, 9 * MIN - 250).rollDeg).toBeCloseTo(7.5, 9);
    expect(poseAt(dozingRoll, 9 * MIN).rollDeg).toBe(0);
    // The second doze is at minute 16 and lasts 60 seconds, as the first did.
    expect(poseAt(dozingRoll, 16 * MIN + 30_000).rollDeg).toBeCloseTo(15, 9);
  });

  it('SAF-3 a right roll couples into yaw and pitch, and a rest with no doze shows no coupling', () => {
    const rolled = poseAt(dozingRoll, 8 * MIN + 30_000);
    expect(rolled.yawDeg).toBeCloseTo(ROLL_TO_YAW * 15, 9);
    expect(rolled.pitchDeg).toBeCloseTo(ROLL_TO_PITCH * 15, 9);
    expect(poseAt(dozingRoll, 3 * MIN)).toEqual(NEUTRAL);
  });

  it('SAF-3 a left roll tips the other way, and a head drop lowers the pitch without a roll', () => {
    const left = { ...dozingRoll, dozing: { ...dozingRoll.dozing!, direction: 'left' as const } };
    const leftPose = poseAt(left, 8 * MIN + 30_000);
    expect(leftPose.rollDeg).toBeCloseTo(-15, 9);
    expect(leftPose.yawDeg).toBeCloseTo(-ROLL_TO_YAW * 15, 9);
    expect(leftPose.pitchDeg).toBeCloseTo(-ROLL_TO_PITCH * 15, 9);

    const drop = { ...dozingRoll, dozing: { ...dozingRoll.dozing!, direction: 'down' as const } };
    expect(poseAt(drop, 8 * MIN + 30_000)).toEqual({ yawDeg: 0, pitchDeg: -15, rollDeg: 0 });
  });

  it('SAF-3 no dozing profile ever rolls the head outside its doze window', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 3_600_000 }), (tMs) => {
        const roll = poseAt(dozingRoll, tMs).rollDeg;
        expect(Math.abs(roll)).toBeLessThanOrEqual(15 + 1e-9);
        const offset = tMs % (8 * MIN);
        if (tMs < 8 * MIN || offset >= 60_000) expect(roll).toBe(0);
      }),
      { numRuns: 200 },
    );
  });
});

describe('Requirement 6.2 and SAF-5: a face that leaves the frame', () => {
  const faceLeaves = named('face-leaves-frame');

  it('SAF-5 there is no pose for 10 seconds every 5 minutes, starting at minute 5', () => {
    expect(poseAt(faceLeaves, 0)).toEqual(NEUTRAL);
    expect(poseAt(faceLeaves, 5 * MIN - 100)).not.toBeNull();
    for (let k = 1; k <= 11; k++) {
      const start = k * 5 * MIN;
      expect(pose(faceLeaves, faceLeaves.seed, 'rest', null, start)).toBeNull();
      expect(pose(faceLeaves, faceLeaves.seed, 'rest', null, start + 9_999)).toBeNull();
      expect(pose(faceLeaves, faceLeaves.seed, 'rest', null, start + 10_000)).not.toBeNull();
    }
  });

  it('SAF-5 a face loss also hides an aimed pose, so the simulator returns no pose at all', () => {
    const goal: HeadPose = { yawDeg: 5, pitchDeg: 5, rollDeg: 0 };
    expect(pose(faceLeaves, faceLeaves.seed, 'aim', goal, 5 * MIN + 1)).toBeNull();
    expect(pose(faceLeaves, faceLeaves.seed, 'aim', goal, 5 * MIN + 10_001)).not.toBeNull();
  });
});

describe('Requirement 6.2: small range, tremor, drift and fatigue', () => {
  it('Requirement 6.5: aim moves toward the goal and stops at the profile range', () => {
    const small = named('small-range');
    expect(pose(small, small.seed, 'aim', { yawDeg: 3, pitchDeg: -2, rollDeg: 0 }, 0))
      .toEqual({ yawDeg: 3, pitchDeg: -2, rollDeg: 0 });
    expect(pose(small, small.seed, 'aim', { yawDeg: 30, pitchDeg: 30, rollDeg: 0 }, 0))
      .toEqual({ yawDeg: 8, pitchDeg: 6, rollDeg: 0 });
    expect(pose(small, small.seed, 'aim', { yawDeg: -30, pitchDeg: -30, rollDeg: 0 }, 0))
      .toEqual({ yawDeg: -8, pitchDeg: -5, rollDeg: 0 });
  });

  it('Requirement 6.5: aim mode without a goal is a developer error and throws', () => {
    expect(() => pose(named('small-range'), 1, 'aim', null, 0)).toThrow();
  });

  it('Requirement 6.2: tremor stays within its amplitude and repeats every 1000/6 ms at 6 Hz', () => {
    const tremor = named('tremor');
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 600_000 }), (tMs) => {
        const p = poseAt(tremor, tMs);
        expect(Math.abs(p.yawDeg)).toBeLessThanOrEqual(2 + 1e-9);
        expect(Math.abs(p.pitchDeg)).toBeLessThanOrEqual(2 + 1e-9);
        expect(poseAt(tremor, tMs + 1000 / 6).yawDeg).toBeCloseTo(p.yawDeg, 6);
      }),
      { numRuns: 200 },
    );
    let peak = 0;
    for (let t = 0; t <= 1000; t++) peak = Math.max(peak, Math.abs(poseAt(tremor, t).yawDeg));
    expect(peak).toBeGreaterThan(1.9);
  });

  it('Requirement 6.2: drift is 2 degrees per minute at most, and the head stays inside its range', () => {
    const drift = named('slow-drift');
    expect(Math.abs(poseAt(drift, MIN).yawDeg)).toBeCloseTo(2, 9);
    expect(Math.abs(poseAt(drift, 2 * MIN).yawDeg)).toBeCloseTo(4, 9);
    expect(poseAt(drift, MIN).pitchDeg).toBe(0);
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 600_000 }),
        fc.integer({ min: 0, max: 600_000 }),
        fc.integer({ min: 0, max: 3_600_000 }),
        (a, b, late) => {
          const [t1, t2] = a <= b ? [a, b] : [b, a];
          const moved = Math.abs(poseAt(drift, t2).yawDeg - poseAt(drift, t1).yawDeg);
          expect(moved).toBeLessThanOrEqual((2 * (t2 - t1)) / MIN + 1e-9);
          expect(Math.abs(poseAt(drift, late).yawDeg)).toBeLessThanOrEqual(25 + 1e-9);
        },
      ),
      { numRuns: 200 },
    );
  });

  it('SAF-1 fatigue shrinks the range by 1.5% a minute, so 30 minutes leaves 55% and the reach floor still holds', () => {
    const fatigue = named('fatigue');
    const far: HeadPose = { yawDeg: 40, pitchDeg: 40, rollDeg: 0 };
    const at = (t: number) => pose(fatigue, fatigue.seed, 'aim', far, t);
    expect(at(0)).toEqual({ yawDeg: 25, pitchDeg: 12, rollDeg: 0 });
    const halfway = at(30 * MIN);
    expect(halfway?.yawDeg).toBeCloseTo(13.75, 9);
    expect(halfway?.pitchDeg).toBeCloseTo(6.6, 9);
    expect(pose(fatigue, fatigue.seed, 'aim', { yawDeg: -40, pitchDeg: 0, rollDeg: 0 }, 30 * MIN)?.yawDeg)
      .toBeCloseTo(-13.75, 9);
    expect(at(60 * MIN)?.yawDeg).toBeCloseTo(2.5, 9);
    expect(halfway!.yawDeg).toBeGreaterThanOrEqual(6.2);
    expect(halfway!.pitchDeg).toBeGreaterThanOrEqual(5.2);
  });
});
