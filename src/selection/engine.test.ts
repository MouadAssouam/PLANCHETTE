// Dwell core of the selection engine (task 7.2). Requirements 1.11, 2.7, 5.11, 7.1 to 7.7, 7.10.
// Pure code only: time and rectangles are passed in, so no browser and no clock.
import { describe, expect, it } from 'vitest';
import type { PointerSample } from '../pointer/sample.ts';
import { acknowledge, clearNotice, DEFAULT_DWELL_MS, initialEngineState, levelChanged, step } from './engine.ts';
import type { ActiveTarget, EngineConfig, EngineEnv, EngineEvent, EngineState } from './types.ts';

const config: EngineConfig = {
  dwellMs: DEFAULT_DWELL_MS,
  restZone: { x: 66, y: 37, w: 28, h: 26 },
  headDropDeg: 8, headDropWindowMs: 500,
  rollDeg: 10, rollWindowMs: 500,
  stillDeg: 2, stillWindowMs: 1000,
  faceGapMs: 500,
  belowRangeDeg: 3,
  heldRollDeg: 10, heldRollMs: 2000,
  reArmMs: 400,
  selectPulseMs: 1000,
};

const env: EngineEnv = {
  tabHidden: false, narrowScreen: false, pausedForCare: false,
  careEndsAtMs: null, hasInput: true, soundUnlocked: true,
};

// Two Targets well outside the Rest_Zone (CALL, and YES's neighbour NO).
const CALL: ActiveTarget = { id: 'call', rect: { x: 2, y: 9, w: 44, h: 25 }, chargeable: true };
const NO: ActiveTarget = { id: 'no', rect: { x: 96, y: 37, w: 25, h: 26 }, chargeable: true };
const GREY: ActiveTarget = { id: 'grey', rect: { x: 2, y: 70, w: 30, h: 25 }, chargeable: false };
const ACTIVE = [CALL, NO, GREY];

const ON_CALL = { x: 20, y: 20 };
const ON_NO = { x: 110, y: 50 };
const IN_REST = { x: 80, y: 50 };
const IN_GAP = { x: 60, y: 20 };
const ON_GREY = { x: 10, y: 80 };

function sample(tMs: number, position: PointerSample['position']): PointerSample {
  return { tMs, position, pose: null, source: 'mouse' };
}

// Feeds samples through step() in order and collects every event.
function run(
  samples: PointerSample[],
  start: EngineState = initialEngineState(),
  active: readonly ActiveTarget[] = ACTIVE,
  envIn: EngineEnv = env,
): { state: EngineState; events: EngineEvent[] } {
  let state = start;
  const events: EngineEvent[] = [];
  for (const s of samples) {
    const r = step(state, s, active, config, envIn);
    state = r.state;
    events.push(...r.events);
  }
  return { state, events };
}

const selections = (events: EngineEvent[]) => events.filter((e) => e.kind === 'selection');

describe('dwell core: the starting state', () => {
  it('DEFAULT_DWELL_MS is 1500 ms until the Dwell_Sweep runs', () => {
    expect(DEFAULT_DWELL_MS).toBe(1500);
  });

  it('starts with nothing charging and no sample time', () => {
    const s = initialEngineState();
    expect(s.chargingId).toBeNull();
    expect(s.charge).toBe(0);
    expect(s.lastTMs).toBeNull();
    expect(s.holdId).toBeNull();
  });
});

describe('dwell core: growth and selection', () => {
  it('grows the charge with elapsed time while the head is still on one Target (7.1)', () => {
    const { state, events } = run([sample(0, ON_CALL), sample(500, ON_CALL), sample(1000, ON_CALL)]);
    expect(state.chargingId).toBe('call');
    expect(state.charge).toBeCloseTo(1000 / DEFAULT_DWELL_MS, 10);
    expect(events).toEqual([]);
  });

  it('grows the charge while the pointer moves inside the same Target (7.1)', () => {
    const { state } = run([
      sample(0, { x: 10, y: 15 }),
      sample(750, { x: 30, y: 30 }),
      sample(1500, { x: 40, y: 12 }),
    ]);
    // The second and third samples are still on CALL, so the charge is the full 1500 ms and the selection has fired.
    expect(state.lastSelectionId).toBe('call');
  });

  it('emits exactly one selection at 1500 ms and resets the charge (7.2)', () => {
    const { state, events } = run([
      sample(0, ON_CALL),
      sample(500, ON_CALL),
      sample(1000, ON_CALL),
      sample(1500, ON_CALL),
    ]);
    expect(selections(events)).toEqual([{ kind: 'selection', id: 'call', tMs: 1500 }]);
    expect(state.charge).toBe(0);
    expect(state.chargingId).toBeNull();
  });

  it("emits one selection, not one per dwell period, after a long gap between two samples (7.2)", () => {
    // NO, not CALL: a head parked 10 s on an Urgent_Target without a Selection may not charge it (spec
    // camera-calibration, Requirement 17; see parked.saf-2.test.ts). The rule this test pins is about the gap.
    const { events } = run([sample(0, ON_NO), sample(10_000, ON_NO)]);
    expect(selections(events)).toEqual([{ kind: 'selection', id: 'no', tMs: 10_000 }]);
  });

  it('does not credit the gap before the first sample, so a lone first sample never selects (7.1)', () => {
    const { events } = run([sample(5_000, ON_CALL)]);
    expect(events).toEqual([]);
  });

  it('does not grow the charge when the clock goes backwards', () => {
    const { state } = run([sample(1000, ON_CALL), sample(500, ON_CALL)]);
    expect(state.charge).toBe(0);
  });
});

describe('dwell core: leaving a Target', () => {
  it('resets the charge when the pointer moves onto another Target, and the new Target starts at zero (7.3)', () => {
    const { state, events } = run([sample(0, ON_CALL), sample(1000, ON_CALL), sample(1100, ON_NO)]);
    expect(events).toEqual([]);
    expect(state.chargingId).toBe('no');
    expect(state.charge).toBe(0);
  });

  it('resets the charge when the pointer moves into a gap between Targets (7.3)', () => {
    const { state } = run([sample(0, ON_CALL), sample(1000, ON_CALL), sample(1100, IN_GAP)]);
    expect(state.chargingId).toBeNull();
    expect(state.charge).toBe(0);
  });

  it('resets the charge when the pointer leaves the board (position null) (7.3)', () => {
    const { state } = run([sample(0, ON_CALL), sample(1000, ON_CALL), sample(1100, null)]);
    expect(state.chargingId).toBeNull();
    expect(state.charge).toBe(0);
  });

  it('a Target left and re-entered starts again from zero, not from the old charge (7.3)', () => {
    const { state, events } = run([
      sample(0, ON_CALL), sample(1000, ON_CALL), // charge 1000/1500
      sample(1100, IN_GAP),                      // leave
      sample(1200, ON_CALL),                     // re-enter: starts at 0
      sample(2600, ON_CALL),                     // 1400 ms: still short of 1500
    ]);
    expect(events).toEqual([]);
    expect(state.charge).toBeCloseTo(1400 / DEFAULT_DWELL_MS, 10);
  });
});

describe('dwell core: one Target at a time, and no repeat selection', () => {
  it('a selected Target does not charge again while the pointer stays on it (7.5)', () => {
    const { state, events } = run([
      sample(0, ON_CALL), sample(1500, ON_CALL), // selected at 1500
      sample(2000, ON_CALL), sample(3500, ON_CALL), sample(5000, ON_CALL),
    ]);
    expect(selections(events)).toHaveLength(1);
    expect(state.charge).toBe(0);
    expect(state.chargingId).toBeNull();
  });

  it('a selected Target charges again only after the pointer has left it (7.5)', () => {
    const { events } = run([
      sample(0, ON_CALL), sample(1500, ON_CALL),  // selected
      sample(1600, IN_GAP),                       // leave
      sample(1700, ON_CALL), sample(3200, ON_CALL), // fresh dwell of 1500 ms
    ]);
    expect(selections(events).map((e) => e.kind === 'selection' && e.id)).toEqual(['call', 'call']);
  });

  it('charges at most one Target at a time (7.4)', () => {
    const { state } = run([sample(0, ON_CALL), sample(500, ON_NO), sample(1000, ON_NO)]);
    expect(state.chargingId).toBe('no');
    expect(state.charge).toBeCloseTo(500 / DEFAULT_DWELL_MS, 10);
  });

  it('a second Target that the pointer moves to is charged from zero (7.3, 7.4)', () => {
    const { state, events } = run([sample(0, ON_CALL), sample(900, ON_NO), sample(1500, ON_NO)]);
    expect(events).toEqual([]);
    expect(state.chargingId).toBe('no');
  });
});

describe('dwell core: the Rest_Zone and unusable Targets', () => {
  it('SAF-4: resting in the Rest_Zone charges nothing and selects nothing, however long', () => {
    const { state, events } = run([sample(0, IN_REST), sample(5_000, IN_REST), sample(60_000, IN_REST)]);
    expect(events).toEqual([]);
    expect(state.chargingId).toBeNull();
    expect(state.charge).toBe(0);
  });

  it('SAF-4: the Rest_Zone wins over a Target that overlaps it', () => {
    const overlapping: ActiveTarget = { id: 'wide', rect: { x: 50, y: 30, w: 60, h: 40 }, chargeable: true };
    const { events } = run([sample(0, IN_REST), sample(3_000, IN_REST)], initialEngineState(), [overlapping]);
    expect(events).toEqual([]);
  });

  it('SAF-4: leaving the Rest_Zone for a Target resets the charge', () => {
    const { state } = run([sample(0, IN_REST), sample(1000, ON_CALL)]);
    expect(state.chargingId).toBe('call');
    expect(state.charge).toBe(0);
  });

  it('charges nothing on a Target marked not chargeable (7.4)', () => {
    const { state, events } = run([sample(0, ON_GREY), sample(3_000, ON_GREY)]);
    expect(events).toEqual([]);
    expect(state.chargingId).toBeNull();
  });
});

describe('dwell core: a Level change', () => {
  it('sets the charge to zero, so the next sample on the same Target starts over (2.7)', () => {
    const { state: charged } = run([sample(0, ON_CALL), sample(1000, ON_CALL)]);
    expect(charged.charge).toBeGreaterThan(0);

    const changed = levelChanged(charged);
    expect(changed.charge).toBe(0);
    expect(changed.chargingId).toBeNull();

    const { events } = run([sample(1100, ON_CALL), sample(2000, ON_CALL)], changed);
    // Only 900 ms since the change on the same Target, so no selection yet.
    expect(events).toEqual([]);
  });
});

// Pauses (task 7.3). Requirements 8.1 to 8.4, 8.10, 8.12, 8.13, 10.8, 18.1 to 18.3, 3.8, 5.12.

const HEAD = { yawDeg: 0, pitchDeg: 0, rollDeg: 0 };

// A demo-pointer sample: a head-pose source, so pose null means the face is lost.
function demo(tMs: number, position: PointerSample['position'], pose: PointerSample['pose']): PointerSample {
  return { tMs, position, pose, source: 'demo' };
}

const withEnv = (over: Partial<EngineEnv>): EngineEnv => ({ ...env, ...over });

describe('pauses: screen hidden, narrow screen, no input, care', () => {
  it('SAF-5: a hidden tab pauses, clears the partial dwell and logs pause-start then nothing selected', () => {
    const { state, events } = run(
      [sample(0, ON_CALL), sample(1000, ON_CALL), sample(1100, ON_CALL)],
      initialEngineState(),
      ACTIVE,
      withEnv({ tabHidden: true }),
    );
    expect(events).toEqual([{ kind: 'pause-start', reason: 'screen-hidden', tMs: 0 }]);
    expect(state.pauses.has('screen-hidden')).toBe(true);
    expect(state.charge).toBe(0);
    expect(state.chargingId).toBeNull();
  });

  it('SAF-5: a pause logs its end, and a Target under the pointer does not charge until Re_Arm ends (9.6)', () => {
    const paused = withEnv({ tabHidden: true });
    const first = run([sample(0, ON_CALL), sample(1000, ON_CALL)], initialEngineState(), ACTIVE, paused);
    const resumed = run([sample(1100, ON_CALL), sample(2000, ON_CALL)], first.state, ACTIVE, env);
    expect(resumed.events).toEqual([{ kind: 'pause-end', reason: 'screen-hidden', tMs: 1100 }]);
    expect(resumed.state.reArming).toBe(true);
    expect(resumed.state.charge).toBe(0);
  });

  it('SAF-5: a narrow screen (3.8) pauses with screen-too-narrow, and nothing selects however long', () => {
    const { events } = run(
      [sample(0, ON_CALL), sample(2000, ON_CALL), sample(4000, ON_CALL)],
      initialEngineState(),
      ACTIVE,
      withEnv({ narrowScreen: true }),
    );
    expect(events).toEqual([{ kind: 'pause-start', reason: 'screen-too-narrow', tMs: 0 }]);
  });

  it('SAF-5: no input (neither Mouse_Mode nor the Demo_Pointer) pauses with no-input (5.12)', () => {
    const { state, events } = run([sample(0, ON_CALL)], initialEngineState(), ACTIVE, withEnv({ hasInput: false }));
    expect(state.pauses.has('no-input')).toBe(true);
    expect(events).toEqual([{ kind: 'pause-start', reason: 'no-input', tMs: 0 }]);
  });

  it('SAF-5: paused for care holds until careEndsAtMs and ends by itself on that instant', () => {
    const care = withEnv({ pausedForCare: true, careEndsAtMs: 600_000 });
    const held = run([sample(0, ON_CALL), sample(599_999, ON_CALL)], initialEngineState(), ACTIVE, care);
    expect(held.state.pauses.has('paused-for-care')).toBe(true);
    expect(held.events).toEqual([{ kind: 'pause-start', reason: 'paused-for-care', tMs: 0 }]);

    const ended = run([sample(600_000, ON_CALL)], held.state, ACTIVE, care);
    expect(ended.events).toEqual([{ kind: 'pause-end', reason: 'paused-for-care', tMs: 600_000 }]);
    expect(ended.state.pauses.size).toBe(0);
  });

  it('SAF-5: a care pause with a Target under the pointer selects nothing during the pause', () => {
    const care = withEnv({ pausedForCare: true, careEndsAtMs: 600_000 });
    const { events } = run([sample(0, ON_CALL), sample(5000, ON_CALL)], initialEngineState(), ACTIVE, care);
    expect(selections(events)).toEqual([]);
  });
});

describe('pauses: the pose-based reasons', () => {
  it('SAF-5: Face_Out_Of_View holds the Charge without growing it for 500 ms, then pauses at 501 ms', () => {
    const charged = run([demo(0, ON_CALL, HEAD), demo(1000, ON_CALL, HEAD)]).state;
    expect(charged.charge).toBeCloseTo(1000 / DEFAULT_DWELL_MS, 10);

    const atLimit = run([demo(1100, null, null), demo(1600, null, null)], charged);
    expect(atLimit.state.charge).toBeCloseTo(1000 / DEFAULT_DWELL_MS, 10);
    expect(atLimit.state.pauses.has('face-out-of-view')).toBe(false);
    expect(atLimit.events).toEqual([]);

    const past = run([demo(1601, null, null)], atLimit.state);
    expect(past.state.pauses.has('face-out-of-view')).toBe(true);
    expect(past.state.charge).toBe(0);
    expect(past.events).toEqual([{ kind: 'pause-start', reason: 'face-out-of-view', tMs: 1601 }]);
  });

  it('SAF-5: a face that returns within 500 ms resumes without a pause and without a credit for the gap', () => {
    const charged = run([demo(0, ON_CALL, HEAD), demo(500, ON_CALL, HEAD)]).state;
    const back = run([demo(600, null, null), demo(800, ON_CALL, HEAD)], charged);
    expect(back.events).toEqual([]);
    expect(back.state.pauses.size).toBe(0);
    // Growth resumes from the held charge, and the 300 ms with no pose adds nothing.
    expect(back.state.charge).toBeLessThanOrEqual(1);
    expect(back.state.charge).toBeCloseTo((500 + 200) / DEFAULT_DWELL_MS, 10);
  });

  it('SAF-5: Mouse_Mode never reaches face-out-of-view, because it has no pose source', () => {
    const { state, events } = run([sample(0, ON_CALL), sample(5000, null), sample(9000, null)]);
    expect(state.pauses.has('face-out-of-view')).toBe(false);
    expect(events.some((e) => e.kind === 'pause-start')).toBe(false);
  });

  it('SAF-5: Head_Below_Range holds at a pitch more than 3° below the Default_Range floor, not at 3°', () => {
    // The floor is 8° down, so the range ends at -8°, and a pitch of -11° is still in range.
    const edge = run([demo(0, IN_GAP, { ...HEAD, pitchDeg: -11 })]);
    expect(edge.state.pauses.has('head-below-range')).toBe(false);

    const below = run([demo(0, IN_GAP, { ...HEAD, pitchDeg: -11.01 })]);
    expect(below.state.pauses.has('head-below-range')).toBe(true);
    expect(below.events).toEqual([{ kind: 'pause-start', reason: 'head-below-range', tMs: 0 }]);
  });

  it('SAF-3: a head held rolled at 10° for 1999 ms does not pause, and at 2000 ms it does (8.12)', () => {
    const rolled = { ...HEAD, rollDeg: 10 };
    const short = run([demo(0, IN_GAP, rolled), demo(1999, IN_GAP, rolled)]);
    expect(short.state.pauses.has('head-held-rolled')).toBe(false);

    const held = run([demo(2000, IN_GAP, rolled)], short.state);
    expect(held.state.pauses.has('head-held-rolled')).toBe(true);
    expect(held.events).toEqual([{ kind: 'pause-start', reason: 'head-held-rolled', tMs: 2000 }]);
  });

  it('SAF-3: a roll of 9.99° never starts Head_Held_Rolled, however long it lasts', () => {
    const under = { ...HEAD, rollDeg: 9.99 };
    const { state } = run([demo(0, IN_GAP, under), demo(5000, IN_GAP, under)]);
    expect(state.pauses.has('head-held-rolled')).toBe(false);
  });

  it('SAF-3: Head_Held_Rolled ends on the first sample back under 10°, and logs the end there', () => {
    const rolled = { ...HEAD, rollDeg: -12 };
    const paused = run([demo(0, IN_GAP, rolled), demo(2000, IN_GAP, rolled)]);
    expect(paused.state.pauses.has('head-held-rolled')).toBe(true);

    const back = run([demo(2100, IN_GAP, { ...HEAD, rollDeg: -9.9 })], paused.state);
    expect(back.state.pauses.size).toBe(0);
    expect(back.events).toEqual([{ kind: 'pause-end', reason: 'head-held-rolled', tMs: 2100 }]);
  });

  it('SAF-3: a roll that dips under 10° restarts the 2 s count from the next time it reaches 10°', () => {
    const rolled = { ...HEAD, rollDeg: 10 };
    const dip = run([
      demo(0, IN_GAP, rolled),
      demo(1500, IN_GAP, { ...HEAD, rollDeg: 9 }),
      demo(1600, IN_GAP, rolled),
      demo(3000, IN_GAP, rolled), // only 1400 ms since 1600
    ]);
    expect(dip.state.pauses.has('head-held-rolled')).toBe(false);
  });

  it('SAF-3: Head_Held_Rolled never holds without a head pose, so it is off in Mouse_Mode (8.13)', () => {
    const { state } = run([sample(0, IN_GAP), sample(5000, IN_GAP)]);
    expect(state.pauses.has('head-held-rolled')).toBe(false);
    expect(state.rollHeldSinceMs).toBeNull();
  });
});

describe('pauses: charge, Confirm_Offer and the event log', () => {
  it('a pause clears a partial dwell, so the Target restarts from zero after it (8.2)', () => {
    const paused = run([demo(0, ON_CALL, HEAD), demo(1000, ON_CALL, HEAD), demo(1100, ON_CALL, HEAD)], initialEngineState(), ACTIVE, withEnv({ tabHidden: true }));
    expect(paused.state.charge).toBe(0);
    const resumed = run([demo(1200, ON_CALL, HEAD), demo(2000, ON_CALL, HEAD)], paused.state);
    expect(selections(resumed.events)).toEqual([]);
  });

  it('closes an open Confirm_Offer as not confirmed when a pause starts (10.8)', () => {
    const start = { ...initialEngineState(), confirm: { urgent: 'call' as const, openedMs: 0 } };
    const { state, events } = run([sample(100, IN_GAP)], start, ACTIVE, withEnv({ tabHidden: true }));
    expect(state.confirm).toBeNull();
    expect(events).toContainEqual({ kind: 'confirm-close', urgent: 'call', confirmed: false, tMs: 100 });
    expect(events).toContainEqual({ kind: 'pause-start', reason: 'screen-hidden', tMs: 100 });
  });

  it('SAF-5: one pause reason that holds for several samples emits pause-start once', () => {
    const { events } = run([sample(0, null), sample(100, null), sample(200, null)], initialEngineState(), ACTIVE, withEnv({ narrowScreen: true }));
    expect(events.filter((e) => e.kind === 'pause-start')).toHaveLength(1);
  });

  it('SAF-5: a head held rolled during a no-pose stretch never counts as held (no pose, no roll)', () => {
    const { state } = run([demo(0, IN_GAP, { ...HEAD, rollDeg: 12 }), demo(1000, null, null), demo(2500, IN_GAP, { ...HEAD, rollDeg: 12 })]);
    expect(state.pauses.has('head-held-rolled')).toBe(false);
  });
});

// Head-drop and roll guard, and Re_Arm (task 7.4). Requirements 9.1 to 9.4 and 9.6.

const DROPPED = { yawDeg: 0, pitchDeg: -8, rollDeg: 0 };
const ROLLED = { yawDeg: 0, pitchDeg: 0, rollDeg: 10 };

describe('head-drop and roll guard', () => {
  it('SAF-3: a Head_Drop of 8° inside 500 ms blocks charge and sets the charge to zero (9.1)', () => {
    const { state, events } = run([
      demo(0, ON_CALL, HEAD),
      demo(1000, ON_CALL, HEAD),
      demo(1200, ON_CALL, DROPPED),
    ]);
    expect(state.guardBlocked).toBe(true);
    expect(state.chargingId).toBeNull();
    expect(state.charge).toBe(0);
    expect(events).toEqual([]);
  });

  it('SAF-3: a fall of 8° at exactly 500 ms blocks, and a fall of 7.99° does not (9.1)', () => {
    expect(run([demo(0, IN_GAP, HEAD), demo(500, IN_GAP, DROPPED)]).state.guardBlocked).toBe(true);
    const shallow = { ...HEAD, pitchDeg: -7.99 };
    expect(run([demo(0, IN_GAP, HEAD), demo(500, IN_GAP, shallow)]).state.guardBlocked).toBe(false);
  });

  it('SAF-3: an 8° fall that takes 501 ms does not block (9.1)', () => {
    expect(run([demo(0, IN_GAP, HEAD), demo(501, IN_GAP, DROPPED)]).state.guardBlocked).toBe(false);
  });

  it('SAF-3: a Sideways_Roll of 10° inside 500 ms blocks, either way, and 9.99° does not (9.1)', () => {
    expect(run([demo(0, IN_GAP, HEAD), demo(500, IN_GAP, ROLLED)]).state.guardBlocked).toBe(true);
    const left = { ...HEAD, rollDeg: -10 };
    expect(run([demo(0, IN_GAP, HEAD), demo(500, IN_GAP, left)]).state.guardBlocked).toBe(true);
    const under = { ...HEAD, rollDeg: 9.99 };
    expect(run([demo(0, IN_GAP, HEAD), demo(500, IN_GAP, under)]).state.guardBlocked).toBe(false);
  });

  it('SAF-3: samples with no head pose are not guarded, so a gap does not count as a drop (9.4)', () => {
    const { state } = run([demo(0, IN_GAP, HEAD), demo(600, null, null), demo(1000, IN_GAP, DROPPED)]);
    expect(state.guardBlocked).toBe(false);
  });

  it('SAF-3: Mouse_Mode is never guarded, because it has no head pose (9.4)', () => {
    const { state } = run([sample(0, ON_CALL), sample(300, ON_CALL), sample(600, ON_CALL)]);
    expect(state.guardBlocked).toBe(false);
  });

  it('SAF-3: the guard holds until Head_Still has held for its window, then clears and starts Re_Arm (9.2, 9.6)', () => {
    // The head drops at 400 ms and stays down; a sample every 50 ms.
    const samples: PointerSample[] = Array.from({ length: 34 }, (_, i) => demo(i * 50, IN_GAP, i < 8 ? HEAD : DROPPED));
    const until = (tMs: number) => run(samples.filter((s) => s.tMs <= tMs)).state;
    // Head_Still is judged on levels, each a 250 ms average (spec camera-calibration, task 10). At 1540 ms the window
    // starts at 500 ms, whose level still averages in two samples from before the fall: 2.7° from the settled level.
    expect(until(1540).guardBlocked).toBe(true);
    expect(until(1540).reArming).toBe(false);
    // From 1650 ms the window starts at 650 ms, past the reach of the fall: still, by 250 ms after the old rule's 1400.
    expect(until(1650).guardBlocked).toBe(false);
    expect(until(1650).reArming).toBe(true);
  });

  it('SAF-3 regression (spec camera-calibration, task 10): a head with a continuous tremor can be still, so one guard trip does not lock the patient out', () => {
    // A 2° tremor at 6 Hz on yaw and pitch, a drop of 8° at 400 ms, and the tremor going on. Read as the spread of
    // the pose, the tremor's 4° was never still, and the guard never cleared again (docs/evidence/counterexamples.md).
    const tremor = (tMs: number, base: number) => ({
      yawDeg: 2 * Math.sin((2 * Math.PI * 6 * tMs) / 1000),
      pitchDeg: base + 2 * Math.sin((2 * Math.PI * 6 * tMs) / 1000 + Math.PI / 2),
      rollDeg: 0,
    });
    const samples: PointerSample[] = Array.from({ length: 40 }, (_, i) => demo(i * 50, IN_GAP, tremor(i * 50, i < 8 ? 0 : -8)));
    const until = (tMs: number) => run(samples.filter((s) => s.tMs <= tMs)).state;
    expect(until(400).guardBlocked).toBe(true);
    expect(until(1540).guardBlocked).toBe(true);
    // On the level, the tremor is 0.4°: the head is still by the same moment as without it.
    expect(until(1650).guardBlocked).toBe(false);
  });

  it('SAF-3: a head that is still for 999 ms of the window is not yet still', () => {
    const { state } = run([
      demo(0, IN_GAP, HEAD),
      demo(400, IN_GAP, DROPPED),
      demo(1399, IN_GAP, DROPPED),
    ]);
    // At 1399 ms the newest sample at least 1000 ms old is the one at 0 ms (pitch 0). The window therefore
    // includes the fall to -8 at 400 ms, so the head is not still yet.
    expect(state.guardBlocked).toBe(true);
  });

  it('SAF-3: a pointer parked on CALL during a drop selects nothing, and charges only after Re_Arm (9.2, 9.3, 9.6)', () => {
    const samples: PointerSample[] = [demo(0, ON_CALL, HEAD)];
    for (let t = 400; t <= 2000; t += 200) samples.push(demo(t, ON_CALL, DROPPED));
    for (let t = 2200; t <= 2600; t += 200) samples.push(demo(t, IN_REST, DROPPED));
    samples.push(demo(2800, ON_CALL, DROPPED), demo(4300, ON_CALL, DROPPED));
    const { events } = run(samples);
    expect(selections(events)).toEqual([{ kind: 'selection', id: 'call', tMs: 4300 }]);
  });
});

// The roll gate (task 11.9, Requirement 8.12 as amended). While the head is rolled heldRollDeg or more, no Target
// charges from the first sample; the Pause, its message and its log entries start heldRollMs later.
describe('the roll gate', () => {
  const ROLLED = { ...HEAD, rollDeg: 12 };
  // Just under this test's heldRollDeg (10°), reached slowly enough to start no Sideways_Roll.
  const EASED = { ...HEAD, rollDeg: 9.9 };

  it('SAF-3: while the head is rolled at heldRollDeg or more, no Target charges, before the Pause starts', () => {
    const gated = run([demo(0, ON_CALL, ROLLED), demo(1000, ON_CALL, ROLLED), demo(1999, ON_CALL, ROLLED)]);
    expect(gated.state.charge).toBe(0);
    expect(gated.state.chargingId).toBeNull();
    expect(gated.state.pauses.has('head-held-rolled')).toBe(false);
    expect(selections(gated.events)).toEqual([]);
  });

  it('SAF-3: a charge under way goes to zero when the roll reaches heldRollDeg', () => {
    const half = run([demo(0, ON_CALL, HEAD), demo(700, ON_CALL, HEAD)]);
    expect(half.state.charge).toBeCloseTo(700 / DEFAULT_DWELL_MS, 10);
    const gated = run([demo(800, ON_CALL, ROLLED)], half.state);
    expect(gated.state.charge).toBe(0);
    expect(gated.state.chargingId).toBeNull();
  });

  it('SAF-3: the gate is on at heldRollDeg exactly, and just under it the head may charge', () => {
    const atGate = run([demo(0, ON_CALL, { ...HEAD, rollDeg: config.heldRollDeg })]).state;
    expect(atGate.chargingId).toBeNull();
    const under = run([demo(0, ON_CALL, { ...HEAD, rollDeg: config.heldRollDeg - 0.01 })]).state;
    expect(under.chargingId).toBe('call');
  });

  it('SAF-3: when the roll eases under heldRollDeg before the Pause started, Re_Arm applies: nothing charges until the pointer has rested (9.6)', () => {
    const gated = run([demo(0, ON_CALL, ROLLED), demo(1000, ON_CALL, ROLLED)]);
    const eased = run([demo(1100, ON_CALL, EASED)], gated.state);
    expect(eased.state.pauses.size).toBe(0);
    expect(eased.events).toEqual([]);
    expect(eased.state.reArming).toBe(true);

    const onCall = run([demo(1200, ON_CALL, HEAD), demo(2600, ON_CALL, HEAD)], eased.state);
    expect(onCall.state.charge).toBe(0);
    expect(selections(onCall.events)).toEqual([]);

    const rested = run([demo(2700, IN_REST, HEAD), demo(3100, IN_REST, HEAD)], onCall.state);
    expect(rested.state.reArming).toBe(false);
    const again = run([demo(3200, ON_CALL, HEAD), demo(4700, ON_CALL, HEAD)], rested.state);
    expect(selections(again.events)).toEqual([{ kind: 'selection', id: 'call', tMs: 4700 }]);
  });

  it('SAF-3: the rest time for Re_Arm does not count while the gate holds, even with the pointer in the Rest_Zone', () => {
    // The roll eases slowly (12° to 10.5° to 9.9°), so the Sideways_Roll guard stays out of this.
    const gated = run([demo(0, ON_CALL, ROLLED), demo(1000, ON_CALL, ROLLED), demo(1100, IN_REST, { ...HEAD, rollDeg: 10.5 })]).state;
    // While the gate holds there is no Re_Arm yet and no rest time, even with the pointer already in the Rest_Zone.
    expect(gated.reArming).toBe(false);
    expect(gated.restSinceMs).toBeNull();

    // The roll comes under heldRollDeg at 1200 ms and stays there: Re_Arm starts at 1200 ms, and its 400 ms count from
    // that sample.
    const eased = run([demo(1200, IN_REST, EASED)], gated).state;
    expect(eased.reArming).toBe(true);
    expect(eased.restSinceMs).toBe(1200);
    expect(run([demo(1599, IN_REST, EASED)], eased).state.reArming).toBe(true);
    expect(run([demo(1600, IN_REST, EASED)], eased).state.reArming).toBe(false);
  });

  it('SAF-3: Mouse_Mode has no roll gate, because it carries no head pose (8.13)', () => {
    const { state } = run([sample(0, ON_CALL), sample(1000, ON_CALL)]);
    expect(state.charge).toBeCloseTo(1000 / DEFAULT_DWELL_MS, 10);
    expect(state.reArming).toBe(false);
  });
});

describe('Re_Arm', () => {
  it('SAF-3: after a held roll ends, a Target under the pointer charges only after 400 ms of rest (9.6, 8.12)', () => {
    const rolled = { ...HEAD, rollDeg: 12 };
    const paused = run([demo(0, ON_CALL, rolled), demo(2000, ON_CALL, rolled)]);
    expect(paused.state.pauses.has('head-held-rolled')).toBe(true);

    // The roll falls back to 9.9°, under the held-roll threshold and under the Sideways_Roll change.
    const back = run([demo(2100, ON_CALL, { ...HEAD, rollDeg: 9.9 })], paused.state);
    expect(back.events).toEqual([{ kind: 'pause-end', reason: 'head-held-rolled', tMs: 2100 }]);
    expect(back.state.reArming).toBe(true);

    const onCall = run([demo(3000, ON_CALL, HEAD)], back.state);
    expect(onCall.state.charge).toBe(0);
    expect(selections(onCall.events)).toEqual([]);

    const rest = run([demo(3100, IN_REST, HEAD), demo(3500, IN_REST, HEAD)], onCall.state);
    expect(rest.state.reArming).toBe(false);

    const again = run([demo(3600, ON_CALL, HEAD), demo(5100, ON_CALL, HEAD)], rest.state);
    expect(selections(again.events)).toEqual([{ kind: 'selection', id: 'call', tMs: 5100 }]);
  });

  it('SAF-3: a pause that ends with the pointer already in the Rest_Zone counts its 400 ms from the pause end (9.6)', () => {
    const paused = run([sample(0, IN_REST), sample(500, IN_REST)], initialEngineState(), ACTIVE, withEnv({ tabHidden: true }));
    expect(paused.state.restSinceMs).toBeNull();

    const early = run([sample(1000, IN_REST), sample(1399, IN_REST)], paused.state);
    expect(early.state.reArming).toBe(true);

    const done = run([sample(1400, IN_REST)], early.state);
    expect(done.state.reArming).toBe(false);
  });

  it('SAF-3: Re_Arm needs 400 ms of unbroken rest, not rest time added up', () => {
    const paused = run([sample(0, IN_REST)], initialEngineState(), ACTIVE, withEnv({ tabHidden: true }));
    const { state } = run(
      [
        sample(1000, IN_REST),
        sample(1300, IN_REST),
        sample(1350, IN_GAP),
        sample(1400, IN_REST),
        sample(1700, IN_REST),
      ],
      paused.state,
    );
    expect(state.reArming).toBe(true);

    const done = run([sample(1800, IN_REST)], state);
    expect(done.state.reArming).toBe(false);
  });

  it('SAF-3: Mouse_Mode: a pause end re-arms, and the Target under the pointer charges after 400 ms of rest', () => {
    const paused = run([sample(0, ON_CALL), sample(1000, ON_CALL)], initialEngineState(), ACTIVE, withEnv({ tabHidden: true }));
    const resumed = run([sample(1100, ON_CALL)], paused.state);
    expect(resumed.state.charge).toBe(0);

    const rested = run([sample(1200, IN_REST), sample(1600, IN_REST)], resumed.state);
    expect(rested.state.reArming).toBe(false);

    const charged = run([sample(1700, ON_CALL), sample(3200, ON_CALL)], rested.state);
    expect(selections(charged.events)).toEqual([{ kind: 'selection', id: 'call', tMs: 3200 }]);
  });
});

// Confirm_Offer and Unconfirmed_Notices (task 7.5). Requirements 2.8, 10.1, 10.4 to 10.13 and 17.13, and the
// pause-message rules of Amendment 3 at task 5.2. Confirm_Targets sit where src/board/layout.ts puts them.

const CONFIRM_CALL: ActiveTarget = { id: 'confirm-call', rect: { x: 48, y: 9, w: 48, h: 25 }, chargeable: true };
const CONFIRM_CB: ActiveTarget = { id: 'confirm-cant-breathe', rect: { x: 48, y: 9, w: 64, h: 26 }, chargeable: true };
const CANT: ActiveTarget = { id: 'cant-breathe', rect: { x: 114, y: 9, w: 44, h: 25 }, chargeable: true };
const OFFER_ACTIVE = [CALL, CANT, NO, CONFIRM_CALL, CONFIRM_CB];

const ON_CANT = { x: 150, y: 20 };
const ON_CONFIRM_CALL = { x: 60, y: 20 };
const OUT = { x: 150, y: 60 };     // on no Target and in no panel
const UNDER = { x: 100, y: 32 };   // inside the overlap target below and outside CONFIRM_CALL

const OVERLAPPED: ActiveTarget = { id: 'under', rect: { x: 90, y: 30, w: 20, h: 10 }, chargeable: true };

const SPEECH_OR_ALERT = ['speak', 'alert-start', 'alert-repeat'];

describe('SAF-2: the Confirm_Offer opens, waits and closes', () => {
  it('SAF-2: selecting CALL opens its Confirm_Offer with no speech, no Alert and no time limit (10.1, 10.4, 10.6)', () => {
    const { state, events } = run(
      [sample(0, ON_CALL), sample(1500, ON_CALL), sample(61_500, IN_REST)],
      initialEngineState(),
      OFFER_ACTIVE,
    );
    expect(state.confirm).toEqual({ urgent: 'call', openedMs: 1500 });
    expect(events).toEqual([
      { kind: 'selection', id: 'call', tMs: 1500 },
      { kind: 'confirm-open', urgent: 'call', tMs: 1500 },
    ]);
  });

  it('SAF-2: CAN\'T BREATHE opens its own Confirm_Offer the same way (10.1)', () => {
    const { state } = run([sample(0, ON_CANT), sample(1500, ON_CANT)], initialEngineState(), OFFER_ACTIVE);
    expect(state.confirm).toEqual({ urgent: 'cant-breathe', openedMs: 1500 });
  });

  it('SAF-2: selecting the Confirm_Target starts the Alert and speaks it, closes the offer as confirmed and leaves no notice (10.5, 10.9, 11.1)', () => {
    const { state, events } = run(
      [sample(0, ON_CALL), sample(1500, ON_CALL), sample(1600, ON_CONFIRM_CALL), sample(3100, ON_CONFIRM_CALL)],
      initialEngineState(),
      OFFER_ACTIVE,
    );
    expect(events).toEqual([
      { kind: 'selection', id: 'call', tMs: 1500 },
      { kind: 'confirm-open', urgent: 'call', tMs: 1500 },
      { kind: 'selection', id: 'confirm-call', tMs: 3100 },
      { kind: 'confirm-close', urgent: 'call', confirmed: true, tMs: 3100 },
      { kind: 'alert-start', urgent: 'call', tMs: 3100 },
      { kind: 'speak', textKey: 'call', tMs: 3100 },
    ]);
    expect(state.confirm).toBeNull();
    expect(state.unconfirmed).toEqual([]);
  });

  it('SAF-2: another Selection closes the offer as not confirmed, raises one notice, and goes ahead (10.7, 10.9, 10.11)', () => {
    const { state, events } = run(
      [sample(0, ON_CALL), sample(1500, ON_CALL), sample(1600, ON_NO), sample(3100, ON_NO)],
      initialEngineState(),
      OFFER_ACTIVE,
    );
    expect(state.unconfirmed).toEqual([{ urgent: 'call', selectedMs: 1500 }]);
    expect(state.confirm).toBeNull();
    expect(events).toContainEqual({ kind: 'confirm-close', urgent: 'call', confirmed: false, tMs: 3100 });
    expect(events).toContainEqual({ kind: 'unconfirmed', urgent: 'call', selectedMs: 1500 });
    expect(events).toContainEqual({ kind: 'selection', id: 'no', tMs: 3100 });
    expect(events.some((e) => SPEECH_OR_ALERT.includes(e.kind))).toBe(false);
  });

  it('SAF-2: selecting the other Urgent_Target closes the first offer as not confirmed and opens its own (10.7)', () => {
    const { state, events } = run(
      [sample(0, ON_CALL), sample(1500, ON_CALL), sample(1600, ON_CANT), sample(3100, ON_CANT)],
      initialEngineState(),
      OFFER_ACTIVE,
    );
    expect(state.confirm).toEqual({ urgent: 'cant-breathe', openedMs: 3100 });
    expect(state.unconfirmed).toEqual([{ urgent: 'call', selectedMs: 1500 }]);
    expect(events).toContainEqual({ kind: 'confirm-close', urgent: 'call', confirmed: false, tMs: 3100 });
    expect(events).toContainEqual({ kind: 'confirm-open', urgent: 'cant-breathe', tMs: 3100 });
  });

  it('SAF-2: selecting the Urgent_Target whose offer is already open keeps that offer and its original time (10.1)', () => {
    const { state, events } = run(
      [sample(0, ON_CALL), sample(1500, ON_CALL), sample(1600, OUT), sample(1700, ON_CALL), sample(3200, ON_CALL)],
      initialEngineState(),
      OFFER_ACTIVE,
    );
    expect(state.confirm).toEqual({ urgent: 'call', openedMs: 1500 });
    expect(events.filter((e) => e.kind === 'confirm-open')).toHaveLength(1);
    expect(events.filter((e) => e.kind === 'confirm-close')).toHaveLength(0);
    expect(events).toContainEqual({ kind: 'selection', id: 'call', tMs: 3200 });
  });

  it('SAF-2: a Confirm_Target charges only while its own offer is open (10.1)', () => {
    const { state, events } = run(
      [sample(0, ON_CONFIRM_CALL), sample(3000, ON_CONFIRM_CALL)],
      initialEngineState(),
      OFFER_ACTIVE,
    );
    expect(events).toEqual([]);
    expect(state.chargingId).toBeNull();
  });

  it('SAF-2: a Target under an open Confirm_Target does not charge, and charges when no offer is open (10.10, 1.11)', () => {
    const active = [CALL, OVERLAPPED, CONFIRM_CALL];
    const offered = { ...initialEngineState(), confirm: { urgent: 'call' as const, openedMs: 0 } };
    const held = run([sample(0, UNDER), sample(3000, UNDER)], offered, active);
    expect(held.events).toEqual([]);
    expect(held.state.chargingId).toBeNull();

    const free = run([sample(0, UNDER), sample(1500, UNDER)], initialEngineState(), active);
    expect(selections(free.events)).toEqual([{ kind: 'selection', id: 'under', tMs: 1500 }]);
  });

  it('SAF-2: a Level change keeps an open Confirm_Offer (2.8)', () => {
    const offered = { ...initialEngineState(), confirm: { urgent: 'call' as const, openedMs: 1500 } };
    expect(levelChanged(offered).confirm).toEqual({ urgent: 'call', openedMs: 1500 });
  });
});

describe('SAF-2: a Pause closes the offer and leaves a notice', () => {
  it('SAF-2: a Pause closes an open offer as not confirmed and raises a notice with CALL\'s selection time (10.8, 10.9)', () => {
    const first = run([sample(0, ON_CALL), sample(1500, ON_CALL)], initialEngineState(), OFFER_ACTIVE);
    const paused = run([sample(1600, OUT)], first.state, OFFER_ACTIVE, withEnv({ hasInput: false }));
    expect(paused.state.confirm).toBeNull();
    expect(paused.state.unconfirmed).toEqual([{ urgent: 'call', selectedMs: 1500 }]);
    expect(paused.events).toContainEqual({ kind: 'confirm-close', urgent: 'call', confirmed: false, tMs: 1600 });
    expect(paused.events.some((e) => SPEECH_OR_ALERT.includes(e.kind))).toBe(false);
  });

  it('SAF-2: a Pause raises the notice for CAN\'T BREATHE with its own selection time (10.11)', () => {
    const first = run([sample(0, ON_CANT), sample(1500, ON_CANT)], initialEngineState(), OFFER_ACTIVE);
    const paused = run([sample(1600, OUT)], first.state, OFFER_ACTIVE, withEnv({ tabHidden: true }));
    expect(paused.state.unconfirmed).toEqual([{ urgent: 'cant-breathe', selectedMs: 1500 }]);
  });

  it('SAF-2: a notice survives Level changes and Pauses, and the nurse clears one notice at a time (10.12, 17.13)', () => {
    const start = {
      ...initialEngineState(),
      unconfirmed: [
        { urgent: 'call' as const, selectedMs: 1500 },
        { urgent: 'cant-breathe' as const, selectedMs: 9000 },
      ],
    };
    const changed = levelChanged(start);
    expect(changed.unconfirmed).toHaveLength(2);

    const paused = run([sample(1600, OUT)], changed, OFFER_ACTIVE, withEnv({ hasInput: false }));
    expect(paused.state.unconfirmed).toHaveLength(2);

    const cleared = clearNotice(paused.state, 0, 2000);
    expect(cleared.state.unconfirmed).toEqual([{ urgent: 'cant-breathe', selectedMs: 9000 }]);
    expect(cleared.events).toEqual([{ kind: 'notice-cleared', urgent: 'call', selectedMs: 1500, tMs: 2000 }]);

    const none = clearNotice(cleared.state, 5, 2100);
    expect(none.state.unconfirmed).toHaveLength(1);
    expect(none.events).toEqual([]);
  });
});

describe('SAF-2: no Confirm_Offer while a pause message is shown or fading (Amendment 3 at task 5.2)', () => {
  // The no-input Pause runs from 0 to 1000 ms. Its message is shown or fading until 1000 + 2000 + 300 = 3300 ms.
  const rested = () => {
    const paused = run([sample(0, IN_REST)], initialEngineState(), OFFER_ACTIVE, withEnv({ hasInput: false }));
    return run([sample(1000, IN_REST), sample(1400, IN_REST)], paused.state, OFFER_ACTIVE).state;
  };

  it('SAF-2: a selection that completes while the message is fading selects but opens no offer (rule b)', () => {
    const start = rested();
    const { events, state } = run(
      [sample(1799, ON_CALL), sample(3299, ON_CALL)],
      start,
      OFFER_ACTIVE,
    );
    expect(selections(events)).toEqual([{ kind: 'selection', id: 'call', tMs: 3299 }]);
    expect(events.some((e) => e.kind === 'confirm-open')).toBe(false);
    expect(state.confirm).toBeNull();
  });

  it('SAF-2: the same selection opens its offer once the fade has ended (rule b)', () => {
    const start = rested();
    const { events, state } = run([sample(1800, ON_CALL), sample(3300, ON_CALL)], start, OFFER_ACTIVE);
    expect(events).toContainEqual({ kind: 'confirm-open', urgent: 'call', tMs: 3300 });
    expect(state.confirm).toEqual({ urgent: 'call', openedMs: 3300 });
  });
});
// Alerts (task 7.6). Requirements 10.5, 11.1, 11.9, 11.10, 11.12, 11.13, 11.14, 11.16, 11.17 and 18.5.
// The chime itself is in alert/ and is not part of the engine; the engine supplies the Alert state and its events.

const ON_CONFIRM_CANT = { x: 104, y: 20 };   // inside CONFIRM_CANT only, not inside YES, CALL
const CALL_CONFIRMED = [
  sample(0, ON_CALL), sample(1500, ON_CALL), sample(1600, ON_CONFIRM_CALL), sample(3100, ON_CONFIRM_CALL),
];
// CALL confirmed at 3100 ms, then CAN'T BREATHE confirmed at 6300 ms: both Alerts are active.
const BOTH_ALERTS = [
  ...CALL_CONFIRMED,
  sample(3200, ON_CANT), sample(4700, ON_CANT), sample(4800, ON_CONFIRM_CANT), sample(6300, ON_CONFIRM_CANT),
];

describe('ALR-1: an Alert starts on its Confirm_Target and is named in order', () => {
  it('ALR-1: confirming CALL starts one Alert with its start time, and speaks its sentence (10.5, 11.1)', () => {
    const { state } = run(CALL_CONFIRMED.concat(sample(3200, OUT)), initialEngineState(), OFFER_ACTIVE);
    expect(state.alerts).toEqual([{ urgent: 'call', startedMs: 3100, lastChimeMs: 3100, step: 0 }]);
  });

  it('ALR-1: CAN\'T BREATHE is named first when both Alerts are active, and a Confirm_Offer opens during an Alert (11.13, 11.16)', () => {
    const { state, events } = run(BOTH_ALERTS, initialEngineState(), OFFER_ACTIVE);
    expect(events).toContainEqual({ kind: 'confirm-open', urgent: 'cant-breathe', tMs: 4700 });
    expect(events).toContainEqual({ kind: 'alert-start', urgent: 'cant-breathe', tMs: 6300 });
    expect(events).toContainEqual({ kind: 'speak', textKey: 'cant-breathe', tMs: 6300 });
    expect(state.alerts.map((a) => a.urgent)).toEqual(['cant-breathe', 'call']);
    expect(state.alerts[1]?.startedMs).toBe(3100);
  });

  it('ALR-1: a confirm of an Alert already active repeats it: one Alert, the original start, alert-repeat and speak again (11.12)', () => {
    const { state, events } = run([
      ...CALL_CONFIRMED,
      sample(3200, ON_CALL), sample(4700, ON_CALL),          // a new offer opens for CALL during its own Alert
      sample(4800, ON_CONFIRM_CALL), sample(6300, ON_CONFIRM_CALL),
    ], initialEngineState(), OFFER_ACTIVE);
    expect(events).toContainEqual({ kind: 'alert-repeat', urgent: 'call', tMs: 6300 });
    expect(events).toContainEqual({ kind: 'speak', textKey: 'call', tMs: 6300 });
    expect(events.some((e) => e.kind === 'alert-start' && e.tMs === 6300)).toBe(false);
    expect(state.alerts).toEqual([{ urgent: 'call', startedMs: 3100, lastChimeMs: 3100, step: 0 }]);
    expect(state.confirm).toBeNull();
  });

  it('SAF-2: selecting a Confirm_Target whose offer is not open starts no Alert (10.1, 11.16)', () => {
    const { state, events } = run([sample(0, ON_CONFIRM_CALL), sample(3000, ON_CONFIRM_CALL)], initialEngineState(), OFFER_ACTIVE);
    expect(events).toEqual([]);
    expect(state.alerts).toEqual([]);
  });
});

describe('ALR-1: Alerts survive Pauses and a hidden screen', () => {
  it('SAF-5: an Alert stays active through a hidden screen, and the pause starts no Alert and speaks nothing (11.14)', () => {
    const active = run(BOTH_ALERTS, initialEngineState(), OFFER_ACTIVE).state;
    const hidden = run([sample(6400, OUT), sample(20_000, OUT)], active, OFFER_ACTIVE, withEnv({ tabHidden: true }));
    expect(hidden.state.alerts.map((a) => a.urgent)).toEqual(['cant-breathe', 'call']);
    expect(hidden.events).toContainEqual({ kind: 'pause-start', reason: 'screen-hidden', tMs: 6400 });
    expect(hidden.events.some((e) => e.kind === 'alert-ack' || e.kind === 'speak' || e.kind === 'alert-start')).toBe(false);
  });

  it('SAF-5: an Alert stays active through a care pause (11.14, 18.5)', () => {
    const active = run(CALL_CONFIRMED.concat(sample(3200, OUT)), initialEngineState(), OFFER_ACTIVE).state;
    const care = withEnv({ pausedForCare: true, careEndsAtMs: 600_000 });
    const paused = run([sample(3300, OUT), sample(500_000, OUT)], active, OFFER_ACTIVE, care);
    expect(paused.state.pauses.has('paused-for-care')).toBe(true);
    expect(paused.state.alerts.map((a) => a.urgent)).toEqual(['call']);
  });
});

describe('ALR-1: Acknowledge ends every Alert and logs each one', () => {
  it('ALR-1: Acknowledge ends every Alert, logs each with its Urgent_Target and start time, and leaves notices alone (11.9, 11.10, 17.13)', () => {
    const base = { ...run(BOTH_ALERTS, initialEngineState(), OFFER_ACTIVE).state, unconfirmed: [{ urgent: 'call' as const, selectedMs: 1500 }] };
    const acked = acknowledge(base, 9000);
    expect(acked.events).toEqual([
      { kind: 'alert-ack', urgent: 'cant-breathe', startedMs: 6300, tMs: 9000 },
      { kind: 'alert-ack', urgent: 'call', startedMs: 3100, tMs: 9000 },
    ]);
    expect(acked.state.alerts).toEqual([]);
    expect(acked.state.unconfirmed).toEqual(base.unconfirmed);
  });

  it('ALR-1: Acknowledge with no Alert active changes nothing and logs nothing', () => {
    const start = initialEngineState();
    const acked = acknowledge(start, 100);
    expect(acked.events).toEqual([]);
    expect(acked.state).toEqual(start);
  });

  it('ALR-1: after Acknowledge, a confirm of CALL starts a new Alert, not a repeat (11.9)', () => {
    const acked = acknowledge(run(BOTH_ALERTS, initialEngineState(), OFFER_ACTIVE).state, 9000).state;
    const { state, events } = run([
      sample(9100, ON_CALL), sample(10_600, ON_CALL), sample(10_700, ON_CONFIRM_CALL), sample(12_200, ON_CONFIRM_CALL),
    ], acked, OFFER_ACTIVE);
    expect(events).toContainEqual({ kind: 'alert-start', urgent: 'call', tMs: 12_200 });
    expect(events.some((e) => e.kind === 'alert-repeat')).toBe(false);
    expect(state.alerts.map((a) => [a.urgent, a.startedMs])).toEqual([['call', 12_200]]);
  });
});

// Spelling (task 7.7). Requirements 13.3, 14.1 to 14.7; SAF-6 and NEV-2. Letters, SPACE, DELETE and SPEAK are
// chargeable Targets here, on rectangles away from the Rest_Zone and from each other.

const SPACE_T: ActiveTarget = { id: 'space', rect: { x: 48, y: 22, w: 27, h: 11 }, chargeable: true };
const DELETE_T: ActiveTarget = { id: 'delete', rect: { x: 77, y: 9, w: 30, h: 11 }, chargeable: true };
const SPEAK_T: ActiveTarget = { id: 'speak', rect: { x: 48, y: 9, w: 27, h: 11 }, chargeable: true };
const SPELL_GAP = { x: 5, y: 25 };  // on no spelling Target

// One letter Target per A to Z, in a row below the Rest_Zone, none overlapping another.
function letter(ch: string): ActiveTarget {
  const index = ch.charCodeAt(0) - 'A'.charCodeAt(0);
  return { id: `letter-${ch.toLowerCase()}`, rect: { x: index * 6, y: 70, w: 5, h: 8 }, chargeable: true };
}
const SPELLING_ACTIVE: ActiveTarget[] = [
  SPACE_T, DELETE_T, SPEAK_T, ...Array.from({ length: 26 }, (_, i) => letter(String.fromCharCode(65 + i))),
];

// The samples that select one Target: a dwell on its centre, then a move off it.
function tapAt(target: ActiveTarget, tMs: number): PointerSample[] {
  const centre = { x: target.rect.x + target.rect.w / 2, y: target.rect.y + target.rect.h / 2 };
  return [sample(tMs, centre), sample(tMs + DEFAULT_DWELL_MS, centre), sample(tMs + DEFAULT_DWELL_MS + 100, SPELL_GAP)];
}

// Selects each Target in turn, two seconds apart, continuing from the time already in `start`.
function spellKeys(keys: ActiveTarget[], start: EngineState = initialEngineState()) {
  const t0 = (start.lastTMs ?? -2000) + 2000;
  const samples = keys.flatMap((k, i) => tapAt(k, t0 + i * 2000));
  return run(samples, start, SPELLING_ACTIVE);
}

const spoken = (events: EngineEvent[]): string[] => events.flatMap((e) => (e.kind === 'speak' ? [e.textKey] : []));
const nonSelection = (events: EngineEvent[]) => events.filter((e) => e.kind !== 'selection');

describe('spelling: letters, SPACE and DELETE edit the Spelling_Line', () => {
  it('SAF-6: the Spelling_Line starts empty, and a letter adds itself and is not spoken (13.3, 14.1)', () => {
    expect(initialEngineState().spelling).toBe('');
    const { state, events } = spellKeys([letter('H')]);
    expect(state.spelling).toBe('H');
    expect(events).toContainEqual({ kind: 'spelling', text: 'H', tMs: DEFAULT_DWELL_MS });
    expect(spoken(events)).toEqual([]);
  });

  it('SAF-6: letters add at the end in the order they are selected: H then I spells HI (14.1)', () => {
    expect(spellKeys([letter('H'), letter('I')]).state.spelling).toBe('HI');
  });

  it('SAF-6: SPACE adds exactly one space each time it is selected (14.2)', () => {
    expect(spellKeys([letter('A'), SPACE_T, SPACE_T, letter('B')]).state.spelling).toBe('A  B');
  });

  it('SAF-6: DELETE removes the last character (14.3)', () => {
    expect(spellKeys([letter('A'), letter('B'), DELETE_T]).state.spelling).toBe('A');
  });

  it('SAF-6: DELETE on an empty Spelling_Line changes nothing and emits no event (14.3)', () => {
    const { state, events } = spellKeys([DELETE_T]);
    expect(state.spelling).toBe('');
    expect(nonSelection(events)).toEqual([]);
  });
});

describe('spelling: SPEAK', () => {
  it('SAF-6: SPEAK speaks the text as held, empties the line and logs the cleared line (14.4)', () => {
    const { state, events } = spellKeys([letter('H'), letter('I'), SPEAK_T]);
    expect(events).toContainEqual({ kind: 'speak', textKey: 'HI', tMs: 2000 * 2 + DEFAULT_DWELL_MS });
    expect(spoken(events)).toEqual(['HI']);
    expect(state.spelling).toBe('');
    expect(events).toContainEqual({ kind: 'spelling', text: '', tMs: 2000 * 2 + DEFAULT_DWELL_MS });
  });

  it('SAF-6: SPEAK on an empty Spelling_Line speaks nothing and emits nothing (14.5)', () => {
    const { events } = spellKeys([SPEAK_T]);
    expect(nonSelection(events)).toEqual([]);
  });

  it('SAF-6: SPEAK when the line holds only spaces speaks nothing and keeps the spaces (14.5)', () => {
    const { state, events } = spellKeys([SPACE_T, SPEAK_T]);
    expect(spoken(events)).toEqual([]);
    expect(state.spelling).toBe(' ');
  });

  it('SAF-6: letters, SPACE and DELETE are never spoken, and only SPEAK speaks (13.3, 14.4)', () => {
    const { events } = spellKeys([letter('H'), SPACE_T, letter('I'), DELETE_T, letter('O'), SPEAK_T]);
    expect(spoken(events)).toEqual(['H O']);
  });

  it('NEV-2: spelled text is spoken exactly as spelled, with no filtering or correction (14.6)', () => {
    const { events } = spellKeys([...'GHOST'].map((ch) => letter(ch)).concat(SPEAK_T));
    expect(spoken(events)).toEqual(['GHOST']);
  });

  it('NEV-2: spelled text keeps its repeated spaces when spoken (14.6)', () => {
    const { events } = spellKeys([letter('A'), SPACE_T, SPACE_T, letter('B'), SPEAK_T]);
    expect(spoken(events)).toEqual(['A  B']);
  });
});

describe('spelling: Level changes', () => {
  it('SAF-6: the Spelling_Line keeps its text across a Level change and continues from there (14.7)', () => {
    const { state } = spellKeys([letter('H'), letter('I')]);
    const changed = levelChanged(state);
    expect(changed.spelling).toBe('HI');
    expect(spellKeys([letter('J')], changed).state.spelling).toBe('HIJ');
  });
});
