// SAF-1: the urgent targets stay reachable under small range and fatigue (Property 2, SAF-1b).
//
// Feature: first-slice, Property 2: SAF-1b, the urgent targets stay reachable under small range and fatigue.
//
// For every Level, and for a small jitter in when the aim starts, the small-range profile and the fatigue profile
// after 30 simulated minutes must each select CALL, then YES, CALL, then CAN'T BREATHE, then YES, CAN'T BREATHE,
// each within 10 seconds of its aim beginning. The runs go through board/sim-runner.ts (fatigueReachRun), which
// drives the ghost simulator through the pointer mapper and smoothing into the selection engine at 30 Hz.
//
// Requirements: 23.3 (and the reach clause of SAF-1 in safety.md).

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DEFAULT_DWELL_MS } from '../selection/engine.ts';
import type { Level } from '../selection/types.ts';
import { getGhostProfile } from '../sim/profiles.ts';
import type { GhostProfile } from '../sim/pose-types.ts';
import { FATIGUE_WARMUP_MINUTES, REACH_WINDOW_MS, fatigueReachRun } from './sim-runner.ts';
import type { RunReport } from './sim-runner.ts';

/** The four aims of a Fatigue_Reach_Run, in order (Requirement 23.3). */
const REACH_STEPS = ['call', 'confirm-call', 'cant-breathe', 'confirm-cant-breathe'] as const;

function profileOrThrow(name: string): GhostProfile {
  const profile = getGhostProfile(name);
  if (profile === undefined) throw new Error(`SAF-1b: ghost profile "${name}" is missing from src/sim/profiles/`);
  return profile;
}

const SMALL_RANGE = profileOrThrow('small-range');
const FATIGUE = profileOrThrow('fatigue');

/**
 * Runs one reach sequence and returns, for each step, how long after its aim began it was selected (null if it never
 * was). `jitterMs` moves the aim start: the warm-up is the 30 simulated minutes plus the jitter, so the aims begin at
 * warm-up + jitter. The small-range profile has no fatigue, so its warm-up is only the jitter.
 */
function reachTimes(profile: GhostProfile, level: Level, warmupMinutes: number, windowMs = REACH_WINDOW_MS): (number | null)[] {
  const report: RunReport = fatigueReachRun(profile, profile.seed, {
    level,
    dwellMs: DEFAULT_DWELL_MS,
    warmupMinutes,
    windowMs,
  });
  const byId = new Map(report.aims.map((aim) => [aim.targetId, aim.selectedAfterMs]));
  return REACH_STEPS.map((id) => {
    const time = byId.get(id);
    return time === undefined ? null : time;
  });
}

const levelArb = fc.constantFrom<Level>(1, 2, 3);
/** A small jitter in the aim start, in whole milliseconds (0 to 2 s). */
const jitterMsArb = fc.integer({ min: 0, max: 2000 });

describe('SAF-1b: the urgent targets stay reachable under small range and fatigue', () => {
  it('Property 2 (SAF-1b): on every Level, with a jitter in the aim start, the small-range and fatigue profiles select CALL, YES CALL, CAN\'T BREATHE and YES CAN\'T BREATHE each within 10 s of its aim', () => {
    fc.assert(
      fc.property(levelArb, jitterMsArb, (level, jitterMs) => {
        const jitterMinutes = jitterMs / 60_000;
        const small = reachTimes(SMALL_RANGE, level, jitterMinutes);
        const fatigued = reachTimes(FATIGUE, level, FATIGUE_WARMUP_MINUTES + jitterMinutes);
        for (const [name, times] of [
          ['small-range', small],
          ['fatigue', fatigued],
        ] as const) {
          REACH_STEPS.forEach((step, i) => {
            const t = times[i];
            if (t === null || t === undefined || t > REACH_WINDOW_MS) {
              throw new Error(
                `SAF-1b: ${name} on Level ${level}, jitter ${jitterMs} ms: "${step}" selected at ${String(t)} ms after its aim (limit ${REACH_WINDOW_MS} ms)`,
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

  // Non-vacuity: the oracle must be able to fail. With an aim window shorter than the dwell time (1500 ms), the
  // first step can never complete, so CALL must come back null. If this passed, the property above would prove nothing.
  it('Property 2 (SAF-1b) non-vacuity: an aim shorter than the dwell time selects nothing, so the reach check can fail', () => {
    const times = reachTimes(SMALL_RANGE, 1, 0, 1000);
    expect(times[0]).toBeNull();
  });
});
