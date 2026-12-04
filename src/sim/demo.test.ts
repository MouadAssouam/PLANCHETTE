// Tests for the demo schedule (task 11.2, Requirements 6.5 and 6.6). Pure: no DOM, no mocks. The schedule runs the real
// ghost simulator. The aim tests use a clean profile with no tremor, drift, fatigue, dozing or face loss, so the aimed
// pose can be checked exactly. The face-loss test uses the real face-leaves-frame profile.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { HeadPose } from '../tracking/pose.ts';
import { DEMO_REST_MS, aimDurationMs, demoFrame, demoPoses } from './demo.ts';
import type { GhostProfile } from './pose-types.ts';
import { getGhostProfile } from './profiles.ts';

const CLEAN: GhostProfile = {
  name: 'clean',
  description: 'no behaviours, for tests only',
  notes: '',
  seed: 1,
  rangeDeg: { left: 10, right: 10, up: 8, down: 8 },
  tremor: { amplitudeDeg: 0, frequencyHz: 0 },
  driftDegPerMin: 0,
  fatigue: { rangeLossPctPerMin: 0 },
  dozing: null,
  faceLost: null,
};

const goalArb = fc.record({
  yawDeg: fc.double({ min: -10, max: 10, noNaN: true }),
  pitchDeg: fc.double({ min: -8, max: 8, noNaN: true }),
  rollDeg: fc.constant(0),
});

describe('Requirement 6.6: the demo alternates rest and aim over its goals', () => {
  it('the schedule is deterministic: the same goals, dwell and times give the same frames', () => {
    // Feature: first-slice, Property demo determinism (Requirement 6.3 applied to the demo schedule)
    fc.assert(
      fc.property(
        fc.array(goalArb, { minLength: 1, maxLength: 4 }),
        fc.integer({ min: 100, max: 3000 }),
        fc.integer({ min: 0, max: 600_000 }),
        (goals: HeadPose[], dwellMs, tMs) => {
          const profile = getGhostProfile('slow-drift');
          if (profile === undefined) throw new Error('slow-drift profile missing');
          expect(demoFrame(profile, 7, goals, dwellMs, tMs)).toEqual(demoFrame(profile, 7, goals, dwellMs, tMs));
        },
      ),
      { numRuns: 200 },
    );
  });

  it('rest comes first, then each goal is aimed at in order, and each aim holds for the reach time plus the dwell time', () => {
    // Feature: first-slice, Property demo schedule (Requirement 6.6)
    fc.assert(
      fc.property(
        fc.array(goalArb, { minLength: 1, maxLength: 4 }),
        fc.integer({ min: 100, max: 3000 }),
        (goals: HeadPose[], dwellMs) => {
          const pair = DEMO_REST_MS + aimDurationMs(dwellMs);
          // The first rest, then every aim, for two full cycles.
          for (let round = 0; round < 2; round++) {
            for (let i = 0; i < goals.length; i++) {
              const start = (round * goals.length + i) * pair;
              const restFrame = demoFrame(CLEAN, 1, goals, dwellMs, start);
              expect(restFrame.mode).toBe('rest');
              expect(restFrame.goalIndex).toBeNull();

              const aimStart = start + DEMO_REST_MS;
              const aimFrame = demoFrame(CLEAN, 1, goals, dwellMs, aimStart);
              expect(aimFrame.mode).toBe('aim');
              expect(aimFrame.goalIndex).toBe(i);

              // The aim holds for at least the reach time plus the dwell time.
              expect(aimDurationMs(dwellMs)).toBeGreaterThanOrEqual(dwellMs + 1000);
              const lastAim = demoFrame(CLEAN, 1, goals, dwellMs, aimStart + aimDurationMs(dwellMs) - 1);
              expect(lastAim.mode).toBe('aim');
              expect(lastAim.goalIndex).toBe(i);
            }
          }
        },
      ),
      { numRuns: 200 },
    );
  });

  it('an aim reaches its goal pose on a clean profile, and rest stays at the neutral pose', () => {
    const goals: HeadPose[] = [
      { yawDeg: 6, pitchDeg: -4, rollDeg: 0 },
      { yawDeg: -5, pitchDeg: 3, rollDeg: 0 },
    ];
    const dwellMs = 1500;
    const pair = DEMO_REST_MS + aimDurationMs(dwellMs);
    const aimOne = demoFrame(CLEAN, 1, goals, dwellMs, pair + DEMO_REST_MS + 10);
    expect(aimOne.goalIndex).toBe(1);
    expect(aimOne.pose).toEqual({ yawDeg: -5, pitchDeg: 3, rollDeg: 0 });
    const rest = demoFrame(CLEAN, 1, goals, dwellMs, 10);
    expect(rest.pose).toEqual({ yawDeg: 0, pitchDeg: 0, rollDeg: 0 });
  });

  it('an aim goal beyond the range is clamped to the range left at that time', () => {
    const goals: HeadPose[] = [{ yawDeg: 40, pitchDeg: -30, rollDeg: 0 }];
    const frame = demoFrame(CLEAN, 1, goals, 1500, DEMO_REST_MS + 10);
    expect(frame.pose).toEqual({ yawDeg: 10, pitchDeg: -8, rollDeg: 0 });
  });

  it('the face leaving the frame gives no pose during its window, with the real face-leaves-frame profile', () => {
    const profile = getGhostProfile('face-leaves-frame');
    if (profile === undefined) throw new Error('face-leaves-frame profile missing');
    const goals: HeadPose[] = [{ yawDeg: 2, pitchDeg: 1, rollDeg: 0 }];
    // Every 5 minutes for 10 seconds, starting at the first interval: 5 min to 5 min + 10 s.
    const poses = demoPoses(profile, profile.seed, goals, 1500, [5 * 60_000 + 1000, 5 * 60_000 + 20_000]);
    expect(poses[0]).toBeNull();
    expect(poses[1]).not.toBeNull();
  });
});

describe('Requirement 6.6: the demo rejects inputs it cannot run', () => {
  it('throws with no goals, and with a dwell time that is not a positive number', () => {
    expect(() => demoFrame(CLEAN, 1, [], 1500, 0)).toThrow();
    expect(() => demoFrame(CLEAN, 1, [{ yawDeg: 0, pitchDeg: 0, rollDeg: 0 }], 0, 0)).toThrow();
    expect(() => demoFrame(CLEAN, 1, [{ yawDeg: 0, pitchDeg: 0, rollDeg: 0 }], Number.NaN, 0)).toThrow();
  });
});
