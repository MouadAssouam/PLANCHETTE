// Feature: first-slice, Property 23: ALR-3a — Acknowledge lives only in the drawer, and alert times are logged
//
// Requirements 11.8, 11.10, 17.10, 15.3. Three checks, all pure, with no DOM and no clock:
//   1. Over random screen states, Acknowledge is never a Target id, never in the list of active Targets, and never a
//      chargeable Target. It appears only as a control in the Nurse_Drawer.
//   2. Over random streams of confirms, Acknowledge presses and quiet time, run through the real selection engine, every
//      alert-start and every alert-ack reaches the Session_Log with its Urgent_Target and its time. Each alert-ack
//      names the start time of the Alert it ends, and the log holds that start.
//   3. Non-vacuity: the generators reach states with an open drawer and an active Alert, and streams with many alerts.
//
// fast-check runs 200 times per property and prints the seed on failure (tech.md). A counterexample is fixed in the
// code and recorded in docs/evidence/counterexamples.md, never by weakening these checks.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { LAYOUT_TABLE, NARROW_SCREEN_MIN_UNITS, shownTargetIds } from '../board/layout.ts';
import {
  buildScreen, EMPTY_STRIP, NO_NURSE_INPUT, NO_PAUSE_MESSAGE, showSentence,
  type ScreenInput, type ScreenModel, type StripState,
} from '../board/model.ts';
import { isTargetId } from '../copy/index.ts';
import type { PointerSample } from '../pointer/sample.ts';
import { acknowledge, initialEngineState, step } from '../selection/engine.ts';
import type {
  ActiveTarget, EngineConfig, EngineEnv, EngineEvent, EngineState, Rect, UrgentId,
} from '../selection/types.ts';
import { startSkins } from '../skins/skin.ts';
import { emptyLog, entriesOfKind, recordEngineEvent, type SessionLog } from './log.ts';

const RUNS = { numRuns: 200 };
const URGENTS: readonly UrgentId[] = ['call', 'cant-breathe'];
// Pause reasons that a screen can hold. screen-too-narrow is left out: the engine raises it only from the Board width
// (see the SAF-1a counterexample in docs/evidence/counterexamples.md), so a wide Board never holds it.
const PAUSE_REASONS = [
  'paused-for-care', 'no-input', 'face-out-of-view', 'head-below-range', 'screen-hidden', 'head-held-rolled',
] as const;
const CARE_MS = 10 * 60_000;

// ---------------------------------------------------------------------------------------------------------------
// Part 1: screen states.
// ---------------------------------------------------------------------------------------------------------------

const timeArb = fc.integer({ min: 0, max: 2_000_000_000 });
const offsetArb = fc.integer({ min: -720, max: 840 });
const urgentArb = fc.constantFrom<UrgentId>(...URGENTS);
const widthArb = fc.integer({ min: NARROW_SCREEN_MIN_UNITS, max: 240 });
const pauseSetArb = fc.subarray([...PAUSE_REASONS], { minLength: 0, maxLength: 3 }).map((r) => new Set(r));

// Strip text uses only the characters that text-fit.ts measures (A to Z, space, digits, "." and "'").
const SENTENCE_CHARS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ 0123456789.\''];
const sentenceArb = fc.array(fc.constantFrom(...SENTENCE_CHARS), { minLength: 1, maxLength: 40 })
  .map((chars) => chars.join(''));
const stripArb: fc.Arbitrary<StripState> = fc.oneof(
  fc.constant(EMPTY_STRIP),
  fc.tuple(sentenceArb, timeArb).map(([text, t]) => showSentence(text, t)),
);

const screenInputArb: fc.Arbitrary<ScreenInput> = fc.record({
  level: fc.constantFrom<1 | 2 | 3>(1, 2, 3),
  page: fc.constantFrom<1 | 2>(1, 2),
  widthUnits: widthArb,
  tMs: timeArb,
  utcOffsetMin: offsetArb,
  speechAvailable: fc.boolean(),
  strip: stripArb,
  chargeOn: fc.boolean(),
  chargeIndex: fc.nat({ max: 999 }),
  charge: fc.double({ min: 0, max: 1, noNaN: true }),
  alertUrgents: fc.subarray([...URGENTS], { minLength: 0, maxLength: 2 }),
  alertStart: timeArb,
  confirm: fc.option(fc.record({ urgent: urgentArb, openedMs: timeArb }), { nil: null, freq: 3 }),
  pauses: pauseSetArb,
  careStart: timeArb,
  demoSession: fc.boolean(),
  addressCandlelight: fc.boolean(),
  drawerOpen: fc.boolean(),
  pointerSource: fc.constantFrom<'mouse' | 'demo' | null>(null, 'mouse', 'demo'),
}).map((r): ScreenInput => {
  const careEndsAtMs = r.pauses.has('paused-for-care') ? r.careStart + CARE_MS : null;
  const shown = shownTargetIds(r.level, r.page);
  const chargingId = r.chargeOn && shown.length > 0 ? shown[r.chargeIndex % shown.length]! : null;
  const engine: EngineState = {
    ...initialEngineState(),
    chargingId,
    charge: r.charge,
    alerts: r.alertUrgents.map((urgent, i) => ({
      urgent, startedMs: r.alertStart + i, lastChimeMs: r.alertStart + i, step: 0,
    })),
    confirm: r.confirm,
    pauses: r.pauses,
  };
  const env: EngineEnv = {
    tabHidden: false,
    narrowScreen: false,
    pausedForCare: careEndsAtMs !== null,
    careEndsAtMs,
    hasInput: true,
    soundUnlocked: true,
  };
  return {
    engine,
    env,
    level: r.level,
    page: r.page,
    widthUnits: r.widthUnits,
    skin: startSkins({ demoSession: r.demoSession, addressCandlelight: r.addressCandlelight }),
    tMs: r.tMs,
    utcOffsetMin: r.utcOffsetMin,
    speechAvailable: r.speechAvailable,
    strip: r.strip,
    pauseMessage: NO_PAUSE_MESSAGE,
    selectionCue: null,
    nurse: { ...NO_NURSE_INPUT, drawerOpen: r.drawerOpen, pointerSource: r.pointerSource },
  };
});

/** Throws when Acknowledge is a Target anywhere on the screen, or when it is not a drawer control. */
function checkAcknowledgeIsNotATarget(screen: ScreenModel): void {
  expect(isTargetId('acknowledge')).toBe(false);
  // The layout table is keyed by TargetId, so the probe is typed as a plain string: Acknowledge must not be a row.
  const ackProbe: string = 'acknowledge';
  expect(LAYOUT_TABLE.some((entry) => entry.id === ackProbe)).toBe(false);
  for (const t of screen.targets) expect(t.id).not.toBe('acknowledge');
  for (const t of screen.activeTargets) {
    expect(t.id).not.toBe('acknowledge');
    expect(isTargetId(t.id)).toBe(true);
  }
  for (const t of screen.activeTargets) {
    if (t.chargeable) expect(t.id).not.toBe('acknowledge');
  }
  const drawer = screen.nurseDrawer;
  if (drawer !== null) {
    const ack = drawer.controls.find((c) => c.key === 'acknowledge');
    expect(ack).toBeDefined();
    expect(isTargetId(ack!.key)).toBe(false);
  } else {
    // The drawer is shut, so no control, Acknowledge included, is on screen.
    expect(screen.texts.some((t) => t.role === 'nurse-control' && t.text === 'Acknowledge')).toBe(false);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Part 2: alert streams through the real engine.
// ---------------------------------------------------------------------------------------------------------------

const config: EngineConfig = {
  dwellMs: 1500,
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

// The same Board geometry the engine tests use (src/selection/engine.test.ts, src/selection/confirm.saf-2.test.ts).
const CALL: ActiveTarget = { id: 'call', rect: { x: 2, y: 9, w: 44, h: 25 }, chargeable: true };
const CANT: ActiveTarget = { id: 'cant-breathe', rect: { x: 114, y: 9, w: 44, h: 25 }, chargeable: true };
const NO: ActiveTarget = { id: 'no', rect: { x: 96, y: 37, w: 25, h: 26 }, chargeable: true };
const CONFIRM_CALL: ActiveTarget = { id: 'confirm-call', rect: { x: 48, y: 9, w: 48, h: 25 }, chargeable: true };
const CONFIRM_CB: ActiveTarget = { id: 'confirm-cant-breathe', rect: { x: 48, y: 9, w: 64, h: 26 }, chargeable: true };
const ACTIVE: readonly ActiveTarget[] = [CALL, CANT, NO, CONFIRM_CALL, CONFIRM_CB];

const POINT_REST = { x: 80, y: 50 };
const POINT_ON: Record<UrgentId, { x: number; y: number }> = { call: { x: 20, y: 20 }, 'cant-breathe': { x: 150, y: 20 } };
const POINT_CONFIRM: Record<UrgentId, { x: number; y: number }> = {
  call: { x: 60, y: 20 },
  'cant-breathe': { x: 104, y: 20 },
};

type Op =
  | { readonly kind: 'confirm'; readonly urgent: UrgentId }
  | { readonly kind: 'ack' }
  | { readonly kind: 'quiet'; readonly ms: number };

const opArb: fc.Arbitrary<Op> = fc.oneof(
  urgentArb.map((urgent): Op => ({ kind: 'confirm', urgent })),
  urgentArb.map((urgent): Op => ({ kind: 'confirm', urgent })),
  fc.constant<Op>({ kind: 'ack' }),
  fc.integer({ min: 1, max: 20 }).map((n): Op => ({ kind: 'quiet', ms: n * 100 })),
);
const streamArb = fc.array(opArb, { minLength: 1, maxLength: 12 });

type Run = { readonly events: EngineEvent[]; readonly state: EngineState; readonly log: SessionLog };

/**
 * Runs one stream through step() and acknowledge(), with one sample every 100 ms. A confirm rests for 500 ms (Re_Arm),
 * dwells on its Urgent_Target for 1600 ms, then on its Confirm_Target for 1600 ms. A final Acknowledge closes any
 * Alert still open. Every engine event is recorded in the Session_Log.
 */
function runStream(ops: readonly Op[]): Run {
  let state = initialEngineState();
  let t = 0;
  const events: EngineEvent[] = [];
  const feed = (point: Rect | { x: number; y: number }, ms: number): void => {
    for (let i = 0; i < ms / 100; i++) {
      t += 100;
      const sample: PointerSample = { tMs: t, position: point, pose: null, source: 'mouse' };
      const r = step(state, sample, ACTIVE, config, env);
      state = r.state;
      events.push(...r.events);
    }
  };
  const press = (): void => {
    const r = acknowledge(state, t);
    state = r.state;
    events.push(...r.events);
  };
  for (const op of ops) {
    if (op.kind === 'confirm') {
      feed(POINT_REST, 500);
      feed(POINT_ON[op.urgent], 1600);
      feed(POINT_CONFIRM[op.urgent], 1600);
    } else if (op.kind === 'ack') {
      feed(POINT_REST, 200);
      press();
    } else {
      feed(POINT_REST, op.ms);
    }
  }
  feed(POINT_REST, 200);
  press();
  let log = emptyLog();
  for (const e of events) log = recordEngineEvent(log, e);
  return { events, state, log };
}

type AlertStart = Extract<EngineEvent, { kind: 'alert-start' }>;
type AlertAck = Extract<EngineEvent, { kind: 'alert-ack' }>;
const isStart = (e: EngineEvent): e is AlertStart => e.kind === 'alert-start';
const isAck = (e: EngineEvent): e is AlertAck => e.kind === 'alert-ack';

/** Throws when a stream's alerts are not all logged with their urgent target, start time and acknowledge time. */
function checkStreamLogged(run: Run): void {
  expect(run.state.alerts).toEqual([]);
  const starts = run.events.filter(isStart);
  const acks = run.events.filter(isAck);
  // Each Alert that started is ended by exactly one acknowledgement.
  expect(acks).toHaveLength(starts.length);

  const loggedStarts = entriesOfKind(run.log, 'alert-start');
  const loggedAcks = entriesOfKind(run.log, 'alert-ack');
  expect(loggedStarts.map((e) => [e.about, e.tMs])).toEqual(starts.map((e) => [e.urgent, e.tMs]));
  expect(loggedAcks.map((e) => [e.about, e.tMs])).toEqual(acks.map((e) => [e.urgent, e.tMs]));
  for (const entry of [...loggedStarts, ...loggedAcks]) {
    expect(Number.isFinite(entry.tMs)).toBe(true);
    expect(entry.demo).toBe(false);
  }
  for (const ack of acks) {
    expect(ack.tMs).toBeGreaterThanOrEqual(ack.startedMs);
    // The ack names the start the log holds for that Urgent_Target.
    expect(loggedStarts.some((s) => s.about === ack.urgent && s.tMs === ack.startedMs)).toBe(true);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The properties.
// ---------------------------------------------------------------------------------------------------------------

describe('Session_Log, Acknowledge and alert times (ALR-3)', () => {
  it('ALR-3a over screen states, Acknowledge is never a Target and appears only in the drawer', () => {
    fc.assert(
      fc.property(screenInputArb, (input) => {
        checkAcknowledgeIsNotATarget(buildScreen(input));
      }),
      RUNS,
    );
  });

  it('ALR-3a over alert streams, every alert start and acknowledge is logged with its urgent target and time', () => {
    fc.assert(
      fc.property(streamArb, (ops) => {
        checkStreamLogged(runStream(ops));
      }),
      RUNS,
    );
  });

  it('ALR-3a non-vacuity: the screen generator reaches open drawers with an active Alert, and the stream generator starts many Alerts', () => {
    const screens = fc.sample(screenInputArb, { numRuns: 200, seed: 23 }).map(buildScreen);
    const drawerAndAlert = screens.filter((s) => s.nurseDrawer !== null && s.alert !== null);
    expect(drawerAndAlert.length).toBeGreaterThanOrEqual(20);
    for (const s of drawerAndAlert) {
      const ack = s.nurseDrawer!.controls.find((c) => c.key === 'acknowledge');
      expect(ack?.enabled).toBe(true);
    }

    const streams = fc.sample(streamArb, { numRuns: 200, seed: 23 });
    const starts = streams.map((ops) => runStream(ops).events.filter((e) => e.kind === 'alert-start').length);
    expect(starts.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(100);
    expect(starts.filter((n) => n >= 2).length).toBeGreaterThanOrEqual(10);
  });
});
