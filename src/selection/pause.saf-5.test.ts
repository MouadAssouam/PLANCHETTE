// Feature: first-slice, Property 7: SAF-5a — a pause clears the charge and blocks selection
//
// Requirements 8.1, 8.2, 8.3, 8.12, 8.13, 5.12, 23.9. Over generated timelines that turn each Pause_Reason on and
// off at random times, Head_Held_Rolled included, laid over a pointer path that would otherwise select: the Charge is
// zero at every pause-start, and no Selection happens while any Pause holds.
//
// The oracle is built from the generated timeline, not from the engine: the flag reasons come straight from the
// timeline, and the pose reasons come from the samples' own timing (no pose for more than 500 ms, pitch below range,
// and a roll held at the engine's heldRollDeg or more for its heldRollMs or more). The engine's pause set must equal that oracle on every tick.
//
// Pure: no DOM, no clock. Imports only src/selection/ and src/pointer/ and src/tracking/ types, so it stays inside the
// one-way chain. It imports nothing from board/ and uses its own rectangles. fast-check runs 200 times and prints the
// seed on failure (project rule). Counterexamples are fixed in code and recorded in docs/evidence/counterexamples.md.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { PointerSample } from '../pointer/sample.ts';
import type { HeadPose } from '../tracking/pose.ts';
import { DEFAULT_DWELL_MS, initialEngineState, step, TUNED_ENGINE } from './engine.ts';
import type { ActiveTarget, EngineConfig, EngineEnv, EngineState, PauseReason } from './types.ts';

// The engine's own TUNE values, written out here so the test reads its own rectangles and constants.
const config: EngineConfig = {
  dwellMs: DEFAULT_DWELL_MS,
  restZone: { x: 66, y: 37, w: 28, h: 26 },
  headDropDeg: 8, headDropWindowMs: 500,
  rollDeg: 10, rollWindowMs: 500,
  stillDeg: 2, stillWindowMs: 1000,
  faceGapMs: 500,
  belowRangeDeg: 3,
  // The roll gate and the held-roll pause at the engine's own TUNE values (task 11.9), so the property checks the shipped threshold.
  heldRollDeg: TUNED_ENGINE.heldRollDeg, heldRollMs: TUNED_ENGINE.heldRollMs,
  reArmMs: 400,
  selectPulseMs: 1000,
};

// Two chargeable Targets outside the Rest_Zone. A pointer that stays on one of them would select after 1500 ms.
const CALL: ActiveTarget = { id: 'call', rect: { x: 2, y: 9, w: 44, h: 25 }, chargeable: true };
const NO: ActiveTarget = { id: 'no', rect: { x: 96, y: 37, w: 25, h: 26 }, chargeable: true };
const ACTIVE: readonly ActiveTarget[] = [CALL, NO];
const SPOTS = [{ x: 20, y: 20 }, { x: 110, y: 50 }] as const;

const TICK_MS = 50;
const UPRIGHT: HeadPose = { yawDeg: 0, pitchDeg: 0, rollDeg: 0 };

// Bit flags for the four reasons the environment sets: 1 screen hidden, 2 screen too narrow, 4 no input, 8 care.
type PoseMode = 'ok' | 'noPose' | 'below' | 'rolled';
type Segment = { flags: number; pose: PoseMode; spot: 0 | 1; ticks: number };

const segmentArb: fc.Arbitrary<Segment> = fc.record({
  flags: fc.integer({ min: 0, max: 15 }),
  pose: fc.constantFrom<PoseMode>('ok', 'noPose', 'below', 'rolled'),
  spot: fc.constantFrom<0 | 1>(0, 1),
  // Up to 60 ticks of 50 ms, so a segment can run past 500 ms (face loss) and 2 s (a held roll).
  ticks: fc.integer({ min: 1, max: 60 }),
});
const timelineArb = fc.array(segmentArb, { minLength: 1, maxLength: 30 });

type Tick = { sample: PointerSample; env: EngineEnv; expected: Set<PauseReason> };

// Turns the segments into one sample per tick, with the expected pause set for each tick.
function buildTicks(segments: readonly Segment[]): Tick[] {
  const ticks: Tick[] = [];
  let t = 0;
  let noPoseStart: number | null = null;
  let rollStart: number | null = null;
  for (const seg of segments) {
    for (let k = 0; k < seg.ticks; k++) {
      const pose: HeadPose | null =
        seg.pose === 'noPose' ? null
          : seg.pose === 'below' ? { yawDeg: 0, pitchDeg: -15, rollDeg: 0 }
            : seg.pose === 'rolled' ? { yawDeg: 0, pitchDeg: 0, rollDeg: 12 }
              : UPRIGHT;
      noPoseStart = seg.pose === 'noPose' ? (noPoseStart ?? t) : null;
      rollStart = seg.pose === 'rolled' ? (rollStart ?? t) : null;

      const env: EngineEnv = {
        tabHidden: (seg.flags & 1) !== 0,
        narrowScreen: (seg.flags & 2) !== 0,
        hasInput: (seg.flags & 4) === 0,
        pausedForCare: (seg.flags & 8) !== 0,
        careEndsAtMs: null,
        soundUnlocked: true,
      };

      const expected = new Set<PauseReason>();
      if (env.tabHidden) expected.add('screen-hidden');
      if (env.narrowScreen) expected.add('screen-too-narrow');
      if (!env.hasInput) expected.add('no-input');
      if (env.pausedForCare) expected.add('paused-for-care');
      if (noPoseStart !== null && t - noPoseStart > 500) expected.add('face-out-of-view');
      if (seg.pose === 'below') expected.add('head-below-range');
      if (rollStart !== null && t - rollStart >= config.heldRollMs) expected.add('head-held-rolled');

      ticks.push({
        sample: { tMs: t, position: SPOTS[seg.spot], pose, source: 'demo' },
        env,
        expected,
      });
      t += TICK_MS;
    }
  }
  return ticks;
}

describe('Property 7: SAF-5a — a pause clears the charge and blocks selection', () => {
  it('SAF-5a: over random pause timelines on a selecting pointer path, the Charge is zero at every pause-start and nothing is selected while a pause holds', () => {
    fc.assert(
      fc.property(timelineArb, (segments) => {
        const ticks = buildTicks(segments);
        let state: EngineState = initialEngineState();
        for (const tick of ticks) {
          const r = step(state, tick.sample, ACTIVE, config, tick.env);
          const holding = [...r.state.pauses].sort();
          const expected = [...tick.expected].sort();
          // The engine's pause set equals the oracle's on every tick.
          expect(holding).toEqual(expected);

          // Charge is zero at every pause-start.
          if (r.events.some((e) => e.kind === 'pause-start')) {
            expect(r.state.charge).toBe(0);
          }
          // No Selection happens while any Pause holds.
          if (r.state.pauses.size > 0) {
            expect(r.events.filter((e) => e.kind === 'selection')).toEqual([]);
          }
          state = r.state;
        }
      }),
      { numRuns: 200 },
    );
  });

  it('SAF-5a: the same pointer path does select when no pause holds, so the property is not vacuous', () => {
    // 40 ticks of 50 ms on CALL with no pause: the 1500 ms dwell completes and one Selection fires.
    const segments: Segment[] = [{ flags: 0, pose: 'ok', spot: 0, ticks: 40 }];
    const ticks = buildTicks(segments);
    let state: EngineState = initialEngineState();
    const selected: string[] = [];
    for (const tick of ticks) {
      const r = step(state, tick.sample, ACTIVE, config, tick.env);
      for (const e of r.events) if (e.kind === 'selection') selected.push(e.id);
      state = r.state;
    }
    expect(selected).toEqual(['call']);
  });
});
