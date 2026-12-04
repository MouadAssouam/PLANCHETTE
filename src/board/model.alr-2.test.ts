// Feature: first-slice, Property 22: ALR-2a — every alert screen carries the call-system disclaimer
//
// ALR-2 / Requirement 11.2 (task 10.11). For every alert state (CALL, CAN'T BREATHE, or both), the Alert_Panel's
// line list includes the exact line "This board does not replace the hospital's call system." from the Copy_Module.
// The check runs on the screen model the board renders, so the panel the patient and nurse see is what is tested.
//
// Pure: no DOM, no clock. Uses the real copy and layout tables and the engine's initial state; no mocks.
// fast-check runs 200 times and prints the seed on failure. Counterexamples are fixed in code and recorded in
// docs/evidence/counterexamples.md, with a named regression test beside this property.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { CALL_SYSTEM_DISCLAIMER } from '../copy/index.ts';
import { initialEngineState } from '../selection/engine.ts';
import type { Alert, UrgentId } from '../selection/types.ts';
import { startSkins } from '../skins/skin.ts';
import { buildScreen, EMPTY_STRIP, NO_PAUSE_MESSAGE, type ScreenModel } from './model.ts';

/** The exact sentence from Requirement 11.2, written out here from the spec rather than read from copy/. */
const DISCLAIMER = "This board does not replace the hospital's call system.";

const URGENT_IDS: readonly UrgentId[] = ['call', 'cant-breathe'];
const WARD = startSkins({ demoSession: false, addressCandlelight: false });

/** Every non-empty alert set: CALL only, CAN'T BREATHE only, or both. */
const alertSetArb = fc.subarray([...URGENT_IDS], { minLength: 1 });
const startedArb = fc.integer({ min: 0, max: 86_400_000 });

/** A screen with exactly these alerts active, at a level, page and Board width the screen can show. */
function screenWithAlerts(urgents: readonly UrgentId[], startedMs: number, level: 1 | 2 | 3, widthUnits: number): ScreenModel {
  const alerts: Alert[] = urgents.map((urgent) => ({ urgent, startedMs, lastChimeMs: startedMs, step: 0 }));
  return buildScreen({
    engine: { ...initialEngineState(), alerts },
    env: {
      tabHidden: false,
      narrowScreen: false,
      pausedForCare: false,
      careEndsAtMs: null,
      hasInput: true,
      soundUnlocked: true,
    },
    level,
    page: 1,
    widthUnits,
    skin: WARD,
    tMs: startedMs,
    utcOffsetMin: 0,
    speechAvailable: true,
    strip: EMPTY_STRIP,
    pauseMessage: NO_PAUSE_MESSAGE,
    selectionCue: null,
  });
}

describe('Property 22: ALR-2a — every alert screen carries the call-system disclaimer', () => {
  it('ALR-2a: for every alert state, the Alert_Panel is shown and its line list contains the disclaimer exactly', () => {
    fc.assert(
      fc.property(
        alertSetArb,
        startedArb,
        fc.constantFrom<1 | 2 | 3>(1, 2, 3),
        fc.integer({ min: 160, max: 200 }),
        (urgents, startedMs, level, widthUnits) => {
          const screen = screenWithAlerts(urgents, startedMs, level, widthUnits);
          // Non-vacuity: the panel must exist for an alert state, or the line check would prove nothing.
          expect(screen.alert).not.toBeNull();
          const lines = screen.alert?.lines ?? [];
          expect(lines.filter((line) => line === DISCLAIMER)).toHaveLength(1);
          expect(lines).toContain(CALL_SYSTEM_DISCLAIMER);
          // The same sentence reaches the screen as a text node with the alert role (11.2, 11.1).
          const roles = screen.texts.filter((t) => t.role === 'alert').map((t) => t.text);
          expect(roles).toContain(DISCLAIMER);
        },
      ),
      { numRuns: 200 },
    );
  });

  it('ALR-2a: with no alert active, the panel is absent, so the disclaimer is only ever shown for an alert', () => {
    const screen = screenWithAlerts([], 0, 1, 160);
    expect(screen.alert).toBeNull();
    expect(screen.texts.some((t) => t.text === DISCLAIMER)).toBe(false);
  });

  it('ALR-2a: the sampled alert states are not vacuous: CALL only, CAN\'T BREATHE only and both all occur', () => {
    const samples = fc.sample(alertSetArb, { seed: 1102, numRuns: 200 });
    const seen = new Set(samples.map((s) => [...s].sort().join('+')));
    expect([...seen].sort()).toEqual(['call', 'call+cant-breathe', 'cant-breathe'].sort());
  });
});
