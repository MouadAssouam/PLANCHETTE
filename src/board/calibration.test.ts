// Feature: camera-calibration, Property C2: CAL-1a — calibration measures what the patient showed
//
// Requirement 7 (the ICU nurse's blockers 4 and 5, SHOULD 8): the first step takes the resting pose as the median of a
// still window (7.1); each direction records a robust extreme, a value held at least 500 ms, and shows it growing with
// no time limit (7.2); each step ends by itself when the extreme has not grown by 0.5° for 500 ms (7.3); a direction
// below its Usable_Floor offers one repeat and otherwise takes the floor (7.4); the session holds its range and neutral
// (7.5) and recommends a Level that is two comparisons of angles (8.1, LAY-2a2, NEV-3: it never assesses the patient).
//
// Rule tests at the boundaries, then a property over generated pose streams against a plain restatement of the rules
// over sample lists. fast-check runs 200 times and prints the seed on failure. Counterexamples become named regressions
// and a row in docs/evidence/counterexamples.md. Pure: no DOM, no clock. Imports tracking/pose and pointer/mapper only.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { HeadPose } from '../tracking/pose.ts';
import { DEFAULT_RANGE } from '../pointer/mapper.ts';
import type { RangeDeg } from '../pointer/mapper.ts';
import {
  CALIBRATION_CONFIG,
  DEFAULT_CALIBRATION,
  initialCalibrationState,
  calibrationValue,
  interruptsCalibration,
  poseForValue,
  recommendedLevelFor,
  stepCalibration,
} from './calibration.ts';
import type { CalibrationConfig, CalibrationState } from './calibration.ts';

// These tests pin the rules of 7.1 to 7.5 on the raw readings of the pose: no smoothing in the still test (stillSmoothMs 0), so every boundary
// is exactly where the rule puts it. The default config smooths the still test over 300 ms (spec ghost-trial, GT-7b); that change, what
// it must not do, and its limits are tested in calibration.gt-7.test.ts.
// The Level rules of 8.1 are pinned on the range alone too: the quality limits (GT-7c) are off here and tested in calibration.gt-7.test.ts.
const CFG: CalibrationConfig = {
  ...CALIBRATION_CONFIG,
  stillSmoothMs: 0,
  wobbleForLevel3Deg: Infinity,
  wobbleForLevel2Deg: Infinity,
  lostForLevel3: 1,
  lostForLevel2: 1,
};
const DT = 50;
const REST: HeadPose = { yawDeg: 0, pitchDeg: 0, rollDeg: 0 };
type Dir = 'right' | 'left' | 'up' | 'down';
const DIRS: readonly Dir[] = ['right', 'left', 'up', 'down'];

const floorOf = (dir: Dir): number =>
  dir === 'right' ? CFG.floorDeg.rightDeg : dir === 'left' ? CFG.floorDeg.leftDeg : dir === 'up' ? CFG.floorDeg.upDeg : CFG.floorDeg.downDeg;
const measuredOf = (m: RangeDeg, dir: Dir): number => m[`${dir}Deg` as keyof RangeDeg] as number;

function start(nowMs = 0): CalibrationState {
  return stepCalibration(initialCalibrationState(), { kind: 'start', nowMs });
}

/** Feeds poses at DT intervals from `fromMs`, returning each state along the way. */
function feed(state: CalibrationState, poses: readonly HeadPose[], fromMs: number, config: CalibrationConfig = CFG): CalibrationState[] {
  const states: CalibrationState[] = [];
  poses.forEach((pose, i) => {
    state = stepCalibration(state, { kind: 'pose', nowMs: fromMs + i * DT, pose }, config);
    states.push(state);
  });
  return states;
}

const last = (states: readonly CalibrationState[]): CalibrationState => states[states.length - 1] as CalibrationState;
const pose = (step: Dir, value: number, neutral: HeadPose = REST): HeadPose => poseForValue(step, value, neutral);

/** A session whose neutral is captured: the next sample is due at `nextMs`. */
function withNeutral(config: CalibrationConfig = CFG): { state: CalibrationState; nextMs: number } {
  // 21 still samples at DT..21×DT: the window of 1000 ms is complete on the last, at 1050.
  const states = feed(start(), Array.from({ length: 21 }, () => REST), DT, config);
  const state = last(states);
  expect(state.step).toBe('right');
  return { state, nextMs: 21 * DT + DT };
}

/** Runs the current step with one constant value until it leaves "measuring". */
function runStep(state: CalibrationState, value: number, fromMs: number, config: CalibrationConfig = CFG): { state: CalibrationState; nowMs: number; index: number } {
  const step = state.step as Dir;
  const states = feed(state, Array.from({ length: 300 }, () => pose(step, value)), fromMs, config);
  const index = states.findIndex((s) => s.step !== step || s.phase !== 'measuring');
  expect(index, `the ${step} step ends`).toBeGreaterThan(-1);
  return { state: states[index] as CalibrationState, nowMs: fromMs + index * DT, index };
}

/**
 * A whole session with one constant value per direction. A direction listed in `repeat` gets the repeat when it
 * measures small, and measures the same value again.
 */
function session(values: Record<Dir, number>, repeat: readonly Dir[] = [], config: CalibrationConfig = CFG): CalibrationState {
  const { state, nextMs } = withNeutral(config);
  let s = state;
  let t = nextMs;
  for (const dir of DIRS) {
    const first = runStep(s, values[dir], t, config);
    s = first.state;
    t = first.nowMs + DT;
    if (s.phase === 'too-small' && repeat.includes(dir)) {
      s = stepCalibration(s, { kind: 'repeat', nowMs: first.nowMs });
      const second = runStep(s, values[dir], t, config);
      s = second.state;
      t = second.nowMs + DT;
    }
    if (s.phase === 'too-small') s = stepCalibration(s, { kind: 'go-on', nowMs: t - DT });
  }
  return s;
}

// ---- The oracle: the rules restated over plain sample lists ------------------------------------------------

/**
 * The robust extreme at each sample (7.2): the largest value, up to that sample, that the pose held for holdMs. It is
 * the maximum over every full stretch of holdMs of the stretch's lowest sample.
 */
function robustAt(values: readonly number[]): number[] {
  const hold = CFG.holdMs / DT;
  let best = 0;
  return values.map((_, i) => {
    if (i >= hold) best = Math.max(best, Math.min(...values.slice(i - hold, i + 1)));
    return best;
  });
}

/** Whether some n consecutive samples are all at least `min`. */
function hasStretch(values: readonly number[], min: number, n: number): boolean {
  let run = 0;
  for (const v of values) {
    run = v >= min ? run + 1 : 0;
    if (run >= n) return true;
  }
  return false;
}

/**
 * When a direction step ends (7.3): no step is shorter than minStepMs; once the extreme has grown, it ends plateauMs
 * after the last growth; before any growth it waits for the patient to start, up to startGraceMs.
 */
function oracleStepEnd(values: readonly number[], startMs: number, firstMs: number): { endIndex: number; value: number } {
  const robust = robustAt(values);
  const plateau = CFG.plateauMs / DT;
  let lastGrowthMs: number | null = null;
  for (let i = 0; i < values.length; i++) {
    const tMs = firstMs + i * DT;
    if (i >= plateau && robust[i] as number - (robust[i - plateau] as number) >= CFG.plateauDeg) lastGrowthMs = tMs;
    const waited = lastGrowthMs === null ? tMs - startMs >= CFG.startGraceMs : tMs - lastGrowthMs >= CFG.plateauMs;
    if (tMs - startMs >= CFG.minStepMs && waited) return { endIndex: i, value: robust[i] as number };
  }
  return { endIndex: -1, value: 0 };
}

/** The neutral step's capture (7.1): the first sample whose last stillWindowMs are still on every axis, and their medians. */
function oracleNeutral(samples: readonly { readonly tMs: number; readonly pose: HeadPose }[]): { endIndex: number; neutral: HeadPose } | null {
  const median = (xs: readonly number[]): number => {
    const sorted = [...xs].sort((a, b) => a - b);
    return (sorted[Math.floor(sorted.length / 2)] as number);
  };
  for (let i = 0; i < samples.length; i++) {
    const now = (samples[i] as { tMs: number }).tMs;
    // Only what has been fed so far, as the reducer sees it.
    const span = samples.slice(0, i + 1).filter((s) => s.tMs >= now - CFG.stillWindowMs);
    if (now - (span[0] as { tMs: number }).tMs < CFG.stillWindowMs) continue;
    const axes = (axis: keyof HeadPose) => span.map((s) => s.pose[axis]);
    const still = (axis: keyof HeadPose) => Math.max(...axes(axis)) - Math.min(...axes(axis)) < CFG.stillDeg;
    if (still('yawDeg') && still('pitchDeg') && still('rollDeg')) {
      return {
        endIndex: i,
        neutral: { yawDeg: median(axes('yawDeg')), pitchDeg: median(axes('pitchDeg')), rollDeg: median(axes('rollDeg')) },
      };
    }
  }
  return null;
}

/** The recommended Level (8.1) from the direction that reaches least far, relative to the Default_Range. */
function oracleLevel(range: RangeDeg): 1 | 2 | 3 {
  const worst = Math.min(
    range.leftDeg / DEFAULT_RANGE.leftDeg, range.rightDeg / DEFAULT_RANGE.rightDeg,
    range.upDeg / DEFAULT_RANGE.upDeg, range.downDeg / DEFAULT_RANGE.downDeg,
  );
  return worst >= 1 ? 3 : worst >= 0.5 ? 2 : 1;
}

/** A mid-step state, for the controls that do not apply there. */
function grownState(): CalibrationState {
  const { state, nextMs } = withNeutral();
  return last(feed(state, Array.from({ length: 20 }, (_, i) => pose('right', Math.min(i, 8))), nextMs));
}

// ---- The rules at their boundaries -------------------------------------------------------------------------

describe('calibration: the rules at their boundaries (Requirement 7)', () => {
  it('LAY-2, 7.1: the first step takes the resting pose, the median of a still window on every axis', () => {
    const rest = { yawDeg: 6, pitchDeg: -3, rollDeg: 1.5 };
    // Noise alternating +0.4 / -0.4 on each axis: the median is the louder side, the mean would be near the rest.
    const noisy = (i: number): HeadPose => {
      const n = i % 2 === 0 ? 0.4 : -0.4;
      return { yawDeg: rest.yawDeg + n, pitchDeg: rest.pitchDeg + n, rollDeg: rest.rollDeg - n };
    };
    let state = start();
    expect(state.phase).toBe('measuring');
    expect(state.step).toBe('neutral');

    // 950 ms of stillness: not yet.
    const samples = Array.from({ length: 21 }, (_, i) => noisy(i));
    const before = feed(state, samples.slice(0, 20), DT);
    expect(last(before).neutral).toBeNull();
    expect(last(before).step).toBe('neutral');

    // 1000 ms: captured, and the first direction begins.
    state = last(feed(last(before), [samples[20] as HeadPose], 21 * DT));
    expect(state.step).toBe('right');
    expect(state.neutral?.yawDeg).toBeCloseTo(6.4, 12);
    expect(state.neutral?.pitchDeg).toBeCloseTo(-2.6, 12);
    expect(state.neutral?.rollDeg).toBeCloseTo(1.1, 12);
  });

  it('LAY-2, 7.1: a head still settling is not at rest: the neutral waits for a still window, exactly when the rule says', () => {
    // The roll comes to rest over 30 samples (4.5° of drift), then everything is still.
    const poses = Array.from({ length: 60 }, (_, i): HeadPose => ({ yawDeg: 0, pitchDeg: 0, rollDeg: Math.max(0, 4.5 - i * 0.15) }));
    const oracle = oracleNeutral(poses.map((pose, i) => ({ tMs: DT + i * DT, pose })));
    expect(oracle?.endIndex).toBeGreaterThan(30);
    let state = start();
    poses.forEach((pose, i) => {
      state = stepCalibration(state, { kind: 'pose', nowMs: DT + i * DT, pose }, CFG);
      if (i < (oracle?.endIndex ?? -1)) {
        expect(state.step, `sample ${i}`).toBe('neutral');
        expect(state.neutral, `sample ${i}`).toBeNull();
      }
    });
    expect(state.step).toBe('right');
    expect(state.neutral?.rollDeg).toBeCloseTo(oracle?.neutral.rollDeg as number, 12);
  });

  it('LAY-2, 7.2: one high frame counts for nothing, a value held 450 ms counts for nothing, the same value held 500 ms counts', () => {
    const flat = (spike: readonly number[]): number[] => Array.from({ length: 80 }, (_, i) => spike[i] ?? 8);
    const endsWith = (values: readonly number[]): number => {
      const { state, nextMs } = withNeutral();
      const states = feed(state, values.map((v) => pose('right', v)), nextMs);
      const end = states.findIndex((s) => s.step !== 'right');
      expect(end).toBe(59);   // the grace: 3000 ms after the step began, 500 ms after the number stopped growing
      return (states[end] as CalibrationState).measured.rightDeg;
    };
    // A cough: one frame at 25°.
    const cough = flat([]);
    cough[20] = 25;
    expect(endsWith(cough)).toBe(8);
    // 14° for nine samples (450 ms from the first to the last).
    const short = flat([]);
    for (let i = 40; i <= 48; i++) short[i] = 14;
    expect(endsWith(short)).toBe(8);
    // 14° for eleven samples (500 ms from the first to the last).
    const held = flat([]);
    for (let i = 40; i <= 50; i++) held[i] = 14;
    const { state, nextMs } = withNeutral();
    const states = feed(state, held.map((v) => pose('right', v)), nextMs);
    const end = states.findIndex((s) => s.step !== 'right');
    // The new extreme is complete at sample 50 and keeps registering as growth until sample 59: the step ends at 69.
    expect(end).toBe(69);
    expect((states[end] as CalibrationState).measured.rightDeg).toBe(14);
    expect(oracleStepEnd(held, 1050, nextMs).endIndex).toBe(69);
  });

  it('LAY-2, 7.3: the step ends by itself 500 ms after the number stops growing, and never inside its first 3 s', () => {
    const { state, nextMs } = withNeutral();
    // The patient reaches 10° half a second in and holds.
    const early = feed(state, Array.from({ length: 80 }, (_, i) => pose('right', Math.min(i, 10))), nextMs);
    const earlyEnd = early.findIndex((s) => s.step !== 'right');
    expect(early[earlyEnd]?.step).toBe('left');
    expect(nextMs + earlyEnd * DT).toBe(1050 + CFG.minStepMs);
    expect((early[earlyEnd] as CalibrationState).thanksUntilMs).toBe(1050 + CFG.minStepMs + CFG.thanksMs);

    // The patient reaches 10° at 3.5 s: the step ends a second after the head stops, not at the 3 s mark.
    const late = feed(state, Array.from({ length: 100 }, (_, i) => pose('right', i < 50 ? 0 : Math.min(i - 50, 10))), nextMs);
    const lateEnd = late.findIndex((s) => s.step !== 'right');
    // The extreme is complete at sample 70 and grows, by the rule, until sample 79: the step ends at 89.
    expect(lateEnd).toBe(89);
    expect((late[lateEnd] as CalibrationState).measured.rightDeg).toBe(10);
    expect(oracleStepEnd(Array.from({ length: 100 }, (_, i) => (i < 50 ? 0 : Math.min(i - 50, 10))), 1050, nextMs).endIndex).toBe(89);
  });

  it('LAY-2, SAF-1, 7.3: a patient slow to start is not cut off with nothing measured; a patient who never starts waits the start grace', () => {
    // Regression (rule test, not a fast-check seed): the plateau clock used to run from the step's first frame, so
    // "no growth for 500 ms" was already true when the 3 s grace ended, and this patient measured 0 then "too small".
    const { state, nextMs } = withNeutral();
    const slowStart = Array.from({ length: 120 }, (_, i) => pose('right', i < 59 ? 0 : Math.min(i - 59, 9)));
    const states = feed(state, slowStart, nextMs);
    const end = states.findIndex((s) => s.step !== 'right');
    expect(end).toBeGreaterThan(59);
    expect((states[end] as CalibrationState).measured.rightDeg).toBe(9);
    expect((states[end] as CalibrationState).phase).toBe('measuring');

    // Nothing at all for the whole start grace: the step ends there, small, and offers its repeat.
    const never = feed(state, Array.from({ length: 120 }, () => pose('right', 0)), nextMs);
    const neverEnd = never.findIndex((s) => s.phase !== 'measuring');
    expect(nextMs + neverEnd * DT).toBe(1050 + CFG.startGraceMs);
    expect(never[neverEnd]?.phase).toBe('too-small');
    expect(never[neverEnd]?.measured.rightDeg).toBe(0);
  });

  it('LAY-2, 7.2, 7.3: a patient who keeps turning is never ended by time, and the number shown never falls', () => {
    const { state, nextMs } = withNeutral();
    const states = feed(state, Array.from({ length: 400 }, (_, i) => pose('right', i * 0.2)), nextMs);
    const final = last(states);
    expect(final.step).toBe('right');
    expect(final.phase).toBe('measuring');
    expect(final.measured.rightDeg).toBe(0);
    for (let i = 1; i < states.length; i++) {
      expect((states[i] as CalibrationState).currentDeg).toBeGreaterThanOrEqual((states[i - 1] as CalibrationState).currentDeg);
    }
    expect(final.currentDeg).toBeGreaterThan(70);
  });

  it('LAY-2, 7.3: the thank-you line yields to the next step, or ends on its own', () => {
    const { state, nextMs } = withNeutral();
    const right = feed(state, Array.from({ length: 60 }, () => pose('right', 12)), nextMs);
    const thanks = last(right).thanksUntilMs;
    expect(thanks).not.toBeNull();
    // The next step grows: the line goes at once.
    const moving = stepCalibration(last(right), { kind: 'pose', nowMs: nextMs + 60 * DT, pose: pose('left', 12) });
    expect(moving.thanksUntilMs).toBeNull();
    // The next step stays still: the line ends at its time.
    const still = stepCalibration(last(right), { kind: 'pose', nowMs: thanks as number, pose: pose('left', 0) });
    expect(still.thanksUntilMs).toBeNull();
    const before = stepCalibration(last(right), { kind: 'pose', nowMs: (thanks as number) - 1, pose: pose('left', 0) });
    expect(before.thanksUntilMs).toBe(thanks);
  });

  it('LAY-2, 7.4: a direction below its floor says so with its measurement kept, and offers one repeat', () => {
    const { state, nextMs } = withNeutral();
    const small = runStep(state, 2, nextMs);
    expect(small.state.phase).toBe('too-small');
    expect(small.state.step).toBe('right');
    expect(small.state.measured.rightDeg).toBe(2);
    expect(small.state.repeated).toBe(false);
    // The offer stands while frames arrive; nothing moves by itself.
    const waiting = last(feed(small.state, Array.from({ length: 40 }, () => pose('right', 2)), small.nowMs + DT));
    expect(waiting.phase).toBe('too-small');
    // Repeat: the same step from zero, marked as the repeat.
    const again = stepCalibration(waiting, { kind: 'repeat', nowMs: small.nowMs + 41 * DT });
    expect(again.phase).toBe('measuring');
    expect(again.step).toBe('right');
    expect(again.repeated).toBe(true);
    expect(again.currentDeg).toBe(0);
    expect(again.measured.rightDeg).toBe(0);
    // A repeat that reaches 9° stands, with no second offer.
    const reached = runStep(again, 9, small.nowMs + 42 * DT);
    expect(reached.state.step).toBe('left');
    expect(reached.state.measured.rightDeg).toBe(9);
    expect(reached.state.repeated).toBe(false);
  });

  it('LAY-2, 7.4: a repeat that is still small, a direction the patient cannot move at all, and Go on: each takes the floor', () => {
    const stillSmall = session({ right: 2, left: 12, up: 9, down: 10 }, ['right']);
    expect(stillSmall.result?.measured.rightDeg).toBe(2);
    expect(stillSmall.result?.floorApplied.rightDeg).toBe(true);
    expect(stillSmall.result?.recommendedLevel).toBe(1);
    expect(stillSmall.phase).toBe('done');

    const cannot = session({ right: 0, left: 0, up: 0, down: 0 }, ['right', 'left', 'up', 'down']);
    expect(cannot.result?.measured).toEqual({ leftDeg: 0, rightDeg: 0, upDeg: 0, downDeg: 0 });
    expect(cannot.result?.range).toEqual(CFG.floorDeg);
    expect(cannot.result?.floorApplied).toEqual({ leftDeg: true, rightDeg: true, upDeg: true, downDeg: true });

    const goOn = session({ right: 3, left: 12, up: 9, down: 10 });
    expect(goOn.result?.range.rightDeg).toBe(4);
    expect(goOn.result?.range.leftDeg).toBe(12);
    expect(goOn.result?.floorApplied).toEqual({ leftDeg: false, rightDeg: true, upDeg: false, downDeg: false });
  });

  it('LAY-2, 7.5, 8.1: the session ends with the range, the neutral and the Level, in the Default_Range when nothing ran', () => {
    const full = session({ right: 12, left: 11, up: 9, down: 10 });
    expect(full.phase).toBe('done');
    expect(full.result?.range).toEqual({ leftDeg: 11, rightDeg: 12, upDeg: 9, downDeg: 10 });
    expect(full.result?.neutral).toEqual(REST);
    expect(full.result?.floorApplied).toEqual({ leftDeg: false, rightDeg: false, upDeg: false, downDeg: false });
    expect(full.result?.recommendedLevel).toBe(3);
    // The steps ran in order, one at a time.
    expect(full.step).toBe('down');

    const half = session({ right: 6, left: 5.5, up: 4.5, down: 5 });
    expect(half.result?.recommendedLevel).toBe(2);

    expect(DEFAULT_CALIBRATION.range).toEqual(DEFAULT_RANGE);
    expect(DEFAULT_CALIBRATION.recommendedLevel).toBe(1);
  });

  it('7.9 as amended: a Head_Held_Rolled pause does not interrupt; every other pause and an urgent offer do', () => {
    // The roll pause must not interrupt: the sweep's own neutral step re-anchors the neutral the roll gate reads
    // from (SAF-3), so interrupting on it deadlocked recalibration for a head resting away from a stale neutral.
    expect(interruptsCalibration({ kind: 'pause-start', reason: 'head-held-rolled' })).toBe(false);
    // The pauses that take the head out of measurement, and an urgent selection's offer, still interrupt.
    expect(interruptsCalibration({ kind: 'pause-start', reason: 'face-out-of-view' })).toBe(true);
    expect(interruptsCalibration({ kind: 'pause-start', reason: 'camera-view-changed' })).toBe(true);
    expect(interruptsCalibration({ kind: 'pause-start', reason: 'paused-for-care' })).toBe(true);
    expect(interruptsCalibration({ kind: 'confirm-open' })).toBe(true);
    // An ordinary selection (no offer, no pause) never interrupts.
    expect(interruptsCalibration({ kind: 'selection' })).toBe(false);
  });

  it('7.9 as amended (CND-62): a Head_Below_Range pause interrupts every step but DOWN, the step that measures it', () => {
    // The pause holds when the pitch is more than belowRangeDeg below the range in force (9.3), and the DOWN step is the
    // head lowered past that very line. Interrupting there held every sweep of a head whose reach lay 3° or more past the
    // range in force at "Continue calibration?" each time it came back down: the simulated patient's sweep looped on it.
    expect(interruptsCalibration({ kind: 'pause-start', reason: 'head-below-range' }, 'down')).toBe(false);
    for (const step of ['neutral', 'right', 'left', 'up'] as const) {
      expect(interruptsCalibration({ kind: 'pause-start', reason: 'head-below-range' }, step), step).toBe(true);
    }
    // A caller that names no step is on the neutral step.
    expect(interruptsCalibration({ kind: 'pause-start', reason: 'head-below-range' })).toBe(true);
    // The other pauses are the same on the DOWN step.
    expect(interruptsCalibration({ kind: 'pause-start', reason: 'face-out-of-view' }, 'down')).toBe(true);
    expect(interruptsCalibration({ kind: 'confirm-open' }, 'down')).toBe(true);
  });

  it('LAY-2, SAF-2, 7.9: an interruption holds the session and nothing resumes it by itself; one click resumes the step', () => {
    const { state, nextMs } = withNeutral();
    const grown = last(feed(state, Array.from({ length: 30 }, (_, i) => pose('right', Math.min(i, 12))), nextMs));
    expect(grown.currentDeg).toBeGreaterThan(5);
    const nowMs = nextMs + 30 * DT;
    const held = stepCalibration(grown, { kind: 'interrupt', nowMs });
    expect(held.phase).toBe('interrupted');
    expect(held.step).toBe('right');
    expect(held.neutral).toEqual(REST);
    // Half a minute of frames: still held. No measurement is taken while interrupted.
    const still = last(feed(held, Array.from({ length: 600 }, () => pose('right', 30)), nowMs + DT));
    expect(still.phase).toBe('interrupted');
    expect(still.currentDeg).toBe(grown.currentDeg);
    // Continue: back to the step, with its measurement so far kept, its windows restarted and its start grace back.
    const resumed = stepCalibration(still, { kind: 'continue', nowMs: nowMs + 601 * DT });
    expect(resumed.phase).toBe('measuring');
    expect(resumed.step).toBe('right');
    expect(resumed.currentDeg).toBe(grown.currentDeg);
    expect(resumed.stepStartedMs).toBe(nowMs + 601 * DT);
    expect(resumed.lastGrowthMs).toBeNull();
    // The head at rest: the step waits its start grace, then ends with the measurement kept.
    const ended = runStep(resumed, 0, nowMs + 602 * DT);
    expect(ended.state.step).toBe('left');
    expect(ended.nowMs).toBe(resumed.stepStartedMs + CFG.startGraceMs);
    expect(ended.state.measured.rightDeg).toBeCloseTo(grown.currentDeg, 12);
  });

  it('LAY-2, 7.9: an interruption over the repeat offer keeps the offer; the controls do nothing where they do not apply', () => {
    const { state, nextMs } = withNeutral();
    const small = runStep(state, 2, nextMs);
    const held = stepCalibration(small.state, { kind: 'interrupt', nowMs: small.nowMs + DT });
    expect(held.phase).toBe('interrupted');
    const resumed = stepCalibration(held, { kind: 'continue', nowMs: small.nowMs + 2 * DT });
    expect(resumed.phase).toBe('measuring');
    expect(resumed.step).toBe('right');
    expect(resumed.repeated).toBe(false);
    const again = runStep(resumed, 1, small.nowMs + 3 * DT);
    expect(again.state.phase).toBe('too-small');

    // Interrupt, continue, repeat and go-on outside their phases change nothing.
    const idle = initialCalibrationState();
    expect(stepCalibration(idle, { kind: 'interrupt', nowMs: 0 })).toBe(idle);
    expect(stepCalibration(idle, { kind: 'continue', nowMs: 0 })).toBe(idle);
    expect(stepCalibration(idle, { kind: 'repeat', nowMs: 0 })).toBe(idle);
    expect(stepCalibration(idle, { kind: 'go-on', nowMs: 0 })).toBe(idle);
    expect(stepCalibration(grownState(), { kind: 'repeat', nowMs: 0 }).phase).toBe('measuring');
    const done = session({ right: 12, left: 11, up: 9, down: 10 });
    expect(stepCalibration(done, { kind: 'interrupt', nowMs: 0 })).toBe(done);
    expect(stepCalibration(done, { kind: 'stop', nowMs: 0 })).toBe(done);
    expect(stepCalibration(done, { kind: 'go-on', nowMs: 0 })).toBe(done);
    // A pose after the session is over changes nothing.
    expect(stepCalibration(done, { kind: 'pose', nowMs: 1, pose: pose('right', 30) })).toBe(done);
  });

  it('LAY-2, 7.6, 7.10: Skip and Stop land on the stopped phase with no result, at any step', () => {
    const { state, nextMs } = withNeutral();
    const idle = initialCalibrationState();
    const skipped = stepCalibration(idle, { kind: 'stop', nowMs: 0 });
    expect(skipped.phase).toBe('stopped');
    expect(skipped.result).toBeNull();
    expect(stepCalibration(skipped, { kind: 'stop', nowMs: 1 })).toBe(skipped);

    for (const phase of ['measuring', 'too-small', 'interrupted'] as const) {
      let s = state;
      if (phase === 'too-small') s = runStep(s, 1, nextMs).state;
      if (phase === 'interrupted') s = stepCalibration(s, { kind: 'interrupt', nowMs: nextMs });
      const stopped = stepCalibration(s, { kind: 'stop', nowMs: nextMs + DT });
      expect(stopped.phase, phase).toBe('stopped');
      expect(stopped.result, phase).toBeNull();
      // The neutral the sweep had taken survives a stop (GT-7d); the range does not.
      expect(stopped.neutral, phase).toEqual(s.neutral);
      expect(stopped.window, phase).toEqual([]);
      expect(stepCalibration(stopped, { kind: 'pose', nowMs: nextMs + 2 * DT, pose: pose('right', 12) })).toBe(stopped);
    }
  });

  it('LAY-2, 7.10: a minute with no step advancing ends the session by itself, wherever it waits', () => {
    // A step that cannot end inside the test: only the minute can end it.
    const slow: CalibrationConfig = { ...CFG, minStepMs: 70_000, startGraceMs: 70_000 };
    const { state, nextMs } = withNeutral(slow);
    const before = last(feed(state, Array.from({ length: 1199 }, () => pose('right', 0)), nextMs, slow));
    expect(before.phase).toBe('measuring');
    const ended = stepCalibration(before, { kind: 'pose', nowMs: nextMs + 1199 * DT, pose: pose('right', 0) }, slow);
    expect(ended.phase).toBe('timed-out');
    expect(ended.result).toBeNull();
    expect(stepCalibration(ended, { kind: 'stop', nowMs: 1 })).toBe(ended);

    // Over the repeat offer. The minute counts from the step's own start, and a step advancing restarts it: the right
    // step began at 1050 and the left step at 4050, so the session ends at 64050, not at 61050. The left step, with
    // nothing moving, ends at its start grace (4050 + 5000).
    const normal = withNeutral();
    const right = runStep(normal.state, 12, normal.nextMs);
    expect(right.nowMs).toBe(4050);
    const left = runStep(right.state, 0, right.nowMs + DT);
    expect(left.state.phase).toBe('too-small');
    expect(left.nowMs).toBe(9050);
    const waiting = last(feed(left.state, Array.from({ length: 1099 }, () => pose('left', 0)), left.nowMs + DT));
    expect(waiting.phase).toBe('too-small');
    expect(left.nowMs + DT + 1098 * DT).toBe(64000);
    const late = stepCalibration(waiting, { kind: 'pose', nowMs: left.nowMs + DT + 1099 * DT, pose: pose('left', 0) });
    expect(late.phase).toBe('timed-out');

    // Interrupted, and nobody comes back: the same minute, from the same start.
    const held = stepCalibration(right.state, { kind: 'interrupt', nowMs: right.nowMs });
    const abandoned = last(feed(held, Array.from({ length: 1199 }, () => pose('left', 0)), right.nowMs + DT));
    expect(abandoned.phase).toBe('interrupted');
    const gone = stepCalibration(abandoned, { kind: 'pose', nowMs: right.nowMs + 1200 * DT, pose: pose('left', 0) });
    expect(gone.phase).toBe('timed-out');
  });

  it('LAY-2, 7.10: Calibrate starts over from the neutral step, replacing what went before', () => {
    const done = session({ right: 12, left: 11, up: 9, down: 10 });
    const again = stepCalibration(done, { kind: 'start', nowMs: 5000 });
    expect(again.phase).toBe('measuring');
    expect(again.step).toBe('neutral');
    expect(again.neutral).toBeNull();
    expect(again.measured).toEqual({ leftDeg: 0, rightDeg: 0, upDeg: 0, downDeg: 0 });
    expect(again.result).toBeNull();
    expect(again.lastAdvanceMs).toBe(5000);
  });
});

// ---- The recommendation (Requirement 8) ---------------------------------------------------------------------

describe('the recommendation at its thresholds (Requirement 8.1)', () => {
  const level = (leftDeg: number, rightDeg: number, upDeg: number, downDeg: number) => recommendedLevelFor({ leftDeg, rightDeg, upDeg, downDeg });

  it('LAY-2a2, 8.1: Level 3 at the Default_Range, Level 2 down to half of it, Level 1 below', () => {
    expect(DEFAULT_RANGE).toEqual({ leftDeg: 10, rightDeg: 10, upDeg: 8, downDeg: 8 });
    expect(level(10, 10, 8, 8)).toBe(3);
    expect(level(30, 25, 20, 12)).toBe(3);
    expect(level(10, 9.99, 8, 8)).toBe(2);
    expect(level(5, 5, 4, 4)).toBe(2);
    expect(level(5, 4.99, 4, 4)).toBe(1);
    expect(level(30, 30, 30, 0.5)).toBe(1);
  });

  it('LAY-2a2, 7.4: a direction at its floor recommends Level 1, however far the others reach', () => {
    expect(level(4, 40, 40, 40)).toBe(1);
    expect(level(40, 40, 3, 40)).toBe(1);
  });

  it('LAY-2a2, 7.6: the Default_Range with Level 1 is what Skip leaves', () => {
    expect(DEFAULT_CALIBRATION.recommendedLevel).toBe(1);
    expect(recommendedLevelFor(DEFAULT_CALIBRATION.range)).toBe(3);   // the Default_Range itself suits Level 3
  });
});

// ---- The properties ------------------------------------------------------------------------------------------

const deg = (min: number, max: number) => fc.integer({ min: Math.round(min * 100), max: Math.round(max * 100) }).map((v) => v / 100);
const rangeArb: fc.Arbitrary<RangeDeg> = fc.record({ leftDeg: deg(0, 30), rightDeg: deg(0, 30), upDeg: deg(0, 30), downDeg: deg(0, 30) });

describe('Property C7: LAY-2a2 — the recommendation is two comparisons', () => {
  it('LAY-2a2: over random ranges at and across the thresholds, the Level is 3 only when every direction reaches the Default_Range, 2 only down to half, else 1', () => {
    fc.assert(
      fc.property(rangeArb, (range) => {
        expect(recommendedLevelFor(range)).toBe(oracleLevel(range));
      }),
      { numRuns: 200 },
    );
  });

  it('LAY-2a2: ranges built around each threshold agree with the oracle', () => {
    const near = (...thresholds: number[]) => fc.oneof(...thresholds.map((t) => fc.constantFrom(t - 0.01, t, t + 0.01)));
    fc.assert(
      fc.property(near(10, 5), near(10, 5), near(8, 4), near(8, 4), (leftDeg, rightDeg, upDeg, downDeg) => {
        const range: RangeDeg = { leftDeg, rightDeg, upDeg, downDeg };
        expect(recommendedLevelFor(range)).toBe(oracleLevel(range));
      }),
      { numRuns: 200 },
    );
  });
});

// ---- Property C2 ---------------------------------------------------------------------------------------------

const neutralArb = fc.record({
  rest: fc.record({ yawDeg: deg(-20, 20), pitchDeg: deg(-15, 15), rollDeg: deg(-8, 8) }),
  noise: fc.integer({ min: 0, max: 6 }),
  settle: fc.integer({ min: 0, max: 40 }),
  drift: deg(3, 12),
});

/** The neutral step's poses: a drift to rest over `settle` samples, then rest, with an alternating noise. */
function neutralPoses(g: { rest: HeadPose; noise: number; settle: number; drift: number }): HeadPose[] {
  return Array.from({ length: g.settle + 26 }, (_, i) => {
    const coming = i < g.settle ? g.drift * (1 - i / g.settle) : 0;
    const n = (i % 2 === 0 ? g.noise : -g.noise) / 10;
    return { yawDeg: g.rest.yawDeg + coming + n, pitchDeg: g.rest.pitchDeg - n, rollDeg: g.rest.rollDeg + n };
  });
}

const streamArb = fc.record({
  // How long the patient takes to start: up to 6 s, past the start grace.
  delay: fc.integer({ min: 0, max: 120 }),
  // The plateaus come from three bands, so every Level comes up: anywhere, around the thresholds, and well past them.
  plateaus: fc.array(fc.record({
    samples: fc.integer({ min: 2, max: 20 }),
    value: fc.oneof(
      { weight: 1, arbitrary: deg(0, 30) },
      { weight: 1, arbitrary: deg(4, 12) },
      { weight: 2, arbitrary: deg(12, 30) },
    ),
  }), { minLength: 1, maxLength: 4 }),
  noise: fc.integer({ min: 0, max: 8 }),
  spikes: fc.array(fc.record({ at: fc.integer({ min: 0, max: 159 }), value: deg(20, 40) }), { maxLength: 2 }),
});

type Stream = { delay: number; plateaus: { samples: number; value: number }[]; noise: number; spikes: { at: number; value: number }[] };
type Attempt = { small: boolean; stream: Stream };
type Direction = { first: Attempt; second: Attempt; answer: 'repeat' | 'go-on' };
type Plan = { neutral: { rest: HeadPose; noise: number; settle: number; drift: number }; directions: Record<Dir, Direction> };

const attemptArb: fc.Arbitrary<Attempt> = fc.record({
  // A quarter of the attempts never pass their floor: the patient who cannot move that way.
  small: fc.oneof({ weight: 1, arbitrary: fc.constant(true) }, { weight: 3, arbitrary: fc.constant(false) }),
  stream: streamArb,
});
const directionArb: fc.Arbitrary<Direction> = fc.record({ first: attemptArb, second: attemptArb, answer: fc.constantFrom('repeat', 'go-on') });
const planArb: fc.Arbitrary<Plan> = fc.record({
  neutral: neutralArb,
  directions: fc.record({ right: directionArb, left: directionArb, up: directionArb, down: directionArb }),
});

/** One attempt's values: the delay at rest, the plateaus in turn, a tail holding the last, the tremor, the spikes. */
function attemptValues(attempt: Attempt, floor: number): number[] {
  const cap = attempt.small ? floor - 0.5 : Infinity;
  const body = attempt.stream.plateaus.flatMap((p) => Array.from({ length: p.samples }, () => Math.min(p.value, cap)));
  const tail = body[body.length - 1] ?? 0;
  return [...Array.from({ length: attempt.stream.delay }, () => 0), ...body, ...Array.from({ length: 80 }, () => tail)]
    .map((v, i) => v + (i % 2 === 0 ? attempt.stream.noise : -attempt.stream.noise) / 10)
    .map((v, i) => attempt.stream.spikes.find((s) => s.at === i)?.value ?? v);
}

type AttemptRecord = { dir: Dir; index: number; values: number[]; startMs: number; endMs: number | null; measured: number; tooSmall: boolean };

type Drive = {
  state: CalibrationState;
  /** The poses fed to the neutral step. */
  neutralSamples: { tMs: number; pose: HeadPose }[];
  /** Per attempt (`dir:0`, `dir:1`): the values fed, when it began, when it ended, what it recorded. */
  attempts: Record<string, AttemptRecord>;
};

/** Runs a plan through the reducer, the way the app would: a frame every DT, the nurse's answer when the repeat is offered. */
function drive(plan: Plan): Drive {
  const poses = neutralPoses(plan.neutral);
  let state = start();
  let tMs = DT;
  let current: AttemptRecord | null = null;
  const neutralSamples: Drive['neutralSamples'] = [];
  const attempts: Drive['attempts'] = {};

  // A direction attempt begins at `startMs`: its first sample comes one DT later.
  const begin = (dir: Dir, index: number, startMs: number) => {
    current = { dir, index, values: [], startMs, endMs: null, measured: 0, tooSmall: false };
    attempts[`${dir}:${index}`] = current;
  };
  const live = (): AttemptRecord => {
    if (current === null) throw new Error('no direction attempt is open');
    return current;
  };

  for (let tick = 0; tick < 4000 && state.phase !== 'done' && state.phase !== 'timed-out' && state.phase !== 'stopped'; tick++) {
    let sample: HeadPose;
    let value = 0;
    if (state.step === 'neutral') {
      sample = poses[Math.min(neutralSamples.length, poses.length - 1)] as HeadPose;
    } else {
      const dir = state.step as Dir;
      const attempt = live();
      const source = attempt.index === 0 ? plan.directions[dir].first : plan.directions[dir].second;
      const values = attemptValues(source, floorOf(dir));
      value = values[Math.min(attempt.values.length, values.length - 1)] as number;
      sample = poseForValue(dir, value, state.neutral as HeadPose);
      // The oracle reads the value back from the pose, as the reducer does: going through the pose rounds it (with a neutral
      // of -0.63, 0.7 - 0.1 comes back as a different double), and at the 0.5-degree growth rule or a floor that one ulp
      // moved the step's end by a frame (seeds 1403499204 and 955693320).
      value = calibrationValue(dir, sample, state.neutral as HeadPose);
    }
    const stepBefore = state.step;
    state = stepCalibration(state, { kind: 'pose', nowMs: tMs, pose: sample }, CFG);
    if (stepBefore === 'neutral') neutralSamples.push({ tMs, pose: sample });
    else live().values.push(value);

    if (state.step === 'neutral') {
      tMs += DT;
      continue;
    }
    if (stepBefore === 'neutral') {
      // The neutral was captured on this sample; the first direction begins now.
      begin(state.step as Dir, 0, tMs);
    } else if (state.phase !== 'measuring' || state.step !== stepBefore) {
      // The attempt ended on this sample.
      const done = live();
      done.endMs = tMs;
      done.measured = measuredOf(state.measured, stepBefore as Dir);
      done.tooSmall = state.phase === 'too-small';
      const answer = plan.directions[stepBefore as Dir].answer;
      if (state.phase === 'too-small') state = stepCalibration(state, { kind: answer, nowMs: tMs });
      // What follows is the repeat of the same step, or the next step, or nothing.
      if (state.phase === 'measuring') begin(state.step as Dir, state.step === stepBefore ? 1 : 0, tMs);
    }
    tMs += DT;
  }
  return { state, neutralSamples, attempts };
}

describe('Property C2: CAL-1a — calibration measures what the patient showed', () => {
  // 200 plans take 5 to 12 s while the whole suite runs, past vitest's 5 s default: the same limit as the coverage check below.
  it('LAY-2, SAF-1: over random pose streams with tremor, single-frame spikes and small directions, every step ends by plateau with the held extreme, and the result follows the floor and the Level rules', { timeout: 30_000 }, () => {
    fc.assert(
      fc.property(planArb, (plan) => {
        const driveResult = drive(plan);
        const { state, attempts } = driveResult;

        // The neutral (7.1): captured exactly when the rule says, as the window's median.
        const oracle = oracleNeutral(driveResult.neutralSamples);
        expect(oracle, 'the neutral is captured').not.toBeNull();
        expect(oracle?.endIndex, 'the neutral is captured on the last sample fed to it').toBe(driveResult.neutralSamples.length - 1);
        expect(state.neutral?.yawDeg).toBeCloseTo(oracle?.neutral.yawDeg as number, 9);
        expect(state.neutral?.pitchDeg).toBeCloseTo(oracle?.neutral.pitchDeg as number, 9);
        expect(state.neutral?.rollDeg).toBeCloseTo(oracle?.neutral.rollDeg as number, 9);

        // Every step ends by plateau, never by time (7.2, 7.3).
        expect(state.phase, 'the session runs to its result').toBe('done');

        for (const [key, record] of Object.entries(attempts)) {
          if (key === 'neutral') continue;
          const [dir] = key.split(':') as [Dir, string];
          const attemptIndex = Number(key.split(':')[1]);
          const expected = oracleStepEnd(record.values, record.startMs, record.startMs + DT);
          // The step ended on its last sample: no earlier (the rule would not have ended it), no later.
          expect(expected.endIndex, `${key} ends by plateau`).toBe(record.values.length - 1);
          expect(record.endMs, `${key} ended`).not.toBeNull();
          // The recorded extreme is the held one.
          expect(record.measured, `${key} recorded`).toBeCloseTo(expected.value, 9);
          // ...a value the pose held for 500 ms, and no higher value was held that long.
          if (expected.value > 0) expect(hasStretch(record.values, expected.value - 1e-9, CFG.holdMs / DT + 1), `${key} held`).toBe(true);
          expect(hasStretch(record.values, expected.value + 1e-9, CFG.holdMs / DT + 1), `${key} held no higher value`).toBe(false);
          // The repeat is offered exactly when a first attempt measures below the floor (7.4).
          expect(record.tooSmall, `${key} too small`).toBe(attemptIndex === 0 && expected.value < floorOf(dir));
        }

        // The result (7.4, 7.5, 8.1).
        const result = state.result;
        expect(result).not.toBeNull();
        for (const dir of DIRS) {
          const lastAttempt = attempts[`${dir}:1`] ?? attempts[`${dir}:0`];
          expect(measuredOf(result?.measured as RangeDeg, dir), `${dir} measured`).toBeCloseTo(lastAttempt?.measured as number, 9);
          expect(measuredOf(result?.range as RangeDeg, dir), `${dir} range`).toBeCloseTo(Math.max(lastAttempt?.measured as number, floorOf(dir)), 9);
          expect((result?.floorApplied as Record<string, boolean>)[`${dir}Deg`], `${dir} floor`).toBe((lastAttempt?.measured as number) < floorOf(dir));
        }
        expect(result?.recommendedLevel).toBe(oracleLevel(result?.range as RangeDeg));
        expect(result?.neutral?.yawDeg).toBeCloseTo(oracle?.neutral.yawDeg as number, 9);
      }),
      { numRuns: 200 },
    );
  });

  // The 600 generated plans take about 6 s — past vitest's 5 s default per test — so the test carries its own,
  // larger limit (a slower machine must not turn a coverage check into a timeout).
  it('LAY-2: the generator reaches repeats, floor-takings, ignored spikes and every Level (the property is not vacuous)', { timeout: 30_000 }, () => {
    let repeats = 0;
    let repeatsPassed = 0;
    let floors = 0;
    let spikesIgnored = 0;
    let settling = 0;
    const levels: Record<1 | 2 | 3, number> = { 1: 0, 2: 0, 3: 0 };
    fc.assert(
      fc.property(planArb, (plan) => {
        const { state, attempts } = drive(plan);
        if (plan.neutral.settle > 0) settling += 1;
        for (const [key, record] of Object.entries(attempts)) {
          if (key === 'neutral') continue;
          const [dir] = key.split(':') as [Dir, string];
          const source = key.endsWith(':1') ? plan.directions[dir].second : plan.directions[dir].first;
          if (record.tooSmall) repeats += 1;
          if (record.endMs !== null && !record.tooSmall && key.endsWith(':1') && record.measured >= floorOf(dir)) repeatsPassed += 1;
          for (const spike of source.stream.spikes) {
            if (spike.at < record.values.length && spike.value > record.measured + 0.5) spikesIgnored += 1;
          }
        }
        if (state.result) {
          for (const flag of Object.values(state.result.floorApplied)) if (flag) floors += 1;
          levels[state.result.recommendedLevel] += 1;
        }
      }),
      // 600 runs, not 400: Level 2's window (at least half the Default_Range, below it) is a narrow slice of the
      // generator's space, and a 400-run seed once landed 12 of them against a threshold of 15 (rare seed, caught
      // and recorded in docs/evidence/counterexamples.md). 600 runs plus a threshold well under the observed floor
      // keeps the non-vacuity meaning without riding the tail of the count's own distribution.
      { numRuns: 600 },
    );
    const counts = { repeats, repeatsPassed, floors, spikesIgnored, settling, levels };
    expect(repeats, JSON.stringify(counts)).toBeGreaterThan(450);
    expect(repeatsPassed, JSON.stringify(counts)).toBeGreaterThan(90);
    expect(floors, JSON.stringify(counts)).toBeGreaterThan(300);
    expect(spikesIgnored, JSON.stringify(counts)).toBeGreaterThan(450);
    expect(settling, JSON.stringify(counts)).toBeGreaterThan(220);
    expect(levels[1], JSON.stringify(counts)).toBeGreaterThan(150);
    expect(levels[2], JSON.stringify(counts)).toBeGreaterThan(8);
    expect(levels[3], JSON.stringify(counts)).toBeGreaterThan(30);
  });
});
