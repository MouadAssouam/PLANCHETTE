// Task 11.8: the simulation runs on every profile (Requirements 8.12, 23.1, 23.2).
//
// For every Ghost_Profile and every Level, at the default Dwell_Time and with the profile's own seed:
//   - a Rest_Run of 60 simulated minutes, which must select nothing, speak nothing and start no Alert (SAF-4);
//   - an Active_Use_Run of 10 simulated minutes in aim mode, which reports every Accidental_Selection and must start
//     no Alert without its Confirm_Target having been selected (SAF-2).
// After the runs, one table prints a row per profile: its Accidental_Selections in Rest_Runs and Active_Use_Runs,
// summed over the three Levels. The dwell sweep (task 12.1) calls the same run functions with the same seeds.
//
// The runs are long (108 000 ticks each for a 60-minute run), so each run has its own timeout.

import { afterAll, describe, expect, it } from 'vitest';
import { GHOST_PROFILES } from '../sim/profiles.ts';
import type { GhostProfile } from '../sim/pose-types.ts';
import type { Level } from '../selection/types.ts';
import { activeUseTrace, restRun, unconfirmedAlertStarts, type RunReport } from './sim-runner.ts';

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

function addRest(profile: GhostProfile, report: RunReport): void {
  const t = totalsFor(profile);
  t.rest += report.accidentalSelections;
  t.restSelections += report.selections;
}

function addActive(profile: GhostProfile, report: RunReport): void {
  const t = totalsFor(profile);
  t.activeUse += report.accidentalSelections;
  t.activeSelections += report.selections;
}

describe('simulation runs on every profile', () => {
  for (const profile of GHOST_PROFILES) {
    for (const level of LEVELS) {
      it(`SAF-4 a 60-minute Rest_Run of ${profile.name} at Level ${level} selects nothing, speaks nothing and starts no Alert`, () => {
        const report = restRun(profile, profile.seed, { level, minutes: 60 });
        addRest(profile, report);
        expect(report.selections).toBe(0);
        expect(report.speakEvents).toBe(0);
        expect(report.alertStarts).toBe(0);
      }, RUN_TIMEOUT_MS);

      it(`SAF-2 a 10-minute Active_Use_Run of ${profile.name} at Level ${level} starts no Alert without its Confirm_Target`, () => {
        const { report, trace } = activeUseTrace(profile, profile.seed, { level, minutes: 10 });
        addActive(profile, report);
        // Active runs aim only at non-urgent Targets, but the ghost pointer can still dwell on an open CAN'T BREATHE or
        // CALL offer and then on its own Confirm_Target. That is a real selection of the confirm, so the alert is allowed
        // by SAF-2. The rule checked here: every alert-start follows its own Confirm_Target's selection.
        // Regression trace: alert-regression.saf-2.test.ts.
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
    'Simulation runs (task 11.8), default Dwell_Time, seeds from each profile, summed over Levels 1 to 3.',
    '| profile | Accidental_Selections in Rest_Runs | Accidental_Selections in Active_Use_Runs | all Selections in Rest_Runs | all Selections in Active_Use_Runs |',
    '| --- | --- | --- | --- | --- |',
    ...rows,
  ].join('\n');
  console.log(`\n${table}\n`);
});
