// Spec candlelight-costume (CND-10 to CND-16): every living piece on the candlelit board does a job, and its state is
// pure data. No DOM, no clock: time is an input.

import { describe, expect, it } from 'vitest';
import { initialEngineState } from '../selection/engine.ts';
import type { PauseReason } from '../selection/types.ts';
import { CALIBRATION_CONFIG, initialCalibrationState, stepCalibration } from './calibration.ts';
import type { CalibrationState } from './calibration.ts';
import { CANDLE_AT_REST, costumeView, mistOf, slipOf } from './costume.ts';

const REST = { yawDeg: 0, pitchDeg: 0, rollDeg: 0 };

function withPauses(...reasons: Pause[]) {
  const engine = initialEngineState();
  return { ...engine, pauses: new Set<PauseReason>(reasons) };
}
type Pause = PauseReason;

describe('CND-15 the moon brightens and the candles burn low at rest or dozing', () => {
  it('CND-15: awake (no pause) the moon is dim and the candles are full', () => {
    const view = costumeView({ engine: initialEngineState(), speaking: false, calibration: null, inked: [] });
    expect(view.moon).toBe(0);
    expect(view.candle).toBe(1);
  });

  it('CND-15: head below range (dozing) or face out of view, the moon is bright and the candles are low', () => {
    for (const reason of ['head-below-range', 'face-out-of-view'] as const) {
      const view = costumeView({ engine: withPauses(reason), speaking: false, calibration: null, inked: [] });
      expect(view.moon, reason).toBe(1);
      expect(view.candle, reason).toBe(CANDLE_AT_REST);
      expect(CANDLE_AT_REST).toBeLessThan(0.5);
    }
  });

  it('CND-15: a pause that is not a rest (care, no input) does not pretend the head is resting', () => {
    // Paused for care and no input are the nurse's doing; the moon stays as it was, so the cue keeps its one meaning.
    const care = costumeView({ engine: withPauses('paused-for-care'), speaking: false, calibration: null, inked: [] });
    const noInput = costumeView({ engine: withPauses('no-input'), speaking: false, calibration: null, inked: [] });
    expect(care.moon).toBe(0);
    expect(noInput.moon).toBe(0);
  });

  it('CND-15: once the head is back, the moon and candles return to awake', () => {
    const dozing = costumeView({ engine: withPauses('head-below-range'), speaking: false, calibration: null, inked: [] });
    const awake = costumeView({ engine: initialEngineState(), speaking: false, calibration: null, inked: [] });
    expect(dozing.moon).toBe(1);
    expect(awake.moon).toBe(0);
    expect(awake.candle).toBe(1);
  });
});

describe('CND-14 the flames lean toward the slip while the board speaks', () => {
  it('CND-14: lean is 1 while speech plays and 0 otherwise, and it follows the speech and nothing else', () => {
    const quiet = costumeView({ engine: initialEngineState(), speaking: false, calibration: null, inked: [] });
    const speaking = costumeView({ engine: initialEngineState(), speaking: true, calibration: null, inked: [] });
    expect(quiet.lean).toBe(0);
    expect(speaking.lean).toBe(1);
    expect(speaking.speaking).toBe(true);
  });

  it('CND-14: the lean does not depend on the spelled text or the level, only on speech', () => {
    const engine = { ...initialEngineState(), spelling: 'HELLO' };
    const view = costumeView({ engine, speaking: true, calibration: null, inked: [] });
    expect(view.lean).toBe(1);
    const silent = costumeView({ engine, speaking: false, calibration: null, inked: [] });
    expect(silent.lean).toBe(0);
  });
});

describe('CND-13 the ivory slip shows each chosen letter', () => {
  it('CND-13: the slip is the spelled line in order, each letter keeping the moment it arrived', () => {
    const inked = [{ letter: 'H', atMs: 1000 }, { letter: 'I', atMs: 2400 }];
    expect(slipOf('HI', inked)).toEqual(inked);
  });

  it('CND-13: a DELETE trims the slip to the spelled line, so the letter leaves the slip too', () => {
    const inked = [{ letter: 'H', atMs: 1000 }, { letter: 'I', atMs: 2400 }];
    expect(slipOf('H', inked)).toEqual([{ letter: 'H', atMs: 1000 }]);
    expect(slipOf('', inked)).toEqual([]);
  });

  it('CND-13: the times the slip keeps never change for letters that stay, so nothing re-fades', () => {
    const inked = [{ letter: 'H', atMs: 1000 }];
    const before = slipOf('H', inked);
    const after = slipOf('HI', [...inked, { letter: 'I', atMs: 2400 }]);
    expect(after[0]).toBe(before[0]);
  });

  it('CND-13: a SPACE is a letter of the slip, so a word gap shows as a gap', () => {
    const inked = [{ letter: 'H', atMs: 1000 }, { letter: 'I', atMs: 2400 }, { letter: ' ', atMs: 4000 }];
    expect(slipOf('HI ', inked).map((l) => l.letter).join('')).toBe('HI ');
  });
});

describe('CND-16 the mist draws back as the head reaches each way during a recalibration', () => {
  const drive = (state: CalibrationState, pose: { yawDeg: number; pitchDeg: number; rollDeg: number } | null, fromMs: number, toMs: number): CalibrationState => {
    let s = state;
    for (let t = fromMs; t < toMs; t += 33) s = stepCalibration(s, { kind: 'pose', nowMs: t, pose });
    return s;
  };

  it('CND-16: no mist outside a recalibration: the first wake, Adjust with no session, or a finished sweep', () => {
    expect(mistOf(null, true)).toEqual({ mist: 0, calibrating: false });
    expect(mistOf(initialCalibrationState(), true)).toEqual({ mist: 0, calibrating: false });
    // A finished sweep is not running.
    const done = { ...initialCalibrationState(), phase: 'done' as const };
    expect(mistOf(done, true).calibrating).toBe(false);
  });

  it('CND-16: a session that is not a recalibration (the first wake) shows no mist, however far it has gone', () => {
    let s = stepCalibration(initialCalibrationState(), { kind: 'start', nowMs: 0 });
    s = drive(s, REST, 0, 2500);
    expect(s.phase).toBe('measuring');
    expect(mistOf(s, false)).toEqual({ mist: 0, calibrating: false });
  });

  it('CND-16: a recalibration shows the mist, and it draws back as each direction is measured', () => {
    let s = stepCalibration(initialCalibrationState(), { kind: 'start', nowMs: 0 });
    s = drive(s, REST, 0, 2500);                       // the neutral step, then the right step begins
    const start = mistOf(s, true);
    expect(start.calibrating).toBe(true);
    expect(start.mist).toBe(0);                        // nothing measured yet: the mist lies on the whole board
    // Turn the head right, comfortably further than the floor, and hold: the right step measures and ends.
    const floor = CALIBRATION_CONFIG.floorDeg.rightDeg;
    s = drive(s, { yawDeg: floor * 2.5, pitchDeg: 0, rollDeg: 0 }, 2500, 2500 + 9000);
    const afterRight = mistOf(s, true);
    expect(afterRight.calibrating).toBe(true);
    expect(afterRight.mist).toBeGreaterThan(0);
    expect(afterRight.mist).toBeLessThanOrEqual(0.25); // one direction of four
    expect(s.step).not.toBe('right');                  // the step ended, so the share is the measured one
  });

  it('CND-16: the mist never exceeds fully drawn back, whatever the sweep reports', () => {
    let s = stepCalibration(initialCalibrationState(), { kind: 'start', nowMs: 0 });
    s = drive(s, REST, 0, 2500);
    const far = { yawDeg: 40, pitchDeg: 0, rollDeg: 0 };
    s = drive(s, far, 2500, 2500 + 10_000);
    const m = mistOf(s, true);
    expect(m.mist).toBeGreaterThanOrEqual(0);
    expect(m.mist).toBeLessThanOrEqual(1);
  });

  it('CND-16: the view carries the mist, and stops showing it once the sweep is over', () => {
    let s = stepCalibration(initialCalibrationState(), { kind: 'start', nowMs: 0 });
    s = drive(s, REST, 0, 2500);
    const during = costumeView({ engine: initialEngineState(), speaking: false, calibration: { session: s, recalibrating: true }, inked: [] });
    expect(during.calibrating).toBe(true);
    const stopped = stepCalibration(s, { kind: 'stop', nowMs: 25_000 });
    const after = costumeView({ engine: initialEngineState(), speaking: false, calibration: { session: stopped, recalibrating: true }, inked: [] });
    expect(after.calibrating).toBe(false);
    expect(after.mist).toBe(0);
  });
});
