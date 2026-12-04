// A care pause that has just ended must not take the frame loop down (the QA sweep).
//
// The frame builds the screen from last frame's engine, then steps the engine. So on the frame a care pause ends — the
// Resume button, the Care control, or the end by itself — the engine still holds 'paused-for-care' while the env no
// longer does, and there is no resume time. Before this change the model threw "paused for care with no resume time"
// out of the frame, and the board froze for good: nothing rendered and nothing could be selected, CALL included. There
// since the first slice; no test ended a care pause.
//
// Pure: no DOM, no clock, no mocks.

import { describe, expect, it } from 'vitest';
import { initialEngineState } from '../selection/engine.ts';
import type { EngineEnv, EngineState, PauseReason } from '../selection/types.ts';
import { startSkins } from '../skins/skin.ts';
import { buildScreen, EMPTY_STRIP, NO_NURSE_INPUT, NO_PAUSE_MESSAGE, type ScreenInput } from './model.ts';

const W = 160;
const T_MS = 5000;
const ENV: EngineEnv = { tabHidden: false, narrowScreen: false, pausedForCare: false, careEndsAtMs: null, hasInput: true, soundUnlocked: true };

function screen(patch: Partial<Omit<ScreenInput, 'engine' | 'nurse'>> & { engine?: Partial<EngineState>; nurse?: ScreenInput['nurse'] }): ReturnType<typeof buildScreen> {
  const { engine, ...rest } = patch;
  return buildScreen({
    engine: { ...initialEngineState(), ...engine },
    env: ENV,
    level: 1,
    page: 1,
    widthUnits: W,
    skin: startSkins({ demoSession: false }),
    tMs: T_MS,
    utcOffsetMin: 0,
    speechAvailable: true,
    strip: EMPTY_STRIP,
    pauseMessage: NO_PAUSE_MESSAGE,
    selectionCue: null,
    nurse: NO_NURSE_INPUT,
    ...rest,
  });
}



describe('the frame a care pause ends', () => {
  const CARE = new Set<PauseReason>(['paused-for-care']);

  it('while care holds, the message names the time selection comes back', () => {
    const s = screen({ engine: { pauses: CARE }, env: { ...ENV, pausedForCare: true, careEndsAtMs: 22 * 60_000 } });
    expect(s.pause?.reasonLine).toBe('Paused for care.');
    expect(s.pause?.detailLine).toMatch(/Selection is off\. Resumes by itself at \d\d:\d\d\./);
    expect(s.targets.some((t) => t.chargeable)).toBe(false);
  });

  it('after Resume: the engine still holds the pause and the env does not — nothing throws, and the message ends like any other', () => {
    const held = screen({ engine: { pauses: CARE }, env: { ...ENV, pausedForCare: true, careEndsAtMs: 22 * 60_000 } });
    const ended = screen({
      engine: { pauses: CARE },
      env: { ...ENV, pausedForCare: false, careEndsAtMs: null },
      pauseMessage: held.pauseMessage,
    });
    // The message holds its two seconds from the pause's end, then fades: the patient is not left guessing.
    expect(ended.pause?.reasonLine).toBe('Paused for care.');
    const later = screen({
      engine: { pauses: new Set<PauseReason>() },
      env: ENV,
      tMs: T_MS + 3000,
      pauseMessage: ended.pauseMessage,
    });
    expect(later.pause).toBeNull();
    expect(later.targets.find((t) => t.id === 'yes')?.chargeable).toBe(true);
  });

  it('the engine alone never claims a care pause the env does not hold: the message is the next pause down', () => {
    const s = screen({ engine: { pauses: new Set<PauseReason>(['paused-for-care', 'no-input']) }, env: { ...ENV, hasInput: false } });
    expect(s.pause?.reasonLine).toBe('No pointer is on.');
  });
});
