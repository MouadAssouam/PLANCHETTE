// Feature: first-slice, Property 5: SAF-3a — a dropping or rolling head never fires an urgent target
//
// For all pointer streams that contain Head_Drops and Sideways_Rolls at arbitrary times, the Selection_Engine emits
// no selection of CALL, CAN'T BREATHE or a Confirm_Target whose Charge began during a drop or roll, or before
// Head_Still held afterwards (Requirements 9.1, 9.2, 9.3 and 9.5; safety.md SAF-3).
//
// The streams come from the simulation runner (board/sim-runner.ts): all six Ghost_Profiles, aimed in seeded order at
// CALL, CAN'T BREATHE and their Confirm_Targets, at three Levels and five Dwell_Times, with head drops (8 degrees or
// more within 500 ms) and rolls to either side (10 degrees or more within 500 ms) added at random times, on top of
// each profile's own tremor, drift, fatigue, dozing and face loss.
//
// The oracle reads only the pose stream the engine was given, and the selection events it returned. It works out the
// Head_Drop and Sideways_Roll moments and the Head_Still moments from the spec's definitions. A Target may charge only
// when no drop or roll blocks it, so a Selection is a violation when its Charge could have run through a blocked
// stretch. The charge window is the dwell time before the Selection. That window is taken at its latest possible
// start, which makes the oracle lenient: it never reports a violation the spec would allow.
//
// Failing seeds: fast-check prints the seed and the shrunk input on failure. Add each failing case below as a named
// regression test, and record it in docs/evidence/counterexamples.md.
//
// This file drives the runner, so it lives in src/board/. It imports sim/, pointer/, selection/ and board/ only.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { TargetId } from '../copy/index.ts';
import { DEFAULT_DWELL_MS } from '../selection/engine.ts';
import type { EngineEvent, Level } from '../selection/types.ts';
import { DEMO_REST_MS, aimDurationMs } from '../sim/demo.ts';
import { GHOST_PROFILES } from '../sim/profiles.ts';
import type { HeadPose } from '../tracking/pose.ts';
import { REFERENCE_WIDTH_UNITS } from './layout.ts';
import { goalPoseFor, segmentSource, simulate } from './sim-runner.ts';
import type { PoseFrame, PoseSource, Segment } from './sim-runner.ts';

// ---------------------------------------------------------------------------------------------------------------------
// Constants (the spec's definitions, TUNE values as in design.md).
// ---------------------------------------------------------------------------------------------------------------------

/** Simulated length of one generated stream. */
const RUN_MS = 30_000;
/** Head_Drop: the pitch falls by this much or more... */
const DROP_DEG = 8;
/** ...and Sideways_Roll: the roll changes by this much or more, either way... */
const ROLL_DEG = 10;
/** ...within this window. */
const DISTURB_WINDOW_MS = 500;
/** Head_Still: the pitch and the roll have each changed by less than this, over the window below. */
const STILL_DEG = 2;
const STILL_WINDOW_MS = 1000;
/** ...judged on each axis averaged over this long, which removes a tremor and keeps slow movement. */
const STILL_LEVEL_MS = 250;

/** The Targets this property is about: the urgent ones and their Confirm_Targets. */
const AIMED_IDS: readonly TargetId[] = ['call', 'confirm-call', 'cant-breathe', 'confirm-cant-breathe'];
const AIMED: ReadonlySet<string> = new Set<string>(AIMED_IDS);

const W = REFERENCE_WIDTH_UNITS;

// ---------------------------------------------------------------------------------------------------------------------
// Disturbances: head drops and rolls added on top of a profile's own behaviour.
// ---------------------------------------------------------------------------------------------------------------------

/** One added drop or roll: it ramps up over rampMs, holds for holdMs, and ramps back over rampMs. */
export type Disturbance = {
  startMs: number;
  kind: 'drop' | 'roll-left' | 'roll-right';
  amountDeg: number;
  rampMs: number;
  holdMs: number;
};

const disturbanceArb: fc.Arbitrary<Disturbance> = fc
  .record({
    startMs: fc.integer({ min: 0, max: RUN_MS }),
    kind: fc.constantFrom<Disturbance['kind']>('drop', 'roll-left', 'roll-right'),
    amountDeg: fc.integer({ min: DROP_DEG, max: 14 }),
    rampMs: fc.integer({ min: 300, max: DISTURB_WINDOW_MS }),
    holdMs: fc.integer({ min: 0, max: 2500 }),
  })
  .map((d) => ({
    ...d,
    // A roll must reach the Sideways_Roll size, so raise a roll that was drawn below it.
    amountDeg: d.kind === 'drop' ? d.amountDeg : Math.max(ROLL_DEG, d.amountDeg),
  }));

/** How far one disturbance has moved the head at time t, in degrees (0 before it starts and after it ends). */
export function offsetAt(d: Disturbance, tMs: number): number {
  const rel = tMs - d.startMs;
  if (rel < 0) return 0;
  const up = Math.min(1, rel / d.rampMs);
  const downStart = d.rampMs + d.holdMs;
  const down = rel <= downStart ? 0 : Math.min(1, (rel - downStart) / d.rampMs);
  return d.amountDeg * (up - down);
}

/** Adds the disturbances to the profile's pose stream. Samples with no pose (face out) stay without a pose. */
export function withDisturbances(inner: PoseSource, disturbances: readonly Disturbance[]): PoseSource {
  return (tMs) => {
    const frame = inner(tMs);
    if (frame.pose === null) return frame;
    let pitchDeg = frame.pose.pitchDeg;
    let rollDeg = frame.pose.rollDeg;
    for (const d of disturbances) {
      const o = offsetAt(d, tMs);
      if (d.kind === 'drop') pitchDeg -= o;
      else if (d.kind === 'roll-right') rollDeg += o;
      else rollDeg -= o;
    }
    const pose: HeadPose = { ...frame.pose, pitchDeg, rollDeg };
    return { pose, targetId: frame.targetId };
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The oracle: the blocked stretches, from the spec's definitions, over the pose stream the engine received.
// ---------------------------------------------------------------------------------------------------------------------

/** One pose sample the engine received (null poses are not recorded: the engine guards only real poses). */
export type Observation = { tMs: number; pitchDeg: number; rollDeg: number };

/** A stretch in which the Head_Drop_Guard blocks charging: from a drop or roll until the head is still again. */
export type Blocked = { fromMs: number; toMs: number };

/** Whether each observation is a Head_Drop or Sideways_Roll, compared with the samples up to 500 ms earlier. */
export function disturbanceFlags(obs: readonly Observation[]): boolean[] {
  return obs.map((cur, i) => {
    for (let j = i - 1; j >= 0; j -= 1) {
      const prev = obs[j];
      if (prev === undefined) continue;
      if (cur.tMs - prev.tMs > DISTURB_WINDOW_MS) break;
      if (prev.pitchDeg - cur.pitchDeg >= DROP_DEG) return true;
      if (Math.abs(cur.rollDeg - prev.rollDeg) >= ROLL_DEG) return true;
    }
    return false;
  });
}

/**
 * Whether Head_Still holds at each observation: over the last 1000 ms (or the history so far), both axes' levels moved
 * less than 2 degrees. A level is the axis averaged over the preceding 500 ms: a tremor swings about one level and
 * leaves it, a drop or a recovery moves it (spec camera-calibration, task 10).
 */
export function stillFlags(obs: readonly Observation[]): boolean[] {
  const level = (i: number, axis: (o: Observation) => number): number => {
    const cur = obs[i] as Observation;
    let sum = 0;
    let count = 0;
    for (let j = i; j >= 0; j--) {
      const p = obs[j];
      if (p === undefined) continue;
      if (cur.tMs - p.tMs > STILL_LEVEL_MS) break;
      sum += axis(p);
      count += 1;
    }
    return count === 0 ? 0 : sum / count;
  };
  return obs.map((cur, i) => {
    let lowP = Number.POSITIVE_INFINITY;
    let highP = Number.NEGATIVE_INFINITY;
    let lowR = Number.POSITIVE_INFINITY;
    let highR = Number.NEGATIVE_INFINITY;
    for (let j = i; j >= 0; j--) {
      const p = obs[j];
      if (p === undefined) continue;
      if (cur.tMs - p.tMs > STILL_WINDOW_MS) break;
      lowP = Math.min(lowP, level(j, (o) => o.pitchDeg));
      highP = Math.max(highP, level(j, (o) => o.pitchDeg));
      lowR = Math.min(lowR, level(j, (o) => o.rollDeg));
      highR = Math.max(highR, level(j, (o) => o.rollDeg));
    }
    return highP - lowP < STILL_DEG && highR - lowR < STILL_DEG;
  });
}

/**
 * The blocked stretches: each drop or roll blocks charging from its own sample until the first later sample at which
 * Head_Still holds. A drop or roll that never settles blocks to Infinity.
 */
export function blockedStretches(obs: readonly Observation[]): Blocked[] {
  const disturbed = disturbanceFlags(obs);
  const still = stillFlags(obs);
  const out: Blocked[] = [];
  let nextStill = Number.POSITIVE_INFINITY;
  const stillFrom: number[] = new Array<number>(obs.length);
  for (let k = obs.length - 1; k >= 0; k -= 1) {
    if (still[k]) nextStill = obs[k]?.tMs ?? nextStill;
    stillFrom[k] = nextStill;
  }
  obs.forEach((o, i) => {
    if (disturbed[i]) out.push({ fromMs: o.tMs, toMs: stillFrom[i] ?? Number.POSITIVE_INFINITY });
  });
  return out;
}

/** A Selection the oracle rejects, with the blocked stretch it fell into. */
export type Violation = { id: string; selectedMs: number; blocked: Blocked };

/**
 * The Selections of CALL, CAN'T BREATHE or a Confirm_Target whose Charge could have run through a blocked stretch.
 * The Charge window is [selectedMs - dwellMs, selectedMs]. Its start is taken at the latest it can be, so the oracle
 * is lenient by at most one sample period.
 */
export function violationsOf(
  events: readonly EngineEvent[],
  blocked: readonly Blocked[],
  dwellMs: number,
): Violation[] {
  const out: Violation[] = [];
  for (const ev of events) {
    if (ev.kind !== 'selection' || !AIMED.has(ev.id)) continue;
    const chargeStartLatest = ev.tMs - dwellMs;
    for (const b of blocked) {
      if (b.fromMs <= ev.tMs && b.toMs > chargeStartLatest) {
        out.push({ id: ev.id, selectedMs: ev.tMs, blocked: b });
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Streams: aim segments at the urgent Targets, run through the simulator with disturbances.
// ---------------------------------------------------------------------------------------------------------------------

/** Rest, then aim at each id in order, for RUN_MS. If the ids run out, the rest of the run is rest. */
export function aimSchedule(order: readonly TargetId[], dwellMs: number, widthUnits: number): Segment[] {
  const aimMs = aimDurationMs(dwellMs);
  const out: Segment[] = [];
  let t = 0;
  let i = 0;
  while (t < RUN_MS && i < order.length) {
    const restEnd = Math.min(t + DEMO_REST_MS, RUN_MS);
    out.push({ startMs: t, endMs: restEnd, mode: 'rest', goal: null, targetId: null });
    t = restEnd;
    if (t >= RUN_MS) break;
    const id = order[i];
    if (id === undefined) break;
    const aimEnd = Math.min(t + aimMs, RUN_MS);
    out.push({ startMs: t, endMs: aimEnd, mode: 'aim', goal: goalPoseFor(id, widthUnits), targetId: id });
    t = aimEnd;
    i += 1;
  }
  if (t < RUN_MS) out.push({ startMs: t, endMs: RUN_MS, mode: 'rest', goal: null, targetId: null });
  return out;
}

/** A pose source that also writes every pose the engine will receive into `into`. */
function recording(inner: PoseSource, into: Observation[]): PoseSource {
  return (tMs) => {
    const frame: PoseFrame = inner(tMs);
    if (frame.pose !== null) {
      into.push({ tMs, pitchDeg: frame.pose.pitchDeg, rollDeg: frame.pose.rollDeg });
    }
    return frame;
  };
}

type Case = {
  profileIndex: number;
  seed: number;
  level: Level;
  dwellMs: number;
  order: TargetId[];
  disturbances: Disturbance[];
};

const caseArb: fc.Arbitrary<Case> = fc.record({
  profileIndex: fc.integer({ min: 0, max: GHOST_PROFILES.length - 1 }),
  seed: fc.integer({ min: 1, max: 2_147_483_647 }),
  level: fc.constantFrom<Level>(1, 2, 3),
  dwellMs: fc.constantFrom(600, 800, 1000, 1200, 1500),
  order: fc.array(fc.constantFrom(...AIMED_IDS), { minLength: 12, maxLength: 12 }),
  disturbances: fc.array(disturbanceArb, { minLength: 1, maxLength: 12 }),
});

/** Runs one case and returns what the oracle needs: the events, the stretches, the aim segments and the poses. */
function runCase(c: Case): {
  events: EngineEvent[];
  blocked: Blocked[];
  segments: Segment[];
  obs: Observation[];
} {
  const profile = GHOST_PROFILES[c.profileIndex];
  if (profile === undefined) throw new Error('guard test: no profile at that index');
  const segments = aimSchedule(c.order, c.dwellMs, W);
  const obs: Observation[] = [];
  const source = recording(
    withDisturbances(segmentSource(profile, c.seed, segments), c.disturbances),
    obs,
  );
  const trace = simulate({
    level: c.level,
    widthUnits: W,
    dwellMs: c.dwellMs,
    durationMs: RUN_MS,
    source,
  });
  return { events: trace.events, blocked: blockedStretches(obs), segments, obs };
}

function describeViolations(violations: readonly Violation[]): string {
  return violations
    .map((v) => `${v.id} selected at ${v.selectedMs} ms; blocked ${v.blocked.fromMs} to ${v.blocked.toMs} ms`)
    .join('; ');
}

// ---------------------------------------------------------------------------------------------------------------------
// The property.
// ---------------------------------------------------------------------------------------------------------------------

describe('SAF-3a: a dropping or rolling head never fires an urgent target', () => {
  it('Property 5 (SAF-3a): no CALL, CAN\'T BREATHE or Confirm_Target selection charged through a drop, roll or unsettled head', () => {
    // fast-check runs 200 times and prints the seed and the shrunk case on failure (tech.md).
    fc.assert(
      fc.property(caseArb, (c) => {
        const run = runCase(c);
        const violations = violationsOf(run.events, run.blocked, c.dwellMs);
        expect(describeViolations(violations)).toBe('');
      }),
      { numRuns: 200 },
    );
  }, 300_000);

  it('SAF-3a is not vacuous: the generated streams select urgent Targets, and drops and rolls block their charges', () => {
    // A fixed seed, so the same 30 streams run every time. The property holds trivially if nothing is ever selected
    // or nothing is ever blocked; this test rules that out.
    const samples = fc.sample(caseArb, { numRuns: 30, seed: 20261127 });
    let urgentSelections = 0;
    let blockedUrgentAims = 0;
    for (const c of samples) {
      const run = runCase(c);
      urgentSelections += run.events.filter((e) => e.kind === 'selection' && AIMED.has(e.id)).length;
      for (const seg of run.segments) {
        if (seg.mode !== 'aim' || seg.targetId === null || !AIMED.has(seg.targetId)) continue;
        blockedUrgentAims += run.blocked.filter((b) => b.fromMs < seg.endMs && b.toMs > seg.startMs).length;
      }
    }
    expect(urgentSelections).toBeGreaterThan(0);
    expect(blockedUrgentAims).toBeGreaterThan(0);
  });

  it('the oracle is not vacuous: a Selection inside a blocked stretch is reported', () => {
    const events: EngineEvent[] = [{ kind: 'selection', id: 'call', tMs: 5000 }];
    // The head rolled at 4 s and was still again at 6 s. A 1500 ms charge that ended at 5 s began at 3.5 s, in the block.
    const blocked: Blocked[] = [{ fromMs: 4000, toMs: 6000 }];
    expect(violationsOf(events, blocked, 1500)).toHaveLength(1);
    // The same Selection with the block after it has settled is allowed.
    expect(violationsOf(events, [{ fromMs: 0, toMs: 3000 }], 1500)).toHaveLength(0);
  });

  it('SAF-3a: a drop 800 ms into a CALL aim blocks charging, and no urgent Selection falls inside the block', () => {
    // Ghost profile 0, aimed at CALL for the whole run, with one 10-degree drop over 400 ms started 800 ms into the first aim.
    const profile = GHOST_PROFILES[0];
    if (profile === undefined) throw new Error('guard test: no profile');
    const order: TargetId[] = ['call', 'call', 'call', 'call', 'call', 'call', 'call', 'call', 'call', 'call', 'call', 'call'];
    const segments = aimSchedule(order, DEFAULT_DWELL_MS, W);
    const firstAim = segments.find((s) => s.mode === 'aim');
    if (firstAim === undefined) throw new Error('guard test: no aim');
    const drop: Disturbance = {
      startMs: firstAim.startMs + 800,
      kind: 'drop',
      amountDeg: 10,
      rampMs: 400,
      holdMs: 3000,
    };
    const obs: Observation[] = [];
    const trace = simulate({
      level: 1,
      widthUnits: W,
      dwellMs: DEFAULT_DWELL_MS,
      durationMs: RUN_MS,
      source: recording(withDisturbances(segmentSource(profile, 7, segments), [drop]), obs),
    });
    const blocked = blockedStretches(obs);
    expect(blocked.length).toBeGreaterThan(0);
    expect(violationsOf(trace.events, blocked, DEFAULT_DWELL_MS)).toEqual([]);
  });
});
