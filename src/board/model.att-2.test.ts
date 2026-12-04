// Feature: first-slice, Property 16: ATT-2a — the model carries no countdown or timer
//
// Requirements 7.8, 13.14, 18.4, 18.7, 22.3. Three generated checks over the board's screen model, all pure:
//   1. Over random screen states, with an active Charge and an active Alert included, no field of the model is a
//      remaining-time or countdown value, and the only Charge fields are chargeable and chargeFraction, where the
//      fraction is an arc fraction in [0, 1].
//   2. Over care pauses started at random times with ticks during them, the pause message shows the resume clock
//      time (press time plus 10 minutes, TUNE) and that same text at every tick.
//   3. Over Message_Strip sentences at random ages, the strip carries only its text and a cap height, and the
//      sentence on screen is exactly the sentence the patient selected.
//
// Pure: no DOM, no clock, no mocks. The fast-check runs use 200 runs each, and fast-check prints the seed on failure
// (tech.md). Counterexamples are fixed in code and recorded in docs/evidence/counterexamples.md.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { PointerSource } from '../pointer/sample.ts';
import { initialEngineState } from '../selection/engine.ts';
import type { EngineEnv, EngineState, PauseReason, UrgentId } from '../selection/types.ts';
import { startSkins } from '../skins/skin.ts';
import { timeText } from './clock.ts';
import { isNarrowScreen, NARROW_SCREEN_MIN_UNITS, shownTargetIds } from './layout.ts';
import {
  buildScreen, EMPTY_STRIP, NO_NURSE_INPUT, NO_PAUSE_MESSAGE, showSentence,
  type PauseMessageState, type ScreenInput, type ScreenModel, type StripState,
} from './model.ts';

const RUNS = 200;
/** The care pause length (Requirement 18.1, TUNE). Written here because the engine keeps no constant for it. */
const CARE_MS = 10 * 60_000;
const URGENTS: readonly UrgentId[] = ['call', 'cant-breathe'];
const PAUSE_REASONS: readonly PauseReason[] = [
  'paused-for-care', 'no-input', 'face-out-of-view', 'head-below-range', 'screen-hidden', 'head-held-rolled',
];
/** A key name that would mean a remaining-time, countdown or timer value (ATT-2). */
const COUNTDOWN_KEY = /remain|countdown|timer|deadline|expir|ttl|time ?left|seconds? ?left|until/i;

/** Every object key in a value, at any depth. Used to find a countdown anywhere in the model. */
function allKeys(value: unknown, out: string[] = []): string[] {
  if (value === null || typeof value !== 'object') return out;
  if (Array.isArray(value)) {
    for (const item of value) allKeys(item, out);
    return out;
  }
  for (const [key, child] of Object.entries(value)) {
    out.push(key);
    allKeys(child, out);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Generators.
// ---------------------------------------------------------------------------------------------------------------

const timeArb = fc.integer({ min: 0, max: 2_000_000_000 });
const offsetArb = fc.integer({ min: -720, max: 840 });
const urgentArb = fc.constantFrom<UrgentId>(...URGENTS);
const widthArb = fc.integer({ min: NARROW_SCREEN_MIN_UNITS, max: 240 });

const pauseSetArb = fc.subarray([...PAUSE_REASONS], { minLength: 0, maxLength: 3 }).map((r) => new Set(r));

// The characters a Message_Strip sentence can hold. Spelled text is built from the Level 3 letter Targets, so it is
// upper-case A to Z and SPACE (src/selection/engine.ts, spellingFor). The copy sentences use digits, "." and "'" too.
// Every one of these is in the width table of src/board/text-fit.ts. A character outside that table throws on purpose
// (text-fit.ts: "a new string can never pass the fit unmeasured"), so the generator never produces one.
const SENTENCE_CHARS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ 0123456789.\''];
const sentenceArb: fc.Arbitrary<string> = fc.array(fc.constantFrom(...SENTENCE_CHARS), { minLength: 1, maxLength: 60 })
  .map((chars) => chars.join(''));
const stripArb: fc.Arbitrary<StripState> = fc.oneof(
  fc.constant(EMPTY_STRIP),
  fc.tuple(sentenceArb, timeArb).map(([text, t]) => showSentence(text, t)),
);

/** A screen state: an optional active Charge, 0 to 2 Alerts, an optional open Confirm_Offer, and random overlays. */
const screenInputArb: fc.Arbitrary<ScreenInput> = fc.record({
  level: fc.constantFrom(1, 2, 3) as fc.Arbitrary<1 | 2 | 3>,
  page: fc.constantFrom(1, 2) as fc.Arbitrary<1 | 2>,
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
  pointerSource: fc.constantFrom<PointerSource | null>(null, 'mouse', 'demo'),
}).map((r): ScreenInput => {
  const careEndsAtMs = r.pauses.has('paused-for-care') ? r.careStart + CARE_MS : null;
  // Charge only a Target this Level and page shows, so the Charge is on screen and can be checked.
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

// ---------------------------------------------------------------------------------------------------------------------
// The checks shared by the property and its non-vacuity tests.
// ---------------------------------------------------------------------------------------------------------------------

/** Asserts the countdown and charge rules on one screen. Throws with a readable message when a rule breaks. */
function assertNoCountdown(screen: ScreenModel, engine: EngineState): void {
  const keys = allKeys(screen);
  const countdownKeys = keys.filter((k) => COUNTDOWN_KEY.test(k));
  if (countdownKeys.length > 0) throw new Error(`countdown-like model fields: ${countdownKeys.join(', ')}`);

  const chargeKeys = [...new Set(keys.filter((k) => /charge/i.test(k)))].sort();
  const allowed = ['chargeFraction', 'chargeable'];
  const stray = chargeKeys.filter((k) => !allowed.includes(k));
  if (stray.length > 0) throw new Error(`unexpected charge fields: ${stray.join(', ')}`);

  for (const target of screen.targets) {
    const f = target.chargeFraction;
    if (!Number.isFinite(f) || f < 0 || f > 1) throw new Error(`charge of ${target.id} is ${f}, not in [0, 1]`);
    const isCharging = target.chargeable && engine.chargingId === target.id;
    const expected = isCharging ? Math.min(1, Math.max(0, engine.charge)) : 0;
    if (f !== expected) throw new Error(`charge of ${target.id} is ${f}, expected ${expected}`);
  }
}

/** Sentence and cap-height checks for the Message_Strip on one screen. */
function assertStripCarriesOnlyTextAndCap(screen: ScreenModel, strip: StripState): void {
  const view = screen.strip;
  if (JSON.stringify(Object.keys(view).sort()) !== JSON.stringify(['capVmin', 'rect', 'text'])) {
    throw new Error(`strip view has fields ${Object.keys(view).join(', ')}`);
  }
  if (view.text !== strip.text) throw new Error(`strip text "${view.text}" is not the selected sentence`);
  if (!(view.capVmin >= 5 && view.capVmin <= 8)) throw new Error(`strip cap ${view.capVmin} outside 5 to 8 vmin`);
  const stripTexts = screen.texts.filter((t) => t.role === 'strip').map((t) => t.text);
  const expectedTexts = strip.text.length > 0 ? [strip.text] : [];
  if (JSON.stringify(stripTexts) !== JSON.stringify(expectedTexts)) {
    throw new Error(`strip texts on screen are ${JSON.stringify(stripTexts)}`);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The property tests.
// ---------------------------------------------------------------------------------------------------------------

describe('ATT-2a: the model carries no countdown or timer', () => {
  it('ATT-2a the model has no remaining-time or countdown field, and every Charge is an arc fraction in [0, 1], with a Charge and an Alert active', () => {
    fc.assert(
      fc.property(screenInputArb, (input) => {
        const screen = buildScreen(input);
        assertNoCountdown(screen, input.engine);
      }),
      { numRuns: RUNS },
    );
  });

  it('ATT-2a while paused for care, the pause message shows one resume clock time (press plus 10 minutes) at every tick', () => {
    const careArb = fc.record({
      pressMs: timeArb,
      offsetMin: offsetArb,
      // Ticks at random moments inside the 10 minutes, the first one at the press itself.
      tickOffsetsMs: fc.array(fc.integer({ min: 0, max: CARE_MS - 1 }), { minLength: 1, maxLength: 20 })
        .map((xs) => [0, ...xs].sort((a, b) => a - b)),
      width: widthArb,
    });
    fc.assert(
      fc.property(careArb, ({ pressMs, offsetMin, tickOffsetsMs, width }) => {
        const careEndsAtMs = pressMs + CARE_MS;
        const expectedTime = timeText(careEndsAtMs, offsetMin);
        const engine: EngineState = { ...initialEngineState(), pauses: new Set<PauseReason>(['paused-for-care']) };
        const env: EngineEnv = {
          tabHidden: false, narrowScreen: false, pausedForCare: true, careEndsAtMs, hasInput: true, soundUnlocked: true,
        };
        let pauseMessage: PauseMessageState = NO_PAUSE_MESSAGE;
        let first: string | null = null;
        for (const offset of tickOffsetsMs) {
          const screen = buildScreen({
            engine, env, level: 1, page: 1, widthUnits: width,
            skin: startSkins({ demoSession: false, addressCandlelight: false }),
            tMs: pressMs + offset, utcOffsetMin: offsetMin, speechAvailable: true, strip: EMPTY_STRIP,
            pauseMessage, selectionCue: null,
          });
          pauseMessage = screen.pauseMessage;
          const detail = screen.pause?.detailLine ?? null;
          if (detail === null || !detail.includes(expectedTime)) {
            throw new Error(`care pause shows ${JSON.stringify(detail)}, expected resume time ${expectedTime}`);
          }
          if (first === null) first = detail;
          if (detail !== first) throw new Error(`care pause text changed from "${first}" to "${detail}"`);
        }
      }),
      { numRuns: RUNS },
    );
  });

  it('ATT-2a the Message_Strip carries only its text and a cap height, at any age of the sentence', () => {
    const ageArb = fc.record({
      text: sentenceArb,
      shownAtMs: timeArb,
      ageMs: fc.integer({ min: 0, max: 120_000 }),
      width: widthArb,
      speechAvailable: fc.boolean(),
    });
    fc.assert(
      fc.property(ageArb, ({ text, shownAtMs, ageMs, width, speechAvailable }) => {
        const strip = showSentence(text, shownAtMs);
        const screen = buildScreen({
          engine: initialEngineState(),
          env: { tabHidden: false, narrowScreen: false, pausedForCare: false, careEndsAtMs: null, hasInput: true, soundUnlocked: true },
          level: 1, page: 1, widthUnits: width,
          skin: startSkins({ demoSession: false, addressCandlelight: false }),
          tMs: shownAtMs + ageMs, utcOffsetMin: 0, speechAvailable, strip,
          pauseMessage: NO_PAUSE_MESSAGE, selectionCue: null,
        });
        assertStripCarriesOnlyTextAndCap(screen, strip);
        const countdownKeys = allKeys(screen.strip).filter((k) => COUNTDOWN_KEY.test(k));
        expect(countdownKeys).toEqual([]);
      }),
      { numRuns: RUNS },
    );
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Non-vacuity: the generators reach the states the property is about, and the scanner catches a planted countdown.
// ---------------------------------------------------------------------------------------------------------------------

describe('ATT-2a non-vacuity', () => {
  it('ATT-2a the generated screens include many with an active Charge on a shown Target and with an Alert panel', () => {
    const samples = fc.sample(screenInputArb, { numRuns: RUNS, seed: 16 });
    let charging = 0;
    let alerting = 0;
    for (const input of samples) {
      const screen = buildScreen(input);
      if (screen.targets.some((t) => t.chargeFraction > 0)) charging += 1;
      if (screen.alert !== null) alerting += 1;
    }
    expect(charging).toBeGreaterThanOrEqual(RUNS / 10);
    expect(alerting).toBeGreaterThanOrEqual(RUNS / 10);
  });

  it('ATT-2a the countdown scanner finds a planted remaining-time field at any depth', () => {
    const planted = { a: 1, nested: [{ remainingMs: 1200 }], timer: { countdownSec: 3 } };
    expect(allKeys(planted).filter((k) => COUNTDOWN_KEY.test(k))).toEqual(['remainingMs', 'timer', 'countdownSec']);
  });

  it('ATT-2a the narrow-screen check used by the generators is the one layout.ts defines', () => {
    expect(isNarrowScreen(NARROW_SCREEN_MIN_UNITS - 1)).toBe(true);
    expect(isNarrowScreen(NARROW_SCREEN_MIN_UNITS)).toBe(false);
  });
});

// Counterexamples found by fast-check (docs/evidence/counterexamples.md). Both were generator faults: the first
// run drew strip text with characters the width table does not hold, and text-fit.ts throws on those by design.
describe('ATT-2a regression', () => {
  const stripScreen = (text: string) => buildScreen({
    engine: initialEngineState(),
    env: { tabHidden: false, narrowScreen: false, pausedForCare: false, careEndsAtMs: null, hasInput: true, soundUnlocked: true },
    level: 1, page: 1, widthUnits: 160,
    skin: startSkins({ demoSession: false, addressCandlelight: false }),
    tMs: 0, utcOffsetMin: 0, speechAvailable: false, strip: showSentence(text, 0),
    pauseMessage: NO_PAUSE_MESSAGE, selectionCue: null,
  });

  it('ATT-2a regression (seed 800662837, shrunk input text "z ", width 160, speech off): the strip lays out spelled text the Spelling_Line can hold', () => {
    // The Spelling_Line holds upper-case letters, so the reachable form of that input is "Z ".
    const screen = stripScreen('Z ');
    assertStripCarriesOnlyTextAndCap(screen, showSentence('Z ', 0));
    expect(screen.strip.capVmin).toBe(8);
  });

  it('ATT-2a regression (seed -1196966834, shrunk input text "!" at width 160): a character outside the width table is refused loudly, never laid out', () => {
    expect(() => stripScreen('!')).toThrow(/no measured width for "!"/);
    expect(() => stripScreen('~ ')).toThrow(/no measured width for "~"/);
  });
});
