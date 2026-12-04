// Spec candlelight-costume (CND-19, CND-20): the demo mirror shows only where it may, and its code stays out of the patient bundle.
//
// The mirror's visibility is a pure rule of the screen model, so it is proven here over the real buildScreen(): a demo link in
// Candlelight — in the Rest_Zone on every Level (Level 1 had the top band before) — and nothing else. The mirror's own module
// needs WebGL2 and a document, so its behaviour with a pose is checked where it is cheap and exact: the model's rule, and the
// bundle scan, which keeps the chunk lazy.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createPresetAskSession } from '../ask/ask.ts';
import { startPain, stepPainSelection, type PainState } from '../pain/pain.ts';
import { initialEngineState } from '../selection/engine.ts';
import type { EngineEnv, Level, PauseReason } from '../selection/types.ts';
import { startSkins } from '../skins/skin.ts';
import { buildScreen, EMPTY_STRIP, NO_PAUSE_MESSAGE, restMirrorRect, type ScreenInput } from './model.ts';
import { NO_NURSE_INPUT } from './model.ts';
import {
  REFERENCE_WIDTH_UNITS, FACE_CAPTION_UNITS, FACE_FRAME_UNITS, calibrationViewRect, confirmRect, faceWindowIn,
  level3CompletionTargets, messageStripRect, nurseDrawerRect, pauseMessageRect, previewRect,
  rectsForLevel, restWordAnchor, restZone, spellingLineRect, targetRect, wakeTargetRect,
} from './layout.ts';

const W = REFERENCE_WIDTH_UNITS;
const ENV: EngineEnv = { tabHidden: false, narrowScreen: false, pausedForCare: false, careEndsAtMs: null, hasInput: true, soundUnlocked: true };
const SEED = 3402;

/** True when the two rectangles share any area (the model's own rule: touching edges do not cover). */
const covers = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** A Candlelight demo session, the only kind a mirror may show in. */
const candle = (): ScreenInput['skin'] => startSkins({ demoSession: true, addressCandlelight: true });

/** A demo board with nothing else on it, at `level`, with the given extras. */
const demoBoard = (level: Level, extra: Partial<ScreenInput> = {}): ReturnType<typeof buildScreen> => buildScreen({
  engine: initialEngineState(), env: ENV, level, page: 1, widthUnits: W, skin: candle(), tMs: 0, utcOffsetMin: 0, speechAvailable: true,
  strip: EMPTY_STRIP, pauseMessage: NO_PAUSE_MESSAGE, selectionCue: null, mirrorSeed: SEED, ...extra,
});

/** True when the two rectangles keep a gap of at least `min` Board_Units on every side. */
const gapOf = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): number =>
  Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), b.y - (a.y + a.h), a.y - (b.y + b.h));

describe('CND-19 the demo mirror stands on a demo link in Candlelight — the Rest_Zone on every Level — and nowhere else', () => {
  it('CND-19 as amended: a Candlelight demo at Level 1 with a seed gets the mirror in the Rest_Zone, as Levels 2 and 3 do', () => {
    // Before this change Level 1's face stood in the top band, and a question takes that band: with the simulated nurse asking its questions,
    // the face was gone whenever a question was up.
    const s = demoBoard(1);
    expect(s.mirror).toEqual({ rect: restMirrorRect(W), seed: SEED, place: 'rest' });
  });

  it('CND-19: the mirror covers no Target that can be chosen at Level 1, and keeps a 2-unit gap from each', () => {
    const r = restMirrorRect(W);
    for (const id of ['call', 'cant-breathe', 'yes', 'no'] as const) {
      const t = targetRect(id, W);
      expect(gapOf(r, t), id).toBeGreaterThanOrEqual(2 - 1e-9);
    }
  });

  it('CND-19, CND-20: over every level, skin, mode, camera state and the drawer, the mirror shows only in the allowed cases', () => {
    const levels: readonly Level[] = [1, 2, 3];
    const cameraStates = ['not-asked', 'denied', 'no-camera', 'busy', 'lost', 'off', 'on', null] as const;
    fc.assert(
      fc.property(
        fc.constantFrom(...levels),
        fc.boolean(),                       // Candlelight chosen or Ward
        fc.boolean(),                       // camera preview asked for (Adjust)
        fc.constantFrom(...cameraStates),
        fc.boolean(),                       // a Confirm_Offer open
        fc.constantFrom<PauseReason | null>(null, 'head-below-range', 'face-out-of-view'),
        fc.boolean(),                       // the nurse drawer open
        (level, lit, previewShown, cameraState, confirmOpen, pause, drawerOpen) => {
          const engine = { ...initialEngineState(), pauses: new Set<PauseReason>(pause === null ? [] : [pause]) };
          const s = buildScreen({
            engine: confirmOpen ? { ...engine, confirm: { urgent: 'call', openedMs: 0 } } : engine,
            env: ENV, level, page: 1, widthUnits: W,
            skin: startSkins({ demoSession: true, addressCandlelight: lit }),
            tMs: 0, utcOffsetMin: 0, speechAvailable: true, strip: EMPTY_STRIP,
            pauseMessage: NO_PAUSE_MESSAGE, selectionCue: null,
            nurse: { ...NO_NURSE_INPUT, drawerOpen },
            camera: cameraState === null ? undefined : { state: cameraState, patientSession: false, previewShown, session: null, showOutcome: false },
            mirrorSeed: SEED,
          });
          const cameraOn = cameraState === 'on' || (cameraState !== null && previewShown);
          // One skin: the window is always on, so the mirror no longer depends on a chosen skin.
          // (The Board only: the wake-up card has its own test below.) The face stays for the whole session on every Level,
          // whatever the drawer and whatever the camera's preview asks: the drawer is the bottom band and the
          // face stands above it, and its place is never the preview's.
          const allowed = !confirmOpen && pause === null && !cameraOn;
          const state = `level ${level}, lit ${lit}, preview ${previewShown}, camera ${cameraState}, confirm ${confirmOpen}, pause ${pause}, drawer ${drawerOpen}`;
          expect(s.mirror !== null, state).toBe(allowed);
          expect(s.mirror?.place ?? 'rest', state).toBe('rest');
        },
      ),
      { numRuns: 600 },
    );
  });

  it('CND-19 as amended: the face never leaves — on every Level it stands in the Rest_Zone, drawer open or closed', () => {
    for (const level of [1, 2, 3] as const) {
      for (const drawerOpen of [false, true]) {
        const s = demoBoard(level, { nurse: { ...NO_NURSE_INPUT, drawerOpen } });
        const state = `level ${level}, drawer ${drawerOpen}`;
        expect(s.mirror, state).not.toBeNull();
        const r = s.mirror?.rect;
        if (r === undefined) throw new Error('no mirror rect');
        expect(s.mirror?.place, state).toBe('rest');
        expect(r, state).toEqual(restMirrorRect(W));
        // The same rectangle with the drawer closed: the face does not move when the nurse menu opens.
        expect(demoBoard(level).mirror?.rect, state).toEqual(r);
        // The drawer is the bottom band, and the face stands above it: the two never overlap (the Rest_Zone ends one unit
        // above the band).
        expect(gapOf(r, nurseDrawerRect(W)), state).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('CND-19 as amended: the locket is the Rest_Zone and a little glass above it, and covers no Target on any Level', () => {
    const r = restMirrorRect(W);
    const zone = restZone(W);
    // Since the face’s rework (CND-75) it stands two units in from each side of the zone: the face's picture and a
    // little glass around it, where before it was the whole zone, 28 wide.
    expect(r.x).toBe(zone.x + 2);
    expect(r.w).toBe(zone.w - 4);
    expect(r.y).toBeLessThan(zone.y);                        // a little glass above the zone, so the face keeps its size
    expect(r.y + r.h).toBe(zone.y + zone.h);                 // and nothing below it: the strip's band starts there
    for (const [level, page] of [[1, 1], [2, 1], [2, 2], [3, 1]] as const) {
      for (const { id, rect: t } of rectsForLevel(level, W, page)) {
        const state = `level ${level} page ${page}, ${id}`;
        const apart = r.x + r.w <= t.x || t.x + t.w <= r.x || r.y + r.h <= t.y || t.y + t.h <= r.y;
        expect(apart, state).toBe(true);
        expect(gapOf(r, t), state).toBeGreaterThanOrEqual(2 - 1e-9);
      }
    }
    // A wider board moves every rectangle with the centre: the rule holds there too.
    for (const width of [160, 177.9, 200, 240]) {
      const wide = restMirrorRect(width);
      for (const level of [1, 2, 3] as const) {
        for (const { id, rect: t } of rectsForLevel(level, width, 1)) expect(gapOf(wide, t), `width ${width}, level ${level}, ${id}`).toBeGreaterThanOrEqual(2 - 1e-9);
      }
    }
    // And it stands over no panel of the bottom band: the drawer, the sentence strip (steady and swollen), the Spelling_Line,
    // the pause message, the calibration view.
    const panels = [nurseDrawerRect(W), messageStripRect(W, 'steady'), messageStripRect(W, 'swell'), spellingLineRect(W), pauseMessageRect(W), calibrationViewRect(W)];
    for (const p of panels) expect(gapOf(r, p)).toBeGreaterThanOrEqual(0);
    // And it keeps the live preview's place free — the rectangle that covers one need and, on Level 3, three
    // letters while the camera adjusts (its covered set is pinned in its own test below).
    expect(gapOf(r, previewRect(W))).toBeGreaterThanOrEqual(2 - 1e-9);
  });

  it('the live preview covers the least it can on the board: one Level 2 need per page, five letters on Level 3, nothing on Level 1', () => {
    // The owner's report: the picture used to stand on MOVE ME and LIGHTS. The board has no free rectangle of
    // usable size above the doorway band (the needs column, the letters' legs, YES, NO and REST fill every band of
    // y 36..64), so the preview sits on the right column's first row, and this test pins exactly what that
    // sacrifice is. The pain and ask screens cannot avoid sharing this space — the amount scale's 7 to 10 and the
    // second ask slot sit in the same corner — which is why the model refuses the preview there outright
    // (6.2 as amended, pinned in model.test.ts); geometry cannot make that separation.
    const r = previewRect(W);
    const covered = (entries: readonly { readonly id: string; readonly rect: { x: number; y: number; w: number; h: number } }[]): string[] =>
      entries.filter((e) => covers(r, e.rect)).map((e) => e.id);
    expect(covered(rectsForLevel(1, W, 1)), 'level 1').toEqual([]);
    expect(covered(rectsForLevel(2, W, 1)), 'level 2 page 1').toEqual(['move-me']);
    expect(covered(rectsForLevel(2, W, 2)), 'level 2 page 2').toEqual(['the-tube']);
    expect(covered(rectsForLevel(3, W, 1)), 'level 3').toEqual(['letter-p', 'letter-q', 'letter-u', 'letter-v', 'letter-z']);
    // The Night_Mode wake and the Level 3 completion slot, which can show with the camera up on the board, stay clear.
    expect(covers(r, wakeTargetRect(W)), 'wake').toBe(false);
    for (const s of level3CompletionTargets(['rest'], W)) expect(covers(r, s.rect), s.id).toBe(false);
    // And it stays 2 units from the mirror's locket, as the locket's test above asks.
    expect(gapOf(r, restMirrorRect(W))).toBeGreaterThanOrEqual(2 - 1e-9);
  });

  it('CND-75: the face\'s window is its picture and its caption, 22 by 23.1 units, in each of its places — and never wider', () => {
    expect(FACE_FRAME_UNITS.w / FACE_FRAME_UNITS.h).toBeCloseTo(4 / 3, 12);   // the renderer's whole frame, 4 to 3
    // (The band's window, on Level 1, is gone: the face stands in the locket on every Level.)
    // The locket: the picture fits in its glass with a unit on each side, and stands under the word REST: the word's
    // anchor is above the picture, and the top of the head — a quarter of the picture down, where the renderer puts it — is
    // clear of the word's line (5 units from a third of a unit below the locket's top).
    const locket = restMirrorRect(W);
    expect(locket.w - FACE_FRAME_UNITS.w).toBe(2);
    const pictureTop = locket.y + locket.h - FACE_CAPTION_UNITS - FACE_FRAME_UNITS.h;
    expect(locket.y + 0.3 + 2.5).toBeLessThan(pictureTop);
    expect(pictureTop + FACE_FRAME_UNITS.h / 4).toBeGreaterThanOrEqual(locket.y + 0.3 + 5);
  });

  it('CND-19 as amended: with the face in the Rest_Zone the word REST moves to the top of the locket, and only there', () => {
    for (const level of [1, 2, 3] as const) {
      const withFace = demoBoard(level);
      const r = withFace.mirror?.rect;
      if (r === undefined) throw new Error('no mirror rect');
      // Above the face, inside the frame's top: the word's line (5 Board_Units) sits in the first 5.5 of the locket.
      expect(withFace.rest.x).toBe(W / 2);
      expect(withFace.rest.y).toBeGreaterThanOrEqual(r.y + 2.5);
      expect(withFace.rest.y).toBeLessThanOrEqual(r.y + 3);
      expect(withFace.rest.text).toBe('REST');
      // The same Level without a simulated patient: the word is at the zone's centre, as it always was (7.11).
      const patient = buildScreen({ engine: initialEngineState(), env: ENV, level, page: 1, widthUnits: W, skin: candle(), tMs: 0, utcOffsetMin: 0, speechAvailable: true, strip: EMPTY_STRIP, pauseMessage: NO_PAUSE_MESSAGE, selectionCue: null });
      expect(patient.mirror).toBeNull();
      expect({ x: patient.rest.x, y: patient.rest.y }).toEqual(restWordAnchor(W));
    }
  });

  it('CND-20: without a seed (a patient session, or the address never asked for a demo) there is no mirror, whatever else is true', () => {
    for (const level of [1, 2, 3] as const) {
      const s = buildScreen({ engine: initialEngineState(), env: ENV, level, page: 1, widthUnits: W, skin: candle(), tMs: 0, utcOffsetMin: 0, speechAvailable: true, strip: EMPTY_STRIP, pauseMessage: NO_PAUSE_MESSAGE, selectionCue: null });
      expect(s.mirror, `level ${level}`).toBeNull();
    }
  });

  it('CND-20: the camera on takes the mirror away even where it would otherwise show', () => {
    const base = { engine: initialEngineState(), env: ENV, level: 1 as const, page: 1 as const, widthUnits: W, skin: candle(), tMs: 0, utcOffsetMin: 0, speechAvailable: true, strip: EMPTY_STRIP, pauseMessage: NO_PAUSE_MESSAGE, selectionCue: null, mirrorSeed: SEED };
    const off = buildScreen({ ...base, camera: { state: 'off', patientSession: false, previewShown: false, session: null, showOutcome: false } });
    const on = buildScreen({ ...base, camera: { state: 'on', patientSession: false, previewShown: false, session: null, showOutcome: false } });
    expect(off.mirror).not.toBeNull();     // a camera that is present but off leaves the mirror alone
    expect(on.mirror).toBeNull();          // the moment it is on, the mirror goes (CAM-6)
  });

  it('CND-19: the mirror yields while an offer is open: a Confirm_Target is the one thing the patient must read', () => {
    const engine = { ...initialEngineState(), confirm: { urgent: 'cant-breathe' as const, openedMs: 0 } };
    const s = buildScreen({ engine, env: ENV, level: 1, page: 1, widthUnits: W, skin: candle(), tMs: 0, utcOffsetMin: 0, speechAvailable: true, strip: EMPTY_STRIP, pauseMessage: NO_PAUSE_MESSAGE, selectionCue: null, mirrorSeed: SEED });
    expect(s.mirror).toBeNull();
    // And the offer stands clear of the locket's place: it is not the face that hides it.
    expect(gapOf(restMirrorRect(W), confirmRect('cant-breathe', W))).toBeGreaterThanOrEqual(0);
  });

  it('the face stays in its locket through a question and every step of a round of pain, on every Level, over no Target', () => {
    // Before, the face left the board for the length of an Ask or a Pain_Flow, and on Level 1 — where the simulated nurse
    // asks a question after every answer — that was most of the session.
    const amount = startPain('patient');
    const location = stepPainSelection(amount, 'pain-6').state as PainState;
    const kind = stepPainSelection(location, 'pain-loc-chest').state as PainState;
    const clinicals = [
      { name: 'ask', ask: createPresetAskSession(1, 'comfortable', 0), pain: null },
      { name: 'pain amount', ask: null, pain: amount },
      { name: 'pain location', ask: null, pain: location },
      { name: 'pain kind', ask: null, pain: kind },
    ] as const;
    expect(location.step).toBe('location');
    expect(kind.step).toBe('kind');
    for (const level of [1, 2, 3] as const) {
      for (const width of [160, 177.9, 200]) {
        for (const c of clinicals) {
          const s = demoBoard(level, {
            widthUnits: width,
            clinical: { pain: c.pain, ask: c.ask, orientationOpen: false, orientationPlace: 'icu', drawerTab: 'board', clearLogArmed: false, logEntries: [] },
          });
          const state = `level ${level}, width ${width}, ${c.name}`;
          expect(s.mode, state).toBe(c.name === 'ask' ? 'ask' : 'pain');
          expect(s.mirror?.place, state).toBe('rest');
          const r = s.mirror?.rect;
          if (r === undefined) throw new Error(`no mirror rect: ${state}`);
          expect(r, state).toEqual(restMirrorRect(width));
          for (const t of s.targets) expect(gapOf(r, t.rect), `${state}, ${t.id}`).toBeGreaterThanOrEqual(2 - 1e-9);
          if (s.modePrompt !== null) expect(gapOf(r, s.modePrompt.rect), `${state}, the prompt`).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });
});

describe('CND-19 as amended: the mirror on the wake-up card', () => {
  type Input = Parameters<typeof buildScreen>[0];
  const onCard = (extra: Partial<Input> = {}): ReturnType<typeof buildScreen> => buildScreen({
    engine: initialEngineState(), env: ENV, level: 1, page: 1, widthUnits: W,
    skin: startSkins({ demoSession: true }), tMs: 0, utcOffsetMin: 0, speechAvailable: true, strip: EMPTY_STRIP,
    pauseMessage: NO_PAUSE_MESSAGE, selectionCue: null,
    clinical: { pain: null, ask: null, orientationOpen: true, orientationPlace: 'icu', drawerTab: 'board', clearLogArmed: false, logEntries: [] }, ...extra,
  });

  it('with a simulated patient the face takes the clock\'s plate, and the clock\'s words step aside', () => {
    const s = onCard({ mirrorSeed: SEED });
    expect(s.mode).toBe('orientation');
    // The face's window, centred in the plate (CND-75): the plate is 64 wide, the window 22 — before, the wide
    // oval took the whole plate.
    const clock = s.orientation?.clockRect;
    const window = s.mirror?.rect;
    if (clock === undefined || window === undefined) throw new Error('no clock rect');
    expect(window).toEqual(faceWindowIn(clock));
    expect(window.x).toBeGreaterThan(clock.x);
    expect(window.x + window.w).toBeLessThan(clock.x + clock.w);
    expect(s.mirror?.seed).toBe(SEED);
    expect(s.orientation?.showClock).toBe(false);
  });

  it('without a simulated patient the card is exactly as it was: no mirror, the clock shown', () => {
    const s = onCard();
    expect(s.mirror).toBeNull();
    expect(s.orientation?.showClock).toBe(true);
  });

  it('the camera puts it away here as on the Board (CAM-6), and the clock\'s words come back', () => {
    const s = onCard({ mirrorSeed: SEED, camera: { state: 'on', patientSession: false, previewShown: false, session: null, showOutcome: false } });
    expect(s.mirror).toBeNull();
    expect(s.orientation?.showClock).toBe(true);
  });
});
