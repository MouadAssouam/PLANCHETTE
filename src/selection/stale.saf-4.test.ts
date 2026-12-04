// Feature: camera-calibration, Property C5: SAF-4b — stale input holds the charge
//
// Requirement 18 (the ICU nurse's SHOULD 11): when the newest head pose is older than two measured input intervals, the
// engine holds the Charge without growing it (18.1); the Face_Out_Of_View gap is the larger of 500 ms and two input
// intervals (18.2); the rule holds for the mouse too, so a stalled mouse cannot select from a frozen position (18.4).
// SAF-4 and SAF-6: a charge may only grow on fresh input, so nothing is ever selected from where the head used to be.
//
// Rule tests at the boundaries, then a property over random samples against a plain restatement of the freshness rule.
// fast-check runs 200 times and prints the seed on failure. Counterexamples become named regressions and a row in
// docs/evidence/counterexamples.md. Pure: no DOM, no clock. Imports selection/ and pointer/ only, with its own
// rectangles, so it stays inside the one-way chain.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { PointerSample } from '../pointer/sample.ts';
import { DEFAULT_DWELL_MS, FRAME_INTERVALS_FRESH, initialEngineState, step, TUNED_ENGINE } from './engine.ts';
import type { ActiveTarget, EngineConfig, EngineEnv, EngineEvent, EngineState } from './types.ts';

const REST: EngineConfig['restZone'] = { x: 66, y: 37, w: 28, h: 26 };

function configWith(dwellMs: number): EngineConfig {
  return { ...TUNED_ENGINE, dwellMs, restZone: REST };
}

const ENV: EngineEnv = {
  tabHidden: false, narrowScreen: false, pausedForCare: false, careEndsAtMs: null, hasInput: true, soundUnlocked: true,
};

const ACTIVE: ActiveTarget[] = [
  { id: 'yes', rect: { x: 39, y: 37, w: 25, h: 26 }, chargeable: true },
  { id: 'no', rect: { x: 96, y: 37, w: 25, h: 26 }, chargeable: true },
];

const ON_YES = { x: 51, y: 50 };
const HEAD = { yawDeg: 0, pitchDeg: 0, rollDeg: 0 };

type Fresh = { poseAgeMs?: number | null; inputIntervalMs?: number | null };

function camera(tMs: number, fresh: Fresh, position = ON_YES): PointerSample {
  return { tMs, position, pose: HEAD, source: 'camera', ...fresh };
}

function mouse(tMs: number, fresh: Fresh, position = ON_YES): PointerSample {
  return { tMs, position, pose: null, source: 'mouse', ...fresh };
}

function run(
  samples: readonly PointerSample[],
  start: EngineState = initialEngineState(),
  config: EngineConfig = configWith(DEFAULT_DWELL_MS),
): { state: EngineState; events: EngineEvent[] } {
  let state = start;
  const events: EngineEvent[] = [];
  for (const sample of samples) {
    const r = step(state, sample, ACTIVE, config, ENV);
    state = r.state;
    events.push(...r.events);
  }
  return { state, events };
}

/** The stale line and the face gap for an input interval, as Requirement 18 states them. */
const staleAfterMs = (intervalMs: number) => FRAME_INTERVALS_FRESH * intervalMs;
const gapMs = (intervalMs: number) => Math.max(TUNED_ENGINE.faceGapMs, staleAfterMs(intervalMs));

describe('stale input: the rule at its boundaries (Requirement 18)', () => {
  const SLOW = 60_000;   // a dwell long enough that nothing is selected inside a test

  it('SAF-4, 18.1: a pose aged up to two intervals charges normally; one older is held, not grown and not reset', () => {
    const fresh = { inputIntervalMs: 33, poseAgeMs: 0 };
    const before = run([camera(0, fresh), camera(33, fresh), camera(66, fresh)], initialEngineState(), configWith(SLOW)).state;
    expect(before.chargingId).toBe('yes');
    expect(before.charge).toBeCloseTo(66 / SLOW, 12);

    // Aged exactly two intervals (66 ms): still fresh.
    const atLine = run([camera(99, { inputIntervalMs: 33, poseAgeMs: 66 })], before, configWith(SLOW)).state;
    expect(atLine.charge).toBeCloseTo(99 / SLOW, 12);
    expect(atLine.pauses.size).toBe(0);

    // Aged just over two intervals: the charge holds where it was.
    const held = run([camera(132, { inputIntervalMs: 33, poseAgeMs: 67 })], before, configWith(SLOW)).state;
    expect(held.chargingId).toBe('yes');
    expect(held.charge).toBeCloseTo(66 / SLOW, 12);
    expect(held.pauses.size).toBe(0);

    const heldLonger = run(
      [camera(165, { inputIntervalMs: 33, poseAgeMs: 100 }), camera(198, { inputIntervalMs: 33, poseAgeMs: 150 })],
      held,
      configWith(SLOW),
    ).state;
    expect(heldLonger.charge).toBeCloseTo(66 / SLOW, 12);
  });

  it('SAF-5, 18.2: a pose older than the Face_Out_Of_View gap is no pose: the pause starts and the Charge is zero', () => {
    const before = run([camera(0, { inputIntervalMs: 33 }), camera(33, { inputIntervalMs: 33 })], initialEngineState(), configWith(SLOW)).state;
    // Aged exactly the gap (500 ms): held, not yet lost.
    const atGap = run([camera(66, { inputIntervalMs: 33, poseAgeMs: 500 })], before, configWith(SLOW)).state;
    expect(atGap.pauses.has('face-out-of-view')).toBe(false);
    // Aged just over it: the pause starts on this tick, without waiting another 500 ms.
    const lost = run([camera(99, { inputIntervalMs: 33, poseAgeMs: 501 })], before, configWith(SLOW));
    expect(lost.state.pauses.has('face-out-of-view')).toBe(true);
    expect(lost.state.charge).toBe(0);
    expect(lost.events).toEqual([{ kind: 'pause-start', reason: 'face-out-of-view', tMs: 99 }]);
  });

  it('SAF-5, 18.2: the gap is the larger of 500 ms and two intervals, so a slow camera keeps its pose longer', () => {
    const slowCam = { inputIntervalMs: 400 };
    const before = run([camera(0, slowCam), camera(400, slowCam)], initialEngineState(), configWith(SLOW)).state;
    expect(gapMs(400)).toBe(800);
    // A 700 ms-old pose would be lost on a fast camera (gap 500 ms); here it is still fresh, so the charge grows.
    const fresh = run([camera(800, { inputIntervalMs: 400, poseAgeMs: 700 })], before, configWith(SLOW)).state;
    expect(fresh.pauses.has('face-out-of-view')).toBe(false);
    expect(fresh.charge).toBeCloseTo(800 / SLOW, 12);
    const lost = run([camera(800, { inputIntervalMs: 400, poseAgeMs: 801 })], before, configWith(SLOW)).state;
    expect(lost.pauses.has('face-out-of-view')).toBe(true);
  });

  it('SAF-4, 18.1: one tick counts at most two input intervals, so a stalled loop cannot complete a dwell in one step', () => {
    // The loop stalls for two seconds with the pointer on YES and a dwell of one second.
    const stalled = run([camera(0, { inputIntervalMs: 33 }), camera(2000, { inputIntervalMs: 33 })], initialEngineState(), configWith(1000));
    expect(stalled.events).toEqual([]);
    expect(stalled.state.charge).toBeCloseTo(66 / 1000, 12);
    // A sample with no interval, as in first-slice, still counts the whole gap (7.2).
    const uncapped = run([mouse(0, {}), mouse(2000, {})], initialEngineState(), configWith(1000));
    expect(uncapped.events).toEqual([{ kind: 'selection', id: 'yes', tMs: 2000 }]);
  });

  it('SAF-4, 18.4: the rule holds for the mouse: a stalled main thread cannot select from a frozen position', () => {
    const before = run([mouse(0, { inputIntervalMs: 16 }), mouse(16, { inputIntervalMs: 16 })], initialEngineState(), configWith(50)).state;
    expect(before.charge).toBeCloseTo(16 / 50, 12);
    const afterStall = run([mouse(5000, { inputIntervalMs: 16 })], before, configWith(50));
    expect(afterStall.events).toEqual([]);
    expect(afterStall.state.charge).toBeCloseTo((16 + 32) / 50, 12);
  });

  it('SAF-4, 18.1: a pose that is always stale never completes a dwell, however long', () => {
    const samples = Array.from({ length: 600 }, (_, i) => camera(i * 50, { inputIntervalMs: 33, poseAgeMs: 300 }));
    const r = run(samples, initialEngineState(), configWith(DEFAULT_DWELL_MS));
    expect(r.events).toEqual([]);
    expect(r.state.charge).toBe(0);
  });

  it('SAF-5: a camera that stops sending poses is lost at the gap and found again when a fresh pose arrives', () => {
    const before = run([camera(0, { inputIntervalMs: 33 }), camera(33, { inputIntervalMs: 33 })], initialEngineState(), configWith(SLOW)).state;
    const lost = run([camera(99, { inputIntervalMs: 33, poseAgeMs: 501 })], before, configWith(SLOW)).state;
    expect(lost.pauses.has('face-out-of-view')).toBe(true);
    // Still lost, frame after frame: one pause, not many.
    const stillLost = run([camera(132, { inputIntervalMs: 33, poseAgeMs: 534 }), camera(165, { inputIntervalMs: 33, poseAgeMs: 567 })], lost, configWith(SLOW));
    expect(stillLost.events).toEqual([]);
    expect(stillLost.state.pauses.has('face-out-of-view')).toBe(true);
    // A fresh pose: the pause ends, and Re_Arm follows as after every pause.
    const back = run([camera(198, { inputIntervalMs: 33, poseAgeMs: 0 })], stillLost.state, configWith(SLOW));
    expect(back.events).toEqual([{ kind: 'pause-end', reason: 'face-out-of-view', tMs: 198 }]);
    expect(back.state.reArming).toBe(true);
  });
});

// ---- The property ------------------------------------------------------------------------------------------

/** One tick of the generator: whether a fresh pose arrived on it, the measured interval, and the source. */
const stepArb: fc.Arbitrary<{ dtMs: number; poseArrives: boolean; inputIntervalMs: number | null; camera: boolean }> = fc.record({
  dtMs: fc.integer({ min: 16, max: 600 }),
  poseArrives: fc.oneof({ weight: 4, arbitrary: fc.constant(true) }, { weight: 1, arbitrary: fc.constant(false) }),
  inputIntervalMs: fc.option(fc.integer({ min: 8, max: 500 }), { nil: null, freq: 15 }),
  camera: fc.boolean(),
});

type GenStep = { dtMs: number; poseArrives: boolean; inputIntervalMs: number | null; camera: boolean };

/** The pose age of each generated tick. A pose's age only grows by the time between ticks, so it comes from when the newest pose arrived. */
function agesOf(steps: readonly GenStep[]): (number | null)[] {
  const ages: (number | null)[] = [];
  let tMs = 0;
  let lastPoseMs = 0;
  for (const { dtMs, poseArrives, camera } of steps) {
    // The first tick always carries a pose, as a session starts with one.
    if (camera && (poseArrives || tMs === 0)) lastPoseMs = tMs;
    tMs += dtMs;
    ages.push(camera ? tMs - lastPoseMs : null);
  }
  return ages;
}

describe('Property C5: SAF-4b — stale input holds the charge', () => {
  it('SAF-4b: over random samples with consistent pose ages and measured intervals, a stale pose holds the Charge, a lost pose pauses, and no tick counts more than two intervals', () => {
    fc.assert(
      fc.property(fc.array(stepArb, { maxLength: 80, size: 'medium' }), fc.integer({ min: 2000, max: 8000 }), (steps, dwellMs) => {
        const config = configWith(dwellMs);
        let state = initialEngineState();
        let tMs = 0;
        const ages = agesOf(steps);
        steps.forEach(({ dtMs, inputIntervalMs, camera: isCamera }, i) => {
          const dt = tMs === 0 ? 0 : dtMs;
          tMs += dtMs;
          const age = ages[i] ?? null;
          // The mouse has no pose, so it carries no pose age; only its input interval caps a tick.
          const sample: PointerSample = isCamera
            ? { tMs, position: ON_YES, pose: HEAD, source: 'camera', poseAgeMs: age, inputIntervalMs }
            : { tMs, position: ON_YES, pose: null, source: 'mouse', inputIntervalMs };
          const before = state;
          const r = step(state, sample, ACTIVE, config, ENV);
          state = r.state;

          // The oracle (18.1, 18.2), straight from the sample.
          const staleAfter = inputIntervalMs === null ? null : FRAME_INTERVALS_FRESH * inputIntervalMs;
          // The gap is never under 500 ms, even before two frames have been measured (18.2).
          const lost = age !== null && age > Math.max(TUNED_ENGINE.faceGapMs, staleAfter ?? 0);
          const hold = age !== null && staleAfter !== null && !lost && age > staleAfter;

          if (lost) {
            expect(state.pauses.has('face-out-of-view'), `lost pose at ${tMs}`).toBe(true);
            expect(state.charge, `charge after a lost pose at ${tMs}`).toBe(0);
            return;
          }
          if (hold) {
            // Held: the Charge is where it was, if the same Target was charging; never grown, never a Selection.
            expect(r.events.filter((e) => e.kind === 'selection'), `selection on a stale pose at ${tMs}`).toEqual([]);
            if (before.chargingId === 'yes' && state.chargingId === 'yes') {
              expect(state.charge, `charge on a stale pose at ${tMs}`).toBeCloseTo(before.charge, 12);
            }
            return;
          }
          // Fresh: a tick counts at most two intervals, and nothing is charged while a pause or Re_Arm holds.
          const credit = staleAfter === null ? dt : Math.min(dt, staleAfter);
          if (before.chargingId === 'yes' && state.chargingId === 'yes' && state.pauses.size === 0 && !state.reArming) {
            const grown = state.charge - before.charge;
            expect(grown, `growth at ${tMs}`).toBeGreaterThanOrEqual(credit / dwellMs - 1e-9);
            expect(grown, `growth at ${tMs}`).toBeLessThanOrEqual(credit / dwellMs + 1e-9);
          }
          expect(state.pauses.has('face-out-of-view'), `a fresh pose pauses at ${tMs}`).toBe(false);
        });
      }),
      { numRuns: 200 },
    );
  });

  it('SAF-4b: the generator reaches holds, losses and fresh growth (the property is not vacuous)', () => {
    let holds = 0;
    let losses = 0;
    let freshTicks = 0;
    fc.assert(
      fc.property(fc.array(stepArb, { maxLength: 80, size: 'medium' }), (steps) => {
        const ages = agesOf(steps);
        steps.forEach(({ inputIntervalMs }, i) => {
          const age = ages[i] ?? null;
          const staleAfter = inputIntervalMs === null ? null : FRAME_INTERVALS_FRESH * inputIntervalMs;
          if (age !== null && age > Math.max(TUNED_ENGINE.faceGapMs, staleAfter ?? 0)) losses += 1;
          else if (age !== null && staleAfter !== null && age > staleAfter) holds += 1;
          else freshTicks += 1;
        });
      }),
      { numRuns: 200 },
    );
    expect(holds).toBeGreaterThan(100);
    expect(losses).toBeGreaterThan(100);
    expect(freshTicks).toBeGreaterThan(500);
  });
});
