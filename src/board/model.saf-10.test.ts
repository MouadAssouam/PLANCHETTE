// Feature: first-slice, Property 12: SAF-10a — the demo banner shows and demo entries are marked (board part, task 10.6).
// Over random skin histories (Demo_Session on and off, Candlelight, Alerts), random Levels, Pages, widths, Pauses,
// Alerts, the nurse drawer and the Message_Strip, every screen state of a Demo_Session shows "Demo, not the patient.".
// fast-check runs 200 times and prints the seed on failure. Pure: the real engine state, layout, copy and skin machine.
// Requirements 4.4, 15.4, 25.2, 25.3. Names start with SAF-10.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DEMO_BANNER } from '../copy/index.ts';
import { initialEngineState } from '../selection/engine.ts';
import type { Alert, EngineEnv, EngineState, Level, PauseReason, UrgentId } from '../selection/types.ts';
import { startSkins, stepSkins, type SkinInput, type SkinState } from '../skins/skin.ts';
import {
  buildScreen, EMPTY_STRIP, NO_PAUSE_MESSAGE, showSentence, type ScreenInput, type ScreenModel, type StripState,
} from './model.ts';

const RUNS = { numRuns: 200 };

const PAUSE_REASONS: readonly PauseReason[] = [
  'paused-for-care', 'no-input', 'face-out-of-view', 'head-below-range',
  'screen-hidden', 'screen-too-narrow', 'head-held-rolled',
];
const URGENT: readonly UrgentId[] = ['call', 'cant-breathe'];
const SPELLED_CHARS: readonly string[] = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ ']; 

const SKIN_INPUTS: readonly SkinInput[] = [
  { kind: 'alert-start' }, { kind: 'alert-end' }, { kind: 'demo-on' }, { kind: 'demo-off' },
  { kind: 'night-start' }, { kind: 'night-end' },
  { kind: 'orientation-open', reason: 'start' }, { kind: 'orientation-close' },
];

type Case = {
  readonly start: { readonly demoSession: boolean; readonly addressCandlelight: boolean };
  readonly skinInputs: readonly SkinInput[];
  readonly level: Level;
  readonly page: 1 | 2;
  readonly widthUnits: number;
  readonly tMs: number;
  readonly pauses: readonly PauseReason[];
  readonly alertUrgents: readonly UrgentId[];
  readonly drawerOpen: boolean;
  readonly stripText: string | null;
  readonly stripAtMs: number;
  readonly speechAvailable: boolean;
};

const caseArb: fc.Arbitrary<Case> = fc.record({
  start: fc.record({ demoSession: fc.boolean(), addressCandlelight: fc.boolean() }),
  skinInputs: fc.array(fc.constantFrom(...SKIN_INPUTS), { maxLength: 12 }),
  level: fc.constantFrom<Level>(1, 2, 3),
  page: fc.constantFrom<1 | 2>(1, 2),
  widthUnits: fc.double({ min: 40, max: 200, noNaN: true }),
  tMs: fc.integer({ min: 0, max: 600_000 }),
  pauses: fc.uniqueArray(fc.constantFrom(...PAUSE_REASONS), { maxLength: 4 }),
  alertUrgents: fc.uniqueArray(fc.constantFrom(...URGENT), { maxLength: 2 }),
  drawerOpen: fc.boolean(),
  // The strip holds copy sentences or spelled text. Spelled text is only ever A-Z and spaces (engine.ts spellingFor),
  // and text-fit.ts refuses characters it has no measurement for, so the generator draws from that set.
  stripText: fc.option(
    fc.array(fc.constantFrom(...SPELLED_CHARS), { maxLength: 60 }).map((chars) => chars.join('')),
    { nil: null },
  ),
  stripAtMs: fc.integer({ min: 0, max: 600_000 }),
  speechAvailable: fc.boolean(),
});

/** The engine state and env a pause set and an Alert set produce, as the engine itself holds them. */
function engineFor(c: Case): { engine: EngineState; env: EngineEnv } {
  const alerts: Alert[] = c.alertUrgents.map((urgent) => ({ urgent, startedMs: 0, lastChimeMs: 0, step: 0 }));
  const pausedForCare = c.pauses.includes('paused-for-care');
  const engine: EngineState = { ...initialEngineState(), pauses: new Set(c.pauses), alerts };
  const env: EngineEnv = {
    tabHidden: c.pauses.includes('screen-hidden'),
    narrowScreen: c.pauses.includes('screen-too-narrow'),
    pausedForCare,
    careEndsAtMs: pausedForCare ? 600_000 : null,
    hasInput: !c.pauses.includes('no-input'),
    soundUnlocked: true,
  };
  return { engine, env };
}

function renderCase(c: Case): { screen: ScreenModel; skin: SkinState } {
  const skin = c.skinInputs.reduce(stepSkins, startSkins(c.start));
  const { engine, env } = engineFor(c);
  const strip: StripState = c.stripText === null ? EMPTY_STRIP : showSentence(c.stripText, c.stripAtMs);
  const input: ScreenInput = {
    engine,
    env,
    level: c.level,
    page: c.page,
    widthUnits: c.widthUnits,
    skin,
    tMs: c.tMs,
    utcOffsetMin: 0,
    speechAvailable: c.speechAvailable,
    strip,
    pauseMessage: NO_PAUSE_MESSAGE,
    selectionCue: null,
    nurse: { drawerOpen: c.drawerOpen, notices: [], pointerSource: null, profiles: [], devices: [] },
  };
  return { screen: buildScreen(input), skin };
}

describe('SAF-10a the demo banner on every Demo_Session screen (Requirements 4.4, 25.2)', () => {
  it('SAF-10a the banner text is the copy-table line "Demo, not the patient."', () => {
    expect(DEMO_BANNER).toBe('Demo, not the patient.');
  });

  it('SAF-10a in every Demo_Session screen state the model shows "Demo, not the patient."', () => {
    let demoStates = 0;
    let richDemoStates = 0;
    fc.assert(
      fc.property(caseArb, (c) => {
        const { screen, skin } = renderCase(c);
        if (!skin.demoSession) return true;
        demoStates += 1;
        if (c.pauses.length > 0 || c.alertUrgents.length > 0 || c.drawerOpen) richDemoStates += 1;
        expect(screen.demoSession).toBe(true);
        expect(screen.demoBanner).not.toBeNull();
        expect(screen.demoBanner?.text).toBe('Demo, not the patient.');
        expect(screen.texts).toContainEqual({ role: 'demo-banner', text: 'Demo, not the patient.' });
        return true;
      }),
      RUNS,
    );
    // Not vacuous: the generator reaches many Demo_Session states, and many of them carry a pause, an Alert or the drawer.
    expect(demoStates).toBeGreaterThan(60);
    expect(richDemoStates).toBeGreaterThan(30);
  });

  it('SAF-10a control: the banner follows the Demo_Session flag, so it is not shown on every screen by default', () => {
    let plainStates = 0;
    let withBanner = 0;
    fc.assert(
      fc.property(caseArb, (c) => {
        const { screen, skin } = renderCase(c);
        if (skin.demoSession) return true;
        plainStates += 1;
        if (screen.demoBanner !== null) withBanner += 1;
        return true;
      }),
      RUNS,
    );
    expect(plainStates).toBeGreaterThan(50);
    expect(withBanner).toBe(0);
  });
});

describe('SAF-10a regressions, kept from the first red run of task 10.6', () => {
  it('SAF-10a regression (seed 1175023589): strip text "!" at width 40 is outside spelled text, so text-fit refuses it; in-domain spelled text keeps the banner', () => {
    const shrunk: Case = {
      start: { demoSession: false, addressCandlelight: false },
      skinInputs: [],
      level: 1,
      page: 1,
      widthUnits: 40,
      tMs: 0,
      pauses: [],
      alertUrgents: [],
      drawerOpen: false,
      stripText: '!',
      stripAtMs: 0,
      speechAvailable: false,
    };
    expect(() => renderCase(shrunk)).toThrow(/no measured width for "!"/);
    const inDomain = renderCase({ ...shrunk, start: { demoSession: true, addressCandlelight: false }, stripText: 'A' });
    expect(inDomain.screen.demoBanner?.text).toBe('Demo, not the patient.');
  });

  it('SAF-10a regression (seed -959028198): strip text ";" at width 40 on a non-demo screen is outside spelled text, so text-fit refuses it', () => {
    const shrunk: Case = {
      start: { demoSession: false, addressCandlelight: false },
      skinInputs: [],
      level: 1,
      page: 1,
      widthUnits: 40,
      tMs: 0,
      pauses: [],
      alertUrgents: [],
      drawerOpen: false,
      stripText: ';',
      stripAtMs: 0,
      speechAvailable: false,
    };
    expect(() => renderCase(shrunk)).toThrow(/no measured width for ";"/);
  });
});
