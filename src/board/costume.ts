// The costume view (spec candlelight-costume, CND-10 to CND-16): what Candlelight's living pieces show, as pure data.
//
// Every piece on the candlelit board does a job, and each one's state is derived here from the screen the model already
// builds, never from a clock of its own and never from the DOM. The renderer only writes the numbers below onto the board
// root as custom properties, and the stylesheet draws them. In Ward nothing reads them.
//
//   moon          0 awake, 1 at rest or dozing: the moon brightens (CND-15).
//   candle        the flames' size, 1 awake and CANDLE_AT_REST at rest, so the candles burn low (CND-15).
//   lean          0 or 1: the flames lean toward the slip while speech plays (CND-14).
//   mist          0 to 1: how far the mist has drawn back from the board's edges as the sweep measures each way (CND-16).
//   calibrating   true while a recalibration runs: the mist shows at all (CND-16).
//   slip          the letters chosen so far, in order, each with the moment it was inked so it can fade in (CND-13).
//   speaking      true while speech plays (CND-14).

import { CALIBRATION_CONFIG } from './calibration.ts';
import type { CalibrationState } from './calibration.ts';
import type { EngineState, PauseReason, Rect } from '../selection/types.ts';
import { restZone } from './layout.ts';
import type { ScreenModel } from './model.ts';

/** How the calibration is going, as the mist reads it. */
export type CostumeCalibration = {
  readonly session: CalibrationState;
  /** True only for a recalibration: Recalibrate or Adjust, never the first wake (CND-16). */
  readonly recalibrating: boolean;
};

export type Inked = { readonly letter: string; readonly atMs: number };

export type CostumeView = {
  readonly moon: number;
  readonly candle: number;
  readonly lean: number;
  readonly mist: number;
  readonly calibrating: boolean;
  readonly slip: readonly Inked[];
  readonly speaking: boolean;
};

/** The pauses that mean "the head is resting or has dropped below its range": the board counts nothing (CND-15). */
const RESTING_PAUSES: ReadonlySet<PauseReason> = new Set<PauseReason>(['head-below-range', 'face-out-of-view']);

/** The flame at rest is this fraction of its waking size. */
export const CANDLE_AT_REST = 0.45;

/** A direction's share of the draw-back: how far it has reached, as a fraction of a comfortable range (the floor, doubled). */
function reached(deg: number, floorDeg: number): number {
  return Math.min(1, Math.max(0, deg) / (floorDeg * 2));
}

/** True while a calibration session is running (its preview is up, its clock runs). */
function running(session: CalibrationState): boolean {
  return session.phase === 'measuring' || session.phase === 'too-small' || session.phase === 'interrupted';
}

/**
 * The mist (CND-16): shown only while a recalibration runs. It lies on the board's edges and draws back, a quarter at a
 * time, as the sweep measures each direction. The direction being measured counts by the number it is showing.
 */
export function mistOf(session: CalibrationState | null, recalibrating: boolean): { mist: number; calibrating: boolean } {
  if (session === null || !recalibrating || !running(session)) return { mist: 0, calibrating: false };
  const floor = CALIBRATION_CONFIG.floorDeg;
  const m = session.measured;
  const live = session.currentDeg;
  const shares = [
    Math.max(reached(m.rightDeg, floor.rightDeg), session.step === 'right' ? reached(live, floor.rightDeg) : 0),
    Math.max(reached(m.leftDeg, floor.leftDeg), session.step === 'left' ? reached(live, floor.leftDeg) : 0),
    Math.max(reached(m.upDeg, floor.upDeg), session.step === 'up' ? reached(live, floor.upDeg) : 0),
    Math.max(reached(m.downDeg, floor.downDeg), session.step === 'down' ? reached(live, floor.downDeg) : 0),
  ];
  return { mist: shares.reduce((sum, s) => sum + s, 0) / shares.length, calibrating: true };
}

/** The radius of the thaw the planchette's light makes in the frost, in Board_Units: the pool of light is 24, the thaw a
 * third of it, so it shows where the planchette comes near the frame and the ferns (CND-50). */
export const THAW_RADIUS_UNITS = 9;

/**
 * The thaw the pointer's light makes (CND-50): a circle of THAW_RADIUS_UNITS centred on the pointer, in Board_Units, for
 * the frost's mask; null without a pointer. It only ever clears frost, never adds it: every warm patch (CND-32) stays
 * clear whatever the pointer does, and the ferns themselves never move (CND-33).
 */
export function frostThawFor(pointer: { readonly x: number; readonly y: number } | null | undefined): { readonly x: number; readonly y: number; readonly r: number } | null {
  return pointer === null || pointer === undefined ? null : { x: pointer.x, y: pointer.y, r: THAW_RADIUS_UNITS };
}

/**
 * The letters on the slip (CND-13): exactly the spelled line, in order. Each keeps the time it arrived where the caller
 * saw it arrive, so a new letter fades in and the ones already there hold still.
 */
export function slipOf(spelled: string, inked: readonly Inked[]): readonly Inked[] {
  if (inked.length > spelled.length) return inked.slice(0, spelled.length);
  return inked;
}

/**
 * The growth margin of a frost patch, in Board_Units. The mask feathers every patch by one unit (a blur), so the frost
 * is back to nothing well inside a tile's rim and melts outward into the pane instead of stopping at a hard box.
 */
export const FROST_FEATHER_UNITS = 2.5;

/**
 * The patches of the pane the frost may not cover (CND-32, the Breathing Window): every rect grown by `grow` — a letter
 * is a warm point behind the glass, and frost cannot form where one shines through — plus the Rest_Zone (the word REST
 * and the moon sit there) and the Unconfirmed_Notices, grown the same way. frostPatchesFor() decides what goes in; the
 * renderer builds the frost's mask from what this returns. A painted label over frost would break its 7:1, so the pixel
 * check in e2e/costume-frost.spec.ts and the painted battery are the backstops.
 */
export function frostMaskBlocks(targets: readonly Rect[], rest: Rect, notices: Rect | null, grow = FROST_FEATHER_UNITS): Rect[] {
  const grown = (r: Rect): Rect => ({ x: r.x - grow, y: r.y - grow, w: r.w + 2 * grow, h: r.h + 2 * grow });
  return [...targets.map(grown), grown({ ...rest }), ...(notices === null ? [] : [grown(notices)])];
}

/**
 * The patches for one screen: every Target on it, the slip and the spelled line (their text sits straight on the glass),
 * the Rest_Zone, the notices, the words of the top bar and the mirror's caption. The letter tiles show the frost through their faces; the word plates do not, but their
 * outlines must keep their 3:1 against the pane, and frost in the cold corners next to CALL cut it to 2.67 (the painted
 * battery). So every Target warms its own patch.
 *
 * It reads the screen as it is now. The mask was once built from the Level alone, on the first frame — while the
 * Orientation_Card was up and no letter was on screen — and never again, so on Level 3 the frost lay over every letter
 * (found in QA). The renderer rebuilds whenever frostSignature() of this changes.
 */
export function frostPatchesFor(
  screen: Pick<ScreenModel, 'targets' | 'spelling' | 'unconfirmedNotices' | 'clock' | 'visitorHint' | 'demoBanner' | 'nurseHandle' | 'careControl' | 'mirror'>,
  slip: Rect | null,
  widthUnits: number,
): Rect[] {
  const targets = screen.targets.map((t) => t.rect);
  // On the glass, too: the words of the top bar (the clock line, the visitor hint, the demo plaque, the nurse's two controls)
  // and the mirror's caption. Their plates are thin or transparent, and the ferns reach up to them from the frame.
  const onGlass = [
    slip, screen.spelling?.rect ?? null, screen.clock.rect, screen.visitorHint?.rect ?? null, screen.demoBanner?.rect ?? null,
    screen.nurseHandle.rect, screen.careControl.rect, screen.mirror?.rect ?? null,
  ].filter((r): r is Rect => r !== null);
  return frostMaskBlocks([...targets, ...onGlass], restZone(widthUnits), screen.unconfirmedNotices?.rect ?? null);
}

/** What the renderer compares, frame to frame, to know the mask must be rebuilt: the patches themselves. */
export function frostSignature(patches: readonly Rect[]): string {
  return patches.map((r) => `${r.x.toFixed(2)},${r.y.toFixed(2)},${r.w.toFixed(2)},${r.h.toFixed(2)}`).join(';');
}

/** The costume view of one screen. Pure: the same inputs always give the same view. */
export function costumeView(input: {
  readonly engine: EngineState;
  readonly speaking: boolean;
  readonly calibration: CostumeCalibration | null;
  readonly inked: readonly Inked[];
}): CostumeView {
  // Every pause that holds is a resting one (head below range, face out of view): the board counts nothing.
  const pauses = input.engine.pauses;
  const resting = pauses.size > 0 && [...pauses].every((p) => RESTING_PAUSES.has(p));
  const { mist, calibrating } = mistOf(input.calibration?.session ?? null, input.calibration?.recalibrating ?? false);
  return {
    moon: resting ? 1 : 0,
    candle: resting ? CANDLE_AT_REST : 1,
    lean: input.speaking ? 1 : 0,
    mist,
    calibrating,
    slip: slipOf(input.engine.spelling, input.inked),
    speaking: input.speaking,
  };
}

/**
 * The slip after the spelled line changed (CND-13). A letter the line gained keeps the time it arrived; letters that are
 * still on the line keep the times they had; a letter the line lost is gone. A completion that inserts several letters
 * at once inks them all at that moment. Pure: the time is an input.
 */
export function inkedTo(spelled: string, before: readonly Inked[], atMs: number): Inked[] {
  const out: Inked[] = [];
  for (let i = 0; i < spelled.length; i += 1) {
    const letter = spelled[i]!;
    const kept = before[i];
    out.push(kept !== undefined && kept.letter === letter ? kept : { letter, atMs });
  }
  return out;
}
