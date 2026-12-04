// Unit tests for the board part of the screen model (task 10.2). Names carry the requirement IDs they check.
// Pure: the engine's own initial state, the real layout and the real copy. No mocks.

import { describe, expect, it } from 'vitest';
import { createPresetAskSession } from '../ask/ask.ts';
import { startPain } from '../pain/pain.ts';
import {
  CALIBRATION_BUDGET_LINE, CALIBRATION_CONTINUE, CALIBRATION_ENDED_LINE, CALIBRATION_FLOOR_LINE,
  CALIBRATION_PROMPTS, CALIBRATION_SKIP_LINE, CALIBRATION_THANKS, CALIBRATION_TOO_SMALL, SELECTION_IS_OFF,
  CAMERA_MESSAGES, CAMERA_SIGN, CAMERA_STATES_WITHOUT_CALL, CANNOT_CALL_LINE, DRAWER_NOTICES, HANDLE_NOTICES,
  isTargetId, MORE_IN_NURSE_MENU, NURSE_MENU, PREVIEW_REASON, PREVIEW_DRAWER_REASON, resumesByItselfAt, TARGET_IDS, UNCONFIRMED_HANDLE_TEXT,
  unconfirmedDrawerLine, useLevelLabel,
} from '../copy/index.ts';
import { initialEngineState } from '../selection/engine.ts';
import type { Alert, EngineEnv, EngineState, PauseReason, Rect } from '../selection/types.ts';
import { startSkins } from '../skins/skin.ts';
import { timeText } from './clock.ts';
import { initialCalibrationState } from './calibration.ts';
import type { CalibrationState } from './calibration.ts';
import {
  activeTargets, buildScreen, EMPTY_STRIP, NO_NURSE_INPUT, NO_PAUSE_MESSAGE, pauseViewOf, showSentence,
  stepPauseMessage, type BoardCameraInput, type BoardClinicalInput, type NurseInput, type PauseMessageState, type ScreenInput, type ScreenModel,
} from './model.ts';
import {
  cameraSignRect, cannotCallRect, confirmRect, calibrationViewRect, nurseDrawerRect, nurseHandleRect, previewRect,
  targetRect, unconfirmedNoticesRect,
} from './layout.ts';

/** Rectangles that only touch along an edge do not overlap (the model's own rule). */
function overlapsRect(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

const CANDLE = startSkins({ demoSession: true, addressCandlelight: true });
const WARD = startSkins({ demoSession: false, addressCandlelight: false });

const NO_ENV: EngineEnv = {
  tabHidden: false, narrowScreen: false, pausedForCare: false, careEndsAtMs: null, hasInput: true, soundUnlocked: true,
};

function engineWith(patch: Partial<EngineState>): EngineState {
  return { ...initialEngineState(), ...patch };
}

function screenFor(patch: Partial<ScreenInput> = {}): ScreenModel {
  const input: ScreenInput = {
    engine: initialEngineState(),
    env: NO_ENV,
    level: 1,
    page: 1,
    widthUnits: 160,
    skin: WARD,
    tMs: 0,
    utcOffsetMin: 0,
    speechAvailable: true,
    strip: EMPTY_STRIP,
    pauseMessage: NO_PAUSE_MESSAGE,
    selectionCue: null,
    ...patch,
  };
  return buildScreen(input);
}

describe('the Message_Strip size (13.14, 13.9, 13.15)', () => {
  const SENT_AT = 1000;
  const strip = showSentence('Yes.', SENT_AT);

  it('13.14: the strip is 8vmin at 7.9 s after a sentence', () => {
    expect(screenFor({ strip, tMs: SENT_AT + 7900 }).strip.capVmin).toBe(8);
  });

  it('13.14: the strip is 5vmin at 8.1 s after a sentence', () => {
    expect(screenFor({ strip, tMs: SENT_AT + 8100 }).strip.capVmin).toBe(5);
  });

  it('4.5: a sentence on the strip, swollen or steady, leaves TOO HOT, TOO COLD, TOILET and LIGHTS chargeable', () => {
    // In QA: the swollen strip's edges reached the side columns, and the whole rectangle was an overlay.
    const said = showSentence('My mouth is dry.', SENT_AT);
    for (const widthUnits of [160, 177.78, 213.33]) {
      for (const [tMs, speechAvailable] of [[SENT_AT + 100, true], [SENT_AT + 9000, true], [SENT_AT + 9000, false]] as const) {
        const screen = screenFor({ level: 2, page: 1, widthUnits, strip: said, tMs, speechAvailable });
        for (const id of ['too-hot', 'too-cold', 'toilet', 'lights']) {
          expect(screen.activeTargets.find((t) => t.id === id)?.chargeable, `${id} at ${widthUnits}, t ${tMs}`).toBe(true);
        }
      }
    }
  });

  it('13.14: a new sentence restarts the 8 s', () => {
    const later = showSentence('No.', 8000);
    expect(screenFor({ strip: later, tMs: 8000 + 7900 }).strip.capVmin).toBe(8);
    expect(screenFor({ strip: later, tMs: 8000 + 8100 }).strip.capVmin).toBe(5);
  });

  it('13.9: while speech is not available the strip stays 8vmin for the whole time', () => {
    expect(screenFor({ strip, tMs: SENT_AT + 60_000, speechAvailable: false }).strip.capVmin).toBe(8);
  });

  it('13.15: long spelled text gets the largest size that fits on two lines, never under 5vmin', () => {
    const medium = screenFor({ strip: showSentence('W'.repeat(30), 0), tMs: 100 }).strip.capVmin;
    expect(medium).toBeGreaterThanOrEqual(5);
    expect(medium).toBeLessThan(8);
    const huge = screenFor({ strip: showSentence('W'.repeat(60), 0), tMs: 100 }).strip.capVmin;
    expect(huge).toBe(5);
  });

  it('13.14: the strip view holds its text and cap height only, never a remaining time', () => {
    const view = screenFor({ strip, tMs: SENT_AT + 100 }).strip;
    expect(Object.keys(view).sort()).toEqual(['capVmin', 'rect', 'text']);
  });
});

describe('the pause message (8.5, 8.6, 8.9, 3.8)', () => {
  it('SAF-8: the pause message holds 2 s after its reason ends, then fades over 300 ms', () => {
    let s: PauseMessageState = stepPauseMessage(NO_PAUSE_MESSAGE, new Set<PauseReason>(['no-input']), 0, null);
    s = stepPauseMessage(s, new Set<PauseReason>(), 100, null);
    expect(pauseViewOf(s, 1500)?.opacity).toBe(1);
    expect(pauseViewOf(s, 2150)?.opacity).toBeCloseTo(0.5);
    expect(pauseViewOf(s, 2300)).toBeNull();
  });

  it('SAF-8: a care pause shows the resume time, fixed when care starts and never counting down', () => {
    const careEndsAtMs = Date.UTC(2026, 10, 28, 3, 22);
    const pauses = new Set<PauseReason>(['paused-for-care']);
    const env: EngineEnv = { ...NO_ENV, pausedForCare: true, careEndsAtMs };
    const first = screenFor({
      engine: engineWith({ pauses }),
      env,
      tMs: careEndsAtMs - 600_000,
    });
    expect(first.pause?.detailLine).toContain(resumesByItselfAt(timeText(careEndsAtMs, 0)));
    expect(first.pause?.detailLine).toContain('03:22');
    const later = screenFor({
      engine: engineWith({ pauses }),
      env,
      tMs: careEndsAtMs - 1000,
      pauseMessage: first.pauseMessage,
    });
    expect(later.pause?.detailLine).toBe(first.pause?.detailLine);
  });

  it('SAF-8: on a Narrow_Screen the pause message takes the place of every Target', () => {
    const screen = screenFor({
      engine: engineWith({ pauses: new Set<PauseReason>(['screen-too-narrow']) }),
      widthUnits: 100,
    });
    expect(screen.narrow).toBe(true);
    expect(screen.targets).toEqual([]);
    expect(screen.pause?.reasonLine).toBe('Screen too narrow.');
  });
});

describe('the active Targets (1.11, 10.10, 7.12)', () => {
  it('SAF-1a: a held Pause makes every Target unchargeable', () => {
    const list = activeTargets({ level: 1, page: 1, widthUnits: 160, confirm: null, overlays: [], pauseHeld: true });
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((t) => !t.chargeable)).toBe(true);
  });

  it('10.10: an open Confirm_Offer hides every Target it overlaps and keeps CALL, CAN\'T BREATHE, YES and NO', () => {
    const screen = screenFor({
      level: 3,
      engine: engineWith({ confirm: { urgent: 'call', openedMs: 0 } }),
    });
    const ids = screen.activeTargets.map((t) => t.id);
    expect(ids).toEqual(expect.arrayContaining(['yes', 'no', 'call', 'cant-breathe', 'confirm-call']));
    expect(ids).not.toContain('speak');
    expect(ids).not.toContain('space');
    expect(ids).not.toContain('delete');
  });

  it('LAY-1: CALL and CAN\'T BREATHE keep one rectangle on every Level and Skin', () => {
    for (const level of [1, 2, 3] as const) {
      for (const skin of [WARD, CANDLE]) {
        const screen = screenFor({ level, skin });
        const call = screen.targets.find((t) => t.id === 'call');
        const breathe = screen.targets.find((t) => t.id === 'cant-breathe');
        expect(call?.rect).toEqual(targetRect('call', 160));
        expect(breathe?.rect).toEqual(targetRect('cant-breathe', 160));
      }
    }
  });

  it('REST: the word is present in both Skins, is not a Target and is never an active target', () => {
    for (const skin of [WARD, CANDLE]) {
      for (const level of [1, 2, 3] as const) {
        const screen: ScreenModel = screenFor({ level, skin });
        expect(screen.rest.text).toBe('REST');
        expect(screen.rest.x).toBe(80);
        expect(screen.rest.y).toBe(50);
        expect(screen.targets.some((t) => t.id === 'REST')).toBe(false);
        expect(screen.activeTargets.some((t) => t.id === 'REST')).toBe(false);
        expect(screen.texts).toContainEqual({ role: 'rest', text: 'REST' });
      }
    }
    expect(screenFor({ skin: CANDLE }).skin).toBe('candlelight');
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The Nurse_Handle and the Nurse_Drawer (task 10.3). Nurse controls are never Targets (ALR-3, SAF-1).
// ---------------------------------------------------------------------------------------------------------------

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

const CALL_AT = Date.UTC(2026, 10, 28, 3, 14);
const CANT_AT = Date.UTC(2026, 10, 28, 3, 15);
const ALERT: Alert = { urgent: 'call', startedMs: 0, lastChimeMs: 0, step: 0 };

/** Every Target and Confirm_Target rectangle at W = 160 that the nurse drawer must never cover (17.7). */
function protectedRects(): Rect[] {
  return [
    targetRect('call', 160), targetRect('cant-breathe', 160), targetRect('yes', 160), targetRect('no', 160),
    confirmRect('call', 160), confirmRect('cant-breathe', 160),
  ];
}

describe('the Nurse_Handle and the Nurse_Drawer (17.1, 17.2, 17.3, 17.6, 17.7)', () => {
  it('17.1: the Nurse_Handle is labelled "Nurse menu", sits outside every Target and Confirm_Target, on every screen', () => {
    for (const level of [1, 2, 3] as const) {
      for (const skin of [WARD, CANDLE]) {
        for (const confirm of [null, 'call', 'cant-breathe'] as const) {
          const screen = screenFor({
            level,
            skin,
            engine: engineWith({ confirm: confirm === null ? null : { urgent: confirm, openedMs: 0 } }),
          });
          expect(screen.nurseHandle.label).toBe(NURSE_MENU);
          expect(screen.nurseHandle.rect).toEqual(nurseHandleRect(160));
          for (const t of screen.activeTargets) expect(overlaps(t.rect, screen.nurseHandle.rect)).toBe(false);
        }
      }
    }
  });

  it('17.2: the drawer is absent while closed and drawn at its rectangle while open', () => {
    expect(screenFor().nurseDrawer).toBeNull();
    const open = screenFor({ nurse: { ...NO_NURSE_INPUT, drawerOpen: true } });
    expect(open.nurseDrawer?.rect).toEqual(nurseDrawerRect(160));
  });

  it('17.3: the open drawer shows every control, the disclaimer and the Demo pointer profiles', () => {
    const nurse: NurseInput = {
      ...NO_NURSE_INPUT,
      drawerOpen: true,
      profiles: [{ name: 'fatigue', description: 'Range shrinks over minutes.' }],
    };
    const drawer = screenFor({ nurse }).nurseDrawer;
    const labels = drawer?.controls.map((c) => c.label) ?? [];
    expect(labels).toEqual(expect.arrayContaining([
      'Level 1', 'Level 2', 'Level 3', 'Mouse mode', 'Demo pointer', 'Pause for care',
      'Acknowledge', 'Test sound',
    ]));
    expect(drawer?.disclaimer).toBe("PLANCHETTE is a prototype. It is not a medical device and does not replace the hospital's call system.");
    expect(drawer?.profiles[0]?.control.label).toBe('fatigue');
    expect(drawer?.profiles[0]?.description).toBe('Range shrinks over minutes.');
  });

  it('17.6: no nurse control is a Target, and no nurse control is in the active Targets', () => {
    const screen = screenFor({
      nurse: { ...NO_NURSE_INPUT, drawerOpen: true, profiles: [{ name: 'fatigue', description: 'x' }] },
      engine: engineWith({ alerts: [ALERT] }),
    });
    for (const c of screen.nurseDrawer?.controls ?? []) expect(isTargetId(c.key)).toBe(false);
    for (const p of screen.nurseDrawer?.profiles ?? []) expect(isTargetId(p.control.key)).toBe(false);
    expect(screen.activeTargets.every((t) => isTargetId(t.id) && TARGET_IDS.includes(t.id))).toBe(true);
    expect(screen.activeTargets.some((t) => t.id === 'acknowledge')).toBe(false);
  });

  it('17.7: an open drawer covers no part of CALL, CAN\'T BREATHE, YES, NO or either Confirm_Target, and charges none of what it covers', () => {
    for (const level of [1, 2, 3] as const) {
      for (const skin of [WARD, CANDLE]) {
        for (const confirm of [null, 'call', 'cant-breathe'] as const) {
          const screen = screenFor({
            level,
            skin,
            nurse: { ...NO_NURSE_INPUT, drawerOpen: true },
            engine: engineWith({ confirm: confirm === null ? null : { urgent: confirm, openedMs: 0 } }),
          });
          const drawer = nurseDrawerRect(160);
          for (const rect of protectedRects()) expect(overlaps(rect, drawer)).toBe(false);
          for (const t of screen.activeTargets) {
            if (overlaps(t.rect, drawer)) expect(t.chargeable).toBe(false);
          }
          for (const id of ['call', 'cant-breathe', 'yes', 'no'] as const) {
            const t = screen.activeTargets.find((x) => x.id === id);
            expect(t?.chargeable).toBe(true);
          }
        }
      }
    }
  });
});

describe('the Nurse_Handle notice mark and the drawer notices (17.9, 17.10, 17.11, 17.12, 17.13)', () => {
  it('17.11: the notices also show on the Board, CAN\'T BREATHE first, at their bottom-band rectangle, while no Alert is up', () => {
    const screen = screenFor({
      engine: engineWith({
        unconfirmed: [{ urgent: 'call', selectedMs: CALL_AT }, { urgent: 'cant-breathe', selectedMs: CANT_AT }],
      }),
    });
    expect(screen.unconfirmedNotices).not.toBeNull();
    expect(screen.unconfirmedNotices?.lines).toEqual([
      UNCONFIRMED_HANDLE_TEXT['cant-breathe'],
      UNCONFIRMED_HANDLE_TEXT.call,
    ]);
    expect(screen.texts).toContainEqual({ role: 'unconfirmed-notice', text: UNCONFIRMED_HANDLE_TEXT['cant-breathe'] });
    // The rectangle is the one layout.ts computes, and it is an overlay: a Target under it does not charge.
    expect(screen.unconfirmedNotices?.rect).toEqual(unconfirmedNoticesRect(160));
    const covered = activeTargets({
      level: 1, page: 1, widthUnits: 160, confirm: null,
      overlays: [screen.unconfirmedNotices!.rect], pauseHeld: false,
    });
    expect(covered.every((t) => !overlapsRect(t.rect, screen.unconfirmedNotices!.rect) || !t.chargeable)).toBe(true);
  });

  it('17.11: while an Alert_Panel is up the on-board notices are hidden; the handle and the drawer carry them', () => {
    const screen = screenFor({
      engine: engineWith({
        alerts: [ALERT],
        unconfirmed: [{ urgent: 'call', selectedMs: CALL_AT }],
      }),
    });
    expect(screen.unconfirmedNotices).toBeNull();
    expect(screen.texts.some((t) => t.role === 'unconfirmed-notice')).toBe(false);
    expect(screen.nurseHandle.noticeLines).toContain(UNCONFIRMED_HANDLE_TEXT.call);
  });

  it('17.9: a waiting notice raises the handle mark, and the drawer lists it', () => {
    const screen = screenFor({ nurse: { ...NO_NURSE_INPUT, notices: ['wake-lock-refused'] } });
    expect(screen.nurseHandle.noticeMark).toBe(true);
    expect(screen.nurseHandle.noticeLines).toContain(HANDLE_NOTICES['wake-lock-refused']);
    const open = screenFor({ nurse: { ...NO_NURSE_INPUT, drawerOpen: true, notices: ['wake-lock-refused'] } });
    expect(open.nurseDrawer?.notices).toEqual([DRAWER_NOTICES['wake-lock-refused']]);
  });

  it('19.3: the wake-lock refusal reads "This screen may turn off by itself. Change the power settings so it stays on."', () => {
    const open = screenFor({ nurse: { ...NO_NURSE_INPUT, drawerOpen: true, notices: ['wake-lock-refused'] } });
    expect(open.nurseDrawer?.notices).toContain(
      'This screen may turn off by itself. Change the power settings so it stays on.',
    );
  });

  it('21.1: the sound-blocked notice reads "Sound is off until someone clicks this page. Click anywhere to turn it on."', () => {
    const open = screenFor({ nurse: { ...NO_NURSE_INPUT, drawerOpen: true, notices: ['sound-blocked'] } });
    expect(open.nurseDrawer?.notices).toContain('Sound is off until someone clicks this page. Click anywhere to turn it on.');
  });

  it('17.11: the handle names each Urgent_Target with an Unconfirmed_Notice, CAN\'T BREATHE first', () => {
    const screen = screenFor({
      engine: engineWith({
        unconfirmed: [{ urgent: 'call', selectedMs: CALL_AT }, { urgent: 'cant-breathe', selectedMs: CANT_AT }],
      }),
    });
    expect(screen.nurseHandle.noticeMark).toBe(true);
    expect(screen.nurseHandle.noticeLines).toEqual([
      UNCONFIRMED_HANDLE_TEXT['cant-breathe'],
      UNCONFIRMED_HANDLE_TEXT.call,
    ]);
    expect(screen.nurseHandle.noticeLines).toEqual(["CAN'T BREATHE selected, not confirmed", 'CALL selected, not confirmed']);
  });

  it('17.12: each Unconfirmed_Notice has one drawer line with its selection time and a Clear control', () => {
    const screen = screenFor({
      nurse: { ...NO_NURSE_INPUT, drawerOpen: true },
      engine: engineWith({
        unconfirmed: [{ urgent: 'call', selectedMs: CALL_AT }, { urgent: 'cant-breathe', selectedMs: CANT_AT }],
      }),
    });
    const lines = screen.nurseDrawer?.unconfirmed ?? [];
    expect(lines.map((l) => l.text)).toEqual([
      "CAN'T BREATHE was selected at 03:15 and not confirmed.",
      'CALL was selected at 03:14 and not confirmed.',
    ]);
    expect(lines[0]?.text).toBe(unconfirmedDrawerLine('cant-breathe', timeText(CANT_AT, 0)));
    expect(lines.map((l) => l.clear.label)).toEqual(['Clear', 'Clear']);
    expect(lines[0]?.clear.key).toBe('clear-1');
    expect(lines[1]?.clear.key).toBe('clear-0');
  });

  it('17.14: the notice wording reports the selection and the missing confirm only', () => {
    const screen = screenFor({
      nurse: { ...NO_NURSE_INPUT, drawerOpen: true },
      engine: engineWith({ unconfirmed: [{ urgent: 'call', selectedMs: CALL_AT }] }),
    });
    const words = [...(screen.nurseDrawer?.unconfirmed.map((l) => l.text) ?? []), ...screen.nurseHandle.noticeLines];
    for (const w of words) expect(w).not.toMatch(/meant|feel|pain|scared|delirium|sedat|confus/i);
  });

  it('17.10: Acknowledge is enabled and first in the drawer only while an Alert is active', () => {
    const idle = screenFor({ nurse: { ...NO_NURSE_INPUT, drawerOpen: true } }).nurseDrawer;
    const ack = idle?.controls.find((c) => c.key === 'acknowledge');
    expect(ack?.enabled).toBe(false);
    expect(idle?.controls[0]?.key).toBe('level-1');
    const alerting = screenFor({
      nurse: { ...NO_NURSE_INPUT, drawerOpen: true },
      engine: engineWith({ alerts: [ALERT] }),
    }).nurseDrawer;
    expect(alerting?.controls[0]?.key).toBe('acknowledge');
    expect(alerting?.controls[0]?.enabled).toBe(true);
  });

  it('12.1 and 12.4: Test sound is offered while no Alert is active and unavailable during one', () => {
    const idle = screenFor({ nurse: { ...NO_NURSE_INPUT, drawerOpen: true } }).nurseDrawer;
    expect(idle?.controls.find((c) => c.key === 'test-sound')?.enabled).toBe(true);
    const alerting = screenFor({
      nurse: { ...NO_NURSE_INPUT, drawerOpen: true },
      engine: engineWith({ alerts: [ALERT] }),
    }).nurseDrawer;
    expect(alerting?.controls.find((c) => c.key === 'test-sound')?.enabled).toBe(false);
  });
});

describe('the drawer controls, the Level and the pause (2.6, 18.4)', () => {
  it('2.6: the drawer marks the Level on screen now as current', () => {
    const drawer = screenFor({ level: 2, nurse: { ...NO_NURSE_INPUT, drawerOpen: true } }).nurseDrawer;
    const current = drawer?.controls.filter((c) => c.current).map((c) => c.key);
    expect(current).toEqual(['level-2']);
  });

  it('18.4: while paused for care the drawer shows the resume time and offers Resume, with no countdown', () => {
    const careEndsAtMs = Date.UTC(2026, 10, 28, 3, 22);
    const screen = screenFor({
      nurse: { ...NO_NURSE_INPUT, drawerOpen: true },
      engine: engineWith({ pauses: new Set<PauseReason>(['paused-for-care']) }),
      env: { ...NO_ENV, pausedForCare: true, careEndsAtMs },
    });
    expect(screen.nurseDrawer?.resumeLine).toBe(resumesByItselfAt('03:22'));
    expect(screen.nurseDrawer?.resumeLine).toBe('Resumes by itself at 03:22.');
    expect(screen.nurseDrawer?.controls.some((c) => c.key === 'resume')).toBe(true);
    expect(screen.nurseDrawer?.controls.some((c) => c.key === 'pause-for-care')).toBe(false);
  });

  it('18.4: with no care pause the drawer shows no resume line and offers Pause for care', () => {
    const drawer = screenFor({ nurse: { ...NO_NURSE_INPUT, drawerOpen: true } }).nurseDrawer;
    expect(drawer?.resumeLine).toBeNull();
    expect(drawer?.controls.some((c) => c.key === 'pause-for-care')).toBe(true);
  });

  it('17.3: the nurse controls and the drawer text reach the screen text list, so the copy tests can see them', () => {
    const screen = screenFor({
      nurse: { ...NO_NURSE_INPUT, drawerOpen: true, notices: ['sound-blocked'] },
      engine: engineWith({ unconfirmed: [{ urgent: 'call', selectedMs: CALL_AT }] }),
    });
    expect(screen.texts).toContainEqual({ role: 'nurse-menu', text: NURSE_MENU });
    expect(screen.texts).toContainEqual({ role: 'nurse-notice', text: HANDLE_NOTICES['sound-blocked'] });
    expect(screen.texts).toContainEqual({ role: 'nurse-line', text: DRAWER_NOTICES['sound-blocked'] });
    expect(screen.texts).toContainEqual({ role: 'nurse-control', text: 'Acknowledge' });
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The camera and the calibration (spec camera-calibration, tasks 12; Requirements 3, 5, 6, 7, 8, 15).
// ---------------------------------------------------------------------------------------------------------------

function cameraWith(patch: Partial<BoardCameraInput>): BoardCameraInput {
  return { state: 'not-asked', patientSession: false, previewShown: false, session: null, showOutcome: false, ...patch };
}

function sessionWith(patch: Partial<CalibrationState>): CalibrationState {
  return { ...initialCalibrationState(), ...patch };
}

const NO_INPUT_PAUSE = new Set<PauseReason>(['no-input']);

describe('the camera sign (5.1) and the doorway band (3.4, 3.5)', () => {
  it('5.1: "Camera on" shows in the doorway band while the camera is on, and only then (5.2)', () => {
    const on = screenFor({ camera: cameraWith({ state: 'on' }) });
    expect(on.cameraSign?.text).toBe(CAMERA_SIGN);
    expect(on.cameraSign?.rect).toEqual(cameraSignRect(160));
    expect(on.texts).toContainEqual({ role: 'camera-sign', text: CAMERA_SIGN });
    for (const state of CAMERA_STATES_WITHOUT_CALL) {
      expect(screenFor({ camera: cameraWith({ state }) }).cameraSign).toBeNull();
    }
    expect(screenFor().cameraSign).toBeNull();   // no camera at all: no sign (5.2)
  });

  it('5.1: the sign sits outside every Target and Confirm_Target, on every Level and page', () => {
    for (const level of [1, 2, 3] as const) {
      for (const page of [1, 2] as const) {
        for (const confirm of [null, 'call', 'cant-breathe'] as const) {
          const screen = screenFor({
            level,
            page,
            camera: cameraWith({ state: 'on' }),
            engine: engineWith({ confirm: confirm === null ? null : { urgent: confirm, openedMs: 0 } }),
          });
          const sign = screen.cameraSign?.rect;
          expect(sign).not.toBeNull();
          for (const t of screen.activeTargets) expect(overlaps(t.rect, sign as Rect)).toBe(false);
          for (const rect of protectedRects()) expect(overlaps(rect, sign as Rect)).toBe(false);
        }
      }
    }
  });

  it('5.1: the sign yields to the drawer and to an Alert_Panel, and at Level 3 to the patient\'s typed letters', () => {
    expect(screenFor({
      camera: cameraWith({ state: 'on' }),
      nurse: { ...NO_NURSE_INPUT, drawerOpen: true },
    }).cameraSign).toBeNull();
    expect(screenFor({
      camera: cameraWith({ state: 'on' }),
      engine: engineWith({ alerts: [ALERT] }),
    }).cameraSign).toBeNull();
    expect(screenFor({
      level: 3,
      camera: cameraWith({ state: 'on' }),
      engine: engineWith({ spelling: 'HE' }),
    }).cameraSign).toBeNull();
    // With nothing spelled the sign is back on the Level 3 screen.
    expect(screenFor({ level: 3, camera: cameraWith({ state: 'on' }) }).cameraSign).not.toBeNull();
  });

  it('3.4: a camera that is not on shows the camera state\'s message, never the generic "no input" message', () => {
    const screen = screenFor({
      camera: cameraWith({ state: 'not-asked' }),
      engine: engineWith({ pauses: NO_INPUT_PAUSE }),
    });
    expect(screen.pause?.reasonLine).toBe(CAMERA_MESSAGES['not-asked'].reason);
    expect(screen.pause?.detailLine).toBe(CAMERA_MESSAGES['not-asked'].detail);
    expect(screen.pause?.detailLine).not.toBe('No input.');
  });

  it('3.5: while a patient\'s session is down, the cannot-call line owns the doorway band at 8vmin', () => {
    for (const state of CAMERA_STATES_WITHOUT_CALL) {
      const screen = screenFor({
        camera: cameraWith({ state, patientSession: true }),
        engine: engineWith({ pauses: NO_INPUT_PAUSE }),
      });
      expect(screen.cannotCall?.text).toBe(CANNOT_CALL_LINE);
      expect(screen.cannotCall?.rect).toEqual(cannotCallRect(160));
      expect(screen.texts).toContainEqual({ role: 'cannot-call', text: CANNOT_CALL_LINE });
      // The band is owned: the pause message yields to the cannot-call line (3.4's message goes to the drawer).
      expect(screen.pause).toBeNull();
    }
    // Not a patient's session (the camera was never the input): no cannot-call line.
    expect(screenFor({
      camera: cameraWith({ state: 'lost', patientSession: false }),
      engine: engineWith({ pauses: NO_INPUT_PAUSE }),
    }).cannotCall).toBeNull();
  });

  it('3.5: the cannot-call line covers no protected Target and holds during a Pause for care only after it', () => {
    for (const level of [1, 2, 3] as const) {
      const screen = screenFor({
        level,
        camera: cameraWith({ state: 'off', patientSession: true }),
        engine: engineWith({ pauses: NO_INPUT_PAUSE }),
      });
      const rect = screen.cannotCall?.rect;
      expect(rect).not.toBeNull();
      for (const protectedRect of protectedRects()) expect(overlaps(protectedRect, rect as Rect)).toBe(false);
      // A Pause for care owns the doorway first; the drawer and the handle carry the camera's lines (3.5).
      const care = screenFor({
        camera: cameraWith({ state: 'off', patientSession: true }),
        engine: engineWith({ pauses: new Set<PauseReason>(['paused-for-care']) }),
        env: { ...NO_ENV, pausedForCare: true, careEndsAtMs: Date.UTC(2026, 10, 28, 3, 22) },
      });
      expect(care.cannotCall).toBeNull();
      expect(care.pause?.reasonLine).toContain('care');
    }
  });

  it('3.6: the no-camera message offers mouse mode only before the camera became the patient\'s input', () => {
    const before = screenFor({
      camera: cameraWith({ state: 'no-camera', patientSession: false }),
      engine: engineWith({ pauses: NO_INPUT_PAUSE }),
    });
    expect(before.pause?.detailLine).toBe(CAMERA_MESSAGES['no-camera'].detail);
    const during = screenFor({
      camera: cameraWith({ state: 'no-camera', patientSession: true }),
      engine: engineWith({ pauses: NO_INPUT_PAUSE }),
      nurse: { ...NO_NURSE_INPUT, drawerOpen: true },
    });
    // With "Selection is off." before the fix (8.6, the ICU nurse's review of the one-skin board).
    expect(during.nurseDrawer?.cameraLine).toBe(CAMERA_MESSAGES['no-camera'].reason + ' Selection is off. Plug one in.');
  });
});

describe('the calibration prompt view (7.1 to 7.4, 7.9, 7.10)', () => {
  it('7.1: a direction step shows the arrow, the word, the growing number, the patient line and the nurse line', () => {
    const session = sessionWith({ phase: 'measuring', step: 'right', currentDeg: 7 });
    const screen = screenFor({ camera: cameraWith({ state: 'on', session }) });
    expect(screen.calibration?.word).toBe(CALIBRATION_PROMPTS.right.word);
    expect(screen.calibration?.arrow).toBe('right');
    expect(screen.calibration?.number).toBe('7.0°');
    expect(screen.calibration?.patient).toBe(CALIBRATION_PROMPTS.right.patient);
    expect(screen.calibration?.nurse).toBe(CALIBRATION_PROMPTS.right.nurse);
    expect(screen.texts).toContainEqual({ role: 'calibration-word', text: CALIBRATION_PROMPTS.right.word });
    expect(screen.texts).toContainEqual({ role: 'calibration-nurse', text: CALIBRATION_PROMPTS.right.nurse });
    // A direction step owns the whole band at its pinned sizes (7.1); the camera sign yields for those seconds.
    expect(screen.calibration?.rect).toEqual({ x: 0, y: 64, w: 160, h: 36 });
    expect(screen.cameraSign).toBeNull();
  });

  it('7.1 and 14.1: the neutral step takes the whole band and states the budget', () => {
    const session = sessionWith({ phase: 'measuring', step: 'neutral' });
    const screen = screenFor({ camera: cameraWith({ state: 'on', session }) });
    expect(screen.calibration?.word).toBe(CALIBRATION_PROMPTS.neutral.word);
    expect(screen.calibration?.arrow).toBeNull();
    expect(screen.calibration?.number).toBeNull();
    // Selection is held for the whole flow (icu-nurse BLOCKER): the budget line names it.
    expect(screen.calibration?.smallLine).toBe(CALIBRATION_BUDGET_LINE + " " + SELECTION_IS_OFF);
    // The whole band, like a direction step: the four rows need about 26 of its 36 units, and the lower slot
    // under the sign cut the budget line off (the task-18 audit measured 24.4% of it below the screen).
    expect(screen.calibration?.rect).toEqual({ x: 0, y: 64, w: 160, h: 36 });
    expect(screen.cameraSign).toBeNull();
  });

  it('7.9 and the doorway rule: the calibration prompt yields to a Pause instead of hiding beneath it', () => {
    const session = sessionWith({ phase: 'measuring', step: 'right' });
    const paused = screenFor({
      camera: cameraWith({ state: 'on', session, patientSession: true }),
      engine: engineWith({ pauses: new Set<PauseReason>(['face-out-of-view']) }),
    });
    // The pause owns the band; the prompt is not rendered underneath it (the audit measured the pause painting
    // over 100% of the prompt when both were displayed in the same slot).
    expect(paused.pause).not.toBeNull();
    expect(paused.calibration).toBeNull();
    // The one-line states are still visible when no pause holds: "Continue calibration?" returns afterwards.
    const held = screenFor({
      camera: cameraWith({ state: 'on', session: sessionWith({ phase: 'interrupted', step: 'right' }) }),
    });
    expect(held.calibration?.bigLine).toBe(CALIBRATION_CONTINUE);
    expect(held.pause).toBeNull();
  });

  it('7.3: "Thank you. Let your head rest." replaces the prompt while the thank-you holds', () => {
    const session = sessionWith({ phase: 'measuring', step: 'left', thanksUntilMs: 1500 });
    const during = screenFor({ tMs: 1000, camera: cameraWith({ state: 'on', session }) });
    expect(during.calibration?.smallLine).toBe(CALIBRATION_THANKS + " " + SELECTION_IS_OFF);
    expect(during.calibration?.word).toBeNull();
    const after = screenFor({ tMs: 1600, camera: cameraWith({ state: 'on', session }) });
    expect(after.calibration?.word).toBe(CALIBRATION_PROMPTS.left.word);
  });

  it('7.9 as amended: the DOWN step keeps "Head below range." off the band through its thank-you, and no longer', () => {
    // The step ends with the head where it was put — under the line for any lower reach past 11° — and the pause holds. While
    // the step measures, the prompt owns the band (CND-62); through the thank-you that follows it, the thank-you does. Until
    // this date the sweep being over, the board answered "Thank you. Let your head rest." with "Head below range. Selection
    // is off." at once, for two seconds (found on every simulated patient but the small-range one).
    const t = 50_000;
    const head = (): EngineState => engineWith({ pauses: new Set<PauseReason>(['head-below-range']) });
    const sweep = (phase: 'measuring' | 'done', thanksUntilMs: number | null): CalibrationState => sessionWith({
      phase, step: 'down', thanksUntilMs,
      result: phase === 'done'
        ? {
            range: { leftDeg: 25, rightDeg: 25, upDeg: 12, downDeg: 12 },
            measured: { leftDeg: 25, rightDeg: 25, upDeg: 12, downDeg: 12 },
            neutral: { yawDeg: 0, pitchDeg: 0, rollDeg: 0 },
            floorApplied: { leftDeg: false, rightDeg: false, upDeg: false, downDeg: false },
            quality: { wobbleDeg: 0, lostFraction: 0 },
            recommendedLevel: 3,
            rollPerYawDeg: 0,
          }
        : null,
    });

    const measuring = screenFor({ engine: head(), camera: cameraWith({ state: 'on', session: sweep('measuring', null) }), tMs: t });
    expect(measuring.pause).toBeNull();
    expect(measuring.pauseMessage.message).toBeNull();
    expect(measuring.calibration?.word).toBe(CALIBRATION_PROMPTS.down.word);

    const thanked = screenFor({ engine: head(), camera: cameraWith({ state: 'on', session: sweep('done', t + 1500) }), tMs: t });
    expect(thanked.pause).toBeNull();
    expect(thanked.pauseMessage.message).toBeNull();
    // (A finished sweep shows no view at all today, its last thank-you included: recorded in spec 2, 7.3, for the nurse.)
    expect(thanked.calibration).toBeNull();

    // A head still down after the thank-you is told so, as on any other step.
    const later = screenFor({ engine: head(), camera: cameraWith({ state: 'on', session: sweep('done', t - 1) }), tMs: t });
    expect(later.pause?.reasonLine).toContain('Head below range.');
    const up = screenFor({ engine: head(), camera: cameraWith({ state: 'on', session: sessionWith({ phase: 'measuring', step: 'up' }) }), tMs: t });
    expect(up.pause?.reasonLine).toContain('Head below range.');
  });

  it('7.4: a small direction says so, and the drawer offers the repeat and Go on', () => {
    const session = sessionWith({ phase: 'too-small', step: 'down' });
    const screen = screenFor({
      camera: cameraWith({ state: 'on', session }),
      nurse: { ...NO_NURSE_INPUT, drawerOpen: true },
    });
    expect(screen.calibration?.bigLine).toBe(CALIBRATION_TOO_SMALL);
    expect(screen.nurseDrawer?.controls.find((c) => c.key === 'repeat-step')?.enabled).toBe(true);
    expect(screen.nurseDrawer?.controls.find((c) => c.key === 'go-on')?.enabled).toBe(true);
  });

  it('7.9: an interruption holds the session at "Continue calibration?" with its one-click resume', () => {
    const session = sessionWith({ phase: 'interrupted', step: 'up' });
    const screen = screenFor({
      camera: cameraWith({ state: 'on', session }),
      nurse: { ...NO_NURSE_INPUT, drawerOpen: true },
    });
    expect(screen.calibration?.bigLine).toBe(CALIBRATION_CONTINUE);
    // The view names where the one-click resume waits (a question without its answer's address held a tester on it).
    expect(screen.calibration?.smallLine).toBe(`${SELECTION_IS_OFF} ${MORE_IN_NURSE_MENU}`);
    expect(screen.nurseDrawer?.controls.find((c) => c.key === 'continue-calibration')?.enabled).toBe(true);
    expect(screen.calibration?.rect).toEqual(calibrationViewRect(160));
  });

  it('7.10: a stopped session shows the skip line, a timed-out one the ended line, once', () => {
    const stopped = screenFor({
      camera: cameraWith({ state: 'on', session: sessionWith({ phase: 'stopped' }), showOutcome: true }),
      nurse: { ...NO_NURSE_INPUT, drawerOpen: true },
    });
    expect(stopped.nurseDrawer?.outcomeLine).toBe(CALIBRATION_SKIP_LINE);
    const timedOut = screenFor({
      camera: cameraWith({ state: 'on', session: sessionWith({ phase: 'timed-out' }), showOutcome: true }),
      nurse: { ...NO_NURSE_INPUT, drawerOpen: true },
    });
    expect(timedOut.nurseDrawer?.outcomeLine).toBe(CALIBRATION_ENDED_LINE);
    // Once: with the outcome dismissed, neither line and no recommendation shows again (8.4).
    const dismissed = screenFor({
      camera: cameraWith({ state: 'on', session: sessionWith({ phase: 'stopped' }), showOutcome: false }),
      nurse: { ...NO_NURSE_INPUT, drawerOpen: true },
    });
    expect(dismissed.nurseDrawer?.outcomeLine).toBeNull();
  });
});

describe('the recommendation and the camera controls (8.1 to 8.4, 2, 4, 6, 15)', () => {
  const done: CalibrationState = sessionWith({
    phase: 'done',
    result: {
      range: { leftDeg: 8, rightDeg: 10, upDeg: 6, downDeg: 4 },
      measured: { leftDeg: 8, rightDeg: 10, upDeg: 6, downDeg: 4 },
      neutral: { yawDeg: 0, pitchDeg: 0, rollDeg: 0 },
      floorApplied: { leftDeg: true, rightDeg: false, upDeg: true, downDeg: false },
      quality: { wobbleDeg: 0, lostFraction: 0 },
      recommendedLevel: 2,
      rollPerYawDeg: 0,
    },
  });

  it('8.2 and 8.4: "Use Level 2" shows beside the Level controls, once per session', () => {
    const offered = screenFor({
      camera: cameraWith({ state: 'on', session: done, showOutcome: true }),
      nurse: { ...NO_NURSE_INPUT, drawerOpen: true },
    });
    const control = offered.nurseDrawer?.controls.find((c) => c.key === 'use-level-2');
    expect(control?.label).toBe(useLevelLabel(2));
    expect(control?.enabled).toBe(true);
    const keys = offered.nurseDrawer?.controls.map((c) => c.key) ?? [];
    expect(keys.indexOf('use-level-2')).toBeGreaterThan(-1);
    expect(keys.indexOf('use-level-2')).toBeLessThan(keys.indexOf('mouse-mode'));
    const dismissed = screenFor({
      camera: cameraWith({ state: 'on', session: done, showOutcome: false }),
      nurse: { ...NO_NURSE_INPUT, drawerOpen: true },
    });
    expect(dismissed.nurseDrawer?.controls.some((c) => c.key.startsWith('use-level-'))).toBe(false);
  });

  it('7.5: the measured range shows with the recommendation, and a floored direction says so (7.4)', () => {
    const screen = screenFor({
      camera: cameraWith({ state: 'on', session: done, showOutcome: true }),
      nurse: { ...NO_NURSE_INPUT, drawerOpen: true },
    });
    expect(screen.nurseDrawer?.calibrationLines).toEqual([
      'RIGHT 10.0°', 'LEFT 8.0°', 'UP 6.0°', 'DOWN 4.0°',
    ]);
    expect(screen.nurseDrawer?.outcomeLine).toBe(CALIBRATION_FLOOR_LINE);
    expect(screen.texts).toContainEqual({ role: 'nurse-line', text: CALIBRATION_FLOOR_LINE });
  });

  it('2.2 and 15.1: Start camera and Stop camera are drawer controls, never Targets, enabled by the state', () => {
    const idle = screenFor({
      camera: cameraWith({ state: 'not-asked' }),
      nurse: { ...NO_NURSE_INPUT, drawerOpen: true },
    });
    expect(idle.nurseDrawer?.controls.find((c) => c.key === 'start-camera')?.enabled).toBe(true);
    expect(idle.nurseDrawer?.controls.find((c) => c.key === 'stop-camera')?.enabled).toBe(false);
    const on = screenFor({
      camera: cameraWith({ state: 'on' }),
      nurse: { ...NO_NURSE_INPUT, drawerOpen: true },
    });
    expect(on.nurseDrawer?.controls.find((c) => c.key === 'stop-camera')?.enabled).toBe(true);
    expect(on.nurseDrawer?.controls.find((c) => c.key === 'start-camera')?.enabled).toBe(false);
    for (const c of on.nurseDrawer?.controls ?? []) expect(isTargetId(c.key)).toBe(false);
  });

  it('7.6 and 7.7: Calibrate, Skip calibration and Recalibrate are offered while the camera is on', () => {
    const drawer = screenFor({
      camera: cameraWith({ state: 'on' }),
      nurse: { ...NO_NURSE_INPUT, drawerOpen: true },
    }).nurseDrawer;
    expect(drawer?.controls.find((c) => c.key === 'calibrate')?.enabled).toBe(true);
    expect(drawer?.controls.find((c) => c.key === 'skip-calibration')?.enabled).toBe(true);
    expect(drawer?.controls.find((c) => c.key === 'recalibrate')?.enabled).toBe(true);
    // "You can skip this at any time." sits beside the Skip control while it is offered (7.6).
    expect(drawer?.skipAnytime).toBe('You can skip this at any time.');
    // While a session runs, starting another is disabled and Stop calibration is enabled (7.10).
    const running = screenFor({
      camera: cameraWith({ state: 'on', session: sessionWith({ phase: 'measuring', step: 'right' }) }),
      nurse: { ...NO_NURSE_INPUT, drawerOpen: true },
    }).nurseDrawer;
    expect(running?.controls.find((c) => c.key === 'calibrate')?.enabled).toBe(false);
    expect(running?.controls.find((c) => c.key === 'stop-calibration')?.enabled).toBe(true);
  });

  it('6.1, 6.2, 6.3, 6.5: the preview shows only when asked, with its reason, never on an Alert screen or during care', () => {
    const shown = screenFor({ camera: cameraWith({ state: 'on', previewShown: true }) });
    expect(shown.preview?.reason).toBe(PREVIEW_REASON);
    expect(shown.preview?.rect).toEqual(previewRect(160));
    expect(shown.texts).toContainEqual({ role: 'preview-reason', text: PREVIEW_REASON });
    expect(screenFor({ camera: cameraWith({ state: 'on', previewShown: false }) }).preview).toBeNull();
    const alert = screenFor({
      camera: cameraWith({ state: 'on', previewShown: true }),
      engine: engineWith({ alerts: [ALERT] }),
    });
    expect(alert.preview).toBeNull();
    const care = screenFor({
      camera: cameraWith({ state: 'on', previewShown: true }),
      env: { ...NO_ENV, pausedForCare: true },
    });
    expect(care.preview).toBeNull();
    // The preview covers no protected Target.
    for (const protectedRect of protectedRects()) {
      expect(overlaps(protectedRect, shown.preview?.rect as Rect)).toBe(false);
    }
  });

  it('6.1 as amended: the preview the open nurse drawer asks for says so, stands clear of the drawer, and keeps every refusal', () => {
    // The owner: with the nurse menu open the patient's face was gone, on the live camera as on the simulated one.
    const asked = screenFor({ camera: cameraWith({ state: 'on', previewShown: true, drawerPreview: true }), nurse: { ...NO_NURSE_INPUT, drawerOpen: true } });
    expect(asked.preview?.reason).toBe(PREVIEW_DRAWER_REASON);
    expect(asked.preview?.rect).toEqual(previewRect(160));
    expect(asked.texts).toContainEqual({ role: 'preview-reason', text: PREVIEW_DRAWER_REASON });
    // The face stands above the drawer, never under it.
    const drawer = nurseDrawerRect(160);
    const r = asked.preview?.rect as Rect;
    expect(overlaps(drawer, r)).toBe(false);
    // An adjustment or a session that asked for the preview keeps its own reason.
    const adjusted = screenFor({ camera: cameraWith({ state: 'on', previewShown: true }), nurse: { ...NO_NURSE_INPUT, drawerOpen: true } });
    expect(adjusted.preview?.reason).toBe(PREVIEW_REASON);
    // The flag alone opens nothing: the preview is shown only when it is asked for.
    expect(screenFor({ camera: cameraWith({ state: 'on', drawerPreview: true }), nurse: { ...NO_NURSE_INPUT, drawerOpen: true } }).preview).toBeNull();
    // And the refusals of 6.2 and 6.5 hold for it as for any preview: an alert, a pause for care, the wake-up card, night.
    expect(screenFor({ camera: cameraWith({ state: 'on', previewShown: true, drawerPreview: true }), nurse: { ...NO_NURSE_INPUT, drawerOpen: true }, engine: engineWith({ alerts: [ALERT] }) }).preview).toBeNull();
    expect(screenFor({ camera: cameraWith({ state: 'on', previewShown: true, drawerPreview: true }), nurse: { ...NO_NURSE_INPUT, drawerOpen: true }, env: { ...NO_ENV, pausedForCare: true } }).preview).toBeNull();
    for (const protectedRect of protectedRects()) {
      expect(overlaps(protectedRect, r)).toBe(false);
    }
  });

  it('6.2 as amended: the preview never shows on a Pain_Flow or Ask_Session screen; an adjustment left running waits on the board', () => {
    // The owner's report: with the picture up, the board hid the tiles under it — on the question screens that was
    // the pain scale's top and an ask choice, exactly the answers the patient was being asked for. The picture
    // waits on the board and comes back when the board does.
    const clinical = (pain: BoardClinicalInput['pain'], ask: BoardClinicalInput['ask']): BoardClinicalInput => ({
      pain, ask, orientationOpen: false, orientationPlace: 'hospital', drawerTab: 'board', clearLogArmed: false, logEntries: [],
    });
    const pain = screenFor({ camera: cameraWith({ state: 'on', previewShown: true }), clinical: clinical(startPain('patient'), null) });
    expect(pain.mode).toBe('pain');
    expect(pain.preview).toBeNull();
    const ask = screenFor({ camera: cameraWith({ state: 'on', previewShown: true }), clinical: clinical(null, createPresetAskSession(1, 'comfortable', 0)) });
    expect(ask.mode).toBe('ask');
    expect(ask.preview).toBeNull();
    // The same inputs with no clinical screen up show it, as 6.1's own test does: the refusal is the mode's, not the flag's.
    const board = screenFor({ camera: cameraWith({ state: 'on', previewShown: true }) });
    expect(board.mode).toBe('board');
    expect(board.preview).not.toBeNull();
  });

  it('1.11: the new doorway pieces are overlays — a Target under them does not charge', () => {
    const session = sessionWith({ phase: 'measuring', step: 'right' });
    const screen = screenFor({ level: 2, camera: cameraWith({ state: 'on', session }) });
    const overlays = [screen.calibration?.rect as Rect];
    const covered = activeTargets({ level: 2, page: 1, widthUnits: 160, confirm: null, overlays, pauseHeld: false });
    for (const t of covered) {
      if (overlapsRect(t.rect, overlays[0] as Rect)) expect(t.chargeable).toBe(false);
    }
  });
});

describe('the Pause-for-care edge control and the camera picker (11.4, 4.1)', () => {
  it('11.4: the care control sits beside the Nurse_Handle, outside every Target, and never carries a data-target', () => {
    for (const level of [1, 2, 3] as const) {
      const screen = screenFor({ level, camera: cameraWith({ state: 'on' }) });
      const rect = screen.careControl.rect;
      expect(rect.x).toBeGreaterThanOrEqual(9.2);   // beside the handle, at the screen's edge
      expect(rect.w).toBeGreaterThanOrEqual(9);     // 44 CSS px or more at the binding viewport (3.7's arithmetic)
      expect(rect.h).toBeGreaterThanOrEqual(8.5);
      expect(screen.careControl.label).toBe('Care');
      for (const t of screen.activeTargets) expect(overlaps(t.rect, rect)).toBe(false);
      expect(screen.texts).toContainEqual({ role: 'nurse-control', text: 'Care' });
    }
  });

  it('18.4: the care control shows the paused state, so the renderer can resume with the same click', () => {
    const careEndsAtMs = Date.UTC(2026, 10, 28, 3, 22);
    const paused = screenFor({
      env: { ...NO_ENV, pausedForCare: true, careEndsAtMs },
      engine: engineWith({ pauses: new Set<PauseReason>(['paused-for-care']) }),
    });
    expect(paused.careControl.paused).toBe(true);
    expect(screenFor().careControl.paused).toBe(false);
  });

  it('4.1: the camera picker lists the video inputs by label, and the rows are never Targets', () => {
    const devices = [
      { deviceId: 'cam-1', label: 'Ward camera' },
      { deviceId: 'cam-2', label: '' },   // no label yet: the device id stands in (4.1)
    ];
    const screen = screenFor({
      nurse: { ...NO_NURSE_INPUT, drawerOpen: true, devices },
    });
    const rows = screen.nurseDrawer?.devices ?? [];
    expect(rows.map((d) => d.control.label)).toEqual(['Ward camera', 'cam-2']);
    expect(rows.map((d) => d.control.key)).toEqual(['device-0', 'device-1']);
    for (const d of rows) expect(isTargetId(d.control.key)).toBe(false);
    expect(screen.texts).toContainEqual({ role: 'nurse-control', text: 'Ward camera' });
    // No devices: no rows at all.
    expect(screenFor({ nurse: { ...NO_NURSE_INPUT, drawerOpen: true } }).nurseDrawer?.devices).toEqual([]);
  });
});
