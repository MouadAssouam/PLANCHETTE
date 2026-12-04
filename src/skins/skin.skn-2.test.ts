// Feature: first-slice, Property 18: SKN-2 — the window is the one skin
//
// Requirements 16.1, 16.8, 16.9, 16.11, 11.7, 11.11, 25.2, SKN-1, SKN-2 and SKN-5, as amended by the
// owner's decision: the Breathing Window is the only skin. The Board wears it from the first screen — the
// Orientation_Card included — through an Alert and Night_Mode, in a demo session and in a camera session alike. There
// is no offer, no choice and no plain look. So for every start and every sequence of inputs, the skin on screen is the
// window; what may change is only whether this is a Demo_Session and which of the three formerly plain states is active.
// (Before the amendment this file modelled the old rules: Ward at the start, Candlelight by offer and choice, Ward again
// on an alert, at night and on the Orientation_Card.)
//
// Pure: no DOM, no clock, no mocks. 400 runs. fast-check prints the seed on failure (tech.md).

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { shownSkin, startSkins, stepSkins, type SkinConfig, type SkinInput } from './skin.ts';

const RUNS = 400;

const inputArb: fc.Arbitrary<SkinInput> = fc.oneof(
  fc.constant<SkinInput>({ kind: 'alert-start' }),
  fc.constant<SkinInput>({ kind: 'alert-end' }),
  fc.constant<SkinInput>({ kind: 'night-start' }),
  fc.constant<SkinInput>({ kind: 'night-end' }),
  fc.constant<SkinInput>({ kind: 'orientation-open', reason: 'start' }),
  fc.constant<SkinInput>({ kind: 'orientation-open', reason: 'reorient' }),
  fc.constant<SkinInput>({ kind: 'orientation-close' }),
  fc.constant<SkinInput>({ kind: 'demo-on' }),
  fc.constant<SkinInput>({ kind: 'demo-off' }),
);
const configArb: fc.Arbitrary<SkinConfig> = fc.record({ demoSession: fc.boolean(), addressCandlelight: fc.boolean() });

/** The flags a sequence of inputs should leave, worked out independently of the code under test. */
function flagsOf(start: SkinConfig, inputs: readonly SkinInput[]) {
  const flags = { alertActive: false, nightActive: false, orientationActive: false, demoSession: start.demoSession };
  for (const input of inputs) {
    switch (input.kind) {
      case 'alert-start': flags.alertActive = true; break;
      case 'alert-end': flags.alertActive = false; break;
      case 'night-start': flags.nightActive = true; break;
      case 'night-end': flags.nightActive = false; break;
      case 'orientation-open': flags.orientationActive = true; break;
      case 'orientation-close': flags.orientationActive = false; break;
      case 'demo-on': flags.demoSession = true; break;
      case 'demo-off': flags.demoSession = false; break;
    }
  }
  return flags;
}

describe('SKN-2, amended: the window is the one skin', () => {
  it('SKN-2: every session starts in the window, demo or not, whatever the address says', () => {
    fc.assert(
      fc.property(configArb, (config) => {
        const state = startSkins(config);
        expect(state.chosen).toBe('candlelight');
        expect(state.demoSession).toBe(config.demoSession);
        expect(state.alertActive).toBe(false);
        expect(state.nightActive).toBe(false);
        expect(state.orientationActive).toBe(false);
      }),
      { numRuns: RUNS },
    );
    // The address chooses nothing: the same session with and without it.
    expect(startSkins({ demoSession: true, addressCandlelight: true })).toEqual(startSkins({ demoSession: true }));
    expect(startSkins({ demoSession: false, addressCandlelight: false })).toEqual(startSkins({ demoSession: false }));
  });

  it('SKN-2, SKN-1, SKN-5, 11.7: over any start and any sequence of inputs — an alert, night, the Orientation_Card, a re-orientation — the skin on screen stays the window', () => {
    fc.assert(
      fc.property(configArb, fc.array(inputArb, { maxLength: 12 }), (config, inputs) => {
        let state = startSkins(config);
        for (const input of inputs) {
          state = stepSkins(state, input);
          expect(state.chosen, `after ${input.kind}`).toBe('candlelight');
          expect(shownSkin(), `after ${input.kind}`).toBe('candlelight');
        }
        expect(shownSkin()).toBe('candlelight');
      }),
      { numRuns: RUNS },
    );
  });

  it('SKN-2: the inputs still keep the three flags other rules read, and nothing else about the state', () => {
    fc.assert(
      fc.property(configArb, fc.array(inputArb, { maxLength: 12 }), (config, inputs) => {
        let state = startSkins(config);
        for (const input of inputs) state = stepSkins(state, input);
        expect(state).toEqual({ ...flagsOf(config, inputs), chosen: 'candlelight' });
      }),
      { numRuns: RUNS },
    );
    // Scripted, so a failure names the rule: an alert, the night and the card each raise their flag and each end clears it.
    const base = startSkins({ demoSession: false });
    expect(stepSkins(base, { kind: 'alert-start' }).alertActive).toBe(true);
    expect(stepSkins(stepSkins(base, { kind: 'alert-start' }), { kind: 'alert-end' }).alertActive).toBe(false);
    expect(stepSkins(base, { kind: 'night-start' }).nightActive).toBe(true);
    expect(stepSkins(stepSkins(base, { kind: 'night-start' }), { kind: 'night-end' }).nightActive).toBe(false);
    expect(stepSkins(base, { kind: 'orientation-open', reason: 'reorient' }).orientationActive).toBe(true);
    expect(stepSkins(stepSkins(base, { kind: 'orientation-open', reason: 'start' }), { kind: 'orientation-close' }).orientationActive).toBe(false);
    expect(stepSkins(base, { kind: 'demo-on' }).demoSession).toBe(true);
    expect(stepSkins(stepSkins(base, { kind: 'demo-on' }), { kind: 'demo-off' }).demoSession).toBe(false);
  });

  it('SKN-2: an end without a start changes nothing', () => {
    const base = startSkins({ demoSession: true });
    expect(stepSkins(base, { kind: 'alert-end' })).toBe(base);
    expect(stepSkins(base, { kind: 'night-end' })).toBe(base);
    expect(stepSkins(base, { kind: 'orientation-close' })).toBe(base);
  });
});

describe('SKN-2 non-vacuity', () => {
  it('SKN-2: the generator reaches the three formerly plain states and both kinds of session', () => {
    const samples = fc.sample(fc.tuple(configArb, fc.array(inputArb, { maxLength: 6 })), { numRuns: RUNS, seed: 19 });
    let alert = 0, night = 0, card = 0, demo = 0;
    for (const [config, inputs] of samples) {
      const flags = flagsOf(config, inputs);
      if (flags.alertActive) alert += 1;
      if (flags.nightActive) night += 1;
      if (flags.orientationActive) card += 1;
      if (flags.demoSession) demo += 1;
    }
    expect(alert).toBeGreaterThanOrEqual(RUNS / 10);
    expect(night).toBeGreaterThanOrEqual(RUNS / 10);
    expect(card).toBeGreaterThanOrEqual(RUNS / 10);
    expect(demo).toBeGreaterThanOrEqual(RUNS / 4);
  });
});
