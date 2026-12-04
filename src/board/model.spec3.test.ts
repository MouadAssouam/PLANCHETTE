// Unit and property tests for Spec 3 screen-model behavior (SKN-1, CAM-6, SAF-1, ALR-1, ATT-1, blocker 6, 7, item 15).
import { describe, expect, it } from 'vitest';
import { createPresetAskSession } from '../ask/ask.ts';
import { startPain } from '../pain/pain.ts';
import { initialEngineState } from '../selection/engine.ts';
import type { EngineEnv, EngineState } from '../selection/types.ts';
import { startSkins } from '../skins/skin.ts';
import {
  buildScreen,
  EMPTY_STRIP,
  NO_NURSE_INPUT,
  NO_PAUSE_MESSAGE,
  type BoardClinicalInput,
  type ScreenInput,
} from './model.ts';

const NO_ENV: EngineEnv = {
  tabHidden: false, narrowScreen: false, pausedForCare: false, careEndsAtMs: null, hasInput: true, soundUnlocked: true,
};

const BASE_CLINICAL: BoardClinicalInput = {
  pain: null,
  ask: null,
  orientationOpen: false,
  orientationPlace: 'hospital',
  drawerTab: 'board',
  clearLogArmed: false,
  logEntries: [],
};

function screen(patch: Partial<ScreenInput> = {}, clinicalPatch: Partial<BoardClinicalInput> = {}) {
  return buildScreen({
    engine: initialEngineState(),
    env: NO_ENV,
    level: 1,
    page: 1,
    widthUnits: 160,
    skin: startSkins({ demoSession: true, addressCandlelight: true }),
    tMs: 1_700_000_000_000,
    utcOffsetMin: 0,
    speechAvailable: true,
    strip: EMPTY_STRIP,
    pauseMessage: NO_PAUSE_MESSAGE,
    selectionCue: null,
    clinical: { ...BASE_CLINICAL, ...clinicalPatch },
    ...patch,
  });
}

describe('Spec 3 screen model (SKN-1, CAM-6, SAF-1, ALR-1, ATT-1, blockers 6-7, item 15)', () => {
  it('SKN-1, CAM-6, SAF-1: Orientation_Card forces Ward even when Candlelight was chosen, hides camera preview, keeps CALL/CAN\'T BREATHE/OK', () => {
    const s = screen(
      {
        camera: { state: 'on', patientSession: true, previewShown: true, session: null, showOutcome: false },
      },
      { orientationOpen: true, orientationPlace: 'icu' },
    );
    expect(s.mode).toBe('orientation');
    expect(s.skin).toBe('candlelight');
    expect(s.preview).toBeNull();
    expect(s.visitorHint).toBeNull();
    expect(s.orientation?.placeLine).toBe('You are in intensive care.');
    expect(s.orientation?.actionHint).toBe('Move your head to OK to start.');
    const ids = s.targets.map((t) => t.id);
    expect(ids).toEqual(['call', 'cant-breathe', 'orientation-ok']);
  });

  it('SAF-1, blocker 6: Confirm_Offer hides the mode prompt in Pain_Flow and Ask_Mode while keeping CALL, CAN\'T BREATHE, and Confirm_Target', () => {
    const engineWithConfirm: EngineState = {
      ...initialEngineState(),
      confirm: { urgent: 'call', openedMs: 100 },
    };
    const painScreen = screen({ engine: engineWithConfirm }, { pain: startPain('recheck') });
    expect(painScreen.mode).toBe('pain');
    expect(painScreen.modePrompt).toBeNull();
    expect(painScreen.targets.map((t) => t.id)).toContain('confirm-call');
    expect(painScreen.visitorHint).toBeNull();

    const askScreen = screen({ engine: engineWithConfirm }, { ask: createPresetAskSession(1, 'comfortable', 100) });
    expect(askScreen.mode).toBe('ask');
    expect(askScreen.modePrompt).toBeNull();
    expect(askScreen.targets.map((t) => t.id)).toContain('confirm-call');
  });

  it('ALR-1, ALR-3, blocker 7: Nurse_Drawer pins Acknowledge during any Alert and exposes Board / Ask / Log tabs', () => {
    const alerting: EngineState = {
      ...initialEngineState(),
      alerts: [{ urgent: 'cant-breathe', startedMs: 1000, lastChimeMs: 1000, step: 0 }],
    };
    const s = screen({
      engine: alerting,
      nurse: { ...NO_NURSE_INPUT, drawerOpen: true },
    });
    expect(s.nurseDrawer?.pinnedAcknowledge?.key).toBe('acknowledge');
    expect(s.nurseDrawer?.pinnedAcknowledge?.enabled).toBe(true);
    expect(s.nurseDrawer?.tabs.map((t) => t.id)).toEqual(['board', 'ask', 'log']);
  });

  it('Level 2 page 2 exposes WHERE AM I and WHAT DAY IS IT alongside existing needs', () => {
    const p1 = screen({ level: 2, page: 1 });
    expect(p1.targets.map((t) => t.id)).not.toContain('where-am-i');
    const p2 = screen({ level: 2, page: 2 });
    expect(p2.targets.map((t) => t.id)).toContain('where-am-i');
    expect(p2.targets.map((t) => t.id)).toContain('what-day');
  });
});
