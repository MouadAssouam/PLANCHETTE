// Feature: first-slice, Property 19: SKN-3a — one skin, and the word "REST" on every screen
//
// Requirements 7.11, 16.3, 20.5, as amended: there is one skin. For all model states the screen is shown
// in the Breathing Window whatever skin a caller asks for, and every screen holds the word "REST". Before the amendment
// this compared the words of the Ward skin with those of the Candlelight skin; there is no second skin to compare with,
// and no "Plain look" control.
//
// Pure: no DOM, no clock, no mocks. 200 runs. fast-check prints the seed on failure (tech.md).


import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { PointerSource } from '../pointer/sample.ts';
import { initialEngineState } from '../selection/engine.ts';
import type { EngineEnv, EngineState, PauseReason, UrgentId } from '../selection/types.ts';
import { startSkins, type Skin, type SkinState } from '../skins/skin.ts';
import { NARROW_SCREEN_MIN_UNITS, shownTargetIds } from './layout.ts';
import {
  buildScreen, EMPTY_STRIP, NO_NURSE_INPUT, NO_PAUSE_MESSAGE, showSentence,
  type ScreenInput, type ScreenText, type StripState,
} from './model.ts';
import { REST_WORD } from '../copy/index.ts';

const RUNS = 200;
const CARE_MS = 10 * 60_000;
const URGENTS: readonly UrgentId[] = ['call', 'cant-breathe'];
const PAUSE_REASONS: readonly PauseReason[] = [
  'paused-for-care', 'no-input', 'face-out-of-view', 'head-below-range', 'screen-hidden', 'head-held-rolled',
];
const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];

const timeArb = fc.integer({ min: 0, max: 2_000_000_000 });
const offsetArb = fc.integer({ min: -720, max: 840 });
const widthArb = fc.integer({ min: NARROW_SCREEN_MIN_UNITS, max: 240 });
const sentenceArb: fc.Arbitrary<string> = fc.array(
  fc.constantFrom(...LETTERS, ' ', '.', "'", '0', '5', '9'),
  { minLength: 1, maxLength: 60 },
).map((chars) => chars.join(''));
const stripArb: fc.Arbitrary<StripState> = fc.oneof(
  fc.constant(EMPTY_STRIP),
  fc.tuple(sentenceArb, timeArb).map(([text, t]) => showSentence(text, t)),
);

/** A model state with the skin left out: the caller names the skin it asks for. */
type StateInput = {
  readonly base: ScreenInput;
  readonly skinBase: SkinState;
};

const stateArb: fc.Arbitrary<StateInput> = fc.record({
  level: fc.constantFrom(1, 2, 3) as fc.Arbitrary<1 | 2 | 3>,
  page: fc.constantFrom(1, 2) as fc.Arbitrary<1 | 2>,
  widthUnits: widthArb,
  tMs: timeArb,
  utcOffsetMin: offsetArb,
  speechAvailable: fc.boolean(),
  strip: stripArb,
  spelling: fc.array(fc.constantFrom(...LETTERS, ' '), { maxLength: 12 }).map((cs) => cs.join('')),
  chargeOn: fc.boolean(),
  chargeIndex: fc.nat({ max: 999 }),
  charge: fc.double({ min: 0, max: 1, noNaN: true }),
  alertUrgents: fc.subarray([...URGENTS], { minLength: 0, maxLength: 2 }),
  alertStart: timeArb,
  confirm: fc.option(fc.record({ urgent: fc.constantFrom<UrgentId>(...URGENTS), openedMs: timeArb }), { nil: null, freq: 3 }),
  pauses: fc.subarray([...PAUSE_REASONS], { minLength: 0, maxLength: 3 }).map((r) => new Set(r)),
  careStart: timeArb,
  demoSession: fc.boolean(),
  drawerOpen: fc.boolean(),
  pointerSource: fc.constantFrom<PointerSource | null>(null, 'mouse', 'demo'),
}).map((r): StateInput => {
  const careEndsAtMs = r.pauses.has('paused-for-care') ? r.careStart + CARE_MS : null;
  const shown = shownTargetIds(r.level, r.page);
  const chargingId = r.chargeOn && shown.length > 0 ? shown[r.chargeIndex % shown.length]! : null;
  const engine: EngineState = {
    ...initialEngineState(),
    chargingId,
    charge: r.charge,
    spelling: r.level === 3 ? r.spelling : '',
    alerts: r.alertUrgents.map((urgent, i) => ({ urgent, startedMs: r.alertStart + i, lastChimeMs: r.alertStart + i, step: 0 })),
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
  // The skin state: a Demo_Session or not, and the alert flag following the engine, as in the app.
  const skinBase: SkinState = {
    ...startSkins({ demoSession: r.demoSession }),
    alertActive: r.alertUrgents.length > 0,
  };
  return {
    skinBase,
    base: {
      engine,
      env,
      level: r.level,
      page: r.page,
      widthUnits: r.widthUnits,
      skin: skinBase,
      tMs: r.tMs,
      utcOffsetMin: r.utcOffsetMin,
      speechAvailable: r.speechAvailable,
      strip: r.strip,
      pauseMessage: NO_PAUSE_MESSAGE,
      selectionCue: null,
      nurse: { ...NO_NURSE_INPUT, drawerOpen: r.drawerOpen, pointerSource: r.pointerSource },
    },
  };
});

/**
 * The state rendered with the skin asked for. A caller may still name a skin; the model shows the window regardless.
 */
function renderWith(state: StateInput, skin: Skin) {
  const skinState: SkinState = { ...state.skinBase, chosen: skin };
  return buildScreen({ ...state.base, skin: skinState });
}

/** The text nodes as a sorted multiset of "role: text" strings, so order does not matter. */
function textMultiset(texts: readonly ScreenText[]): string[] {
  return texts.map((t) => `${t.role}: ${t.text}`).sort();
}

describe('SKN-3a, amended: one skin, and the word REST on every screen', () => {
  it('SKN-3a over model states, the screen is the window whatever skin is asked for, and it holds REST', () => {
    fc.assert(
      fc.property(stateArb, (state) => {
        const askedWard = renderWith(state, 'ward');
        const askedCandlelight = renderWith(state, 'candlelight');
        expect(askedWard.skin).toBe('candlelight');
        expect(askedCandlelight.skin).toBe('candlelight');
        expect(textMultiset(askedWard.texts)).toEqual(textMultiset(askedCandlelight.texts));
        expect(askedWard.texts.some((t) => t.role === 'rest' && t.text === REST_WORD)).toBe(true);
      }),
      { numRuns: RUNS },
    );
  });
});

describe('SKN-3a regression', () => {
  it('SKN-3a regression (seed 1429307866, shrunk to Level 1, width 160, the strip "A", speech off): the window, the same words, REST, and no theme control', () => {
    const shrunk: StateInput = {
      skinBase: startSkins({ demoSession: false }),
      base: {
        engine: initialEngineState(),
        env: { tabHidden: false, narrowScreen: false, pausedForCare: false, careEndsAtMs: null, hasInput: true, soundUnlocked: false },
        level: 1,
        page: 1,
        widthUnits: 160,
        skin: startSkins({ demoSession: false }),
        tMs: 0,
        utcOffsetMin: 0,
        speechAvailable: false,
        strip: showSentence('A', 0),
        pauseMessage: NO_PAUSE_MESSAGE,
        selectionCue: null,
        nurse: NO_NURSE_INPUT,
      },
    };
    const screen = renderWith(shrunk, 'ward');
    expect(screen.skin).toBe('candlelight');
    expect(screen.texts.some((t) => t.role === 'rest' && t.text === REST_WORD)).toBe(true);
    expect(screen.texts.some((t) => /look/i.test(t.text))).toBe(false);
  });
});

describe('SKN-3a non-vacuity', () => {
  it('SKN-3a the generated states include many with an alert, a pause, the drawer, spelled text and a Demo_Session', () => {
    const samples = fc.sample(stateArb, { numRuns: RUNS, seed: 19 });
    let alerts = 0;
    let pauses = 0;
    let drawers = 0;
    let spelled = 0;
    let demo = 0;
    for (const state of samples) {
      const screen = renderWith(state, 'candlelight');
      if (screen.alert !== null) alerts += 1;
      if (screen.pause !== null) pauses += 1;
      if (screen.nurseDrawer !== null) drawers += 1;
      if (screen.spelling !== null && screen.spelling.text.length > 0) spelled += 1;
      if (screen.demoSession) demo += 1;
    }
    expect(alerts).toBeGreaterThanOrEqual(RUNS / 10);
    expect(pauses).toBeGreaterThanOrEqual(RUNS / 10);
    expect(drawers).toBeGreaterThanOrEqual(RUNS / 4);
    expect(spelled).toBeGreaterThanOrEqual(RUNS / 10);
    expect(demo).toBeGreaterThanOrEqual(RUNS / 4);
  });

  it('SKN-3a the comparison sees a planted difference in the text nodes', () => {
    const sample = fc.sample(stateArb, { numRuns: 1, seed: 1 })[0]!;
    const screen = renderWith(sample, 'ward');
    const planted = [...screen.texts, { role: 'strip' as const, text: 'Planted.' }];
    expect(textMultiset(planted)).not.toEqual(textMultiset(screen.texts));
  });
});
