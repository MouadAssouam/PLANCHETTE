// Feature: first-slice, Property 21: ALR-1a the chime is a soft two-note pattern, and an alert names itself
//
// ALR-1 (safety.md) and Requirements 11.1, 11.2, 11.13: for every set of Alerts, the Alert_Panel names each Urgent_Target
// that has an Alert, in words, names no other Urgent_Target, shows nothing when no Alert is active, and lists
// CAN'T BREATHE first when both are active. The chime half of ALR-1a is in src/alert/chime.alr-1.test.ts.
//
// fast-check runs 200 times (tech.md). On failure it prints the seed and the shrunk input; keep a failing seed as a
// named regression test here and a row in docs/evidence/counterexamples.md.
//
// Pure: no DOM, no clock. Reads the real screen model, copy and skin; no mocks.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { ALERT_NAMES } from '../copy/index.ts';
import { initialEngineState } from '../selection/engine.ts';
import type { Alert, EngineEnv, UrgentId } from '../selection/types.ts';
import { startSkins } from '../skins/skin.ts';
import { buildScreen, EMPTY_STRIP, NO_NURSE_INPUT, NO_PAUSE_MESSAGE } from './model.ts';
import type { ScreenInput, ScreenModel } from './model.ts';

const RUNS = { numRuns: 200 };
const URGENT: readonly UrgentId[] = ['call', 'cant-breathe'];
const WIDTH = 160; // the reference Board width (layout.ts); not a Narrow_Screen
const ENV: EngineEnv = {
  tabHidden: false, narrowScreen: false, pausedForCare: false, careEndsAtMs: null, hasInput: true, soundUnlocked: true,
};

/** The Urgent_Targets with an Alert, in the order the engine holds them (either order), and their start times. */
const alertSetArb = fc.record({
  urgents: fc.subarray([...URGENT]),
  reverse: fc.boolean(),
  startedMs: fc.integer({ min: 0, max: 20_000 }),
}).map(({ urgents, reverse, startedMs }) => {
  const ordered = reverse ? [...urgents].reverse() : urgents;
  return ordered.map((urgent, i): Alert => ({ urgent, startedMs: startedMs + i, lastChimeMs: startedMs, step: 0 }));
});

function screenWith(alerts: Alert[], tMs: number): ScreenModel {
  const input: ScreenInput = {
    engine: { ...initialEngineState(), alerts },
    env: ENV,
    level: 1,
    page: 1,
    widthUnits: WIDTH,
    skin: startSkins({ demoSession: false, addressCandlelight: false }),
    tMs,
    utcOffsetMin: 0,
    speechAvailable: true,
    strip: EMPTY_STRIP,
    pauseMessage: NO_PAUSE_MESSAGE,
    selectionCue: null,
    nurse: NO_NURSE_INPUT,
  };
  return buildScreen(input);
}

describe('ALR-1a the Alert_Panel names each Urgent_Target that starts (Property 21)', () => {
  it('ALR-1 the Alert_Panel names every Urgent_Target with an Alert, in words, and no other (11.1)', () => {
    let namedBoth = 0;
    let namedOne = 0;
    fc.assert(
      fc.property(alertSetArb, fc.integer({ min: 0, max: 30_000 }), (alerts, tMs) => {
        const m = screenWith(alerts, tMs);
        if (alerts.length === 0) {
          expect(m.alert).toBeNull();
          return;
        }
        expect(m.alert).not.toBeNull();
        const lines = (m.alert as NonNullable<ScreenModel['alert']>).lines;
        const active = new Set(alerts.map((a) => a.urgent));
        for (const urgent of URGENT) {
          const count = lines.filter((line) => line === ALERT_NAMES[urgent]).length;
          expect(count).toBe(active.has(urgent) ? 1 : 0);
        }
        if (active.size === 2) {
          namedBoth += 1;
          const cant = lines.indexOf(ALERT_NAMES['cant-breathe']);
          const call = lines.indexOf(ALERT_NAMES.call);
          expect(cant).toBeLessThan(call); // CAN'T BREATHE first (11.13)
        } else {
          namedOne += 1;
        }
      }),
      RUNS,
    );
    // Non-vacuity: the generator reached both the one-alert and the two-alert cases.
    expect(namedBoth).toBeGreaterThan(20);
    expect(namedOne).toBeGreaterThan(20);
  });

  it('ALR-1 a single Alert names only its own Urgent_Target (11.1)', () => {
    for (const urgent of URGENT) {
      const other: UrgentId = urgent === 'call' ? 'cant-breathe' : 'call';
      const m = screenWith([{ urgent, startedMs: 0, lastChimeMs: 0, step: 0 }], 1_000);
      const lines = (m.alert as NonNullable<ScreenModel['alert']>).lines;
      expect(lines).toContain(ALERT_NAMES[urgent]);
      expect(lines).not.toContain(ALERT_NAMES[other]);
    }
  });
});
