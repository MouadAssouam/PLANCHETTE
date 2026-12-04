// The planchette's quiet (spec candlelight-costume, CND-73; the ICU nurses' reviews, findings 4 and 6).
//
// The planchette — the amber-glass heart the pointer is, in Candlelight — thins out where its body would stand on words
// a person reads, and keeps its whole light everywhere else. Before this change the rule was by zone: a quarter of its
// light anywhere under the doorway band's height, and 0.15 as soon as a bottom-band piece was on the screen at all,
// wherever it stood. The strip keeps its last sentence for the rest of the session and Level 3 always has its spelling
// line, so after the first sentence — and on Level 3 from the first frame — the planchette was never seen at its light
// again (the system browser's stills of that day).
//
// Pure: points and rectangles in Board_Units, nothing read from the page. tech.md: a property prints its seed.

import type { Rect } from '../selection/types.ts';

/** The planchette's size in Board_Units: 15.6 by 20.8 vmin in candlelight.css, and a unit is a vmin. */
export const PLANCHETTE_WIDTH_UNITS = 15.6;
export const PLANCHETTE_HEIGHT_UNITS = 20.8;
/** Kneeling, at rest in the Rest_Zone (CND-42): 0.72 of its size, and its top this share of its height under the aiming point. */
export const PLANCHETTE_KNEEL_SCALE = 0.72;
export const PLANCHETTE_KNEEL_TOP = 0.76;
/** The planchette thins before its body reaches the words: this gap is kept between them (TUNE). */
export const PLANCHETTE_QUIET_GAP_UNITS = 1;
/** Its light over the doorway band's words (the day and the time must keep reading: ATT-4) and over the bottom band's. */
export const PLANCHETTE_BAND_LIGHT = 0.25;
export const PLANCHETTE_WORDS_LIGHT = 0.15;
/** Its light while a pause message or a calibration holds the board, away from any words. */
export const PLANCHETTE_HELD_LIGHT = 0.3;

/** A point on the board, in Board_Units. */
export type Point = { readonly x: number; readonly y: number };

/** The planchette's body around the aiming point: standing where it aims, or kneeling under it at rest in the zone. */
export function planchetteRect(pointer: Point, resting: boolean): Rect {
  const w = PLANCHETTE_WIDTH_UNITS * (resting ? PLANCHETTE_KNEEL_SCALE : 1);
  const h = PLANCHETTE_HEIGHT_UNITS * (resting ? PLANCHETTE_KNEEL_SCALE : 1);
  return {
    x: pointer.x - w / 2,
    y: pointer.y + (resting ? PLANCHETTE_HEIGHT_UNITS * PLANCHETTE_KNEEL_TOP : -h / 2),
    w,
    h,
  };
}

/** Whether the planchette's body comes within PLANCHETTE_QUIET_GAP_UNITS of `rect`, on both axes. */
export function planchetteTouches(pointer: Point, resting: boolean, rect: Rect): boolean {
  const body = planchetteRect(pointer, resting);
  const g = PLANCHETTE_QUIET_GAP_UNITS;
  return body.x < rect.x + rect.w + g && rect.x < body.x + body.w + g
    && body.y < rect.y + rect.h + g && rect.y < body.y + body.h + g;
}

/** What the planchette's light depends on. */
export type PlanchetteLight = {
  readonly pointer: Point;
  /** The pointer rests in the Rest_Zone. */
  readonly resting: boolean;
  /** A pause message or a calibration holds the board. */
  readonly held: boolean;
  /** The doorway band's words on the screen now: the day and the time, the hint beside them, the demo plaque, the nurse
   * handle and the care control — each at its rectangle. */
  readonly band: readonly Rect[];
  /** Every other piece of words on the screen now: the wake-up card's words, the strip's sentence, the spelling line, a
   * pause message, an Alert, the camera's sign, the cannot-call band, the unconfirmed notices, the open drawer — each at
   * its rectangle. */
  readonly words: readonly Rect[];
};

/** How much of the planchette's light is kept: the value of `--pointer-fade` (candlelight.css). */
export function planchetteFade(input: PlanchetteLight): typeof PLANCHETTE_BAND_LIGHT | typeof PLANCHETTE_WORDS_LIGHT | typeof PLANCHETTE_HELD_LIGHT | 1 {
  if (input.band.some((rect) => planchetteTouches(input.pointer, input.resting, rect))) return PLANCHETTE_BAND_LIGHT;
  if (input.words.some((rect) => planchetteTouches(input.pointer, input.resting, rect))) return PLANCHETTE_WORDS_LIGHT;
  if (input.held) return PLANCHETTE_HELD_LIGHT;
  return 1;
}
