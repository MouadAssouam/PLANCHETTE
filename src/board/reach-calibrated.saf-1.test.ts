// SAF-1: the urgent targets stay reachable through a calibrated range (Property 2, SAF-1b, at the fixtures; spec
// camera-calibration, Requirement 9.6).
//
// Feature: camera-calibration, Requirement 9.6: the simulation checks of Requirement 23 are re-run at the
// Calibrated_Range values the fixtures record. The Fatigue_Reach_Run uses each fixture's calibrated range.
//
// For every Level and a small jitter in the aim start, through the half-range fixture (5° of yaw and 4° of pitch each
// way, with the head resting 3° right, 1° down and rolled 1.5°), the small-range profile and the fatigue profile after
// 30 simulated minutes must each select CALL, then YES, CALL, then CAN'T BREATHE, then YES, CAN'T BREATHE, each within
// 10 seconds of its aim beginning. The Default_Range fixture is first-slice's own run (reach.saf-1.test.ts), unchanged.
//
// Requirements: 9.6, 23.3 (and the reach clause of SAF-1 in safety.md).

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DEFAULT_DWELL_MS } from '../selection/engine.ts';
import type { Level } from '../selection/types.ts';
import { getGhostProfile } from '../sim/profiles.ts';
import type { GhostProfile } from '../sim/pose-types.ts';
import { HALF_RANGE_FIXTURE } from '../sim/fixtures.ts';
import type { CalibrationFixture } from '../sim/fixtures.ts';
import { FATIGUE_WARMUP_MINUTES, REACH_WINDOW_MS, fatigueReachRun } from './sim-runner.ts';
import type { RunReport } from './sim-runner.ts';

const REACH_STEPS = ['call', 'confirm-call', 'cant-breathe', 'confirm-cant-breathe'] as const;

function profileOrThrow(name: string): GhostProfile {
  const profile = getGhostProfile(name);
  if (profile === undefined) throw new Error(`SAF-1b: ghost profile "${name}" is missing from src/sim/profiles/`);
  return profile;
}

const SMALL_RANGE = profileOrThrow('small-range');
const FATIGUE = profileOrThrow('fatigue');

/** For each step of a Fatigue_Reach_Run through `fixture`: how long after its aim began it was selected (null if never). */
function reachTimes(
  profile: GhostProfile,
  level: Level,
  warmupMinutes: number,
  fixture: CalibrationFixture,
  windowMs = REACH_WINDOW_MS,
): (number | null)[] {
  const report: RunReport = fatigueReachRun(profile, profile.seed, { level, dwellMs: DEFAULT_DWELL_MS, warmupMinutes, windowMs, calibration: fixture });
  const byId = new Map(report.aims.map((aim) => [aim.targetId, aim.selectedAfterMs]));
  return REACH_STEPS.map((id) => byId.get(id) ?? null);
}

const levelArb = fc.constantFrom<Level>(1, 2, 3);
const jitterMsArb = fc.integer({ min: 0, max: 2000 });

describe('SAF-1b at the calibrated range (Requirement 9.6)', () => {
  it('Property 2 (SAF-1b), half-range fixture: on every Level, with a jitter in the aim start, the small-range and fatigue profiles reach CALL, YES CALL, CAN\'T BREATHE and YES CAN\'T BREATHE each within 10 s', () => {
    fc.assert(
      fc.property(levelArb, jitterMsArb, (level, jitterMs) => {
        const jitterMinutes = jitterMs / 60_000;
        const small = reachTimes(SMALL_RANGE, level, jitterMinutes, HALF_RANGE_FIXTURE);
        const fatigued = reachTimes(FATIGUE, level, FATIGUE_WARMUP_MINUTES + jitterMinutes, HALF_RANGE_FIXTURE);
        for (const [name, times] of [
          ['small-range', small],
          ['fatigue', fatigued],
        ] as const) {
          REACH_STEPS.forEach((step, i) => {
            const t = times[i];
            if (t === null || t === undefined || t > REACH_WINDOW_MS) {
              throw new Error(
                `SAF-1b at ${HALF_RANGE_FIXTURE.name}: ${name} on Level ${level}, jitter ${jitterMs} ms: "${step}" selected at ${String(t)} ms after its aim (limit ${REACH_WINDOW_MS} ms)`,
              );
            }
          });
        }
        return true;
      }),
      { numRuns: 200 },
    );
    // 200 runs of the 30-minute fatigue warm-up take a few minutes, so the timeout is well above Vitest's 5 s default.
  }, 1_200_000);

  it('Property 2 (SAF-1b), half-range fixture, non-vacuity: an aim shorter than the dwell time selects nothing', () => {
    const times = reachTimes(SMALL_RANGE, 1, 0, HALF_RANGE_FIXTURE, 1000);
    expect(times[0]).toBeNull();
  });
});
