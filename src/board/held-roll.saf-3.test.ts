// Feature: first-slice, Property 32: SAF-3b — a slowly rolled head held to one side selects nothing
//
// For all rest-mode streams with slow rolls added, where each roll changes by less than the Sideways_Roll size
// (10 degrees) within any 500 ms, reaches at least the Head_Held_Rolled size (10 degrees) to either side, and starts and
// is held at random times, the Selection_Engine emits no selection and no speak event. The head-held-rolled Pause also
// holds from 2 s after the roll reached 10 degrees until the roll is back under 10 degrees (Requirements 8.12, 23.12;
// safety.md SAF-3).
//
// The streams come from the simulation runner (board/sim-runner.ts): all six Ghost_Profiles in rest mode, at every
// Level, with one slow roll added on top of each profile's own behaviour. The roll ramps at a rate between 1 and 19.5
// degrees per second, so it changes by less than 10 degrees in any 500 ms. The roll couples into yaw and pitch the
// same way the ghost simulator does during a roll doze (ROLL_TO_YAW and ROLL_TO_PITCH).
//
// The Pause check reads the engine's own pause set on every tick. It derives the expected pause from the observed
// roll: a run is a stretch of samples with a head pose and |roll| at 10 degrees or more, without a break. The pause
// must hold on each tick from 2 s into a run until the run ends, and must not hold at any other tick.
//
// Failing seeds: fast-check prints the seed and the shrunk input on failure. Add each failing case below as a named
// regression test, and record it in docs/evidence/counterexamples.md. The property is not weakened to make it pass.
//
// This file drives the runner, so it lives in src/board/. It imports sim/, pointer/, selection/ and board/ only.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DEFAULT_DWELL_MS, TUNED_ENGINE } from '../selection/engine.ts';
import type { Level } from '../selection/types.ts';
import { ROLL_TO_PITCH, ROLL_TO_YAW } from '../sim/ghost.ts';
import { GHOST_PROFILES } from '../sim/profiles.ts';
import type { HeadPose } from '../tracking/pose.ts';
import { REFERENCE_WIDTH_UNITS } from './layout.ts';
import { segmentSource, simulate } from './sim-runner.ts';
import type { PoseFrame, PoseSource, Segment, SimTick } from './sim-runner.ts';

// ---------------------------------------------------------------------------------------------------------------------
// Constants (the spec's definitions; the TUNE values are the engine's own, so this oracle follows them).
// ---------------------------------------------------------------------------------------------------------------------

/** Simulated length of one generated stream. */
const RUN_MS = 60_000;
/**
 * Head_Held_Rolled: the roll at this size or more, held for HELD_MS, starts the pause. The engine's TUNE value: 10°
 * until task 11.9, then 3° with the roll gate (design.md, "The roll gate").
 */
const HELD_ROLL_DEG = TUNED_ENGINE.heldRollDeg;
const HELD_MS = TUNED_ENGINE.heldRollMs;
/** The property's own size: every generated roll reaches at least 10° (Requirement 23.12), whatever the threshold is. */
const MIN_FINAL_DEG = 10;
const W = REFERENCE_WIDTH_UNITS;

// ---------------------------------------------------------------------------------------------------------------------
// The slow roll: a ramp to the final size, a hold, and a ramp back.
// ---------------------------------------------------------------------------------------------------------------------

export type SlowRoll = {
  side: 'left' | 'right';
  rateDegPerS: number;
  finalDeg: number;
  startMs: number;
  holdMs: number;
};

/** The size of the roll at time tMs, in degrees, always 0 or more. */
export function slowRollDeg(roll: SlowRoll, tMs: number): number {
  const rel = (tMs - roll.startMs) / 1000;
  if (rel <= 0) return 0;
  const rampS = roll.finalDeg / roll.rateDegPerS;
  const holdS = roll.holdMs / 1000;
  if (rel <= rampS) return roll.rateDegPerS * rel;
  if (rel <= rampS + holdS) return roll.finalDeg;
  if (rel <= 2 * rampS + holdS) return Math.max(0, roll.finalDeg - roll.rateDegPerS * (rel - rampS - holdS));
  return 0;
}

/** Adds the slow roll to the profile's pose stream, with the same yaw and pitch coupling the ghost uses. */
export function withSlowRoll(inner: PoseSource, roll: SlowRoll): PoseSource {
  const sign = roll.side === 'right' ? 1 : -1;
  return (tMs) => {
    const frame: PoseFrame = inner(tMs);
    if (frame.pose === null) return frame;
    const shift = sign * slowRollDeg(roll, tMs);
    const pose: HeadPose = {
      ...frame.pose,
      yawDeg: frame.pose.yawDeg + ROLL_TO_YAW * shift,
      pitchDeg: frame.pose.pitchDeg + ROLL_TO_PITCH * shift,
      rollDeg: frame.pose.rollDeg + shift,
    };
    return { pose, targetId: frame.targetId };
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The oracle: what the held-roll pause should be, from the observed roll on each tick.
// ---------------------------------------------------------------------------------------------------------------------

/** One tick as the test sees it: the raw roll (null with no pose) and whether the engine holds the pause. */
export type TickView = { tMs: number; rollDeg: number | null; heldRollPause: boolean };

/**
 * The pause each tick should show. A run starts at the first tick with a pose and |roll| at HELD_ROLL_DEG or more, and
 * lasts until the first later tick with no pose or |roll| under HELD_ROLL_DEG. On a tick, the pause should hold when
 * the tick is at least HELD_MS into a run and before the run's end. Ticks with no pose are not checked.
 */
export function expectedHeldRollPause(ticks: readonly TickView[]): boolean[] {
  const expected: boolean[] = new Array<boolean>(ticks.length).fill(false);
  let runStartMs: number | null = null;
  for (let i = 0; i < ticks.length; i += 1) {
    const tick = ticks[i];
    if (tick === undefined) continue;
    const roll = tick.rollDeg;
    const inRun = roll !== null && Math.abs(roll) >= HELD_ROLL_DEG;
    if (!inRun) {
      runStartMs = null;
      continue;
    }
    if (runStartMs === null) runStartMs = tick.tMs;
    expected[i] = tick.tMs - runStartMs >= HELD_MS;
  }
  return expected;
}

/** The mismatches between the expected and the engine's pause, as readable lines for the failure message. */
export function heldRollMismatches(ticks: readonly TickView[]): string[] {
  const expected = expectedHeldRollPause(ticks);
  const out: string[] = [];
  ticks.forEach((tick, i) => {
    if (tick.rollDeg === null) return;
    const want = expected[i] ?? false;
    if (want !== tick.heldRollPause) {
      out.push(
        `at ${tick.tMs} ms the roll is ${tick.rollDeg.toFixed(2)} degrees: ` +
          `the pause should ${want ? 'hold' : 'be off'} but is ${tick.heldRollPause ? 'on' : 'off'}`,
      );
    }
  });
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// The property.
// ---------------------------------------------------------------------------------------------------------------------

type Case = {
  profileIndex: number;
  seed: number;
  level: Level;
  roll: SlowRoll;
};

const caseArb: fc.Arbitrary<Case> = fc.record({
  profileIndex: fc.integer({ min: 0, max: GHOST_PROFILES.length - 1 }),
  seed: fc.integer({ min: 1, max: 2_147_483_647 }),
  level: fc.constantFrom<Level>(1, 2, 3),
  roll: fc.record({
    side: fc.constantFrom<'left' | 'right'>('left', 'right'),
    // Below 20 degrees per second, so the roll changes by less than 10 degrees in any 500 ms (Sideways_Roll).
    rateDegPerS: fc.double({ min: 1, max: 19.5, noNaN: true }),
    finalDeg: fc.double({ min: MIN_FINAL_DEG, max: 16, noNaN: true }),
    startMs: fc.integer({ min: 0, max: 40_000 }),
    holdMs: fc.integer({ min: 0, max: 20_000 }),
  }),
});

/** Runs one case in rest mode and returns the engine's events and sentences, plus the tick-by-tick pause view. */
function runCase(c: Case): { selections: number; speaks: number; ticks: TickView[] } {
  const profile = GHOST_PROFILES[c.profileIndex];
  if (profile === undefined) throw new Error('held-roll test: no profile at that index');
  const segments: Segment[] = [{ startMs: 0, endMs: RUN_MS, mode: 'rest', goal: null, targetId: null }];
  const ticks: TickView[] = [];
  const trace = simulate({
    level: c.level,
    widthUnits: W,
    dwellMs: DEFAULT_DWELL_MS,
    durationMs: RUN_MS,
    source: withSlowRoll(segmentSource(profile, c.seed, segments), c.roll),
    onTick: (tick: SimTick) => {
      const pose = tick.sample.pose;
      ticks.push({
        tMs: tick.tMs,
        rollDeg: pose === null ? null : pose.rollDeg,
        heldRollPause: tick.state.pauses.has('head-held-rolled'),
      });
    },
  });
  return {
    selections: trace.events.filter((e) => e.kind === 'selection').length,
    speaks: trace.events.filter((e) => e.kind === 'speak').length,
    ticks,
  };
}

describe('SAF-3b: a slowly rolled head held to one side selects nothing', () => {
  it('Property 32 (SAF-3b): no selection or speech from a slow roll held to one side, and the held-roll pause follows the roll', () => {
    // fast-check runs 200 times and prints the seed and the shrunk case on failure (tech.md).
    fc.assert(
      fc.property(caseArb, (c) => {
        const run = runCase(c);
        const problems: string[] = [];
        if (run.selections > 0) problems.push(`${run.selections} selection event(s) during a slow roll`);
        if (run.speaks > 0) problems.push(`${run.speaks} speak event(s) during a slow roll`);
        problems.push(...heldRollMismatches(run.ticks));
        expect(problems).toEqual([]);
      }),
      { numRuns: 200 },
    );
  }, 600_000);
});
