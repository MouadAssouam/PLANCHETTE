// Unit tests for the simulation runner (task 11.4). Pure: no DOM, no mocks. The pipeline tests run the real pointer,
// engine and screen model on a clean ghost profile (no tremor, drift, fatigue, dozing or face loss), so the expected
// results are exact enough to check.

import { describe, expect, it } from 'vitest';
import { mapPoseToBoard } from '../pointer/mapper.ts';
import { pointInRect } from '../selection/geometry.ts';
import type { EngineEvent } from '../selection/types.ts';
import type { GhostProfile } from '../sim/pose-types.ts';
import { REFERENCE_WIDTH_UNITS, shownTargetIds, targetRect } from './layout.ts';
import type { TargetId } from '../copy/index.ts';
import {
  goalPoseFor, restRun, scoreRun, segmentSource, simulate, type Segment, type SimTrace,
} from './sim-runner.ts';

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

describe('goals land inside their Targets', () => {
  it('the goal pose of every shown Target and Confirm_Target maps back inside that Target', () => {
    const cases: { level: 1 | 2 | 3; page: 1 | 2 }[] = [
      { level: 1, page: 1 }, { level: 2, page: 1 }, { level: 2, page: 2 }, { level: 3, page: 1 },
    ];
    for (const width of [REFERENCE_WIDTH_UNITS, 180]) {
      for (const { level, page } of cases) {
        const ids: TargetId[] = [
          ...shownTargetIds(level, page),
          'confirm-call',
          'confirm-cant-breathe',
        ];
        for (const id of ids) {
          const mapped = mapPoseToBoard(goalPoseFor(id, width), width);
          expect(pointInRect(mapped.x, mapped.y, targetRect(id, width))).toBe(true);
        }
      }
    }
  });
});

describe('Accidental_Selection scoring', () => {
  const aimYes: Segment[] = [
    { startMs: 0, endMs: 5000, mode: 'aim', goal: null, targetId: 'yes' },
    { startMs: 5000, endMs: 6000, mode: 'rest', goal: null, targetId: null },
  ];
  const sel = (id: string, tMs: number): EngineEvent => ({ kind: 'selection', id, tMs });

  it('a second Selection of the aimed Target counts as accidental, and the first is the time to select', () => {
    const trace: SimTrace = { events: [sel('yes', 1500), sel('yes', 3500)], sentences: [] };
    const report = scoreRun(trace, aimYes);
    expect(report.accidentalSelections).toBe(1);
    expect(report.selections).toBe(2);
    expect(report.aims).toEqual([{ targetId: 'yes', startMs: 0, selectedAfterMs: 1500 }]);
    expect(report.medianTimeToSelectMs).toBe(1500);
  });

  it('a Selection of another Target during an aim counts as accidental, and so does any Selection during rest', () => {
    const trace: SimTrace = { events: [sel('no', 2000), sel('yes', 2500), sel('yes', 5500)], sentences: [] };
    const report = scoreRun(trace, aimYes);
    expect(report.accidentalSelections).toBe(2);
    expect(report.aims[0]?.selectedAfterMs).toBe(2500);
  });
});

describe('the simulation drives the real pipeline', () => {
  it('a rest run of 20 simulated seconds selects nothing', () => {
    const report = restRun(CLEAN, 1, { level: 1, minutes: 20 / 60 });
    expect(report.selections).toBe(0);
    expect(report.speakEvents).toBe(0);
    expect(report.alertStarts).toBe(0);
  });

  it('aiming at YES for 4 seconds selects YES once, within the aim, with no accidental Selection', () => {
    const segments: Segment[] = [
      { startMs: 0, endMs: 4000, mode: 'aim', goal: goalPoseFor('yes', REFERENCE_WIDTH_UNITS), targetId: 'yes' },
    ];
    const trace = simulate({
      level: 1,
      widthUnits: REFERENCE_WIDTH_UNITS,
      dwellMs: 1500,
      durationMs: 4000,
      source: segmentSource(CLEAN, 1, segments),
    });
    const report = scoreRun(trace, segments);
    expect(report.aims[0]?.selectedAfterMs).not.toBeNull();
    expect(report.accidentalSelections).toBe(0);
    expect(report.sentences).toEqual(['Yes.']);
  });
});
