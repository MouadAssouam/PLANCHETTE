// Feature: camera-calibration, Property C4: SAF-2b2 — a parked head never completes an urgent flow
//
// Requirement 17 (the ICU nurse's blocker 3): while the pointer has stayed outside the Rest_Zone for PARKED_MS (8 s)
// without a Selection, no Urgent_Target and no Confirm_Target charges (17.1); when that park starts, an open
// Confirm_Offer closes as not confirmed and raises its Unconfirmed_Notice (17.2, Requirements 10.9, 10.11); the park
// ends when the pointer returns to the Rest_Zone and Re_Arm follows (17.3, 9.6); it holds in Mouse_Mode and for the
// demo pointer alike (17.4); non-urgent Targets keep charging (17.5); and a Selection restarts the clock (17.6).
//
// Rule tests at the boundaries, then a property over random pointer streams against a plain restatement of the clock.
// fast-check runs 200 times and prints the seed on failure. Counterexamples become named regressions and a row in
// docs/evidence/counterexamples.md. Pure: no DOM, no clock. Imports selection/ and pointer/ only, with its own
// rectangles, so it stays inside the one-way chain.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { PointerSample } from '../pointer/sample.ts';
import { DEFAULT_DWELL_MS, initialEngineState, PARKED_MS, step } from './engine.ts';
import { pointInRect } from './geometry.ts';
import type { ActiveTarget, EngineConfig, EngineEnv, EngineEvent, EngineState } from './types.ts';

const REST: EngineConfig['restZone'] = { x: 66, y: 37, w: 28, h: 26 };

function configWith(dwellMs: number): EngineConfig {
  return {
    dwellMs, restZone: REST,
    headDropDeg: 8, headDropWindowMs: 500, rollDeg: 10, rollWindowMs: 500,
    stillDeg: 2, stillWindowMs: 1000, faceGapMs: 500, belowRangeDeg: 3,
    heldRollDeg: 3, heldRollMs: 2000, reArmMs: 400, selectPulseMs: 1000,
  };
}

const ENV: EngineEnv = {
  tabHidden: false, narrowScreen: false, pausedForCare: false, careEndsAtMs: null, hasInput: true, soundUnlocked: true,
};

const URGENT: ActiveTarget[] = [
  { id: 'call', rect: { x: 2, y: 9, w: 44, h: 25 }, chargeable: true },
  { id: 'cant-breathe', rect: { x: 114, y: 9, w: 44, h: 25 }, chargeable: true },
  { id: 'confirm-call', rect: { x: 48, y: 9, w: 48, h: 25 }, chargeable: true },
  { id: 'confirm-cant-breathe', rect: { x: 48, y: 9, w: 64, h: 26 }, chargeable: true },
  { id: 'yes', rect: { x: 39, y: 37, w: 25, h: 26 }, chargeable: true },
  { id: 'no', rect: { x: 96, y: 37, w: 25, h: 26 }, chargeable: true },
];

type Position = { x: number; y: number } | null;
const ON_CALL: Position = { x: 24, y: 21 };
const ON_CB: Position = { x: 136, y: 21 };
const ON_CONFIRM_CALL: Position = { x: 60, y: 14 };
const ON_NO: Position = { x: 108, y: 50 };
const ON_YES: Position = { x: 51, y: 50 };
const IN_REST: Position = { x: 80, y: 50 };
const IN_GAP: Position = { x: 95, y: 20 };
const URGENT_IDS: readonly string[] = ['call', 'cant-breathe', 'confirm-call', 'confirm-cant-breathe'];

function mouse(tMs: number, position: Position): PointerSample {
  return { tMs, position, pose: null, source: 'mouse' };
}

function demo(tMs: number, position: Position): PointerSample {
  return { tMs, position, pose: { yawDeg: 0, pitchDeg: 0, rollDeg: 0 }, source: 'demo' };
}

function run(
  samples: readonly PointerSample[],
  start: EngineState = initialEngineState(),
  config: EngineConfig = configWith(DEFAULT_DWELL_MS),
): { state: EngineState; events: EngineEvent[] } {
  let state = start;
  const events: EngineEvent[] = [];
  for (const sample of samples) {
    const r = step(state, sample, URGENT, config, ENV);
    state = r.state;
    events.push(...r.events);
  }
  return { state, events };
}

/** Samples every `dtMs` from fromMs to toMs inclusive, all at one position. */
function hold(position: Position, fromMs: number, toMs: number, dtMs = 50, make = mouse): PointerSample[] {
  const out: PointerSample[] = [];
  for (let t = fromMs; t <= toMs; t += dtMs) out.push(make(t, position));
  return out;
}

const selections = (events: readonly EngineEvent[]) => events.filter((e) => e.kind === 'selection');
const SL = 60_000;   // a dwell long enough that nothing is selected inside a test

describe('Head_Parked: the rule at its boundaries (Requirement 17)', () => {
  it('SAF-2, 17.1: at 7999 ms outside the Rest_Zone CALL still charges; at 8000 ms its Charge is zero and it charges no more', () => {
    const before = run(hold(ON_CALL, 0, 7950), initialEngineState(), configWith(SL));
    expect(before.state.chargingId).toBe('call');
    expect(before.state.charge).toBeCloseTo(7950 / SL, 10);
    expect(before.state.parkedSinceMs).toBe(0);

    const at = run([mouse(7999, ON_CALL)], before.state, configWith(SL)).state;
    expect(at.chargingId).toBe('call');
    expect(at.charge).toBeCloseTo(7999 / SL, 10);

    const past = run([mouse(8000, ON_CALL)], before.state, configWith(SL)).state;
    expect(past.chargingId).toBeNull();
    expect(past.charge).toBe(0);
    // And it stays that way while the head stays parked.
    const later = run(hold(ON_CALL, 8050, 20_000), past, configWith(SL)).state;
    expect(later.chargingId).toBeNull();
    expect(later.charge).toBe(0);
  });

  it('SAF-2, 17.2: when the park starts, an open Confirm_Offer closes as not confirmed and raises exactly one notice', () => {
    const opened = run(hold(ON_CALL, 0, 1500));   // CALL is selected at 1500 ms; the offer opens.
    expect(opened.state.confirm).toEqual({ urgent: 'call', openedMs: 1500 });
    const before = run(hold(ON_CALL, 1550, 9450), opened.state);   // 7950 ms after the selection
    expect(before.state.confirm).toEqual({ urgent: 'call', openedMs: 1500 });
    expect(before.events.some((e) => e.kind === 'confirm-close')).toBe(false);

    const closed = run([mouse(9500, ON_CALL)], before.state);   // 8000 ms after the selection
    expect(closed.state.confirm).toBeNull();
    expect(closed.events).toEqual([
      { kind: 'confirm-close', urgent: 'call', confirmed: false, tMs: 9500 },
      { kind: 'unconfirmed', urgent: 'call', selectedMs: 1500 },
    ]);
    // Still parked: no second close, no second notice, and nothing urgent charges.
    const after = run(hold(ON_CALL, 9550, 12_000), closed.state);
    expect(after.events).toEqual([]);
    expect(after.state.unconfirmed).toEqual([{ urgent: 'call', selectedMs: 1500 }]);
    expect(after.state.chargingId).toBeNull();
  });

  it('SAF-2, 17.1: while parked, neither Confirm_Target charges, so a parked head cannot complete an urgent flow', () => {
    // The pointer sits on CALL with a dwell too long to select, for 9 s; then it moves onto the confirm target.
    const parked = run(hold(ON_CALL, 0, 9000), initialEngineState(), configWith(SL)).state;
    const onConfirm = run(hold(ON_CONFIRM_CALL, 9050, 15_000), parked, configWith(SL));
    expect(onConfirm.state.chargingId).toBeNull();
    expect(selections(onConfirm.events)).toEqual([]);
  });

  it('SAF-2, 17.3: the park ends when the pointer returns to the Rest_Zone, Re_Arm follows, and CALL charges again', () => {
    const parked = run(hold(ON_CALL, 0, 9000), initialEngineState(), configWith(SL)).state;
    // Back to the centre: the park ends and Re_Arm starts.
    const rest = run([mouse(9050, IN_REST)], parked).state;
    expect(rest.parkedSinceMs).toBeNull();
    expect(rest.reArming).toBe(true);
    expect(rest.restSinceMs).toBe(9050);
    // 400 ms of rest end Re_Arm.
    const rested = run(hold(IN_REST, 9100, 9450), rest).state;
    expect(rested.reArming).toBe(false);
    // CALL is chargeable again and is selected after one dwell.
    const again = run(hold(ON_CALL, 9500, 11_000), rested);
    expect(selections(again.events)).toEqual([{ kind: 'selection', id: 'call', tMs: 11_000 }]);
    expect(again.state.confirm).toEqual({ urgent: 'call', openedMs: 11_000 });
  });

  it('SAF-2, 17.3: a brief pass through the centre that never was a park does not start Re_Arm', () => {
    const out = run(hold(ON_CALL, 0, 1000), initialEngineState(), configWith(SL)).state;   // 1 s on CALL: not parked
    const rest = run([mouse(1050, IN_REST)], out).state;
    expect(rest.reArming).toBe(false);
    expect(rest.parkedSinceMs).toBeNull();
  });

  it('SAF-2, 17.4: the park holds in Mouse_Mode and for the demo pointer alike', () => {
    const mouseParked = run(hold(ON_CALL, 0, 9000), initialEngineState(), configWith(SL)).state;
    expect(mouseParked.chargingId).toBeNull();
    const demoParked = run(hold(ON_CALL, 0, 9000, 50, demo), initialEngineState(), configWith(SL)).state;
    expect(demoParked.chargingId).toBeNull();
    expect(demoParked.parkedSinceMs).toBe(0);
  });

  it('SAF-2, 17.5: non-urgent Targets keep charging while parked', () => {
    // NO with a dwell of 20 s selects at 20 s, long after the park began at 8 s.
    const onNo = run(hold(ON_NO, 0, 20_000), initialEngineState(), configWith(20_000));
    expect(selections(onNo.events)).toEqual([{ kind: 'selection', id: 'no', tMs: 20_000 }]);
    expect(onNo.state.unconfirmed).toEqual([]);
  });

  it('SAF-2, 17.6: a Selection restarts the park clock, so a head that keeps selecting is never parked', () => {
    // YES and NO alternate every 1.6 s for 20 s (each selects at 1.5 s), never resting; then CALL, which charges at once.
    const samples: PointerSample[] = [];
    let t = 0;
    for (let i = 0; i < 13; i++) {
      samples.push(...hold(i % 2 === 0 ? ON_NO : ON_YES, t, t + 1550));
      t += 1600;
    }
    const busy = run(samples);
    expect(selections(busy.events)).toHaveLength(13);
    const onCall = run(hold(ON_CALL, t, t + 1500), busy.state);
    expect(selections(onCall.events)).toEqual([{ kind: 'selection', id: 'call', tMs: t + 1500 }]);
  });

  it('SAF-2, 17.1: the park never opens an offer: an Urgent_Target reached 8 s after the pointer left the Rest_Zone cannot charge', () => {
    // The pointer sits in a gap (outside the Rest_Zone, on no Target) for 8 s, then lands on CAN'T BREATHE.
    const parked = run(hold(IN_GAP, 0, 8000)).state;
    const onCb = run(hold(ON_CB, 8050, 14_000), parked);
    expect(onCb.state.chargingId).toBeNull();
    expect(selections(onCb.events)).toEqual([]);
    expect(onCb.state.confirm).toBeNull();
  });

  it('SAF-2, 17: the park adds no Pause and no message: it narrows the urgent flow only', () => {
    const parked = run(hold(ON_CALL, 0, 12_000), initialEngineState(), configWith(SL));
    expect(parked.state.pauses.size).toBe(0);
    expect(parked.events).toEqual([]);
  });
});

// ---- The property ------------------------------------------------------------------------------------------

const pointArb: fc.Arbitrary<Position> = fc.oneof(
  { weight: 6, arbitrary: fc.constantFrom<Position>(ON_CALL, ON_CB, ON_CONFIRM_CALL, ON_NO, ON_YES, IN_GAP) },
  { weight: 1, arbitrary: fc.constantFrom<Position>(IN_REST, null) },
  { weight: 1, arbitrary: fc.record({ x: fc.double({ min: 0, max: 160, noNaN: true }), y: fc.double({ min: 0, max: 100, noNaN: true }) }) },
);

type Step = { dtMs: number; sample: Omit<PointerSample, 'tMs'> };

const stepArb: fc.Arbitrary<Step> = fc.record({
  dtMs: fc.integer({ min: 300, max: 1500 }),
  position: pointArb,
  demo: fc.boolean(),
}).map(({ dtMs, position, demo: isDemo }): Step => ({
  dtMs,
  sample: isDemo
    ? { position, pose: { yawDeg: 0, pitchDeg: 0, rollDeg: 0 }, source: 'demo' }
    : { position, pose: null, source: 'mouse' },
}));

function inRest(position: Position): boolean {
  // The engine's own test, so the oracle and the engine agree on the edges.
  return position !== null && pointInRect(position.x, position.y, REST);
}

/** The oracle's park clock over a stream: for each tick, whether the head was parked. */
function parkedTicksOf(steps: readonly Step[], selectionTimes: ReadonlySet<number>): boolean[] {
  const out: boolean[] = [];
  let since: number | null = null;
  let tMs = 0;
  for (const { dtMs, sample } of steps) {
    tMs += dtMs;
    const rest = inRest(sample.position);
    if (rest) since = null;
    else if (since === null) since = tMs;
    out.push(!rest && since !== null && tMs - since >= PARKED_MS);
    if (selectionTimes.has(tMs)) since = tMs;   // 17.6: a Selection restarts the clock
  }
  return out;
}

describe('Property C4: SAF-2b2 — a parked head never completes an urgent flow', () => {
  it('SAF-2b2: over random pointer streams, no urgent or confirm Target charges while the head is parked, no offer outlives a park, and every notice belongs to an offer', () => {
    fc.assert(
      fc.property(fc.array(stepArb, { maxLength: 60, size: 'medium' }), fc.integer({ min: 1500, max: 4000 }), (steps, dwellMs) => {
        const config = configWith(dwellMs);
        let state = initialEngineState();
        const selectionTimes = new Set<number>();
        let offersOpened = 0;
        let noticesRaised = 0;
        let confirms = 0;
        let tMs = 0;
        // A first pass collects the Selection times for the oracle's clock; the engine is deterministic, so the second
        // pass sees exactly the same stream.
        {
          let walk = initialEngineState();
          for (const { dtMs, sample } of steps) {
            tMs += dtMs;
            const r = step(walk, { tMs, ...sample }, URGENT, config, ENV);
            walk = r.state;
            for (const e of r.events) if (e.kind === 'selection') selectionTimes.add(tMs);
          }
        }
        const parked = parkedTicksOf(steps, selectionTimes);
        tMs = 0;
        steps.forEach(({ dtMs, sample }, i) => {
          tMs += dtMs;
          const wasOpen = state.confirm !== null;
          const r = step(state, { tMs, ...sample }, URGENT, config, ENV);
          state = r.state;
          const isParked = parked[i] ?? false;

          if (isParked) {
            // 17.1: nothing urgent or confirm charges, and no urgent Target is selected.
            expect(URGENT_IDS.includes(state.chargingId ?? ''), `charging ${state.chargingId} while parked at ${tMs}`).toBe(false);
            expect(
              r.events.filter((e) => e.kind === 'selection' && URGENT_IDS.includes(e.id)),
              `urgent selection while parked at ${tMs}`,
            ).toEqual([]);
            // 17.2: no offer is open once a parked tick is done.
            expect(state.confirm, `offer open while parked at ${tMs}`).toBeNull();
          }
          // An offer that closed on this tick left a trace: confirmed, or closed as not confirmed.
          if (wasOpen && state.confirm === null) {
            const closed = r.events.find((e) => e.kind === 'confirm-close');
            expect(closed, `the offer vanished without an event at ${tMs}`).toBeDefined();
          }
          for (const e of r.events) {
            if (e.kind === 'confirm-open') offersOpened += 1;
            if (e.kind === 'unconfirmed') noticesRaised += 1;
            if (e.kind === 'confirm-close' && e.confirmed) confirms += 1;
          }
          // Every notice and every confirm belongs to an offer that opened: none is invented, none is lost.
          expect(noticesRaised + confirms, `notices and confirms vs offers at ${tMs}`).toBeLessThanOrEqual(offersOpened);
        });
      }),
      { numRuns: 200 },
    );
  });

  it('SAF-2b2: the generator reaches parks with an urgent Target under the pointer (the property is not vacuous)', () => {
    let parkedTicks = 0;
    let parkedOnUrgent = 0;
    fc.assert(
      fc.property(fc.array(stepArb, { maxLength: 60, size: 'medium' }), (steps) => {
        const parked = parkedTicksOf(steps, new Set());
        steps.forEach(({ sample }, i) => {
          if (parked[i] !== true) return;
          parkedTicks += 1;
          const onUrgent = URGENT.some((t) => sample.position !== null && pointInRect(sample.position.x, sample.position.y, t.rect));
          if (onUrgent) parkedOnUrgent += 1;
        });
      }),
      { numRuns: 200 },
    );
    expect(parkedTicks).toBeGreaterThan(200);
    expect(parkedOnUrgent).toBeGreaterThan(100);
  });
});
