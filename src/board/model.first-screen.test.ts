// The ICU nurse's review of the one-skin board, findings 4, 5 and 7, in the model: the first screen's card keeps
// its words and shows its way in, the pause panel offers Start camera with the camera's sentence, the drawer's Start camera
// comes first, and the handle writes its notices out.
//
// Pure: no DOM, no clock, no mocks. fast-check prints the seed on failure (tech.md).

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  CAMERA_CONTROLS, CAMERA_EXPLANATION, CAMERA_MESSAGES, cameraRefusedNotice, DRAWER_NOTICES, HANDLE_NOTICES,
  MORE_IN_NURSE_MENU, RE_ARM_CARD_HINT, RE_ARM_HINT, SELECTION_IS_OFF, UNCONFIRMED_HANDLE_TEXT,
} from '../copy/index.ts';
import { localePack } from '../copy/locales.ts';
import { initialEngineState } from '../selection/engine.ts';
import type { EngineEnv, EngineState, PauseReason } from '../selection/types.ts';
import { startSkins } from '../skins/skin.ts';
import {
  buildScreen, EMPTY_STRIP, HANDLE_NOTICE_ROW_CHARS, HANDLE_NOTICE_ROWS, handleWrittenLines, isCameraFaultNotice,
  noticesByUrgency, NO_NURSE_INPUT, NO_PAUSE_MESSAGE, type BoardCameraInput, type ScreenInput,
} from './model.ts';

const W = 160;
const T_MS = 5000;                                   // past every fade
const NO_INPUT = new Set<PauseReason>(['no-input']);
const NO_PAUSE = new Set<PauseReason>();
const ENV: EngineEnv = { tabHidden: false, narrowScreen: false, pausedForCare: false, careEndsAtMs: null, hasInput: true, soundUnlocked: true };
const CARD = { pain: null, ask: null, orientationOpen: true, orientationPlace: 'hospital' as const, drawerTab: 'board' as const, clearLogArmed: false, logEntries: [] };
const FAILED = ['denied', 'no-camera', 'busy', 'lost'] as const;   // every state a Start camera can end in but 'on'

type Patch = Partial<Omit<ScreenInput, 'engine' | 'clinical'>> & {
  engine?: Partial<EngineState>;
  clinical?: ScreenInput['clinical'];
};

function screen(patch: Patch = {}): ReturnType<typeof buildScreen> {
  const { engine, clinical, ...rest } = patch;
  return buildScreen({
    engine: { ...initialEngineState(), pauses: NO_INPUT, ...engine },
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
    ...(clinical === undefined ? {} : { clinical }),
    ...rest,
  });
}

const cameraWith = (patch: Partial<BoardCameraInput> = {}): BoardCameraInput =>
  ({ state: 'not-asked', patientSession: false, previewShown: false, session: null, showOutcome: false, ...patch });

const rows = (lines: readonly string[]): number => lines.reduce((n, line) => n + (line.length <= HANDLE_NOTICE_ROW_CHARS ? 1 : 2), 0);

describe("the first screen's card (the nurse's review, finding 4)", () => {
  it('nothing steers and the camera is off: the card keeps its words, shows its way in, and says the camera\'s message under it', () => {
    for (const state of ['not-asked', 'off'] as const) {
      const s = screen({ camera: cameraWith({ state }), clinical: CARD });
      expect(s.mode).toBe('orientation');
      expect(s.orientation?.showBody, state).toBe(true);
      expect(s.orientation?.demoEntry, state).toBe(true);
      expect(s.orientation?.nurseLine, state).toBe(CAMERA_MESSAGES[state].text);
      // Before this change the camera's message took the card's band instead of its words.
      expect(s.pause, state).toBeNull();
      // The fix is on screen: Start camera is one of the way in's controls, with the camera's sentence (CAM-1).
      expect(s.orientation?.nurseLine, state).toContain(SELECTION_IS_OFF);
      expect(s.orientation?.nurseLine, state).toContain(CAMERA_CONTROLS.startCamera);
      expect(s.texts, state).toContainEqual({ role: 'nurse-control', text: CAMERA_CONTROLS.startCamera });
      expect(s.texts, state).toContainEqual({ role: 'camera-privacy', text: CAMERA_EXPLANATION });
      expect(s.texts, state).toContainEqual({ role: 'orientation-nurse-line', text: CAMERA_MESSAGES[state].text });
      // Nothing can be selected while nothing steers.
      expect(s.targets.filter((t) => t.chargeable), state).toEqual([]);
    }
  });

  it('a camera refused before it ever ran returns the card as it was (finding 3; Spec 2 Req 3.5, amended): its words, its way in, the fix under it', () => {
    for (const state of ['denied', 'no-camera', 'busy'] as const) {
      const s = screen({ camera: cameraWith({ state }), clinical: CARD });
      expect(s.orientation?.showBody, state).toBe(true);
      expect(s.orientation?.demoEntry, state).toBe(true);
      expect(s.orientation?.statusHint, state).toBe(true);
      expect(s.orientation?.nurseLine, state).toBe(CAMERA_MESSAGES[state].text);
      // The card never sends a patient to aim at a Target selection cannot charge.
      expect(s.texts, state).toContainEqual({ role: 'orientation-line', text: `${CAMERA_MESSAGES[state].reason} ${SELECTION_IS_OFF}` });
      expect(s.pause, state).toBeNull();
      // The fix is on screen: Start camera is one of the way in's controls, with the camera's sentence (CAM-1).
      expect(s.texts, state).toContainEqual({ role: 'nurse-control', text: CAMERA_CONTROLS.startCamera });
      expect(s.texts, state).toContainEqual({ role: 'camera-privacy', text: CAMERA_EXPLANATION });
      expect(s.texts, state).toContainEqual({ role: 'orientation-nurse-line', text: CAMERA_MESSAGES[state].text });
      // Nothing can be selected while nothing steers.
      expect(s.targets.filter((t) => t.chargeable), state).toEqual([]);
    }
  });

  it('a camera that ran and was lost is another state: the panel keeps the band, with Start camera under the fix that names it', () => {
    const s = screen({ camera: cameraWith({ state: 'lost' }), clinical: CARD });
    expect(s.orientation?.showBody).toBe(false);
    expect(s.orientation?.demoEntry).toBe(false);
    expect(s.orientation?.nurseLine).toBeNull();
    expect(s.pause?.reasonLine).toBe(CAMERA_MESSAGES.lost.reason);
    expect(s.pause?.detailLine).toBe(CAMERA_MESSAGES.lost.detail);
    expect(s.pause?.cameraStart).toBe(true);
    expect(s.texts).toContainEqual({ role: 'nurse-control', text: CAMERA_CONTROLS.startCamera });
    expect(s.texts).toContainEqual({ role: 'camera-privacy', text: CAMERA_EXPLANATION });
  });

  it("the patient's own camera, stopped, is not that state either: the cannot-call line keeps the band", () => {
    const s = screen({ camera: cameraWith({ state: 'off', patientSession: true }), clinical: CARD });
    expect(s.cannotCall).not.toBeNull();
    expect(s.orientation?.showBody).toBe(false);
    expect(s.orientation?.demoEntry).toBe(false);
    expect(s.orientation?.nurseLine).toBeNull();
  });

  it('any other pause keeps the band as before: a care pause shows its message and the card yields', () => {
    const s = screen({
      engine: { pauses: new Set<PauseReason>(['no-input', 'paused-for-care']) },
      env: { ...ENV, pausedForCare: true, careEndsAtMs: 10 * 60_000 },
      camera: cameraWith(),
      clinical: CARD,
    });
    expect(s.pause?.reasonLine).toBe('Paused for care.');
    expect(s.pause?.cameraStart).toBe(false);
    expect(s.orientation?.showBody).toBe(false);
  });

  it('with a pointer the card is as it was: its words, no camera line, and the way in only for a simulated patient', () => {
    const plain = screen({ engine: { pauses: NO_PAUSE }, clinical: CARD });
    expect(plain.orientation?.showBody).toBe(true);
    expect(plain.orientation?.demoEntry).toBe(false);
    expect(plain.orientation?.nurseLine).toBeNull();
    expect(plain.texts.some((t) => t.role === 'camera-privacy')).toBe(false);
    const ghost = screen({
      engine: { pauses: NO_PAUSE },
      skin: startSkins({ demoSession: true, addressCandlelight: true }),
      mirrorSeed: 7,
      clinical: CARD,
    });
    expect(ghost.orientation?.demoEntry).toBe(true);
    expect(ghost.orientation?.nurseLine).toBeNull();
    expect(ghost.texts).toContainEqual({ role: 'camera-privacy', text: CAMERA_EXPLANATION });
  });

  it('in board mode with nothing steering, the panel offers Start camera too; a pause that is not the camera\'s offers none', () => {
    const idle = screen({ camera: cameraWith({ state: 'not-asked' }) });
    expect(idle.mode).toBe('board');
    expect(idle.pause?.cameraStart).toBe(true);
    expect(idle.texts).toContainEqual({ role: 'nurse-control', text: CAMERA_CONTROLS.startCamera });
    expect(idle.texts).toContainEqual({ role: 'camera-privacy', text: CAMERA_EXPLANATION });
    const tracking = screen({ engine: { pauses: new Set<PauseReason>(['face-out-of-view']) }, camera: cameraWith({ state: 'on' }) });
    expect(tracking.pause?.reasonLine).toBe('Face out of view.');
    expect(tracking.pause?.cameraStart).toBe(false);
    expect(tracking.texts.some((t) => t.role === 'camera-privacy')).toBe(false);
  });
});

describe('the slot beside Care (finding 7)', () => {
  it('on a board screen a camera fault takes the family hint\'s place and is written out; any other notice leaves the hint', () => {
    // The hint keeps its place (tone.md: the family line on every board screen) while no camera fault waits.
    const quiet = screen({ engine: { pauses: NO_PAUSE }, nurse: { ...NO_NURSE_INPUT, notices: ['sound-blocked', 'speech-unavailable'] } });
    expect(quiet.visitorHint?.text).toContain('Ask a yes or no question.');
    expect(quiet.nurseHandle.noticeMark).toBe(true);
    expect(quiet.nurseHandle.written).toEqual([]);
    for (const id of ['camera-stopped', 'camera-refused-denied', 'tracking-weak', 'camera-slow'] as const) {
      const s = screen({ engine: { pauses: NO_PAUSE }, nurse: { ...NO_NURSE_INPUT, notices: ['sound-blocked', id] } });
      expect(isCameraFaultNotice(id), id).toBe(true);
      expect(s.visitorHint, id).toBeNull();
      expect(s.nurseHandle.written[0], id).toBe(HANDLE_NOTICES[id]);
    }
    for (const id of ['sound-blocked', 'wake-lock-refused', 'speech-unavailable', 'prior-log-present'] as const) {
      expect(isCameraFaultNotice(id), id).toBe(false);
    }
  });

  it('where the slot is free — the wake-up card, pain, ask — every notice is written out, and the family hint is not there', () => {
    const card = screen({ engine: { pauses: NO_PAUSE }, nurse: { ...NO_NURSE_INPUT, notices: ['sound-blocked'] }, clinical: CARD });
    expect(card.visitorHint).toBeNull();
    expect(card.nurseHandle.written).toEqual([HANDLE_NOTICES['sound-blocked']]);
  });

  it('a camera fault is written first, before older notices, in the handle and in the drawer', () => {
    expect(noticesByUrgency(['sound-blocked', 'wake-lock-refused', 'camera-refused-busy', 'speech-unavailable', 'camera-slow']))
      .toEqual(['camera-refused-busy', 'camera-slow', 'speech-unavailable', 'sound-blocked', 'wake-lock-refused']);
    const s = screen({
      engine: { pauses: NO_PAUSE },
      nurse: { ...NO_NURSE_INPUT, notices: ['sound-blocked', 'wake-lock-refused', 'camera-refused-busy'], drawerOpen: true },
    });
    // Two rows: the fault, then the pointer to the rest.
    expect(s.nurseHandle.written).toEqual(['Camera in use', MORE_IN_NURSE_MENU]);
    // Two faults fill the panel by themselves.
    const two = screen({
      engine: { pauses: NO_PAUSE },
      nurse: { ...NO_NURSE_INPUT, notices: ['sound-blocked', 'wake-lock-refused', 'camera-refused-busy', 'camera-stopped'] },
    });
    expect(two.nurseHandle.written).toEqual(['Camera in use', MORE_IN_NURSE_MENU]);   // the refusal first, the rest behind the pointer
    const faults = screen({
      engine: { pauses: NO_PAUSE },
      nurse: { ...NO_NURSE_INPUT, notices: ['camera-refused-busy', 'camera-stopped'] },
    });
    expect(faults.nurseHandle.written).toEqual(['Camera in use', 'Camera stopped']);   // the refusal names the state: first
    expect(s.nurseDrawer?.notices?.[0]).toBe(DRAWER_NOTICES['camera-refused-busy']);
  });
});

describe('the drawer (findings 4 and 5)', () => {
  it('Start camera and Stop camera come first, in place whichever is enabled, and the camera\'s sentence is offered', () => {
    for (const state of ['not-asked', 'on'] as const) {
      const s = screen({ camera: cameraWith({ state }), nurse: { ...NO_NURSE_INPUT, drawerOpen: true } });
      expect(s.nurseDrawer?.controls.slice(0, 2).map((c) => c.key), state).toEqual(['start-camera', 'stop-camera']);
      expect(s.nurseDrawer?.controls.find((c) => c.key === 'start-camera')?.enabled, state).toBe(state !== 'on');
      expect(s.nurseDrawer?.controls.find((c) => c.key === 'stop-camera')?.enabled, state).toBe(state === 'on');
      expect(s.nurseDrawer?.cameraExplanation, state).toBe(CAMERA_EXPLANATION);
      expect(s.texts, state).toContainEqual({ role: 'camera-privacy', text: CAMERA_EXPLANATION });
    }
    // No camera in the session: no camera controls and no sentence.
    const none = screen({ nurse: { ...NO_NURSE_INPUT, drawerOpen: true } });
    expect(none.nurseDrawer?.cameraExplanation).toBeNull();
    expect(none.nurseDrawer?.controls.some((c) => c.key === 'start-camera')).toBe(false);
  });

  it('17.10 stands: Acknowledge is still first while an Alert is active', () => {
    const s = screen({
      engine: { alerts: [{ urgent: 'call', startedMs: 0, lastChimeMs: 0, step: 0 }] },
      camera: cameraWith(),
      nurse: { ...NO_NURSE_INPUT, drawerOpen: true },
    });
    expect(s.nurseDrawer?.controls[0]?.key).toBe('acknowledge');
  });
});

describe('the handle (finding 7)', () => {
  it('every line the handle may write is short enough for one row of its panel', () => {
    for (const line of [...Object.values(HANDLE_NOTICES), MORE_IN_NURSE_MENU]) {
      expect(line.length, line).toBeLessThanOrEqual(HANDLE_NOTICE_ROW_CHARS);
    }
    // The Unconfirmed_Notice lines are the long ones, and the Board writes those at 4vmin as well (17.11).
    for (const line of Object.values(UNCONFIRMED_HANDLE_TEXT)) expect(line.length).toBeGreaterThan(HANDLE_NOTICE_ROW_CHARS);
  });

  it('handleWrittenLines keeps what fits in two rows and says where the rest are', () => {
    const one = 'a'.repeat(HANDLE_NOTICE_ROW_CHARS);
    const two = `${one}b`;
    expect(HANDLE_NOTICE_ROWS).toBe(2);                     // three rows reached CALL's plate (measured)
    expect(handleWrittenLines([])).toEqual([]);
    expect(handleWrittenLines([one, one])).toEqual([one, one]);
    expect(handleWrittenLines([one, one, one])).toEqual([one, MORE_IN_NURSE_MENU]);
    expect(handleWrittenLines([one, two])).toEqual([one, MORE_IN_NURSE_MENU]);
    expect(handleWrittenLines([two, one])).toEqual([two]);
    expect(handleWrittenLines([two, two])).toEqual([two]);
    expect(handleWrittenLines([two, two, one, one])).toEqual([two]);
    // With no room at all — a board screen while the family's hint holds the slot — nothing is written.
    expect(handleWrittenLines([one, one], 0)).toEqual([]);
    expect(handleWrittenLines([one, two], 1)).toEqual([one]);
  });

  it('over any list of lines, what is written takes at most HANDLE_NOTICE_ROWS rows, keeps the order, and never says nothing', () => {
    fc.assert(
      fc.property(fc.array(fc.array(fc.integer({ min: 32, max: 126 }), { maxLength: 60 }).map((codes) => String.fromCharCode(...codes)), { maxLength: 6 }), (lines) => {
        const written = handleWrittenLines(lines);
        expect(rows(written)).toBeLessThanOrEqual(HANDLE_NOTICE_ROWS);
        if (lines.length > 0) expect(written.length).toBeGreaterThan(0);
        const kept = written.filter((line) => line !== MORE_IN_NURSE_MENU);
        expect(kept).toEqual(lines.slice(0, kept.length));
        if (written[written.length - 1] === MORE_IN_NURSE_MENU) expect(written.length - 1).toBeLessThan(lines.length);
      }),
      { numRuns: 1000 },
    );
  });

  it('the screen writes the notices out, and a refused camera in the words of the state it ended in', () => {
    for (const state of FAILED) {
      const id = cameraRefusedNotice(state);
      // The camera reads off by now — the pointer that steered before is back — so the words cannot come from it.
      const s = screen({ camera: cameraWith({ state: 'off' }), nurse: { ...NO_NURSE_INPUT, notices: [id], drawerOpen: true } });
      expect(s.nurseHandle.written, state).toEqual([HANDLE_NOTICES[id]]);
      expect(s.nurseDrawer?.notices, state).toEqual([DRAWER_NOTICES[id]]);
      expect(s.texts, state).toContainEqual({ role: 'nurse-notice', text: HANDLE_NOTICES[id] });
      expect(s.texts, state).toContainEqual({ role: 'nurse-line', text: DRAWER_NOTICES[id] });
    }
    // A mark and a line with no drawer open.
    const closed = screen({ nurse: { ...NO_NURSE_INPUT, notices: [cameraRefusedNotice('busy')] } });
    expect(closed.nurseHandle.noticeMark).toBe(true);
    expect(closed.nurseHandle.written).toEqual(['Camera in use']);
    expect(closed.nurseDrawer).toBeNull();
  });

  it('with both Urgent_Targets unconfirmed and a notice waiting, the panel holds the first line: it alone fills its two rows', () => {
    const s = screen({
      engine: { pauses: NO_PAUSE, unconfirmed: [{ urgent: 'cant-breathe', selectedMs: 0 }, { urgent: 'call', selectedMs: 0 }] },
      nurse: { ...NO_NURSE_INPUT, notices: ['sound-blocked'] },
      clinical: CARD,
    });
    expect(s.nurseHandle.noticeLines).toEqual([UNCONFIRMED_HANDLE_TEXT['cant-breathe'], UNCONFIRMED_HANDLE_TEXT.call, HANDLE_NOTICES['sound-blocked']]);
    expect(s.nurseHandle.written).toEqual([UNCONFIRMED_HANDLE_TEXT['cant-breathe']]);
    expect(s.texts.filter((t) => t.role === 'nurse-notice').map((t) => t.text)).toEqual(s.nurseHandle.noticeLines);
  });
});

describe("Re_Arm says the way in (9.6; the owner: the camera using my face didn't click on anything)", () => {
  // Before, Re_Arm held every Target until the pointer had rested on REST, and nothing on screen said so: the Targets
  // looked ready and nothing charged.
  const BOARD = { ...CARD, orientationOpen: false };

  it('with the pointer away from REST, the word lights and the line under it says the way in', () => {
    const s = screen({ engine: { pauses: NO_PAUSE, reArming: true, restSinceMs: null }, clinical: BOARD });
    expect(s.mode).toBe('board');
    expect(s.rest.calling).toBe(true);
    expect(s.rest.line).toBe(RE_ARM_HINT);
    expect(s.texts).toContainEqual({ role: 'rest-line', text: RE_ARM_HINT });
  });

  it('on the wake-up card the hint sends the head to REST first, not to OK, where nothing charges yet', () => {
    const s = screen({ engine: { pauses: NO_PAUSE, reArming: true, restSinceMs: null }, clinical: CARD });
    expect(s.mode).toBe('orientation');
    expect(s.orientation?.actionHint).toBe(RE_ARM_CARD_HINT);
    expect(s.rest.line).toBe(RE_ARM_HINT);
    // And once Re_Arm is over the card's own hint is back.
    const after = screen({ engine: { pauses: NO_PAUSE, reArming: false }, clinical: CARD });
    expect(after.orientation?.actionHint).not.toBe(RE_ARM_CARD_HINT);
    expect(after.rest.calling).toBe(false);
  });

  it("in the board's language", () => {
    for (const language of ['fr', 'es'] as const) {
      const pack = localePack(language);
      const board = screen({ engine: { pauses: NO_PAUSE, reArming: true, restSinceMs: null }, clinical: { ...BOARD, language } });
      expect(board.rest.line, language).toBe(pack.reArmHint);
      const card = screen({ engine: { pauses: NO_PAUSE, reArming: true, restSinceMs: null }, clinical: { ...CARD, language } });
      expect(card.orientation?.actionHint, language).toBe(pack.reArmCardHint);
      expect(pack.reArmCardHint, language).toContain(pack.restWord);
    }
  });

  it('nothing is said with the pointer resting in the zone, without Re_Arm, or while a pause, a guard or a roll says something else', () => {
    const quiet: Array<Partial<EngineState>> = [
      { pauses: NO_PAUSE, reArming: true, restSinceMs: 1000 },
      { pauses: NO_PAUSE, reArming: false, restSinceMs: null },
      { pauses: new Set<PauseReason>(['face-out-of-view']), reArming: true, restSinceMs: null },
      { pauses: NO_PAUSE, reArming: true, restSinceMs: null, guardBlocked: true },
      { pauses: NO_PAUSE, reArming: true, restSinceMs: null, rollHeldSinceMs: 0 },
    ];
    for (const engine of quiet) {
      const s = screen({ engine, clinical: BOARD });
      expect(s.rest.calling, JSON.stringify(engine)).toBe(false);
      expect(s.rest.line, JSON.stringify(engine)).toBeNull();
      expect(s.texts.some((t) => t.role === 'rest-line')).toBe(false);
    }
  });

  it("where the simulated patient's face stands in the Rest_Zone the word still lights, and no line is drawn over the face", () => {
    const s = screen({
      engine: { pauses: NO_PAUSE, reArming: true, restSinceMs: null },
      level: 2,
      skin: startSkins({ demoSession: true, addressCandlelight: true }),
      mirrorSeed: 7,
      clinical: BOARD,
    });
    expect(s.mirror?.place).toBe('rest');
    expect(s.rest.calling).toBe(true);
    expect(s.rest.line).toBeNull();
  });
});
