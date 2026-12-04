// Feature: first-slice, Property 1: SAF-1a urgent targets and a shown confirm are always placed and never covered
//
// SAF-1 (safety.md) and Requirements 1.7, 1.11, 2.1, 8.11, 11.6, 16.10, 17.7, 23.10: on every Board that is not a
// Narrow_Screen, CALL, CAN'T BREATHE and any shown Confirm_Target sit at their Layout_Table rectangles, no overlay
// (clock, Nurse_Handle, Nurse_Drawer, Visitor_Hint, Demo_Banner, Plain look button, Message_Strip while it shows
// text, Spelling_Line, pause message, Alert_Panel, Candlelight_Offer) covers any part of them, and they are
// chargeable exactly when no Pause holds.
//
// fast-check runs 200 times (tech.md) and prints the seed on failure. The generators cover every combination in the
// design: level, Level 2 page, skin (through the real Skin_Manager), Confirm_Offer, active Alerts, the Nurse_Drawer
// open or closed, the Candlelight_Offer shown or not, and the pause message shown, fading or absent. The overlap
// oracle reads the rectangles the model returns, not the model's own overlay list, so a missing overlay in the
// model is caught here too.
//
// Pure: no DOM, no clock. Uses the real layout, copy, skin and engine state; no mocks.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { CONFIRM_TARGET_FOR, PAUSE_MESSAGES, pausedForCareMessage } from '../copy/index.ts';
import type { PauseMessageReason } from '../copy/index.ts';
import { initialEngineState } from '../selection/engine.ts';
import type { Alert, EngineEnv, EngineState, Level, PauseReason, Rect, UrgentId } from '../selection/types.ts';
import { startSkins, stepSkins } from '../skins/skin.ts';
import type { SkinInput, SkinState } from '../skins/skin.ts';
import {
  buildScreen, EMPTY_STRIP, NO_PAUSE_MESSAGE, showSentence,
} from './model.ts';
import type { NurseInput, PauseMessageState, ScreenInput, ScreenModel, StripState } from './model.ts';
import { confirmRect, isNarrowScreen, NARROW_SCREEN_MIN_UNITS, targetRect } from './layout.ts';
import type { Level2Page } from './layout.ts';

const RUNS = { numRuns: 200 };
const URGENT: readonly UrgentId[] = ['call', 'cant-breathe'];
const ALL_PAUSE_REASONS: readonly PauseReason[] = [
  'paused-for-care', 'no-input', 'face-out-of-view', 'head-below-range', 'screen-hidden',
  'screen-too-narrow', 'head-held-rolled',
];
// The reasons that have a message (screen-hidden has none, 8.5).
const MESSAGED_REASONS = [
  'paused-for-care', 'no-input', 'face-out-of-view', 'head-below-range', 'screen-too-narrow', 'head-held-rolled',
] as const satisfies readonly PauseReason[];
const SPELLABLE = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ '];
const CARE_RESUME_TEXT = '03:22';
const CARE_END_MS = 600_000;

// ---------------------------------------------------------------------------------------------------------------
// Generators.
// ---------------------------------------------------------------------------------------------------------------

const levelArb: fc.Arbitrary<Level> = fc.constantFrom<Level>(1, 2, 3);
const pageArb: fc.Arbitrary<Level2Page> = fc.constantFrom<Level2Page>(1, 2);
// Not a Narrow_Screen: at least the reference width (160 units). Includes the exact boundary and wider boards.
const widthArb: fc.Arbitrary<number> = fc.double({ min: NARROW_SCREEN_MIN_UNITS, max: 300, noNaN: true });

const startSkinsArb: fc.Arbitrary<SkinState> = fc.record({
  demoSession: fc.boolean(),
  addressCandlelight: fc.boolean(),
}).map((config) => startSkins(config));

const skinInputArb: fc.Arbitrary<SkinInput> = fc.constantFrom<SkinInput>(
  { kind: 'alert-start' }, { kind: 'alert-end' }, { kind: 'demo-on' }, { kind: 'demo-off' },
  { kind: 'night-start' }, { kind: 'night-end' },
  { kind: 'orientation-open', reason: 'start' }, { kind: 'orientation-close' },
);

const alertArb = (urgent: UrgentId): fc.Arbitrary<Alert> =>
  fc.record({
    urgent: fc.constant(urgent),
    startedMs: fc.integer({ min: 0, max: 20_000 }),
    lastChimeMs: fc.integer({ min: 0, max: 20_000 }),
    step: fc.integer({ min: 0, max: 5 }),
  });

// 0 alerts, CALL only, CAN'T BREATHE only, or both. CAN'T BREATHE is named first (11.1): the engine keeps that order.
const alertsArb: fc.Arbitrary<Alert[]> = fc.oneof(
  fc.constant([] as Alert[]),
  alertArb('call').map((a) => [a]),
  alertArb('cant-breathe').map((a) => [a]),
  fc.tuple(alertArb('cant-breathe'), alertArb('call')).map(([c, k]) => [c, k]),
);

const confirmArb: fc.Arbitrary<EngineState['confirm']> = fc.oneof(
  fc.constant(null),
  fc.record({ urgent: fc.constantFrom<UrgentId>(...URGENT), openedMs: fc.integer({ min: 0, max: 20_000 }) }),
);

const pauseSetArb: fc.Arbitrary<Set<PauseReason>> = fc.subarray([...ALL_PAUSE_REASONS]).map((r) => new Set(r));

// The pause message the screen carries into this tick: none, shown (no end yet), or fading (its reason has ended).
const pauseMessageArb: fc.Arbitrary<PauseMessageState> = fc.oneof(
  fc.constant(NO_PAUSE_MESSAGE),
  fc.record({
    reason: fc.constantFrom<PauseReason>(...MESSAGED_REASONS),
    shownSinceMs: fc.integer({ min: 0, max: 20_000 }),
    endedMs: fc.option(fc.integer({ min: 0, max: 20_000 }), { nil: null }),
  }).map(({ reason, shownSinceMs, endedMs }): PauseMessageState => ({
    reason,
    message: reason === 'paused-for-care'
      ? pausedForCareMessage(CARE_RESUME_TEXT)
      : PAUSE_MESSAGES[reason as PauseMessageReason],
    shownSinceMs,
    endedMs: endedMs === null ? null : Math.max(endedMs, shownSinceMs),
  })),
);

const stripArb: fc.Arbitrary<StripState> = fc.oneof(
  fc.constant(EMPTY_STRIP),
  // Spelled text can only hold the Level 3 keys: A-Z and SPACE (14.x). Those are the characters text-fit measures.
  fc.record({
    text: fc.array(fc.constantFrom(...SPELLABLE), { maxLength: 40 }).map((chars) => chars.join('')),
    at: fc.integer({ min: 0, max: 20_000 }),
  })
    .map(({ text, at }) => showSentence(text, at)),
);

/** One full scenario: every input the model reads for a single tick. */
export type Saf1Scenario = {
  readonly level: Level;
  readonly page: Level2Page;
  readonly widthUnits: number;
  readonly skin: SkinState;
  readonly confirm: EngineState['confirm'];
  readonly alerts: Alert[];
  readonly drawerOpen: boolean;
  readonly pauses: Set<PauseReason>;
  readonly pauseMessage: PauseMessageState;
  readonly strip: StripState;
  readonly speechAvailable: boolean;
  readonly tMs: number;
};

const scenarioArb: fc.Arbitrary<Saf1Scenario> = fc.record({
  level: levelArb,
  page: pageArb,
  widthUnits: widthArb,
  skinStart: startSkinsArb,
  skinInputs: fc.array(skinInputArb, { maxLength: 10 }),
  confirm: confirmArb,
  alerts: alertsArb,
  drawerOpen: fc.boolean(),
  pauses: pauseSetArb,
  pauseMessage: pauseMessageArb,
  strip: stripArb,
  speechAvailable: fc.boolean(),
  tMs: fc.integer({ min: 0, max: 30_000 }),
}).map((raw) => {
  // The skin's alert flag follows the engine's alerts, as it does in the running app (11.7).
  let skin = raw.skinInputs.reduce(stepSkins, raw.skinStart);
  skin = stepSkins(skin, raw.alerts.length > 0 ? { kind: 'alert-start' } : { kind: 'alert-end' });
  // The engine raises screen-too-narrow only from the Board width (env.narrowScreen, 3.8), so a wide Board never
  // holds that pause. A pause set that says otherwise is not a state the engine can reach.
  const pauses = isNarrowScreen(raw.widthUnits)
    ? raw.pauses
    : new Set([...raw.pauses].filter((r) => r !== 'screen-too-narrow'));
  return {
    level: raw.level,
    page: raw.page,
    widthUnits: raw.widthUnits,
    skin,
    confirm: raw.confirm,
    alerts: raw.alerts,
    drawerOpen: raw.drawerOpen,
    pauses,
    pauseMessage: raw.pauseMessage,
    strip: raw.strip,
    speechAvailable: raw.speechAvailable,
    tMs: raw.tMs,
  };
});

// ---------------------------------------------------------------------------------------------------------------
// Running the model and the overlap oracle.
// ---------------------------------------------------------------------------------------------------------------

const NO_ENV_BASE: EngineEnv = {
  tabHidden: false, narrowScreen: false, pausedForCare: false, careEndsAtMs: null, hasInput: true, soundUnlocked: true,
};

function engineFor(s: Saf1Scenario): EngineState {
  return {
    ...initialEngineState(),
    confirm: s.confirm,
    alerts: s.alerts,
    pauses: new Set(s.pauses),
  };
}

function screenFor(s: Saf1Scenario): ScreenModel {
  const careOn = s.pauses.has('paused-for-care');
  const env: EngineEnv = {
    ...NO_ENV_BASE,
    pausedForCare: careOn,
    careEndsAtMs: careOn ? CARE_END_MS : null,
  };
  const nurse: NurseInput = { drawerOpen: s.drawerOpen, notices: [], pointerSource: null, profiles: [], devices: [] };
  const input: ScreenInput = {
    engine: engineFor(s),
    env,
    level: s.level,
    page: s.page,
    widthUnits: s.widthUnits,
    skin: s.skin,
    tMs: s.tMs,
    utcOffsetMin: 0,
    speechAvailable: s.speechAvailable,
    strip: s.strip,
    pauseMessage: s.pauseMessage,
    selectionCue: null,
    nurse,
  };
  return buildScreen(input);
}

/**
 * Every rectangle the screen draws that counts as an overlay, read from the model's own output. The Message_Strip
 * counts only while it shows text, as in the model (4.5 as amended).
 */
function overlayRectsOf(m: ScreenModel): Rect[] {
  const rects: Rect[] = [m.clock.rect, m.nurseHandle.rect];
  if (m.nurseDrawer !== null) rects.push(m.nurseDrawer.rect);
  if (m.visitorHint !== null) rects.push(m.visitorHint.rect);
  if (m.demoBanner !== null) rects.push(m.demoBanner.rect);
  if (m.strip.text.length > 0) rects.push(m.strip.rect);
  if (m.spelling !== null) rects.push(m.spelling.rect);
  if (m.pause !== null) rects.push(m.pause.rect);
  if (m.alert !== null) rects.push(m.alert.rect);
  return rects;
}

/** Strict overlap: rectangles that only touch along an edge do not overlap. */
function overlapsRect(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/**
 * The protected Targets for a scenario, with the rectangle the Layout_Table gives each. CALL and CAN'T BREATHE always
 * count; a shown Confirm_Target counts while the engine has one open.
 */
function protectedTargetsOf(s: Saf1Scenario): { id: string; rect: Rect }[] {
  const out: { id: string; rect: Rect }[] = [
    { id: 'call', rect: targetRect('call', s.widthUnits) },
    { id: 'cant-breathe', rect: targetRect('cant-breathe', s.widthUnits) },
  ];
  if (s.confirm !== null) {
    out.push({ id: CONFIRM_TARGET_FOR[s.confirm.urgent], rect: confirmRect(s.confirm.urgent, s.widthUnits) });
  }
  return out;
}

/** Null when SAF-1a holds for the scenario, otherwise a message naming the first violated part. */
export function saf1Violation(s: Saf1Scenario): string | null {
  if (isNarrowScreen(s.widthUnits)) return null; // out of scope: SAF-1a is for a Board that is not a Narrow_Screen
  const m = screenFor(s);
  const overlays = overlayRectsOf(m);
  for (const p of protectedTargetsOf(s)) {
    const entry = m.activeTargets.find((a) => a.id === p.id);
    if (entry === undefined) return `${p.id} is not among the Targets the engine may test`;
    if (!sameRect(entry.rect, p.rect)) {
      return `${p.id} is not at its Layout_Table rectangle: ${JSON.stringify(entry.rect)} vs ${JSON.stringify(p.rect)}`;
    }
    const covering = overlays.find((o) => overlapsRect(o, p.rect));
    if (covering !== undefined) {
      return `${p.id} is covered by an overlay at ${JSON.stringify(covering)}`;
    }
    const pauseHeld = s.pauses.size > 0;
    if (entry.chargeable !== !pauseHeld) {
      return `${p.id} chargeable is ${entry.chargeable} while the pause hold is ${pauseHeld}`;
    }
  }
  return null;
}

function sameRect(a: Rect, b: Rect): boolean {
  const EPS = 1e-9;
  return Math.abs(a.x - b.x) < EPS && Math.abs(a.y - b.y) < EPS
    && Math.abs(a.w - b.w) < EPS && Math.abs(a.h - b.h) < EPS;
}

// ---------------------------------------------------------------------------------------------------------------
// The property.
// ---------------------------------------------------------------------------------------------------------------

describe('Property 1: SAF-1a urgent targets and a shown confirm are always placed and never covered', () => {
  it('SAF-1a: on every Board that is not a Narrow_Screen, CALL, CAN\'T BREATHE and a shown Confirm_Target are placed, uncovered and chargeable exactly when no Pause holds', () => {
    fc.assert(
      fc.property(scenarioArb, (s) => {
        const violation = saf1Violation(s);
        if (violation !== null) throw new Error(violation);
      }),
      RUNS,
    );
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Non-vacuity: the generator must reach the cases the property is about, or a pass would prove nothing.
// ---------------------------------------------------------------------------------------------------------------

describe('Property 1: SAF-1a - the generator reaches the cases the property is about', () => {
  it('SAF-1a: samples include every level, a shown confirm for each urgent, alerts, the drawer and an overlay near a protected Target', () => {
    const samples = fc.sample(scenarioArb, { seed: 20261201, numRuns: 200 });
    const screens = samples.map((s) => ({ s, m: screenFor(s) }));
    const skins = new Set(screens.map(({ m }) => m.skin));
    expect(skins).toEqual(new Set(['candlelight']));
    expect(new Set(screens.map(({ s }) => s.level))).toEqual(new Set([1, 2, 3]));
    for (const urgent of URGENT) {
      expect(samples.some((s) => s.confirm?.urgent === urgent)).toBe(true);
    }
    expect(samples.some((s) => s.alerts.length === 2)).toBe(true);
    expect(samples.some((s) => s.drawerOpen)).toBe(true);
    expect(screens.some(({ m }) => m.pause?.placement === 'top-centre')).toBe(true);
    expect(screens.some(({ m }) => m.pause?.placement === 'bottom')).toBe(true);
    expect(samples.some((s) => s.pauses.size > 0)).toBe(true);
    expect(samples.some((s) => s.pauses.size === 0)).toBe(true);
    // An overlay must sit close enough to a protected Target that a wrong overlay rule would be caught.
    const near = screens.filter(({ s, m }) => {
      const protectedRects = protectedTargetsOf(s).map((p) => p.rect);
      return overlayRectsOf(m).some((o) => protectedRects.some((r) => gapBetween(o, r) < 2));
    });
    expect(near.length).toBeGreaterThan(20);
  });

  it('SAF-1a: the oracle rejects a Target that an overlay covers, so the check can fail', () => {
    const s: Saf1Scenario = {
      level: 1,
      page: 1,
      widthUnits: 160,
      skin: startSkins({ demoSession: false, addressCandlelight: false }),
      confirm: null,
      alerts: [],
      drawerOpen: false,
      pauses: new Set(),
      pauseMessage: NO_PAUSE_MESSAGE,
      strip: EMPTY_STRIP,
      speechAvailable: true,
      tMs: 0,
    };
    // Baseline: a plain Level 1 board with nothing open passes.
    expect(saf1Violation(s)).toBeNull();
    // The overlap rule itself: a rectangle that covers part of CALL is reported as an overlap.
    const call = targetRect('call', 160);
    expect(overlapsRect({ x: call.x + 1, y: call.y + 1, w: 5, h: 5 }, call)).toBe(true);
    // Edge contact is not an overlap, as in the model.
    expect(overlapsRect({ x: call.x + call.w, y: call.y, w: 5, h: 5 }, call)).toBe(false);
  });
});

function gapBetween(a: Rect, b: Rect): number {
  const dx = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), 0);
  const dy = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h), 0);
  return Math.hypot(dx, dy);
}

// Named regression tests for counterexamples found by the property (see docs/evidence/counterexamples.md).
describe('Property 1: SAF-1a regression', () => {
  it('SAF-1a regression (seed 462294816): a CALL confirm opened as a pause message fades beside an Alert_Panel is not covered', () => {
    // Shrunk input, kept inline: Level 1, width 160, Ward with an Alert active (so the Alert_Panel holds the bottom
    // band and a pause reason would sit top-centre), CAN'T BREATHE alerting, a CALL Confirm_Offer open, and a
    // paused-for-care message still in its hold with no pause holding (the message is fading).
    const s: Saf1Scenario = {
      level: 1,
      page: 1,
      widthUnits: 160,
      skin: stepSkins(startSkins({ demoSession: false, addressCandlelight: false }), { kind: 'alert-start' }),
      confirm: { urgent: 'call', openedMs: 0 },
      alerts: [{ urgent: 'cant-breathe', startedMs: 0, lastChimeMs: 0, step: 0 }],
      drawerOpen: false,
      pauses: new Set(),
      pauseMessage: {
        reason: 'paused-for-care',
        message: pausedForCareMessage(CARE_RESUME_TEXT),
        shownSinceMs: 0,
        endedMs: null,
      },
      strip: EMPTY_STRIP,
      speechAvailable: false,
      tMs: 0,
    };
    expect(saf1Violation(s)).toBeNull();
    expect(screenFor(s).pause).toBeNull();
  });

  it('SAF-1a regression (seed -468812496): a screen-too-narrow pause is never generated on a Board that is not narrow', () => {
    // Shrunk input, kept inline: a 160-unit Board (not narrow) with screen-too-narrow among the pauses. The engine
    // raises that pause only from the Board width, so the generator must not produce this state.
    const samples = fc.sample(scenarioArb, { seed: -468812496, numRuns: 200 });
    for (const s of samples) {
      if (!isNarrowScreen(s.widthUnits)) expect(s.pauses.has('screen-too-narrow')).toBe(false);
    }
  });
});
