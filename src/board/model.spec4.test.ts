// Unit tests for Spec 4 screen-model behavior (NGT-1..4, SKN-2, SKN-5, LNG-1, AI-1..2, blockers 1, 2, 4, 6).
import { describe, expect, it } from 'vitest';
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
  nightPhase: 'awake',
  language: 'en',
  completions: [],
  lastSpelledText: null,
};

function screen(patch: Partial<ScreenInput> = {}, clinicalPatch: Partial<BoardClinicalInput> = {}) {
  return buildScreen({
    engine: initialEngineState(),
    env: NO_ENV,
    level: 1,
    page: 1,
    widthUnits: 160,
    skin: startSkins({ demoSession: true, addressCandlelight: true }),
    tMs: Date.UTC(2026, 11, 1, 3, 22),
    utcOffsetMin: 0,
    speechAvailable: true,
    strip: EMPTY_STRIP,
    pauseMessage: NO_PAUSE_MESSAGE,
    selectionCue: null,
    clinical: { ...BASE_CLINICAL, ...clinicalPatch },
    ...patch,
  });
}

describe('Spec 4 screen model (NGT-1..4, LNG-1, AI-1..2, blockers 1, 4, 6)', () => {
  it('NGT-1, NGT-2, SKN-2 (amended), CAM-6: Night_Mode asleep keeps the window, hides preview/pause/regular targets, and exposes ONLY WAKE', () => {
    const s = screen(
      { camera: { state: 'on', patientSession: true, previewShown: true, session: null, showOutcome: false } },
      { nightPhase: 'asleep' },
    );
    expect(s.mode).toBe('night');
    expect(s.skin).toBe('candlelight');
    expect(s.preview).toBeNull();
    expect(s.pause).toBeNull();
    expect(s.visitorHint).toBeNull();
    expect(s.targets.map((t) => t.id)).toEqual(['wake']);
    expect(s.targets[0]?.chargeable).toBe(true);
  });

  it('blocker 1: if a patient camera session loses the camera during sleep, cannot-call still surfaces at doorway size', () => {
    const s = screen(
      { camera: { state: 'lost', patientSession: true, previewShown: false, session: null, showOutcome: false } },
      { nightPhase: 'asleep' },
    );
    expect(s.cannotCall).not.toBeNull();
    expect(s.cannotCall?.text).toContain('cannot call');
  });

  it('blocker 6: check-failed offers only Keep screen awake and Try night mode again (no blind override)', () => {
    const s = screen({ nurse: { ...NO_NURSE_INPUT, drawerOpen: true } }, { nightPhase: 'check-failed' });
    expect(s.nurseDrawer?.nightWarning).toContain('Face tracking stopped at night brightness');
    const keys = s.nurseDrawer?.controls.map((c) => c.key) ?? [];
    expect(keys).toContain('keep-awake');
    expect(keys).toContain('night-mode');
    expect(keys).not.toContain('force-night');
  });

  it('LNG-1 & blocker 4: French/Spanish board renders localized labels, clock, and bilingual Alert_Panel urgent names while keeping drawer in English', () => {
    const alerting: EngineState = {
      ...initialEngineState(),
      alerts: [{ urgent: 'cant-breathe', startedMs: 1000, lastChimeMs: 1000, step: 0 }],
    };
    const fr = screen({ engine: alerting, nurse: { ...NO_NURSE_INPUT, drawerOpen: true } }, { language: 'fr' });
    expect(fr.targets.find((t) => t.id === 'yes')?.lines).toEqual(['OUI']);
    expect(fr.clock.text).toContain('Décembre');
    expect(fr.alert?.lines[0]).toContain("MANQUE D'AIR");
    expect(fr.alert?.lines[0]).toContain("CAN'T BREATHE");
    expect(fr.nurseDrawer?.controls.some((c) => c.label === 'Français')).toBe(true);
    expect(fr.nurseDrawer?.controls.some((c) => c.label === 'Español')).toBe(true);
  });

  it('AI-1, AI-2: Level 3 renders the local completion target when spelling is non-empty (one slot: the arch leaves one, spec candlelight-costume)', () => {
    const eng: EngineState = { ...initialEngineState(), spelling: 'WA' };
    const s = screen({ engine: eng, level: 3 }, { completions: ['WATER', 'WARM'] });
    const ids = s.targets.map((t) => t.id);
    expect(ids).toContain('suggest-0');
    expect(ids).not.toContain('suggest-1');
    expect(s.targets.find((t) => t.id === 'suggest-0')?.lines).toEqual(['WATER']);
  });
});
