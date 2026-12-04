// Feature: first-slice, Property 10: SAF-8a — one pause message by priority, every pause logged
//
// SAF-8 / Requirements 3.8, 8.5, 8.6, 8.10, 8.12, 15.3, 18.6 (task 10.5, this file's half: the log part). Over
// generated timelines that turn each Pause_Reason on and off at random times, screen-hidden and Head_Held_Rolled
// included, the Session_Log holds a pause-start and a pause-end with its time for every change, and no other pause
// entry. Nothing is missing and nothing is invented.
//
// The oracle is built from the generated timeline, not from the engine: the flag reasons come straight from the
// timeline, and the pose reasons come from the samples' own timing (no pose for more than 500 ms, pitch below range,
// and a roll held at the engine's heldRollDeg or more for its heldRollMs or more). The engine's events, passed through recordEngineEvent, must give
// the same transitions on each tick.
//
// Pure: no DOM, no clock. Imports only src/selection/, src/pointer/, src/tracking/ and this folder's log.ts, so it
// stays inside the one-way chain. fast-check runs 200 times and prints the seed on failure. Counterexamples are
// fixed in code and recorded in docs/evidence/counterexamples.md, with a named regression test beside this property.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { PointerSample } from '../pointer/sample.ts';
import { DEFAULT_DWELL_MS, initialEngineState, step, TUNED_ENGINE } from '../selection/engine.ts';
import type { ActiveTarget, EngineConfig, EngineEnv, EngineState, PauseReason } from '../selection/types.ts';
import type { HeadPose } from '../tracking/pose.ts';
import { emptyLog, entriesOfKind, recordEngineEvent, type SessionLog } from './log.ts';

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

// One sample per tick, with the pause set the timeline implies on that tick.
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

      ticks.push({ sample: { tMs: t, position: SPOTS[seg.spot], pose, source: 'demo' }, env, expected });
      t += TICK_MS;
    }
  }
  return ticks;
}

type Transition = { tMs: number; kind: 'pause-start' | 'pause-end'; about: string };

// The changes between each tick's pause set and the one before, from the oracle.
function expectedTransitions(ticks: readonly Tick[]): Transition[] {
  const out: Transition[] = [];
  let prev = new Set<PauseReason>();
  for (const tick of ticks) {
    const tMs = tick.sample.tMs;
    for (const r of prev) if (!tick.expected.has(r)) out.push({ tMs, kind: 'pause-end', about: r });
    for (const r of tick.expected) if (!prev.has(r)) out.push({ tMs, kind: 'pause-start', about: r });
    prev = tick.expected;
  }
  return out;
}

// The pause entries of a log, in the same shape as the oracle's transitions.
function pauseEntries(log: SessionLog): Transition[] {
  return [...entriesOfKind(log, 'pause-start'), ...entriesOfKind(log, 'pause-end')].map((e) => ({
    tMs: e.tMs,
    kind: e.kind as 'pause-start' | 'pause-end',
    about: e.about,
  }));
}

const byKey = (a: Transition, b: Transition): number =>
  a.tMs - b.tMs || a.kind.localeCompare(b.kind) || a.about.localeCompare(b.about);

describe('Property 10: SAF-8a — one pause message by priority, every pause logged', () => {
  it('SAF-8a: over random pause timelines, the Session_Log holds a pause-start and a pause-end with its time for every change, screen-hidden and Head_Held_Rolled included', () => {
    fc.assert(
      fc.property(timelineArb, (segments) => {
        const ticks = buildTicks(segments);
        let state: EngineState = initialEngineState();
        let log: SessionLog = emptyLog();
        for (const tick of ticks) {
          const r = step(state, tick.sample, ACTIVE, config, tick.env);
          state = r.state;
          for (const event of r.events) log = recordEngineEvent(log, event);
        }
        const logged = pauseEntries(log).sort(byKey);
        const expected = expectedTransitions(ticks).sort(byKey);
        expect(logged).toEqual(expected);
      }),
      { numRuns: 200 },
    );
  });

  it('SAF-8a: the sampled timelines are not vacuous: they include screen-hidden and Head_Held_Rolled changes, and some have no change at all', () => {
    const samples = fc.sample(timelineArb, { seed: 1008, numRuns: 200 });
    let hiddenChanges = 0;
    let rolledChanges = 0;
    let emptyTimelines = 0;
    for (const segments of samples) {
      const transitions = expectedTransitions(buildTicks(segments));
      if (transitions.length === 0) emptyTimelines += 1;
      if (transitions.some((t) => t.about === 'screen-hidden')) hiddenChanges += 1;
      if (transitions.some((t) => t.about === 'head-held-rolled')) rolledChanges += 1;
    }
    expect(hiddenChanges).toBeGreaterThan(0);
    expect(rolledChanges).toBeGreaterThan(0);
    expect(emptyTimelines).toBeLessThan(samples.length);
  });
});
