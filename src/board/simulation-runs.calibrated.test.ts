// The simulation runs through a calibrated range (Requirements 9.6, 23.1, 23.2; spec camera-calibration, task 10).
//
// First-slice's simulation-runs.test.ts runs every Ghost_Profile at the Default_Range. This file re-runs the same
// checks through the half-range fixture (5° of yaw and 4° of pitch each way, with the head resting 3° right, 1° down
// and rolled 1.5°), because the calibrated range is the one a small-range patient would use:
//   - a Rest_Run of 60 simulated minutes, which must select nothing, speak nothing and start no Alert (SAF-4);
//   - an Active_Use_Run of 10 simulated minutes, which must start no Alert without its Confirm_Target having been
//     selected (SAF-2).
// A small range maps the same head movement to twice the pointer travel, so these runs are the ones that can show a
// rest that is no longer at rest. After the runs, one table prints a row per profile.
//
// The runs are long (108 000 ticks each for a 60-minute run), so each run has its own timeout.

import { afterAll, describe, expect, it } from 'vitest';
import { GHOST_PROFILES } from '../sim/profiles.ts';
import type { GhostProfile } from '../sim/pose-types.ts';
import type { Level } from '../selection/types.ts';
import { HALF_RANGE_FIXTURE } from '../sim/fixtures.ts';
import { activeUseTrace, restRun, unconfirmedAlertStarts } from './sim-runner.ts';

const LEVELS: readonly Level[] = [1, 2, 3];
const RUN_TIMEOUT_MS = 900_000;

type Totals = { rest: number; activeUse: number; restSelections: number; activeSelections: number };
const totals = new Map<string, Totals>();

function totalsFor(profile: GhostProfile): Totals {
  const existing = totals.get(profile.name);
  if (existing !== undefined) return existing;
  const fresh: Totals = { rest: 0, activeUse: 0, restSelections: 0, activeSelections: 0 };
  totals.set(profile.name, fresh);
  return fresh;
}

describe('simulation runs through the half-range fixture', () => {
  for (const profile of GHOST_PROFILES) {
    for (const level of LEVELS) {
      it(`SAF-4 a 60-minute Rest_Run of ${profile.name} at Level ${level}, half-range fixture, selects nothing, speaks nothing and starts no Alert`, () => {
        const report = restRun(profile, profile.seed, { level, minutes: 60, calibration: HALF_RANGE_FIXTURE });
        const t = totalsFor(profile);
        t.rest += report.accidentalSelections;
        t.restSelections += report.selections;
        expect(report.selections).toBe(0);
        expect(report.speakEvents).toBe(0);
        expect(report.alertStarts).toBe(0);
      }, RUN_TIMEOUT_MS);

      it(`SAF-2 a 10-minute Active_Use_Run of ${profile.name} at Level ${level}, half-range fixture, starts no Alert without its Confirm_Target`, () => {
        const { report, trace } = activeUseTrace(profile, profile.seed, { level, minutes: 10, calibration: HALF_RANGE_FIXTURE });
        const t = totalsFor(profile);
        t.activeUse += report.accidentalSelections;
        t.activeSelections += report.selections;
        expect(unconfirmedAlertStarts(trace.events)).toBe(0);
      }, RUN_TIMEOUT_MS);
    }
  }
});

afterAll(() => {
  if (totals.size === 0) return;
  const rows = GHOST_PROFILES.map((profile) => {
    const t = totals.get(profile.name) ?? { rest: 0, activeUse: 0, restSelections: 0, activeSelections: 0 };
    return `| ${profile.name} | ${t.rest} | ${t.activeUse} | ${t.restSelections} | ${t.activeSelections} |`;
  });
  const table = [
    `Simulation runs through the ${HALF_RANGE_FIXTURE.name} fixture, default Dwell_Time, seeds from each profile, summed over Levels 1 to 3.`,
    '| profile | Accidental_Selections in Rest_Runs | Accidental_Selections in Active_Use_Runs | all Selections in Rest_Runs | all Selections in Active_Use_Runs |',
    '| --- | --- | --- | --- | --- |',
    ...rows,
  ].join('\n');
  console.log(`\n${table}\n`);
});
