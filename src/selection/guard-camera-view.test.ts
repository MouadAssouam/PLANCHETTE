// Feature: camera-calibration, Property C3: SAF-3b2 — a changed face selects nothing
//
// Requirement 16 (the ICU nurse's blocker 2): when the tracked pose changes abruptly between two frames (a yaw change of
// yawJumpDeg or more within rollWindowMs, or the tracker's own flag for a face that jumped across the frame), the
// engine holds a Pause with the reason "camera view changed" (16.1). It is shown and logged like every Pause (16.2);
// it ends when the pose has been still for Head_Still's window, and Re_Arm follows (16.3); it never identifies a face
// (16.4); and it never holds without a head pose (16.5). SAF-3 and SAF-6: nothing urgent, and nothing at all, is
// selected or spoken from a view that changed.
//
// Rule tests at the boundaries, then a property over random head-pose streams against a plain restatement of the jump
// and stillness rules. fast-check runs 200 times and prints the seed on failure. Counterexamples become named
// regressions and a row in docs/evidence/counterexamples.md. Pure: no DOM, no clock. Imports selection/, pointer/ and
// tracking/pose only, with its own rectangles, so it stays inside the one-way chain.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { HeadPose } from '../tracking/pose.ts';
import type { PointerSample } from '../pointer/sample.ts';
import { initialEngineState, step, TUNED_ENGINE, YAW_JUMP_DEG } from './engine.ts';
import type { ActiveTarget, EngineConfig, EngineEnv, EngineEvent, EngineState } from './types.ts';

const REST: EngineConfig['restZone'] = { x: 66, y: 37, w: 28, h: 26 };

function configWith(dwellMs: number): EngineConfig {
  return { ...TUNED_ENGINE, dwellMs, restZone: REST };
}

const ENV: EngineEnv = {
  tabHidden: false, narrowScreen: false, pausedForCare: false, careEndsAtMs: null, hasInput: true, soundUnlocked: true,
};

const ACTIVE: ActiveTarget[] = [
  { id: 'call', rect: { x: 2, y: 9, w: 44, h: 25 }, chargeable: true },
  { id: 'cant-breathe', rect: { x: 114, y: 9, w: 44, h: 25 }, chargeable: true },
  { id: 'confirm-call', rect: { x: 48, y: 9, w: 48, h: 25 }, chargeable: true },
  { id: 'yes', rect: { x: 39, y: 37, w: 25, h: 26 }, chargeable: true },
];

const ON_YES = { x: 51, y: 50 };
const ON_CALL = { x: 24, y: 21 };
const IN_REST = { x: 80, y: 50 };

const REASON = 'camera-view-changed';

function pose(yawDeg: number, pitchDeg = 0, rollDeg = 0): HeadPose {
  return { yawDeg, pitchDeg, rollDeg };
}

function demo(tMs: number, head: HeadPose, position = ON_YES, viewChanged = false): PointerSample {
  return { tMs, position, pose: head, source: 'demo', viewChanged };
}

function run(
  samples: readonly PointerSample[],
  start: EngineState = initialEngineState(),
  config: EngineConfig = configWith(500),
): { state: EngineState; events: EngineEvent[]; states: EngineState[] } {
  let state = start;
  const events: EngineEvent[] = [];
  const states: EngineState[] = [];
  for (const sample of samples) {
    const r = step(state, sample, ACTIVE, config, ENV);
    state = r.state;
    events.push(...r.events);
    states.push(r.state);
  }
  return { state, events, states };
}

/** Samples every 50 ms with one pose, then, from `fromMs`, another pose (a jump). */
function jumpFrom(before: HeadPose, after: HeadPose, atMs: number, untilMs: number, position = ON_YES): PointerSample[] {
  const out: PointerSample[] = [];
  for (let t = 0; t <= untilMs; t += 50) out.push(demo(t, t < atMs ? before : after, position));
  return out;
}

const reasonEvents = (events: readonly EngineEvent[]) => events.filter((e) => e.kind === 'pause-start' || e.kind === 'pause-end');

describe('camera view changed: the rule at its boundaries (Requirement 16)', () => {
  it('SAF-3, 16.1: a yaw change of just over 20 degrees within 500 ms starts the pause on that tick and zeroes the Charge', () => {
    const still = run(jumpFrom(pose(0), pose(0), 10_000, 1500)).state;   // 1.5 s still on YES: the charge is at 1 (dwell 500)
    const jumped = run([demo(1550, pose(20.01))], still);
    expect(jumped.state.pauses.has(REASON)).toBe(true);
    expect(jumped.state.charge).toBe(0);
    expect(jumped.events).toEqual([{ kind: 'pause-start', reason: REASON, tMs: 1550 }]);
  });

  it('SAF-3, 16.1: a yaw change of just under 20 degrees is no jump', () => {
    const still = run(jumpFrom(pose(0), pose(0), 10_000, 1500)).state;
    const turned = run([demo(1550, pose(19.99))], still);
    expect(turned.state.pauses.has(REASON)).toBe(false);
    expect(turned.events).toEqual([]);
  });

  it('SAF-3, 16.1: a reach is never a jump: the whole Board is 10 degrees of yaw each way', () => {
    // A fast sweep from -10 to +10 and back, 5 degrees every 50 ms: 50 degrees a second, and no pause.
    const yaws = [-10, -5, 0, 5, 10, 5, 0, -5, -10];
    const samples = yaws.flatMap((yaw, round) => Array.from({ length: 20 }, (_, i) => demo((round * 20 + i) * 50, pose(yaw))));
    const sweep = run(samples, initialEngineState(), configWith(60_000));
    expect(sweep.state.pauses.has(REASON)).toBe(false);
    expect(reasonEvents(sweep.events)).toEqual([]);
  });

  it("SAF-3, 16.2: the pause closes an open Confirm_Offer as not confirmed and raises its notice", () => {
    const open: EngineState = { ...initialEngineState(), confirm: { urgent: 'call', openedMs: 1000 } };
    const jumped = run([demo(1050, pose(0)), demo(1100, pose(30))], open);
    expect(jumped.state.confirm).toBeNull();
    expect(jumped.events).toContainEqual({ kind: 'confirm-close', urgent: 'call', confirmed: false, tMs: 1100 });
    expect(jumped.events).toContainEqual({ kind: 'unconfirmed', urgent: 'call', selectedMs: 1000 });
    expect(jumped.events).toContainEqual({ kind: 'pause-start', reason: REASON, tMs: 1100 });
  });

  it('SAF-3, 16.3: the pause ends once the pose has been still for Head_Still\'s window, and Re_Arm follows', () => {
    // Still until 1000 ms, a jump at 1000 ms, then still again.
    const samples = jumpFrom(pose(0), pose(25), 1000, 3000);
    const run_ = run(samples);
    const start = run_.events.find((e) => e.kind === 'pause-start' && e.reason === REASON);
    const end = run_.events.find((e) => e.kind === 'pause-end' && e.reason === REASON);
    expect(start).toEqual({ kind: 'pause-start', reason: REASON, tMs: 1000 });
    // The window that still holds the pre-jump pose lasts until a post-jump sample is 1000 ms old, and a level is a
    // 250 ms average (spec camera-calibration, task 10): the window is clean of the jump from 2250 ms.
    expect(end).toEqual({ kind: 'pause-end', reason: REASON, tMs: 2250 });
    const ended = end !== undefined && 'tMs' in end ? run_.states[end.tMs / 50] : undefined;
    expect(ended?.reArming).toBe(true);
  });

  it('SAF-3, 16.3, 9.6: nothing charges until the pointer has rested after the pause; then YES selects again', () => {
    // The pointer is on YES throughout; after the pause ends at 2250 ms it moves to the Rest_Zone for 400 ms and back.
    const samples: PointerSample[] = [
      ...jumpFrom(pose(0), pose(25), 1000, 2250),
      ...Array.from({ length: 9 }, (_, i) => demo(2300 + i * 50, pose(25), IN_REST)),
      ...Array.from({ length: 12 }, (_, i) => demo(2750 + i * 50, pose(25), ON_YES)),
    ];
    const r = run(samples);
    // YES was selected at 500 ms, before the jump; then nothing during the pause or the Re_Arm; then YES again.
    expect(r.events.filter((e) => e.kind === 'selection')).toEqual([
      { kind: 'selection', id: 'yes', tMs: 500 },
      { kind: 'selection', id: 'yes', tMs: 3250 },
    ]);
  });

  it('SAF-3, 16.5: Mouse_Mode never holds the pause, whatever the tracker flags', () => {
    const mouse = (tMs: number): PointerSample => ({ tMs, position: ON_YES, pose: null, source: 'mouse', viewChanged: true });
    const r = run([mouse(0), mouse(50), mouse(100)]);
    expect(r.state.pauses.size).toBe(0);
    expect(r.events).toEqual([]);
  });

  it('SAF-3, 16.1: the tracker\'s own flag starts the pause even when the yaw did not change', () => {
    // A different face at another place in the frame, looking the same way.
    const r = run([demo(0, pose(0)), demo(50, pose(0), ON_YES, true), demo(100, pose(0))]);
    expect(r.events).toContainEqual({ kind: 'pause-start', reason: REASON, tMs: 50 });
    expect(r.state.pauses.has(REASON)).toBe(true);
  });

  it('SAF-3, 16.1: a jump after a long still pause starts anew, and a flag after a long still history ends 1000 ms later', () => {
    const samples: PointerSample[] = [
      ...Array.from({ length: 201 }, (_, i) => demo(i * 50, pose(0))),           // 10 s still
      demo(10_050, pose(0), ON_YES, true),                                        // the flag
      ...Array.from({ length: 20 }, (_, i) => demo(10_100 + i * 50, pose(0))),  // 1 s still after it
    ];
    const r = run(samples);
    expect(reasonEvents(r.events)).toEqual([
      { kind: 'pause-start', reason: REASON, tMs: 10_050 },
      { kind: 'pause-end', reason: REASON, tMs: 11_050 },
    ]);
  });

  it('SAF-6: while the pause holds nothing is selected and nothing is spoken, urgent Targets included', () => {
    // The pointer sits on CALL with a short dwell: without the pause CALL would be selected at 500 ms.
    const samples = jumpFrom(pose(0), pose(40), 200, 1900, ON_CALL);
    const r = run(samples, initialEngineState(), configWith(500));
    expect(r.events.filter((e) => e.kind === 'selection' || e.kind === 'speak')).toEqual([]);
    expect(r.states.some((s) => s.pauses.has(REASON))).toBe(true);
    expect(reasonEvents(r.events)).toEqual([
      { kind: 'pause-start', reason: REASON, tMs: 200 },
      { kind: 'pause-end', reason: REASON, tMs: 1450 },
    ]);
  });

  it('SAF-3, 16.4: the engine keeps only the pose trace it already kept, plus yaw; no face is identified or remembered', () => {
    const r = run(jumpFrom(pose(0), pose(30), 1000, 2000));
    expect(r.states[30]?.viewJumpAtMs).toBe(1000);   // at 1500 ms, while the pause holds
    expect(r.states[0]?.viewJumpAtMs).toBeNull();
    for (const p of r.state.poseHistory) expect(Object.keys(p).sort()).toEqual(['pitchDeg', 'rollDeg', 'tMs', 'yawDeg']);
  });

  it('SAF-3, 16.1: the jump is judged within the roll window only: the same turn spread over a second is no jump', () => {
    // 25 degrees over 1000 ms, 1.25 degrees every 50 ms: no two poses 500 ms apart differ by 20.
    const samples = Array.from({ length: 21 }, (_, i) => demo(i * 50, pose(i * 1.25)));
    const r = run(samples);
    expect(r.state.pauses.has(REASON)).toBe(false);
    expect(reasonEvents(r.events)).toEqual([]);
  });
});

// ---- The property ------------------------------------------------------------------------------------------

/** What one tick carries. */
type Facts = { yawDeg: number; pitchDeg: number; rollDeg: number; viewChanged: boolean };
type Tick = { tMs: number; facts: Facts; inRest: boolean };

/** One quiet stretch, then one event: nothing, a yaw jump, or the tracker's flag for a face that jumped. */
const segmentArb: fc.Arbitrary<{ quietMs: number; event: 'none' | 'yaw' | 'flag'; amount: number; sign: 1 | -1 }> = fc.record({
  quietMs: fc.integer({ min: 0, max: 8000 }),
  event: fc.constantFrom<'none' | 'yaw' | 'flag'>('none', 'none', 'yaw', 'flag'),
  amount: fc.double({ min: 20, max: 60, noNaN: true }),
  sign: fc.constantFrom<1 | -1>(1, -1),
});

const DT = 50;
/** The first part of each quiet stretch is spent in the Rest_Zone, so Re_Arm can complete and a Selection can follow. */
const REST_MS = 600;

/** Turns the segments into ticks every 50 ms, like a camera at 20 frames a second. */
function ticksOf(segments: readonly { quietMs: number; event: 'none' | 'yaw' | 'flag'; amount: number; sign: 1 | -1 }[]): Tick[] {
  const ticks: Tick[] = [];
  let tMs = 0;
  let yaw = 0;
  let i = 0;
  for (const seg of segments) {
    for (let quiet = 0; quiet <= seg.quietMs; quiet += DT) {
      // A small, steady wobble on pitch and roll: under Head_Still's 2 degrees, so a quiet stretch is still.
      ticks.push({ tMs, facts: { yawDeg: yaw, pitchDeg: 0.4 * Math.sin(i * 0.7), rollDeg: 0.4 * Math.cos(i * 0.9), viewChanged: false }, inRest: quiet < REST_MS });
      tMs += DT;
      i += 1;
    }
    if (seg.event === 'yaw') yaw += seg.sign * seg.amount;
    ticks.push({ tMs, facts: { yawDeg: yaw, pitchDeg: 0, rollDeg: 0, viewChanged: seg.event === 'flag' }, inRest: false });
    tMs += DT;
    i += 1;
  }
  return ticks;
}

/** For each tick: did the view change on it (16.1)? A tracker flag, or a yaw jump against any pose within the roll window. */
function jumpsOf(ticks: readonly Tick[]): boolean[] {
  return ticks.map((tick, i) =>
    tick.facts.viewChanged
    || ticks.slice(0, i).some((p) => tick.tMs - p.tMs <= TUNED_ENGINE.rollWindowMs && Math.abs(tick.facts.yawDeg - p.facts.yawDeg) >= YAW_JUMP_DEG));
}

/** For each tick: is the pose still on every axis over a window of stillWindowMs that ends here? */
function stillOf(ticks: readonly Tick[]): boolean[] {
  return ticks.map((tick) => {
    let start = -1;
    ticks.forEach((p, i) => {
      if (tick.tMs - p.tMs >= TUNED_ENGINE.stillWindowMs) start = i;
    });
    if (start < 0) return false;
    const span = ticks.slice(start).map((p) => p.facts);
    const spread = (f: (x: Facts) => number) => Math.max(...span.map(f)) - Math.min(...span.map(f));
    return spread((x) => x.yawDeg) < TUNED_ENGINE.stillDeg
      && spread((x) => x.pitchDeg) < TUNED_ENGINE.stillDeg
      && spread((x) => x.rollDeg) < TUNED_ENGINE.stillDeg;
  });
}

function sampleOf(tick: Tick): PointerSample {
  return {
    tMs: tick.tMs,
    position: tick.inRest ? IN_REST : ON_YES,
    pose: pose(tick.facts.yawDeg, tick.facts.pitchDeg, tick.facts.rollDeg),
    source: 'demo',
    viewChanged: tick.facts.viewChanged,
  };
}

describe('Property C3: SAF-3b2 — a changed face selects nothing', () => {
  it('SAF-3b2: over random sessions of quiet stretches and changed views, the pause holds on every jump, ends once the view has been still, and no Selection follows a jump inside Head_Still\'s window', () => {
    fc.assert(
      fc.property(fc.array(segmentArb, { maxLength: 8, size: 'medium' }), fc.integer({ min: 1500, max: 4000 }), (segments, dwellMs) => {
        const ticks = ticksOf(segments);
        const jumps = jumpsOf(ticks);
        const still = stillOf(ticks);
        let state = initialEngineState();
        const config = configWith(dwellMs);
        ticks.forEach((tick, i) => {
          const r = step(state, sampleOf(tick), ACTIVE, config, ENV);
          state = r.state;
          const holds = state.pauses.has(REASON);
          const recentJump = ticks.slice(0, i + 1).some((p, j) => jumps[j] === true && tick.tMs - p.tMs <= TUNED_ENGINE.stillWindowMs + TUNED_ENGINE.rollWindowMs);
          if (jumps[i] === true) {
            // 16.1: a change on this tick holds the pause, whatever came before.
            expect(holds, `pause after a changed view at ${tick.tMs}`).toBe(true);
          } else if (still[i] === true && !recentJump) {
            // 16.3: a still view with no change in the window the trace can still see holds no pause.
            expect(holds, `pause without a change or motion at ${tick.tMs}`).toBe(false);
          }
          // SAF-3, SAF-6: nothing is selected within Head_Still's window after a change.
          if (r.events.some((e) => e.kind === 'selection')) {
            const justBefore = ticks.slice(0, i + 1).some((p, j) => jumps[j] === true && tick.tMs - p.tMs < TUNED_ENGINE.stillWindowMs);
            expect(justBefore, `selection at ${tick.tMs} after a changed view`).toBe(false);
          }
        });
      }),
      { numRuns: 200 },
    );
    // The 200 runs take about 4 s, a hair under Vitest's 5 s default, so a loaded machine timed the property out (spec
    // candlelight-costume, task 1). The property is unchanged; only its budget now matches its cost.
  }, 30_000);

  it('SAF-3b2: the generator produces changed views, pauses and selections (the property is not vacuous)', () => {
    let jumpTicks = 0;
    let pausedTicks = 0;
    let selections = 0;
    fc.assert(
      fc.property(fc.array(segmentArb, { maxLength: 8, size: 'medium' }), fc.integer({ min: 1500, max: 4000 }), (segments, dwellMs) => {
        const ticks = ticksOf(segments);
        jumpTicks += jumpsOf(ticks).filter(Boolean).length;
        let state = initialEngineState();
        for (const tick of ticks) {
          const r = step(state, sampleOf(tick), ACTIVE, configWith(dwellMs), ENV);
          state = r.state;
          if (state.pauses.has(REASON)) pausedTicks += 1;
          selections += r.events.filter((e) => e.kind === 'selection').length;
        }
      }),
      { numRuns: 200 },
    );
    expect(jumpTicks).toBeGreaterThan(100);
    expect(pausedTicks).toBeGreaterThan(1000);
    expect(selections).toBeGreaterThan(100);
  });
});

