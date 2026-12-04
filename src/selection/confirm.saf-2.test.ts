// Feature: first-slice, Property 3: SAF-2a an alert follows only a confirm of its own urgent target
// **Validates: Requirements 10.1, 10.4, 10.5, 23.6**
//
// SAF-2 (safety.md): CALL and CAN'T BREATHE speak and alert only after a confirm. This property drives the selection
// engine (src/selection/engine.ts) with generated pointer streams and checks the event list: every alert-start is
// immediately preceded by a selection of its Urgent_Target and then a selection of that target's Confirm_Target, with
// no other selection and no pause between them.
//
// Pure: no DOM, no clock. Imports only this folder, the sample type and the pose type, so it stays inside the one-way
// chain. fast-check runs 200 times and prints the seed on failure (project rule). A counterexample is fixed in code and
// recorded in docs/evidence/counterexamples.md with a named regression test beside this property.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { PointerSample } from '../pointer/sample.ts';
import type { HeadPose } from '../tracking/pose.ts';
import {
  acknowledge, DEFAULT_DWELL_MS, initialEngineState, levelChanged, OFFER_REST_CLOSE_MS, PAUSE_MESSAGE_FADE_MS, PAUSE_MESSAGE_HOLD_MS, PARKED_MS, step,
} from './engine.ts';
import { pointInRect } from './geometry.ts';
import type { ActiveTarget, EngineConfig, EngineEnv, EngineEvent, EngineState, Rect, UrgentId } from './types.ts';

const BASE_CONFIG: EngineConfig = {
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

const CONFIRM_ID: Record<UrgentId, string> = { call: 'confirm-call', 'cant-breathe': 'confirm-cant-breathe' };
const URGENT_ID: Record<UrgentId, string> = { call: 'call', 'cant-breathe': 'cant-breathe' };

// ---- Generators ------------------------------------------------------------------------------------------------

type Rects = { call: Rect; cant: Rect; confirmCall: Rect; confirmCant: Rect; yes: Rect; no: Rect };
type HeadKind = 'still' | 'drop' | 'roll' | 'below' | 'lost';
type Flag = 'none' | 'hidden' | 'care' | 'noinput';

// One stretch of the pointer path: it sits on one point for `len` samples, with one set of conditions.
type Segment = {
  point: number;            // 0 to 5: the centre of a Target; 6: the Rest_Zone centre; 7: off the Board
  len: number;              // samples in this stretch
  dtMs: number;             // time between samples
  source: 'mouse' | 'demo'; // Mouse_Mode has no head pose
  flag: Flag;               // a pause condition held for the whole stretch
  head: HeadKind;           // a head-pose behaviour; a jump at the stretch start makes a head drop or a roll
  p0: number; r0: number;   // resting pitch and roll, degrees
  amount: number;           // size of the drop or roll, degrees
  sign: 1 | -1;             // direction of the roll
};

type Stream = { rects: Rects; segments: Segment[]; dwellMs: number };

const rectArb: fc.Arbitrary<Rect> = fc.record({
  x: fc.integer({ min: 0, max: 80 }),
  y: fc.integer({ min: 0, max: 70 }),
  w: fc.integer({ min: 6, max: 40 }),
  h: fc.integer({ min: 6, max: 30 }),
});

const rectsArb: fc.Arbitrary<Rects> = fc.record({
  call: rectArb,
  cant: rectArb,
  confirmCall: rectArb,
  confirmCant: rectArb,
  yes: rectArb,
  no: rectArb,
});

const segmentArb: fc.Arbitrary<Segment> = fc.record({
  point: fc.integer({ min: 0, max: 7 }),
  len: fc.integer({ min: 1, max: 60 }),
  dtMs: fc.integer({ min: 16, max: 250 }),
  source: fc.constantFrom<'mouse' | 'demo'>('mouse', 'demo'),
  flag: fc.constantFrom<Flag>('none', 'none', 'none', 'none', 'hidden', 'care', 'noinput'),
  head: fc.constantFrom<HeadKind>('still', 'still', 'still', 'drop', 'roll', 'below', 'lost'),
  p0: fc.integer({ min: -3, max: 3 }),
  r0: fc.integer({ min: -3, max: 3 }),
  amount: fc.integer({ min: 8, max: 20 }),
  sign: fc.constantFrom<1 | -1>(1, -1),
});

// An urgent approach: a long stretch on CALL or CAN'T BREATHE, then an optional disruption (at most one stretch: a pause,
// a drop, another Target or a gap), then a long stretch on that urgent Target's Confirm_Target. Independent random
// stretches almost never line up like this, so the approach is generated on purpose. Its stretches keep the random
// head, pose and source values of the probe, so drops and rolls still vary.
const approachArb: fc.Arbitrary<Segment[]> = fc
  .tuple(
    fc.constantFrom<0 | 1>(0, 1),
    fc.array(segmentArb, { maxLength: 1 }),
    segmentArb,
    fc.integer({ min: 20, max: 60 }),
    fc.integer({ min: 50, max: 250 }),
    fc.constantFrom<'mouse' | 'demo'>('mouse', 'demo'),
  )
  .map(([urgent, between, probe, len, dtMs, source]) => {
    const onUrgent: Segment = { ...probe, point: urgent, len, dtMs, source, flag: 'none', head: 'still' };
    const onConfirm: Segment = { ...probe, point: urgent + 2, len, dtMs, source, flag: 'none', head: 'still' };
    return [onUrgent, ...between, onConfirm];
  });

const streamArb: fc.Arbitrary<Stream> = fc.record({
  rects: rectsArb,
  segments: fc
    .array(
      fc.oneof(
        { weight: 1, arbitrary: segmentArb.map((s): Segment[] => [s]) },
        { weight: 2, arbitrary: approachArb },
      ),
      { minLength: 1, maxLength: 12 },
    )
    .map((parts) => parts.flat()),
  dwellMs: fc.integer({ min: 300, max: 2400 }),
});

// ---- Building the engine inputs --------------------------------------------------------------------------------

function targetsFor(r: Rects): ActiveTarget[] {
  // The Confirm_Targets are always listed; the engine lets one charge only while its own Confirm_Offer is open.
  return [
    { id: 'call', rect: r.call, chargeable: true },
    { id: 'cant-breathe', rect: r.cant, chargeable: true },
    { id: 'confirm-call', rect: r.confirmCall, chargeable: true },
    { id: 'confirm-cant-breathe', rect: r.confirmCant, chargeable: true },
    { id: 'yes', rect: r.yes, chargeable: true },
    { id: 'no', rect: r.no, chargeable: true },
  ];
}

function centre(rect: Rect): { x: number; y: number } {
  return { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
}

function positionFor(point: number, r: Rects): { x: number; y: number } | null {
  if (point === 6) return { x: 80, y: 50 };          // inside the Rest_Zone (66..94 by 37..63)
  if (point === 7) return null;                      // off the Board
  const rects = [r.call, r.cant, r.confirmCall, r.confirmCant, r.yes, r.no];
  return centre(rects[point]!);
}

// The head pose for the i-th sample of a stretch. Drops and rolls jump at the second sample, so the guard sees them.
function poseFor(seg: Segment, i: number): HeadPose | null {
  if (seg.source === 'mouse' || seg.head === 'lost') return null;
  const jumped = i > 0;
  switch (seg.head) {
    case 'still': return { yawDeg: 0, pitchDeg: seg.p0, rollDeg: seg.r0 };
    case 'drop': return { yawDeg: 0, pitchDeg: seg.p0 - (jumped ? seg.amount : 0), rollDeg: seg.r0 };
    case 'roll': return { yawDeg: 0, pitchDeg: seg.p0, rollDeg: seg.r0 + (jumped ? seg.sign * seg.amount : 0) };
    case 'below': return { yawDeg: 0, pitchDeg: -14, rollDeg: seg.r0 };
  }
}

function envFor(flag: Flag): EngineEnv {
  return {
    tabHidden: flag === 'hidden',
    narrowScreen: false,
    pausedForCare: flag === 'care',
    careEndsAtMs: null,
    hasInput: flag !== 'noinput',
    soundUnlocked: true,
  };
}

// Runs one generated stream through the engine and returns every event in order.
export function runStream(stream: Stream): EngineEvent[] {
  const config: EngineConfig = { ...BASE_CONFIG, dwellMs: stream.dwellMs };
  const active = targetsFor(stream.rects);
  let state = initialEngineState();
  let tMs = 0;
  const events: EngineEvent[] = [];
  for (const seg of stream.segments) {
    for (let i = 0; i < seg.len; i++) {
      const sample: PointerSample = {
        tMs,
        position: positionFor(seg.point, stream.rects),
        pose: poseFor(seg, i),
        source: seg.source,
      };
      const r = step(state, sample, active, config, envFor(seg.flag));
      state = r.state;
      events.push(...r.events);
      tMs += seg.dtMs;
    }
  }
  return events;
}

// ---- The checker -----------------------------------------------------------------------------------------------

const isSelection = (e: EngineEvent): e is Extract<EngineEvent, { kind: 'selection' }> => e.kind === 'selection';
const isBoundary = (e: EngineEvent) => e.kind === 'selection' || e.kind === 'pause-start';

// Returns a description of the first alert-start that breaks SAF-2a, or null when every alert-start follows
// the urgent-then-confirm pattern. Only selections and pause starts count as "between": the other events (confirm-open,
// confirm-close, speak) belong to the same action.
export function alertViolation(events: readonly EngineEvent[]): string | null {
  for (let i = 0; i < events.length; i++) {
    const alert = events[i]!;
    if (alert.kind !== 'alert-start') continue;
    const u = alert.urgent;

    // The nearest earlier selection or pause start must be the Confirm_Target's selection.
    let j = i - 1;
    while (j >= 0 && !isBoundary(events[j]!)) j--;
    const confirm = j >= 0 ? events[j]! : undefined;
    if (confirm === undefined || !isSelection(confirm) || confirm.id !== CONFIRM_ID[u]) {
      return `alert-start for ${u} at event ${i} is not right after a selection of ${CONFIRM_ID[u]}; nearest earlier: ${JSON.stringify(confirm ?? null)}`;
    }

    // The boundary before that must be the Urgent_Target's selection, with nothing between.
    let k = j - 1;
    while (k >= 0 && !isBoundary(events[k]!)) k--;
    const urgent = k >= 0 ? events[k]! : undefined;
    if (urgent === undefined || !isSelection(urgent) || urgent.id !== URGENT_ID[u]) {
      return `selection of ${CONFIRM_ID[u]} at event ${j} is not right after a selection of ${URGENT_ID[u]}; nearest earlier: ${JSON.stringify(urgent ?? null)}`;
    }
  }
  return null;
}

// ---- The property ----------------------------------------------------------------------------------------------

describe('Property 3: SAF-2a - an alert follows only a confirm of its own urgent target', () => {
  it('SAF-2a: every alert-start is immediately preceded by a selection of its Urgent_Target, then of its Confirm_Target, with nothing between', () => {
    fc.assert(
      fc.property(streamArb, (stream) => {
        const violation = alertViolation(runStream(stream));
        if (violation !== null) throw new Error(violation);
      }),
      { numRuns: 200 },
    );
  });
});

// ---- Checks that the property is not vacuous --------------------------------------------------------------------

// Fixed, non-overlapping rectangles for the hand-built cases below.
const FIXED_RECTS: Rects = {
  call: { x: 2, y: 9, w: 44, h: 25 },
  cant: { x: 2, y: 40, w: 44, h: 25 },
  confirmCall: { x: 50, y: 9, w: 40, h: 12 },
  confirmCant: { x: 50, y: 40, w: 40, h: 12 },
  yes: { x: 96, y: 37, w: 2, h: 2 },
  no: { x: 96, y: 60, w: 2, h: 2 },
};

describe('Property 3: SAF-2a - positive and negative controls for the checker', () => {
  it('SAF-2a control: a full CALL selection then its confirm starts the alert, and the checker accepts it', () => {
    const events = runStream({
      rects: FIXED_RECTS,
      dwellMs: DEFAULT_DWELL_MS,
      segments: [
        { point: 0, len: 12, dtMs: 200, source: 'mouse', flag: 'none', head: 'still', p0: 0, r0: 0, amount: 8, sign: 1 },
        { point: 2, len: 12, dtMs: 200, source: 'mouse', flag: 'none', head: 'still', p0: 0, r0: 0, amount: 8, sign: 1 },
      ],
    });
    expect(events.some((e) => e.kind === 'alert-start' && e.urgent === 'call')).toBe(true);
    expect(alertViolation(events)).toBeNull();
  });

  it('SAF-2a control: an alert-start with no selection before it is rejected', () => {
    expect(alertViolation([{ kind: 'alert-start', urgent: 'call', tMs: 0 }])).not.toBeNull();
  });

  it('SAF-2a control: a confirm selection with no urgent selection before it is rejected', () => {
    const events: EngineEvent[] = [
      { kind: 'selection', id: 'confirm-call', tMs: 0 },
      { kind: 'alert-start', urgent: 'call', tMs: 0 },
    ];
    expect(alertViolation(events)).not.toBeNull();
  });

  it('SAF-2a control: a pause between the urgent selection and its confirm is rejected', () => {
    const events: EngineEvent[] = [
      { kind: 'selection', id: 'call', tMs: 0 },
      { kind: 'pause-start', reason: 'no-input', tMs: 10 },
      { kind: 'selection', id: 'confirm-call', tMs: 20 },
      { kind: 'alert-start', urgent: 'call', tMs: 20 },
    ];
    expect(alertViolation(events)).not.toBeNull();
  });

  it('SAF-2a control: another selection between the urgent selection and its confirm is rejected', () => {
    const events: EngineEvent[] = [
      { kind: 'selection', id: 'call', tMs: 0 },
      { kind: 'selection', id: 'yes', tMs: 10 },
      { kind: 'selection', id: 'confirm-call', tMs: 20 },
      { kind: 'alert-start', urgent: 'call', tMs: 20 },
    ];
    expect(alertViolation(events)).not.toBeNull();
  });
});

// ---- Property 4: SAF-2b ----------------------------------------------------------------------------------------

// Feature: first-slice, Property 4: SAF-2b an unconfirmed urgent selection is silent and surfaced
// **Validates: Requirements 10.6, 10.7, 10.8, 10.9, 10.10, 10.11, 10.12, 10.13, 11.16, 11.17**
//
// SAF-2 (safety.md): an urgent Target selected and then left unconfirmed (another Target is selected, or a Pause starts,
// before its Confirm_Target) raises exactly one Unconfirmed_Notice. The notice plays no sound, speaks nothing and starts
// no Alert. It stays until the nurse clears it, through Level changes, Pauses, Alerts and Acknowledge. Skins give the engine
// no input (they are visuals only, src/skins/), so no Skin event is generated.
//
// The oracle reads only the event list, never the engine's own notice list, so it can disagree with the engine.

type Notice = { urgent: UrgentId; selectedMs: number };
type Op = 'none' | 'level' | 'ack';
type NoticeStream = Stream & { ops: Op[] };            // ops[i] runs after segment i (cycling when shorter)
type Family = 'random' | 'urgent-then-disrupt' | 'pause-then-urgent';

const opArb: fc.Arbitrary<Op> = fc.constantFrom<Op>('none', 'none', 'none', 'level', 'ack');

const urgentOfId = (id: string): UrgentId | null =>
  (Object.keys(URGENT_ID) as UrgentId[]).find((u) => URGENT_ID[u] === id) ?? null;

// The oracle. Walks the events and tracks one open urgent selection at a time. Re-selecting the same urgent Target keeps
// it open. Its Confirm_Target closes it with no notice. Any other Selection, a Pause start, or a park (spec
// camera-calibration, Requirement 17: the pointer outside the Rest_Zone for PARKED_MS since the Selection) closes it
// with a notice, and a new urgent Selection opens a new one.
//
// A selection made while a pause message is shown or fading (Amendment 3, rule b) opens no offer, so it is unconfirmed at
// once and its notice is expected at that selection. The window is the one the pause events imply: it starts when the last
// visible Pause_Reason ends (a hidden screen shows no message, 8.5) and lasts PAUSE_MESSAGE_HOLD_MS + PAUSE_MESSAGE_FADE_MS.
//
// `timeline` says, for each tick, whether the pointer was in the Rest_Zone. Without it the oracle cannot see a park, so
// it expects the notices of the event stream alone.
export function expectedNotices(events: readonly EngineEvent[], timeline: readonly Tick[] = []): Notice[] {
  const found: Notice[] = [];
  let open: Notice | null = null;
  const active = new Set<string>();
  let windowUntil: number | null = null;
  let groupTMs = -1;
  let groupHadVisible = false;
  // The park clock, as Requirement 17 keeps it: reset by the Rest_Zone and by any Selection.
  let parkedSinceMs: number | null = null;
  // The rest clock, as GT-7g keeps it: since the pointer last left the Rest_Zone.
  let restSinceMs: number | null = null;

  const process = (e: EngineEvent): void => {
    if (e.kind === 'pause-start') {
      active.add(e.reason);
      if (open !== null) { found.push(open); open = null; }
    } else if (e.kind === 'pause-end') {
      if (e.tMs !== groupTMs) { groupTMs = e.tMs; groupHadVisible = false; }
      if (e.reason !== 'screen-hidden') groupHadVisible = true;
      active.delete(e.reason);
      if (active.size === 0 && groupHadVisible) windowUntil = e.tMs + PAUSE_MESSAGE_HOLD_MS + PAUSE_MESSAGE_FADE_MS;
    } else if (e.kind === 'selection') {
      parkedSinceMs = e.tMs;
      const u = urgentOfId(e.id);
      if (u !== null && windowUntil !== null && e.tMs < windowUntil) {
        found.push({ urgent: u, selectedMs: e.tMs });
        return;
      }
      if (open !== null) {
        if (e.id === CONFIRM_ID[open.urgent]) { open = null; return; }
        if (e.id === URGENT_ID[open.urgent]) return;
        found.push(open);
        open = null;
      }
      if (u !== null) open = { urgent: u, selectedMs: e.tMs };
    }
  };

  let next = 0;
  for (const tick of timeline) {
    // The engine judges the park before anything else on the tick, so the oracle does too.
    if (tick.inRest) parkedSinceMs = null;
    else if (parkedSinceMs === null) parkedSinceMs = tick.tMs;
    const parked = !tick.inRest && parkedSinceMs !== null && tick.tMs - parkedSinceMs >= PARKED_MS;
    if (parked && open !== null) { found.push(open); open = null; }
    // GT-7g: a head that rests in the Rest_Zone for reArmMs has let the question go, and the engine closes the offer too.
    // The engine's rest clock HOLDS while the roll gate holds, so a rolled head never starts it.
    if (tick.inRest && !tick.rolled) { if (restSinceMs === null) restSinceMs = tick.tMs; }
    else restSinceMs = null;
    // GT-7i: the offer closes on its own shorter rest, not on the re-arm time.
    if (open !== null && tick.inRest && restSinceMs !== null && tick.tMs - restSinceMs >= (BASE_CONFIG.offerRestCloseMs ?? OFFER_REST_CLOSE_MS)) { found.push(open); open = null; }
    while (next < events.length && timeOf(events[next] as EngineEvent) <= tick.tMs) {
      process(events[next] as EngineEvent);
      next += 1;
    }
  }
  for (; next < events.length; next++) process(events[next] as EngineEvent);
  return found.sort((a, b) => a.selectedMs - b.selectedMs);
}

/** Where the pointer was on one tick, for the park and rest rules of the oracle. */
export type Tick = { tMs: number; inRest: boolean; rolled?: boolean };

/** When an event happened. An Unconfirmed_Notice carries its selection time instead; it is raised with the close. */
function timeOf(e: EngineEvent): number {
  return e.kind === 'unconfirmed' ? e.selectedMs : e.tMs;
}

// Points for "another Target": the other urgent Target, YES or NO. The other Confirm_Target is left out because it
// cannot charge while this urgent Target's offer is open, so it would not be a selection.
const otherPoints = (u: 0 | 1): number[] => [1 - u, 4, 5];

// Non-overlapping rectangles for the disruption families. Random rectangles overlap often, and the engine then
// charges whichever Target it meets first, so the generated disruption would not select the Target it names.
// Family 1 keeps the random rectangles, so overlaps still get tested there.
const DISJOINT_RECTS: Rects = {
  call: { x: 2, y: 4, w: 44, h: 25 },
  cant: { x: 2, y: 34, w: 44, h: 25 },
  confirmCall: { x: 52, y: 4, w: 40, h: 12 },
  confirmCant: { x: 52, y: 70, w: 40, h: 12 },
  yes: { x: 96, y: 37, w: 2, h: 2 },
  no: { x: 96, y: 60, w: 2, h: 2 },
};

const stillStretch = (base: Segment, point: number, flag: Flag, len: number, dtMs: number): Segment =>
  ({ ...base, point, flag, len, dtMs, head: 'still' });

// An urgent selection followed by a Pause or by another Target's selection. Both stretches are long enough to finish a
// Charge at any generated Dwell_Time, so the disruption really happens.
const urgentThenDisruptArb: fc.Arbitrary<Segment[]> = fc
  .record({
    u: fc.constantFrom<0 | 1>(0, 1),
    pauseInstead: fc.boolean(),
    other: fc.integer({ min: 0, max: 2 }),
    pauseFlag: fc.constantFrom<Flag>('hidden', 'care', 'noinput'),
    pauseLen: fc.integer({ min: 1, max: 4 }),
    uLen: fc.integer({ min: 40, max: 80 }),
    dLen: fc.integer({ min: 40, max: 80 }),
    dt: fc.integer({ min: 100, max: 250 }),
    lead: segmentArb,
    dis: segmentArb,
  })
  // `other` indexes otherPoints(u), which has three entries.
  .map(({ u, pauseInstead, other, pauseFlag, pauseLen, uLen, dLen, dt, lead, dis }) => [
    stillStretch(lead, u, 'none', uLen, dt),
    pauseInstead
      ? stillStretch(dis, u, pauseFlag, pauseLen, dt)
      : stillStretch(dis, otherPoints(u)[other]!, 'none', dLen, dt),
  ]);

// A Pause with the pointer on urgent Target u, then 500 to 600 ms of rest (the Re_Arm hold), then u again, then another
// Target. At Dwell_Time 1500 ms the urgent Selection lands about 2.0 s after the pause ends, inside the 2.3 s the pause
// message stays up. There rule (b) of Amendment 3 opens no Confirm_Offer, which is the case SAF-2b must still notice.
const pauseThenUrgentArb: fc.Arbitrary<Segment[]> = fc
  .record({
    u: fc.constantFrom<0 | 1>(0, 1),
    pauseFlag: fc.constantFrom<Flag>('noinput', 'care'),
    pauseLen: fc.integer({ min: 1, max: 2 }),
    dt: fc.constantFrom(50, 60),
    other: fc.integer({ min: 0, max: 2 }),
    uLen: fc.integer({ min: 40, max: 50 }),
    dLen: fc.integer({ min: 40, max: 50 }),
    base: fc.array(segmentArb, { minLength: 4, maxLength: 4 }),
  })
  .map(({ u, pauseFlag, pauseLen, dt, other, uLen, dLen, base }) => [
    stillStretch(base[0]!, u, pauseFlag, pauseLen, dt),
    stillStretch(base[1]!, 6, 'none', 10, dt),
    stillStretch(base[2]!, u, 'none', uLen, dt),
    stillStretch(base[3]!, otherPoints(u)[other]!, 'none', dLen, dt),
  ]);

// Random streams after the core. No random stream goes before it: a Pause or head drop there starts Re_Arm, and the urgent
// Selection then needs 400 ms of rest that a random stream rarely gives, so the case would not happen. Family 1 covers
// random prefixes.
const frame = (core: fc.Arbitrary<Segment[]>): fc.Arbitrary<Segment[]> =>
  fc.tuple(core, fc.array(segmentArb, { maxLength: 2 })).map(([b, c]) => [...b, ...c]);

function familyArb(family: Family): fc.Arbitrary<NoticeStream> {
  const segments =
    family === 'random' ? fc.array(segmentArb, { minLength: 1, maxLength: 12 })
    : family === 'urgent-then-disrupt' ? frame(urgentThenDisruptArb)
    : pauseThenUrgentArb;
  // The pause-then-urgent family fixes the Dwell_Time, so its timing above holds.
  const dwellMs = family === 'pause-then-urgent' ? fc.constant(DEFAULT_DWELL_MS) : fc.integer({ min: 300, max: 2400 });
  return fc.record({
    rects: family === 'random' ? rectsArb : fc.constant(DISJOINT_RECTS),
    dwellMs,
    segments,
    ops: fc.array(opArb, { minLength: 1, maxLength: 20 }),
  });
}

export const noticeStreamArb: fc.Arbitrary<NoticeStream> = fc.oneof(
  { weight: 1, arbitrary: familyArb('random') },
  { weight: 2, arbitrary: familyArb('urgent-then-disrupt') },
  { weight: 2, arbitrary: familyArb('pause-then-urgent') },
);

// Runs one stream. Level and Acknowledge run after their segment, as the nurse would. The notice count is recorded after
// every sample and every operation, so the survival check can see any drop.
type NoticeRun = { events: EngineEvent[]; state: EngineState; sizes: number[]; timeline: Tick[] };

export function runNoticeStream(stream: NoticeStream): NoticeRun {
  const config: EngineConfig = { ...BASE_CONFIG, dwellMs: stream.dwellMs };
  const active = targetsFor(stream.rects);
  let state = initialEngineState();
  let tMs = 0;
  const events: EngineEvent[] = [];
  const sizes: number[] = [];
  const timeline: Tick[] = [];
  stream.segments.forEach((seg, si) => {
    for (let i = 0; i < seg.len; i++) {
      const position = positionFor(seg.point, stream.rects);
      const sample: PointerSample = {
        tMs,
        position,
        pose: poseFor(seg, i),
        source: seg.source,
      };
      // For the oracle's park and rest rules: where the pointer is, and whether the roll gate holds (a rolled head
      // freezes the engine's rest clock, so an offer it holds open survives a rest it reaches while rolled).
      const rolled = seg.head === 'roll' && seg.amount >= (BASE_CONFIG.heldRollDeg ?? 3);
      timeline.push({ tMs, inRest: position !== null && pointInRect(position.x, position.y, BASE_CONFIG.restZone), rolled });
      const r = step(state, sample, active, config, envFor(seg.flag));
      state = r.state;
      events.push(...r.events);
      sizes.push(state.unconfirmed.length);
      tMs += seg.dtMs;
    }
    const op = stream.ops[si % stream.ops.length]!;
    if (op === 'level') state = levelChanged(state);
    if (op === 'ack') {
      const acked = acknowledge(state, tMs);
      state = acked.state;
      events.push(...acked.events);
    }
    sizes.push(state.unconfirmed.length);
  });
  return { events, state, sizes, timeline };
}

const asNotices = (list: readonly Notice[]): string => list.map((n) => `${n.urgent}@${n.selectedMs}`).join(', ');

// Returns the first SAF-2b breach in the run, or null. Checks: exactly the expected notices are raised, in order; the
// urgent speech and the alerts come only from confirms; the notices never drop out of the engine's state.
/** The notices the oracle expects of one stream, park included. */
function noticesOf(stream: NoticeStream): Notice[] {
  const run = runNoticeStream(stream);
  return expectedNotices(run.events, run.timeline);
}

export function noticeViolation(stream: NoticeStream): string | null {
  const { events, state, sizes, timeline } = runNoticeStream(stream);
  const expected = expectedNotices(events, timeline);
  const raised = events
    .flatMap((e): Notice[] => (e.kind === 'unconfirmed' ? [{ urgent: e.urgent, selectedMs: e.selectedMs }] : []))
    .sort((a, b) => a.selectedMs - b.selectedMs);
  if (asNotices(raised) !== asNotices(expected)) {
    return `raised [${asNotices(raised)}], expected [${asNotices(expected)}]`;
  }
  const confirmed = events.filter((e) => e.kind === 'confirm-close' && e.confirmed).length;
  const urgentSpeech = events.filter((e) => e.kind === 'speak' && (e.textKey === 'call' || e.textKey === 'cant-breathe')).length;
  const alerts = events.filter((e) => e.kind === 'alert-start' || e.kind === 'alert-repeat').length;
  if (urgentSpeech !== confirmed || alerts !== confirmed) {
    return `urgent speech ${urgentSpeech} and alerts ${alerts} for ${confirmed} confirms`;
  }
  for (let i = 1; i < sizes.length; i++) {
    if (sizes[i]! < sizes[i - 1]!) return `notice count fell from ${sizes[i - 1]} to ${sizes[i]} at step ${i}`;
  }
  if (asNotices(state.unconfirmed) !== asNotices(expected)) {
    return `the state holds [${asNotices(state.unconfirmed)}] at the end, expected [${asNotices(expected)}]`;
  }
  return null;
}

// The Pause-window check for the pause-then-urgent family: an urgent Selection within 2.3 s after a Pause ended.
function selectedInMessageWindow(events: readonly EngineEvent[]): boolean {
  let lastPauseEnd: number | null = null;
  for (const e of events) {
    if (e.kind === 'pause-end') lastPauseEnd = e.tMs;
    if (e.kind === 'selection' && urgentOfId(e.id) !== null && lastPauseEnd !== null && e.tMs - lastPauseEnd < 2300) {
      return true;
    }
  }
  return false;
}

// ---- The property ----------------------------------------------------------------------------------------------

describe('Property 4: SAF-2b - an unconfirmed urgent selection is silent and surfaced', () => {
  it('SAF-2b: an urgent selection left unconfirmed raises exactly one Unconfirmed_Notice, with no speech or alert, and the notice survives Level, Pause, Alert and Acknowledge', () => {
    fc.assert(
      fc.property(noticeStreamArb, (stream) => {
        const violation = noticeViolation(stream);
        if (violation !== null) throw new Error(violation);
      }),
      { numRuns: 200 },
    );
  });
});

// ---- Checks that the Property 4 generators are not vacuous and the oracle can fail --------------------------------

describe('Property 4: SAF-2b - the generators produce the cases they claim', () => {
  it('SAF-2b: most urgent-then-disrupt streams raise a notice, so the disruption really happens', () => {
    const streams = fc.sample(familyArb('urgent-then-disrupt'), { seed: 2611, numRuns: 200 });
    const hits = streams.filter((s) => noticesOf(s).length > 0).length;
    expect(hits).toBeGreaterThanOrEqual(150);
  });

  it('SAF-2b: most pause-then-urgent streams select an urgent Target inside the pause message window', () => {
    const streams = fc.sample(familyArb('pause-then-urgent'), { seed: 2612, numRuns: 200 });
    const hits = streams.filter((s) => selectedInMessageWindow(runNoticeStream(s).events)).length;
    expect(hits).toBeGreaterThanOrEqual(150);
  });

  it('SAF-2b: the mixed arbitrary produces streams with a notice from another Target and from a Pause', () => {
    const streams = fc.sample(noticeStreamArb, { seed: 2613, numRuns: 200 });
    const notices = streams.map((s) => noticesOf(s));
    expect(notices.some((n) => n.length > 0)).toBe(true);
    expect(notices.filter((n) => n.length > 0).length).toBeGreaterThanOrEqual(100);
  });
});

describe('Property 4: SAF-2b - positive and negative controls for the oracle', () => {
  const quiet: Omit<Segment, 'point' | 'len' | 'flag'> = { dtMs: 200, source: 'mouse', head: 'still', p0: 0, r0: 0, amount: 8, sign: 1 };
  const streamOf = (segments: Segment[], ops: Op[] = ['none']): NoticeStream =>
    ({ rects: FIXED_RECTS, dwellMs: DEFAULT_DWELL_MS, segments, ops });

  it('SAF-2b control: CALL selected then CAN\'T BREATHE selected raises one notice for CALL, named at its selection time', () => {
    const stream = streamOf([
      { ...quiet, point: 0, len: 12, flag: 'none' },
      { ...quiet, point: 1, len: 12, flag: 'none' },
    ]);
    const { events } = runNoticeStream(stream);
    const call = events.find(
      (e): e is Extract<EngineEvent, { kind: 'selection' }> => e.kind === 'selection' && e.id === 'call',
    );
    expect(call).toBeDefined();
    expect(expectedNotices(events)).toEqual([{ urgent: 'call', selectedMs: call!.tMs }]);
    expect(noticeViolation(stream)).toBeNull();
  });

  it('SAF-2b control: CALL selected then its Confirm_Target selected raises no notice and starts the alert', () => {
    const stream = streamOf([
      { ...quiet, point: 0, len: 12, flag: 'none' },
      { ...quiet, point: 2, len: 12, flag: 'none' },
    ]);
    const { events } = runNoticeStream(stream);
    expect(events.some((e) => e.kind === 'unconfirmed')).toBe(false);
    expect(events.some((e) => e.kind === 'alert-start' && e.urgent === 'call')).toBe(true);
    expect(noticeViolation(stream)).toBeNull();
  });

  it('SAF-2b control: CALL selected then a Pause starts raises one notice for CALL', () => {
    const stream = streamOf([
      { ...quiet, point: 0, len: 12, flag: 'none' },
      { ...quiet, point: 0, len: 3, flag: 'noinput' },
    ]);
    const { events } = runNoticeStream(stream);
    expect(events.filter((e) => e.kind === 'unconfirmed')).toHaveLength(1);
    expect(noticeViolation(stream)).toBeNull();
  });

  it('SAF-2b control: a notice raised earlier is still in the state after a Level change and an Acknowledge', () => {
    const stream = streamOf([
      { ...quiet, point: 0, len: 12, flag: 'none' },
      { ...quiet, point: 1, len: 12, flag: 'none' },
      // The tail rests in the Rest_Zone (2 x 100 ms), which closes CAN'T BREATHE's open offer as not confirmed (GT-7i):
      // both notices, the one from the accident and the one from the close, must survive the Level change and the Acknowledge.
      { ...quiet, point: 6, len: 2, flag: 'none' },
    ], ['level', 'ack', 'none']);
    const { state } = runNoticeStream(stream);
    expect(state.unconfirmed.map((n) => n.urgent)).toEqual(['call', 'cant-breathe']);
    expect(noticeViolation(stream)).toBeNull();
  });

  it('SAF-2b control: the oracle rejects a run whose engine list is missing a notice', () => {
    const events: EngineEvent[] = [
      { kind: 'selection', id: 'call', tMs: 0 },
      { kind: 'selection', id: 'yes', tMs: 10 },
    ];
    expect(expectedNotices(events)).toEqual([{ urgent: 'call', selectedMs: 0 }]);
    expect(asNotices(expectedNotices(events))).not.toBe(asNotices([]));
  });
});

describe('Property 4: SAF-2b - named regression tests (counterexamples, see docs/evidence/counterexamples.md)', () => {
  // Seed -407149941. Shrunk input: a one-sample noinput Pause on CALL, 500 ms of rest, CALL for 2 s (CALL is selected at
  // 2050 ms, inside the 2.3 s pause message window), then CAN'T BREATHE. The old engine raised no notice for the CALL.
  it('SAF-2b regression (seed -407149941): CALL selected inside the pause message window raises its notice at once', () => {
    const quiet = { dtMs: 50, source: 'mouse' as const, head: 'still' as const, p0: 0, r0: 0, amount: 8, sign: 1 as const };
    const input: NoticeStream = {
      rects: {
        call: { x: 0, y: 0, w: 6, h: 6 },
        cant: { x: 0, y: 0, w: 6, h: 12 },
        confirmCall: { x: 0, y: 0, w: 6, h: 6 },
        confirmCant: { x: 0, y: 0, w: 6, h: 6 },
        yes: { x: 0, y: 0, w: 6, h: 6 },
        no: { x: 0, y: 0, w: 6, h: 6 },
      },
      dwellMs: 1500,
      segments: [
        { ...quiet, point: 0, len: 1, flag: 'noinput' },
        { ...quiet, point: 6, len: 10, flag: 'none' },
        { ...quiet, point: 0, len: 40, flag: 'none' },
        { ...quiet, point: 1, len: 40, flag: 'none' },
      ],
      ops: ['none'],
    };
    const { events } = runNoticeStream(input);
    // The pause message is up until 50 + 2300 ms, so no offer opens for the CALL selected at 2050 ms.
    expect(events.filter((e) => e.kind === 'confirm-open' && e.tMs < 2350)).toEqual([]);
    expect(events.filter((e) => e.kind === 'unconfirmed')).toEqual([{ kind: 'unconfirmed', urgent: 'call', selectedMs: 2050 }]);
    expect(noticeViolation(input)).toBeNull();
  });
});
