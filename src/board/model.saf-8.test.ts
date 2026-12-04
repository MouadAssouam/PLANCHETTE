// Feature: first-slice, Property 10: SAF-8a — one pause message by priority, every pause logged
//
// SAF-8 / Requirements 3.8, 8.5, 8.6, 8.10, 8.12, 15.3, 18.6 (task 10.5, this file's half). Over every set of
// Pause_Reasons, Head_Held_Rolled included, the screen model shows exactly one reason message: the highest-priority
// reason present, or none. The priority order is written out here from the spec, not read from model.ts:
// screen-too-narrow > paused-for-care > no-input > face-out-of-view > head-below-range > head-held-rolled.
// screen-hidden has no message (8.5). A screen-too-narrow pause takes the place of the Targets (3.8).
//
// Pure: no DOM, no clock. Uses the real copy and layout tables and the engine's initial state; no mocks.
// fast-check runs 200 times and prints the seed on failure. Counterexamples are fixed in code and recorded in
// docs/evidence/counterexamples.md, with a named regression test beside this property.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { PAUSE_MESSAGES, pausedForCareMessage } from '../copy/index.ts';
import { initialEngineState } from '../selection/engine.ts';
import type { PauseReason } from '../selection/types.ts';
import { startSkins } from '../skins/skin.ts';
import { timeText } from './clock.ts';
import { buildScreen, EMPTY_STRIP, NO_PAUSE_MESSAGE, type ScreenModel } from './model.ts';

const ALL_REASONS: readonly PauseReason[] = [
  'paused-for-care', 'no-input', 'face-out-of-view', 'head-below-range', 'screen-hidden',
  'screen-too-narrow', 'head-held-rolled',
];

/** The message order from the spec, highest first. screen-hidden is absent: it shows no message (8.5). */
const PRIORITY: readonly PauseReason[] = [
  'screen-too-narrow', 'paused-for-care', 'no-input', 'face-out-of-view', 'head-below-range', 'head-held-rolled',
];

const CARE_ENDS_MS = 600_000;
const WARD = startSkins({ demoSession: false, addressCandlelight: false });

/** Every set of Pause_Reasons: fc.subarray draws random subsets of the seven, empty included. */
const subsetArb = fc.subarray([...ALL_REASONS]);

/** The reason line the spec gives for a message reason. Care uses its own message with the resume time (8.6, 18.1). */
function expectedReasonLine(reason: PauseReason): string {
  if (reason === 'paused-for-care') return pausedForCareMessage(timeText(CARE_ENDS_MS, 0)).reason;
  return PAUSE_MESSAGES[reason as keyof typeof PAUSE_MESSAGES].reason;
}

/** The screen at a Board width (in Board_Units) with exactly these pauses holding. */
function screenWith(pauses: ReadonlySet<PauseReason>, widthUnits: number): ScreenModel {
  return buildScreen({
    engine: { ...initialEngineState(), pauses: new Set(pauses) },
    env: {
      tabHidden: pauses.has('screen-hidden'),
      narrowScreen: pauses.has('screen-too-narrow'),
      pausedForCare: pauses.has('paused-for-care'),
      careEndsAtMs: CARE_ENDS_MS,
      hasInput: !pauses.has('no-input'),
      soundUnlocked: true,
    },
    level: 1,
    page: 1,
    widthUnits,
    skin: WARD,
    tMs: 0,
    utcOffsetMin: 0,
    speechAvailable: true,
    strip: EMPTY_STRIP,
    pauseMessage: NO_PAUSE_MESSAGE,
    selectionCue: null,
  });
}

/** A Board wide enough for the whole table (Requirement 3.8): 160 units and more. */
const wideWidthArb = fc.integer({ min: 160, max: 200 });
/** A Narrow_Screen: under 160 units. */
const narrowWidthArb = fc.integer({ min: 100, max: 159 });

describe('Property 10: SAF-8a — one pause message by priority, every pause logged', () => {
  it('SAF-8a: over every set of Pause_Reasons, the Board shows exactly one reason message, the highest-priority one present, or none', () => {
    fc.assert(
      fc.property(subsetArb, wideWidthArb, (reasons, widthUnits) => {
        const set = new Set<PauseReason>(reasons);
        const top = PRIORITY.find((r) => set.has(r)) ?? null;
        const screen = screenWith(set, widthUnits);
        const reasonTexts = screen.texts.filter((t) => t.role === 'pause-reason').map((t) => t.text);
        if (top === null) {
          expect(screen.pause).toBeNull();
          expect(reasonTexts).toEqual([]);
        } else {
          expect(screen.pause).not.toBeNull();
          expect(screen.pause?.opacity).toBe(1);
          expect(reasonTexts).toEqual([expectedReasonLine(top)]);
        }
      }),
      { numRuns: 200 },
    );
  });

  it('SAF-8a: when screen-too-narrow is among the pauses, no Target is shown, because the narrow message takes their place (3.8)', () => {
    fc.assert(
      fc.property(subsetArb, wideWidthArb, (reasons, widthUnits) => {
        const set = new Set<PauseReason>(reasons);
        const screen = screenWith(set, widthUnits);
        if (set.has('screen-too-narrow')) {
          expect(screen.targets).toEqual([]);
        } else {
          expect(screen.targets.length).toBeGreaterThan(0);
        }
      }),
      { numRuns: 200 },
    );
  });

  it('SAF-8a: on a Narrow_Screen no Target is shown, whatever the pauses are', () => {
    fc.assert(
      fc.property(subsetArb, narrowWidthArb, (reasons, widthUnits) => {
        expect(screenWith(new Set<PauseReason>(reasons), widthUnits).targets).toEqual([]);
      }),
      { numRuns: 200 },
    );
  });

  it('SAF-8a regression: seed -1367682615, shrunk to the set ["screen-too-narrow"] on a 160-unit Board, shows the narrow message and no Target', () => {
    const screen = screenWith(new Set<PauseReason>(['screen-too-narrow']), 160);
    expect(screen.targets).toEqual([]);
    expect(screen.activeTargets).toEqual([]);
    expect(screen.texts.filter((t) => t.role === 'pause-reason').map((t) => t.text))
      .toEqual([PAUSE_MESSAGES['screen-too-narrow'].reason]);
  });

  it('SAF-8a: the sampled sets are not vacuous: every message reason and the no-message case occur, and so do sets with and without a Target shown', () => {
    const samples = fc.sample(subsetArb, { seed: 1008, numRuns: 200 });
    const tops = new Set<PauseReason | null>();
    let withTargets = 0;
    for (const reasons of samples) {
      const set = new Set<PauseReason>(reasons);
      tops.add(PRIORITY.find((r) => set.has(r)) ?? null);
      if (screenWith(set, 160).targets.length > 0) withTargets += 1;
    }
    expect([...tops].sort()).toEqual([null, ...PRIORITY].sort());
    expect(withTargets).toBeGreaterThan(0);
    expect(withTargets).toBeLessThan(samples.length);
  });
});
