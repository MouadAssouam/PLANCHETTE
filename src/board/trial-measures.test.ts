// GT-11, GT-12: the measures count what they say they count, and a group that falls behind is named.
import { describe, expect, it } from 'vitest';
import { perfectError } from '../sim/error-model.ts';
import { derive, fairnessFlags, fastPathCheck, groupTable, join, levelCheck, levelMeasures, listFalseAlarms, FACTORS } from './trial-measures.ts';
import type { Factor, PatientResult } from './trial-measures.ts';

function result(seed: number, over: Partial<{ tone: number; found: number; rec: 1 | 2 | 3; reach: [number, number, number]; wrong: [number, number, number]; callOk: boolean; callMs: number; falseAlarm: number; light: string }> = {}): PatientResult {
  const o = { tone: 0, found: 1, rec: 2 as 1 | 2 | 3, reach: [1, 1, 1] as [number, number, number], wrong: [0, 0, 0] as [number, number, number], callOk: true, callMs: 3000, falseAlarm: 0, light: 'daylight', ...over };
  const error = { ...perfectError(), foundRate: o.found, framesInView: 1000 };
  return {
    seed,
    factors: {
      seed, skinTone: o.tone, hair: 'short', glasses: false, item: 'none', age: 0.2, light: o.light, distanceCm: 60, cameraAngleDeg: 5, fps: 30, noise: 0.01, blurPx: 0.2,
      rangeLeft: 12, rangeRight: 12, rangeUp: 8, rangeDown: 8, tremorDeg: 0, tremorHz: 0, driftPerMin: 0, fatiguePctPerMin: 0, dozeKind: 'none', dozeEveryMin: 0, dozeDeg: 0, faceOutEveryMin: 0, faceOutS: 0,
    },
    pass: {
      seed, calibration: { phase: 'done', recommendedLevel: o.rec, range: { leftDeg: 10, rightDeg: 10, upDeg: 8, downDeg: 8 }, measured: null, neutral: { yawDeg: 0, pitchDeg: 0, rollDeg: 0 }, endedMs: 9000, facePresentRate: 1 },
      calls: ([1, 2, 3] as const).map((level) => ({ level, success: true, timeToAlertMs: 3000, wrongUrgentAlerts: 0, unconfirmedAlerts: 0, otherSelections: 0 })), aims: { aimed: 6, reached: 6, accidental: 0, speakEvents: 0, alertStarts: 0, unconfirmedAlerts: 0 }, doze: null, gap: null,
      rest: { selections: 0, speakEvents: 0, alertStarts: 0, unconfirmedAlerts: 0 }, falseAlarms: 0, unconfirmedAlerts: 0, error,
    },
    fast: { successRate: { 1: 1, 2: 1, 3: 1 }, wrongUrgentAlerts: 0, replicates: 8 },
    long: {
      active: ([1, 2, 3] as const).map((level) => ({ level, minutes: 10, aimed: 100, reached: Math.round(100 * (o.reach[level - 1] as number)), accidental: Math.round((o.wrong[level - 1] as number) / 6), selections: 0, speakEvents: 0, alertStarts: o.falseAlarm, unconfirmedAlerts: 0 })),
      rest: ([1, 2, 3] as const).map((level) => ({ level, minutes: 30, selections: 0, speakEvents: 0, alertStarts: 0, unconfirmedAlerts: 0 })),
      calls: ([1, 2, 3] as const).map((level) => ({ level, atMin: 0, attempts: 1, success: o.callOk, timeToAlertMs: o.callOk ? o.callMs : null, wrongUrgentAlerts: 0, unconfirmedAlerts: 0, otherSelections: 0 })),
    },
  } as unknown as PatientResult;
}

describe('GT-11 the headline measures', () => {
  it('GT-11: every false alarm is listed with its seed', () => {
    const list = listFalseAlarms([result(1), result(2, { falseAlarm: 1 }), result(3)]);
    expect(list.map((x) => x.seed)).toEqual([2, 2, 2]);   // once per Level's Active_Use_Run
    expect(levelMeasures([result(1), result(2, { falseAlarm: 1 })], 'all').falseAlarms).toBe(3);
    expect(levelMeasures([result(1)], 'all').falseAlarms).toBe(0);
  });

  it('GT-11: failed calls count an attempt with no alert as slower than 60 s, so the slowest 5% is not hidden', () => {
    const rs = [...Array.from({ length: 19 }, (_, i) => result(i + 1)), result(20, { callOk: false })];
    const m = levelMeasures(rs, 'all');
    expect(m.failed10).toBeCloseTo(1 / 20, 5);
    expect(m.failed60).toBeCloseTo(1 / 20, 5);
    expect(m.callTimeP99).toBe(Infinity);
  });

  it('GT-11: the level check calls a recommendation too high when the patient cannot use that Level', () => {
    const tooHigh = derive(result(1, { rec: 3, reach: [1, 1, 0.5] }));
    expect(tooHigh.highestUsable).toBe(2);
    expect(tooHigh.levelCheck).toBe('too-high');
    expect(derive(result(2, { rec: 1, reach: [1, 1, 1] })).levelCheck).toBe('too-low');
    expect(derive(result(3, { rec: 2, reach: [1, 1, 0.5] })).levelCheck).toBe('right');
    const wrongWords = derive(result(4, { rec: 3, reach: [1, 1, 1], wrong: [0, 0, 12] }));
    expect(wrongWords.highestUsable).toBe(2);
    const lc = levelCheck([tooHigh, derive(result(2, { rec: 1 })), derive(result(3, { rec: 2, reach: [1, 1, 0.5] }))]);
    expect(lc).toMatchObject({ patients: 3, right: 1, tooHigh: 1, tooLow: 1 });
  });

  it('GT-11: a patient the tracker cannot see is counted as unseen, not as a level-check miss of the board', () => {
    const d = derive(result(1, { found: 0.1, rec: 1, reach: [0, 0, 0] }));
    expect(d.unseen).toBe(true);
    expect(levelCheck([d]).unseen).toBe(1);
  });
});

describe('GT-12 groups are never averaged away', () => {
  it('GT-12: a skin tone that is found less often than the others is flagged', () => {
    const rs = [...Array.from({ length: 40 }, (_, i) => result(i + 1, { tone: i % 4, found: 0.99 })), ...Array.from({ length: 10 }, (_, i) => result(100 + i, { tone: 9, found: 0.7 }))];
    const rows = groupTable(join(rs), FACTORS[0] as Factor);
    const flags = fairnessFlags(rows);
    expect(flags.some((f) => f.group === 'tone 9' && f.measure === 'face found')).toBe(true);
    expect(flags.some((f) => f.group === 'tone 0')).toBe(false);
  });

  it('GT-12: when every group does the same nothing is flagged', () => {
    const rs = Array.from({ length: 40 }, (_, i) => result(i + 1, { tone: i % 4 }));
    expect(fairnessFlags(groupTable(join(rs), FACTORS[0] as Factor))).toEqual([]);
  });
});

describe('GT-10 the fast path check', () => {
  it('GT-10: a patient whose camera outcome is not the fast path\'s majority disagrees', () => {
    const agree = result(1);
    const disagree = result(2);
    disagree.pass.calls = [{ level: 1, success: false, timeToAlertMs: null, wrongUrgentAlerts: 0, unconfirmedAlerts: 0, otherSelections: 0 }] as never;
    const c = fastPathCheck([agree, disagree]);
    expect(c.disagree).toBe(1);
    expect(c.disagreeRate).toBe(0.5);
  });

  it('GT-10a: a draw the model gave under 5% mispredicts; a draw inside the model does not, however marginal', () => {
    // The model says 2% success and the camera pass succeeded: outside the model's distribution, a misprediction (GT-10a).
    const tail = result(2);
    tail.fast = { successRate: { 1: 0.02, 2: 1, 3: 1 }, wrongUrgentAlerts: 0, replicates: 16 };
    // The model is marginal (40% success) and the pass succeeded: inside the model, so not a misprediction —
    // the old majority rule counted exactly this as a failure of the model (counterexamples.md GT-10a).
    const marginal = result(3);
    marginal.fast = { successRate: { 1: 0.4, 2: 1, 3: 1 }, wrongUrgentAlerts: 0, replicates: 16 };
    // The model says 1% and the pass failed too: inside the model, on the failing side.
    const sureFail = result(4);
    sureFail.pass.calls = ([1, 2, 3] as const).map((level) => ({ level, success: level !== 1, timeToAlertMs: level === 1 ? null : 3000, wrongUrgentAlerts: 0, unconfirmedAlerts: 0, otherSelections: 0 })) as never;
    sureFail.fast = { successRate: { 1: 0.01, 2: 1, 3: 1 }, wrongUrgentAlerts: 0, replicates: 16 };
    const c = fastPathCheck([tail, marginal, sureFail]);
    expect(c.tailDraws).toBe(1);
    expect(c.tailDrawRate).toBeCloseTo(1 / 9, 5);
    // the strict majority rule still flags both the tail draw and the marginal one; it is disclosed, not the check
    expect(c.disagree).toBe(2);
    // the calibration buckets: 0.02 and 0.01 in [0,0.1), 0.4 in [0.3,0.5), the six 1s in [0.9,1)
    expect(c.calibration[0]?.draws).toBe(2);
    expect(c.calibration[2]?.draws).toBe(1);
    expect(c.calibration[5]?.draws).toBe(6);
  });
});
