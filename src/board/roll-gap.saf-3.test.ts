// SAF-3: where a slow roll lands on CAN'T BREATHE (task 5.1, Candidate B's rectangle), and the SAF-3b gate over it.
//
// reviews/layout-candidates.md ("Where a dozing roll lands") found that widening CAN'T BREATHE from
// {114, 4, 30, 28} to the Candidate B frame {114, 9, 44, 25} -- needed so its two-line label reaches 6vmin
// without covering CALL, icu-nurse-layout.md blocker 3 -- moves the pointer onto CAN'T BREATHE from a right roll
// of about 8.53 degrees, so a band of slow right-rolls from there to 10 degrees parked on it *under* the
// Head_Held_Rolled threshold the design first chose (10 degrees, Requirement 8.12).
//
// THE GEOMETRY HALF (task 5.1). Plain arithmetic against src/board/layout.ts and the roll-to-pointer coupling of
// src/sim/ghost.ts (ROLL_TO_YAW, ROLL_TO_PITCH; 0.6 and 0.3, TUNE):
//   1. the entry roll is about 8.53 degrees at every viewport, as layout-candidates.md measured;
//   2. every roll from the entry roll up to 10 degrees lands inside CAN'T BREATHE, and no roll below it does;
//   3. since task 11.9, the entry roll is above the engine's roll gate (TUNED_ENGINE.heldRollDeg), so no roll that
//      is allowed to charge can reach CAN'T BREATHE. The gate is what closes the band; the geometry only shows why
//      it needed closing.
//
// THE BEHAVIOURAL HALF (task 11.9, Property 32, SAF-3b) runs below, through the real simulation runner, engine and
// screen model, with the threshold read from the engine's own TUNE values.
//
// Pure: no DOM, no clock. Imports pointer/clamp.ts (an earlier stage in the one-way chain) and this folder's
// own layout.ts, so it stays inside the rule in tasks.md's "Rules for every task".

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { clamp } from '../pointer/clamp.ts';
import { DEFAULT_DWELL_MS, TUNED_ENGINE } from '../selection/engine.ts';
import type { EngineEvent, Level, Rect } from '../selection/types.ts';
import { ROLL_TO_PITCH, ROLL_TO_YAW } from '../sim/ghost.ts';
import type { HeadPose } from '../tracking/pose.ts';
import type { GhostProfile } from '../sim/pose-types.ts';
import { GHOST_PROFILES, getGhostProfile } from '../sim/profiles.ts';
import { REFERENCE_WIDTH_UNITS, boardWidthUnits, shownTargetIds, targetRect } from './layout.ts';
import type { Level2Page } from './layout.ts';
import { createPointerStream, SAMPLE_HZ, segmentSource, simulate } from './sim-runner.ts';
import type { PoseSource } from './sim-runner.ts';

// ---------------------------------------------------------------------------------------------------------------
// The roll-to-pointer mapping, written out for the geometry half. The coupling is the simulator's (src/sim/ghost.ts);
// the Default_Range is the mapper's (src/pointer/mapper.ts). The behaviour half below goes through the real modules.
// ---------------------------------------------------------------------------------------------------------------

/** The Default_Range (requirements.md glossary): 10 degrees of yaw, 8 degrees of pitch, each way. TUNE. */
const DEFAULT_RANGE_YAW_DEG = 10;
const DEFAULT_RANGE_PITCH_DEG = 8;

/** The search bound for the entry roll: the Head_Held_Rolled threshold the design first chose (10 degrees). */
const SEARCH_MAX_ROLL_DEG = 10;

/**
 * The Board position a roll of `rollDeg` (positive tips the crown to the right, per tracking/pose.ts's sign
 * convention) maps to, through the Default_Range mapping in design.md's "Pointer mapping and drift"
 * (`x = Wc + clamp(yaw/10, -1, 1) * (W/2)`, `y = 50 - clamp(pitch/8, -1, 1) * 50`), with the roll itself never
 * mapped directly: only the yaw and pitch the coupling derives from it.
 */
function pointerForRoll(rollDeg: number, widthUnits: number): { x: number; y: number } {
  const yawDeg = clamp(ROLL_TO_YAW * rollDeg, -DEFAULT_RANGE_YAW_DEG, DEFAULT_RANGE_YAW_DEG);
  const pitchUpDeg = clamp(ROLL_TO_PITCH * rollDeg, -DEFAULT_RANGE_PITCH_DEG, DEFAULT_RANGE_PITCH_DEG);
  return {
    x: widthUnits / 2 + (yawDeg / DEFAULT_RANGE_YAW_DEG) * (widthUnits / 2),
    y: 50 - (pitchUpDeg / DEFAULT_RANGE_PITCH_DEG) * 50,
  };
}

/** Point-in-rectangle, inclusive of the edges. */
function pointInRect(point: { x: number; y: number }, rect: Rect): boolean {
  return point.x >= rect.x && point.x <= rect.x + rect.w && point.y >= rect.y && point.y <= rect.y + rect.h;
}

/**
 * The smallest right roll (degrees, searched to within 1e-6) at which the pointer first lands inside `rect`,
 * found by binary search over [0, SEARCH_MAX_ROLL_DEG]. Monotonic in this range because a right roll only
 * ever increases yaw and up-pitch here (both couplings are positive and neither clamp engages below 10
 * degrees of roll: 0.6 * 10 = 6 < 10, 0.3 * 10 = 3 < 8), so the pointer moves steadily right and up and, once
 * it enters a rectangle ahead of it on that path, does not leave again before 10 degrees.
 */
function entryRollDeg(rect: Rect, widthUnits: number): number {
  let lo = 0;
  let hi = SEARCH_MAX_ROLL_DEG;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (pointInRect(pointerForRoll(mid, widthUnits), rect)) hi = mid; else lo = mid;
  }
  return hi;
}

const VIEWPORTS = [
  { name: '1280x800', widthUnits: boardWidthUnits(1280, 800) },
  { name: '1366x768', widthUnits: boardWidthUnits(1366, 768) },
  { name: '1920x1080', widthUnits: boardWidthUnits(1920, 1080) },
];

describe("SAF-3 (geometry): where a slow right roll lands on CAN'T BREATHE", () => {
  it("SAF-3 sanity: a roll of 0 degrees is outside CAN'T BREATHE, and a roll of 10 degrees is inside, at every viewport", () => {
    for (const { name, widthUnits } of VIEWPORTS) {
      const rect = targetRect('cant-breathe', widthUnits);
      expect(pointInRect(pointerForRoll(0, widthUnits), rect), name).toBe(false);
      expect(pointInRect(pointerForRoll(SEARCH_MAX_ROLL_DEG, widthUnits), rect), name).toBe(true);
    }
  });

  it("SAF-3 the entry roll is about 8.53 degrees and is the same at every viewport (the top edge of the rectangle, not its sides, binds)", () => {
    const entries = VIEWPORTS.map(({ widthUnits }) => entryRollDeg(targetRect('cant-breathe', widthUnits), widthUnits));
    for (const entry of entries) {
      expect(entry).toBeGreaterThan(0);
      expect(entry).toBeLessThan(SEARCH_MAX_ROLL_DEG);
    }
    // layout-candidates.md measured 8.53 degrees at 1280x800, 1366x768 and 1920x1080 alike.
    for (const entry of entries) expect(entry).toBeCloseTo(8.53, 1);
  });

  it("SAF-3 the band the design first left open (entry roll to the old 10 degree threshold) is about 1.47 degrees wide (layout-candidates.md)", () => {
    // The quantified cost of widening CAN'T BREATHE to fit its 6vmin label: the band was 0.4 degrees under the design's
    // original 30-unit-wide rectangle. Since task 11.9 the roll gate sits below the entry roll, so the band is gated.
    for (const { name, widthUnits } of VIEWPORTS) {
      const entry = entryRollDeg(targetRect('cant-breathe', widthUnits), widthUnits);
      expect(SEARCH_MAX_ROLL_DEG - entry, name).toBeCloseTo(1.47, 1);
    }
  });

  it("SAF-3 property: every roll from the entry roll up to 10 degrees lands on CAN'T BREATHE, at every viewport", () => {
    for (const { widthUnits } of VIEWPORTS) {
      const rect = targetRect('cant-breathe', widthUnits);
      const entry = entryRollDeg(rect, widthUnits);
      fc.assert(
        fc.property(fc.double({ min: entry, max: SEARCH_MAX_ROLL_DEG, noNaN: true }), (rollDeg) => {
          expect(pointInRect(pointerForRoll(rollDeg, widthUnits), rect)).toBe(true);
        }),
        { numRuns: 200, examples: [[entry]] },
      );
    }
  });

  it("SAF-3 property: every roll just below the entry roll lands off CAN'T BREATHE, at every viewport (the band is bounded, not \"any roll works\")", () => {
    for (const { widthUnits } of VIEWPORTS) {
      const rect = targetRect('cant-breathe', widthUnits);
      const entry = entryRollDeg(rect, widthUnits);
      fc.assert(
        fc.property(fc.double({ min: 0, max: entry, noNaN: true }), (rollDeg) => {
          fc.pre(rollDeg < entry - 1e-6);
          expect(pointInRect(pointerForRoll(rollDeg, widthUnits), rect)).toBe(false);
        }),
        { numRuns: 200 },
      );
    }
  });

  it("SAF-3 the roll gate closes the band: the entry roll is above the engine's gate, so no roll that may charge reaches CAN'T BREATHE, at every viewport", () => {
    // Since task 11.9 no Target charges while the head is rolled TUNED_ENGINE.heldRollDeg or more (design.md, "The roll
    // gate"). Rolls that may charge are all under the gate, and all of them land short of CAN'T BREATHE.
    const gate = TUNED_ENGINE.heldRollDeg;
    for (const { name, widthUnits } of VIEWPORTS) {
      const rect = targetRect('cant-breathe', widthUnits);
      const entry = entryRollDeg(rect, widthUnits);
      expect(entry, name).toBeGreaterThan(gate);
      fc.assert(
        fc.property(fc.double({ min: 0, max: gate, noNaN: true }), (rollDeg) => {
          expect(pointInRect(pointerForRoll(rollDeg, widthUnits), rect)).toBe(false);
        }),
        { numRuns: 200 },
      );
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// SAF-3b (Property 32): a slowly rolled head held to one side selects nothing. The full behavioural gate, run
// through the real simulation runner, engine and screen model. Requirements 8.12, 8.13, 23.12.
// ---------------------------------------------------------------------------------------------------------------

/** The roll gate and the Head_Held_Rolled pause: the engine's TUNE values, so this oracle follows the engine. */
const HELD_ROLL_DEG = TUNED_ENGINE.heldRollDeg;
const HELD_MS = TUNED_ENGINE.heldRollMs;
/** The slow rolls stay under the Sideways_Roll speed: 20 degrees per second is 10 degrees in 500 ms. */
const MAX_SLOW_RATE_DEG_PER_S = 19.5;
/** The property's own size: every generated roll reaches at least 10 degrees (Requirement 23.12). */
const MIN_FINAL_DEG = 10;

type SlowRoll = {
  side: 1 | -1;
  startMs: number;
  ratePerSec: number;
  finalDeg: number;
  holdMs: number;
};

/** The roll in degrees at time tMs: it ramps at ratePerSec from startMs, holds, then ramps back to zero. */
function rollDegAt(roll: SlowRoll, tMs: number): number {
  const t = tMs - roll.startMs;
  if (t <= 0) return 0;
  const riseMs = (roll.finalDeg / roll.ratePerSec) * 1000;
  let magnitude: number;
  if (t < riseMs) magnitude = (roll.ratePerSec * t) / 1000;
  else if (t < riseMs + roll.holdMs) magnitude = roll.finalDeg;
  else magnitude = Math.max(0, roll.finalDeg - (roll.ratePerSec * (t - riseMs - roll.holdMs)) / 1000);
  return roll.side * magnitude;
}

/**
 * Adds the slow roll to a pose source, with the same coupling the ghost uses for a roll doze (yaw and pitch move
 * with the roll). A face that is out of view stays out of view.
 */
function withSlowRoll(base: PoseSource, roll: SlowRoll): PoseSource {
  return (tMs) => {
    const frame = base(tMs);
    if (frame.pose === null) return frame;
    const added = rollDegAt(roll, tMs);
    const pose: HeadPose = {
      yawDeg: frame.pose.yawDeg + ROLL_TO_YAW * added,
      pitchDeg: frame.pose.pitchDeg + ROLL_TO_PITCH * added,
      rollDeg: frame.pose.rollDeg + added,
    };
    return { pose, targetId: frame.targetId };
  };
}

type Transition = { tMs: number; on: boolean };

/**
 * The Head_Held_Rolled pause the spec requires, sample by sample from the head poses alone: it turns on at the
 * first sample at least HELD_MS after |roll| first reached HELD_ROLL_DEG, with a pose all the time, and turns off at
 * the first sample back under HELD_ROLL_DEG (or with no pose).
 */
function expectedHeldRollTransitions(source: PoseSource, durationMs: number): Transition[] {
  const out: Transition[] = [];
  let heldSinceMs: number | null = null;
  let active = false;
  for (let k = 0; ; k++) {
    const tMs = Math.round((k * 1000) / SAMPLE_HZ);
    if (tMs >= durationMs) break;
    const pose = source(tMs).pose;
    if (pose !== null && Math.abs(pose.rollDeg) >= HELD_ROLL_DEG) heldSinceMs = heldSinceMs ?? tMs;
    else heldSinceMs = null;
    const now = pose !== null && heldSinceMs !== null && tMs - heldSinceMs >= HELD_MS;
    if (now !== active) {
      out.push({ tMs, on: now });
      active = now;
    }
  }
  return out;
}

/** The Head_Held_Rolled pause transitions the engine emitted. */
function engineHeldRollTransitions(events: readonly EngineEvent[]): Transition[] {
  const out: Transition[] = [];
  for (const e of events) {
    if ((e.kind === 'pause-start' || e.kind === 'pause-end') && e.reason === 'head-held-rolled') {
      out.push({ tMs: e.tMs, on: e.kind === 'pause-start' });
    }
  }
  return out;
}

const LEVEL_PAGES: readonly { level: Level; page: Level2Page }[] = [
  { level: 1, page: 1 },
  { level: 2, page: 1 },
  { level: 2, page: 2 },
  { level: 3, page: 1 },
];

/**
 * Runs one slow-roll case through the simulation runner and checks SAF-3b: the Head_Held_Rolled pause follows the 2 s
 * rule, and the run has no selection and no speech. Returns whether the gated pointer sat on a shown Target (so the
 * property is not vacuous) and whether the pause was expected at all in this run.
 */
function checkSlowRoll(
  profile: GhostProfile,
  lp: { level: Level; page: Level2Page },
  widthUnits: number,
  seed: number,
  roll: SlowRoll,
): { parked: boolean; pauseExpected: boolean } {
  const riseMs = (roll.finalDeg / roll.ratePerSec) * 1000;
  const durationMs = Math.ceil(roll.startMs + riseMs + roll.holdMs + riseMs + 1000);
  const rest = segmentSource(profile, seed, [
    { startMs: 0, endMs: durationMs, mode: 'rest', goal: null, targetId: null },
  ]);
  const source = withSlowRoll(rest, roll);

  const trace = simulate({
    level: lp.level,
    page: lp.page,
    widthUnits,
    dwellMs: DEFAULT_DWELL_MS,
    durationMs,
    source,
  });

  // Non-vacuity: while the roll is at or past the gate, the pointer really sits on a shown Target that the gate keeps
  // from charging.
  const shown = shownTargetIds(lp.level, lp.page).map((id) => targetRect(id, widthUnits));
  const pointer = createPointerStream(widthUnits, source);
  let parked = false;
  for (let k = 0; ; k++) {
    const tMs = Math.round((k * 1000) / SAMPLE_HZ);
    if (tMs >= durationMs) break;
    const frame = pointer(tMs);
    const gated = Math.abs(source(tMs).pose?.rollDeg ?? 0) >= HELD_ROLL_DEG;
    const position = frame.sample.position;
    if (gated && position !== null && shown.some((r) => pointInRect(position, r))) parked = true;
  }

  const expected = expectedHeldRollTransitions(source, durationMs);
  expect(engineHeldRollTransitions(trace.events), 'head-held-rolled pause timing').toEqual(expected);
  expect(trace.events.filter((e) => e.kind === 'selection'), 'selections').toEqual([]);
  expect(trace.events.filter((e) => e.kind === 'speak'), 'speech').toEqual([]);
  return { parked, pauseExpected: expected.length > 0 };
}

describe('SAF-3b (Property 32): a slowly rolled head held to one side selects nothing', () => {
  it('SAF-3b regression (fast-check seed -848022791, shrunk): dozing-roll, Level 1, width 160, a right roll at 1 degree per second to 10 degrees, held 2.5 s, selects nothing', () => {
    // Counterexample from the first red run of task 11.9 (fast-check seed -848022791). With the engine as task 7.3
    // left it, the roll walked the pointer to NO at 5133 ms and to CAN'T BREATHE at 10400 ms, both before the pause
    // started at 12000 ms. Fixed in src/selection/engine.ts by the roll gate (design.md, "The roll gate"): no Target
    // charges while the head is rolled heldRollDeg or more, and that angle is now below the one that moves the pointer
    // out of the Rest_Zone. See docs/evidence/counterexamples.md.
    const profile = getGhostProfile('dozing-roll');
    if (profile === undefined) throw new Error('dozing-roll profile is missing');
    checkSlowRoll(
      profile,
      { level: 1, page: 1 },
      160,
      1,
      { side: 1, startMs: 0, ratePerSec: 1, finalDeg: 10, holdMs: 2500 },
    );
  });

  it('SAF-3b property: over the six profiles in rest, every Level, slow rolls to either side that reach 10 degrees and are held, the run has no selection and no speech, and the Head_Held_Rolled pause follows the 2 s rule', () => {
    let runsWithPause = 0;
    let runsParkedOnTarget = 0;

    const slowRoll = fc.record({
      side: fc.constantFrom<1 | -1>(1, -1),
      startMs: fc.integer({ min: 0, max: 3000 }),
      ratePerSec: fc.double({ min: 1, max: MAX_SLOW_RATE_DEG_PER_S, noNaN: true }),
      finalDeg: fc.double({ min: MIN_FINAL_DEG, max: 20, noNaN: true }),
      holdMs: fc.integer({ min: 2500, max: 8000 }),
    });

    fc.assert(
      fc.property(
        fc.constantFrom(...GHOST_PROFILES),
        fc.constantFrom(...LEVEL_PAGES),
        fc.constantFrom(REFERENCE_WIDTH_UNITS, boardWidthUnits(1280, 800), boardWidthUnits(1920, 1080)),
        fc.integer({ min: 1, max: 2 ** 31 - 1 }),
        slowRoll,
        (profile, lp, widthUnits, seed, roll) => {
          const outcome = checkSlowRoll(profile, lp, widthUnits, seed, roll);
          if (outcome.parked) runsParkedOnTarget += 1;
          if (outcome.pauseExpected) runsWithPause += 1;
        },
      ),
      { numRuns: 60 },
    );

    expect(runsWithPause, 'runs that exercised the held-roll pause').toBeGreaterThan(0);
    expect(runsParkedOnTarget, 'runs where the held pointer sat on a shown Target').toBeGreaterThan(0);
  }, 600_000);
});
