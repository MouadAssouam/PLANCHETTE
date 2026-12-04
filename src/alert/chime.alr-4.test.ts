// Property 24: ALR-4a — Test sound plays once and starts no alert (task 10.13; Requirements 12.1 to 12.4).
// Scripted examples for the fixed interaction, plus a fast-check property over alert states and skins.
// Pressing Test sound is modelled from the real pieces: the drawer control's enabled flag (board/model.ts),
// the chime pattern (alert/chime.ts) and one log entry (log/log.ts). No mocks, no DOM, no clock.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { buildScreen, EMPTY_STRIP, NO_NURSE_INPUT, NO_PAUSE_MESSAGE, type ScreenInput, type ScreenModel } from '../board/model.ts';
import { emptyLog, entriesOfKind, record, type SessionLog } from '../log/log.ts';
import { initialEngineState } from '../selection/engine.ts';
import type { Alert, EngineEnv, EngineState, UrgentId } from '../selection/types.ts';
import { startSkins } from '../skins/skin.ts';
import { CHIME_PATTERN, DEFAULT_CHIME_CONFIG, testSoundNotes, type ChimeNote } from './chime.ts';

const NO_ENV: EngineEnv = {
  tabHidden: false, narrowScreen: false, pausedForCare: false, careEndsAtMs: null, hasInput: true, soundUnlocked: true,
};
const SKINS = [
  startSkins({ demoSession: false, addressCandlelight: false }),
  startSkins({ demoSession: true, addressCandlelight: true }),
];

function alertFor(urgent: UrgentId, startedMs: number): Alert {
  return { urgent, startedMs, lastChimeMs: startedMs, step: 0 };
}

function screenWith(alerts: readonly Alert[], tMs: number, level: 1 | 2 | 3, skinIndex: number): ScreenModel {
  const engine: EngineState = { ...initialEngineState(), alerts: [...alerts] };
  const input: ScreenInput = {
    engine,
    env: NO_ENV,
    level,
    page: 1,
    widthUnits: 160,
    skin: SKINS[skinIndex] ?? SKINS[0]!,
    tMs,
    utcOffsetMin: 0,
    speechAvailable: true,
    strip: EMPTY_STRIP,
    pauseMessage: NO_PAUSE_MESSAGE,
    selectionCue: null,
    nurse: { ...NO_NURSE_INPUT, drawerOpen: true },
  };
  return buildScreen(input);
}

/** Whether the drawer shows Test sound as pressable on this screen. */
function testSoundEnabled(screen: ScreenModel): boolean {
  const control = screen.nurseDrawer?.controls.find((c) => c.key === 'test-sound');
  if (control === undefined) throw new Error('Test sound is missing from the Nurse_Drawer');
  return control.enabled;
}

/**
 * One press of Test sound. Returns null when the drawer shows the control as unavailable, so nothing runs.
 * Otherwise: one pattern at the starting level, and one `test-sound` entry. No engine call and no Alert.
 */
function pressTestSound(screen: ScreenModel, log: SessionLog, tMs: number): { notes: ChimeNote[]; log: SessionLog } | null {
  if (!testSoundEnabled(screen)) return null;
  return { notes: testSoundNotes(DEFAULT_CHIME_CONFIG), log: record(log, { tMs, kind: 'test-sound', about: 'test-sound' }) };
}

function assertOnePatternAtStart(notes: readonly ChimeNote[]): void {
  expect(notes).toHaveLength(CHIME_PATTERN.length);
  notes.forEach((note, i) => {
    expect(note.freqHz).toBe(CHIME_PATTERN[i]!.freqHz);
    expect(note.gain).toBe(DEFAULT_CHIME_CONFIG.startGain);
  });
  expect(notes[0]!.atMs).toBe(0);
}

describe('ALR-4a test sound (Requirements 12.1 to 12.4)', () => {
  it('ALR-4a: with no Alert, one press schedules one chime at the starting level and logs one test-sound entry', () => {
    const screen = screenWith([], 5000, 1, 0);
    const press = pressTestSound(screen, emptyLog(), 5000);
    expect(press).not.toBeNull();
    assertOnePatternAtStart(press!.notes);
    expect(entriesOfKind(press!.log, 'test-sound')).toHaveLength(1);
    expect(press!.log.entries).toHaveLength(1);
  });

  it('ALR-4a: a press with no Alert starts no Alert (no alert-start entry, no alert in the engine)', () => {
    const screen = screenWith([], 0, 2, 1);
    const press = pressTestSound(screen, emptyLog(), 0);
    expect(press).not.toBeNull();
    expect(entriesOfKind(press!.log, 'alert-start')).toHaveLength(0);
    expect(entriesOfKind(press!.log, 'alert-repeat')).toHaveLength(0);
    expect(screenWith([], 0, 2, 1).nurseDrawer?.controls.find((c) => c.key === 'acknowledge')?.enabled).toBe(false);
  });

  it('ALR-4a: during an Alert the drawer shows Test sound as unavailable, and a press does nothing', () => {
    const screen = screenWith([alertFor('call', 1000)], 2000, 1, 0);
    expect(testSoundEnabled(screen)).toBe(false);
    expect(pressTestSound(screen, emptyLog(), 2000)).toBeNull();
  });

  it('ALR-4a: during a CAN\'T BREATHE and CALL Alert together the control is still unavailable', () => {
    const screen = screenWith([alertFor('cant-breathe', 0), alertFor('call', 0)], 500, 3, 1);
    expect(testSoundEnabled(screen)).toBe(false);
  });

  it('ALR-4a: the same press is available again once the Alert has ended', () => {
    expect(testSoundEnabled(screenWith([], 9000, 1, 0))).toBe(true);
  });
});

// Feature: first-slice, Property 24: ALR-4a — Test sound plays once and starts no alert.
// Over alert states, levels, skins and press times: Test sound is pressable exactly when no Alert is active, and a
// press schedules one pattern at the starting level and logs exactly one test-sound entry with no alert-start.
describe('ALR-4a property: Test sound plays once and starts no alert', () => {
  const alertsArb = fc.subarray<UrgentId>(['cant-breathe', 'call'] as UrgentId[]).chain((urgents) =>
    fc.tuple(...urgents.map(() => fc.integer({ min: 0, max: 1_000_000 }))).map((starts) =>
      urgents.map((urgent, i) => alertFor(urgent, starts[i]!)),
    ),
  );
  const caseArb = fc.record({
    alerts: alertsArb,
    tMs: fc.integer({ min: 0, max: 10_000_000 }),
    level: fc.constantFrom(1 as const, 2 as const, 3 as const),
    skinIndex: fc.integer({ min: 0, max: SKINS.length - 1 }),
  });

  it('ALR-4a property: a press plays one chime at the starting level and starts no alert, and is unavailable during an Alert', () => {
    fc.assert(
      fc.property(caseArb, ({ alerts, tMs, level, skinIndex }) => {
        const screen = screenWith(alerts, tMs, level, skinIndex);
        const enabled = testSoundEnabled(screen);
        expect(enabled).toBe(alerts.length === 0);

        const press = pressTestSound(screen, emptyLog(), tMs);
        if (alerts.length > 0) {
          expect(press).toBeNull();
          return;
        }
        expect(press).not.toBeNull();
        assertOnePatternAtStart(press!.notes);
        expect(entriesOfKind(press!.log, 'test-sound')).toHaveLength(1);
        expect(entriesOfKind(press!.log, 'alert-start')).toHaveLength(0);
        expect(press!.log.entries).toHaveLength(1);
      }),
      { numRuns: 200 },
    );
  });

  it('ALR-4a non-vacuity: the generated cases include both idle and alerting screens, in both skins', () => {
    const samples = fc.sample(caseArb, { numRuns: 200, seed: 24 });
    const idle = samples.filter((s) => s.alerts.length === 0);
    const alerting = samples.filter((s) => s.alerts.length > 0);
    expect(idle.length).toBeGreaterThanOrEqual(20);
    expect(alerting.length).toBeGreaterThanOrEqual(20);
    expect(new Set(samples.map((s) => s.skinIndex)).size).toBe(SKINS.length);
  });
});
