// The planchette's quiet (spec candlelight-costume, CND-73): it thins out only where its body would stand on words.
//
// Pure: no DOM, no clock, no mocks. fast-check prints the seed on failure (tech.md).

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Rect } from '../selection/types.ts';
import { careControlRect, messageStripRect, nurseHandleRect, restZone, shownTargetIds, spellingLineRect, targetRect } from './layout.ts';
import {
  PLANCHETTE_HEIGHT_UNITS, PLANCHETTE_QUIET_GAP_UNITS, PLANCHETTE_WIDTH_UNITS,
  planchetteFade, planchetteRect, planchetteTouches, type Point, type PlanchetteLight,
} from './planchette.ts';

const centre = (rect: Rect): Point => ({ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 });

/** The distance between two closed intervals; 0 while they meet or overlap. Counted independently of the code under test. */
const intervalGap = (a0: number, a1: number, b0: number, b1: number): number => Math.max(0, Math.max(a0 - b1, b0 - a1));

const pointArb = fc.record({ x: fc.double({ min: -20, max: 260, noNaN: true }), y: fc.double({ min: -20, max: 120, noNaN: true }) });
const rectArb = fc.record({
  x: fc.double({ min: -20, max: 260, noNaN: true }), y: fc.double({ min: -20, max: 120, noNaN: true }),
  w: fc.double({ min: 0, max: 120, noNaN: true }), h: fc.double({ min: 0, max: 60, noNaN: true }),
});

describe('The planchette\'s body', () => {
  it('stands centred on the aiming point, 15.6 by 20.8 units', () => {
    expect(planchetteRect({ x: 80, y: 50 }, false)).toEqual({ x: 80 - PLANCHETTE_WIDTH_UNITS / 2, y: 50 - PLANCHETTE_HEIGHT_UNITS / 2, w: 15.6, h: 20.8 });
  });

  it('kneels under the aiming point, 0.72 of its size: at the centre of the Rest_Zone it lies from y 65.8 to 80.8', () => {
    const zone = restZone(160);
    const body = planchetteRect(centre(zone), true);
    expect(body.y).toBeCloseTo(65.808, 6);
    expect(body.y + body.h).toBeCloseTo(80.784, 6);
    expect(body.w).toBeCloseTo(15.6 * 0.72, 6);
    expect(body.x + body.w / 2).toBeCloseTo(80, 6);
  });

  it('over any point and any rectangle: it touches when both axes are within the gap, and only then', () => {
    fc.assert(
      fc.property(pointArb, rectArb, fc.boolean(), (pointer, rect, resting) => {
        const body = planchetteRect(pointer, resting);
        const gapX = intervalGap(body.x, body.x + body.w, rect.x, rect.x + rect.w);
        const gapY = intervalGap(body.y, body.y + body.h, rect.y, rect.y + rect.h);
        expect(planchetteTouches(pointer, resting, rect)).toBe(gapX <= PLANCHETTE_QUIET_GAP_UNITS && gapY <= PLANCHETTE_QUIET_GAP_UNITS);
      }),
      { numRuns: 2000 },
    );
  });

  it('thins one unit before its body reaches the words', () => {
    const column: Rect = { x: 100, y: 0, w: 20, h: 100 };        // words to the right, on every row
    const standingToward = (x: number): boolean => planchetteTouches({ x, y: 50 }, false, column);
    // Standing, the body's right edge is 7.8 from the aiming point: it touches once that edge is within 1 of x 100.
    expect(standingToward(100 - 7.8 - PLANCHETTE_QUIET_GAP_UNITS - 0.0005)).toBe(false);
    expect(standingToward(100 - 7.8 - PLANCHETTE_QUIET_GAP_UNITS + 0.0005)).toBe(true);
    const row: Rect = { x: 0, y: 80, w: 160, h: 12 };             // words below, on every column
    // Standing, the body's bottom edge is 10.4 under the aiming point.
    const standingAbove = (y: number): boolean => planchetteTouches({ x: 80, y }, false, row);
    expect(standingAbove(80 - 10.4 - PLANCHETTE_QUIET_GAP_UNITS - 0.0005)).toBe(false);
    expect(standingAbove(80 - 10.4 - PLANCHETTE_QUIET_GAP_UNITS + 0.0005)).toBe(true);
    // Kneeling, its bottom is 30.784 under the aiming point: 0.76 and 0.72 of the height.
    const kneelingAbove = (y: number): boolean => planchetteTouches({ x: 80, y }, true, row);
    expect(kneelingAbove(80 - 30.784 - PLANCHETTE_QUIET_GAP_UNITS - 0.0005)).toBe(false);
    expect(kneelingAbove(80 - 30.784 - PLANCHETTE_QUIET_GAP_UNITS + 0.0005)).toBe(true);
  });
});

describe('The planchette\'s light', () => {
  const clock: Rect = { x: 54, y: 0.2, w: 89, h: 7.6 };            // the day and the time, as at 1366 by 768
  const strip = messageStripRect(160, 'steady');
  const line = spellingLineRect(160);
  const zone = restZone(160);
  const light = (pointer: Point, over: Partial<PlanchetteLight> = {}): number =>
    planchetteFade({ pointer, resting: false, held: false, band: [], words: [], ...over });

  it('is whole when nothing it could stand on is on the screen', () => {
    expect(light({ x: 20, y: 60 })).toBe(1);
    expect(light({ x: 20, y: 5 }, { band: [clock] })).toBe(1);       // beside the clock, under the old rule's whole zone
  });

  it('is a quarter over the doorway band\'s words, and a sixth over the bottom band\'s, wherever they are', () => {
    expect(light(centre(clock), { band: [clock] })).toBe(0.25);
    expect(light({ x: 20, y: 60 }, { band: [clock] })).toBe(1);
    expect(light(centre(strip), { words: [strip, line] })).toBe(0.15);
    expect(light({ x: 20, y: 60 }, { words: [strip, line] })).toBe(1);
    expect(light({ x: 20, y: 60 }, { held: true, words: [strip] })).toBe(0.3);
    expect(light(centre(strip), { held: true, words: [strip] })).toBe(0.15);
  });

  it('kneeling at rest on the words, it is at 0.15; with nothing under it, it kneels at its light', () => {
    const at = centre(zone);
    expect(light(at, { resting: true, words: [line] })).toBe(0.15);
    expect(light(at, { resting: true, words: [strip] })).toBe(0.15);
    expect(light(at, { resting: true, words: [messageStripRect(160, 'swell')] })).toBe(0.15);
    expect(light(at, { resting: true })).toBe(1);
    expect(light(at, { resting: true, held: true })).toBe(0.3);
  });

  it('kneeling on the wake-up card, under the face on a simulated patient\'s first screen, it is at 0.15 there too', () => {
    const card: Rect = { x: 18, y: 66, w: 124, h: 32 };            // the card's words at 1366 by 768
    expect(light(centre(zone), { resting: true, words: [card] })).toBe(0.15);
    expect(light({ x: 30, y: 40 }, { resting: false, words: [card] })).toBe(1);   // standing well above the card, at its light
  });

  it('over any point, any words and any state, the light is one of the four, and each thinning comes exactly when the body touches its words', () => {
    fc.assert(
      fc.property(pointArb, fc.array(rectArb, { maxLength: 6 }), fc.array(rectArb, { maxLength: 6 }), fc.boolean(), fc.boolean(),
        (pointer, band, words, resting, held) => {
          const fade = planchetteFade({ pointer, resting, held, band, words });
          expect([0.25, 0.15, 0.3, 1]).toContain(fade);
          const onBand = band.some((rect) => planchetteTouches(pointer, resting, rect));
          const onWords = words.some((rect) => planchetteTouches(pointer, resting, rect));
          expect(fade).toBe(onBand ? 0.25 : onWords ? 0.15 : held ? 0.3 : 1);
        }),
      { numRuns: 2000 },
    );
  });

  // The finding, on the real layout: with the spelling line and a sentence on the screen, every letter and
  // every Target has the light it has without them, where before the planchette was at 0.15 from the first sentence on.
  it('changes nothing on any Target of any Level that the spelling line and a steady sentence are shown, at any board width', () => {
    for (let W = 160; W <= 240; W += 2.5) {
      const words: Rect[] = [messageStripRect(W, 'steady'), spellingLineRect(W)];
      for (const [level, page] of [[1, 1], [2, 1], [2, 2], [3, 1]] as const) {
        for (const id of shownTargetIds(level, page)) {
          const pointer = centre(targetRect(id, W));
          expect(planchetteFade({ pointer, resting: false, held: false, band: [], words }), `${id} at width ${W}`).toBe(1);
        }
      }
    }
  });

  it('keeps its whole light on CALL and CAN\'T BREATHE, whose corners never reach the day and the time, at any board width', () => {
    for (let W = 160; W <= 240; W += 2.5) {
      const band: Rect[] = [{ x: 54, y: 0.2, w: 89, h: 7.6 }, nurseHandleRect(W), careControlRect(W)];
      for (const id of ['call', 'cant-breathe'] as const) {
        expect(planchetteFade({ pointer: centre(targetRect(id, W)), resting: false, held: false, band, words: [] }), `${id} at width ${W}`).toBe(1);
      }
    }
  });

  it('and goes faint only where its body meets the swollen strip of the first eight seconds', () => {
    const W = 177.9;                                              // 1366 by 768
    const swell = messageStripRect(W, 'swell');
    const quiet = shownTargetIds(3, 1).filter((id) => planchetteFade({ pointer: centre(targetRect(id, W)), resting: false, held: false, band: [], words: [swell] }) === 0.15);
    expect(quiet).toEqual(quiet.filter((id) => planchetteTouches(centre(targetRect(id, W)), false, swell)));
    expect(quiet).not.toContain('letter-k');                      // the left column's edge keeps its light
    expect(quiet.length).toBeGreaterThan(0);                      // and a row beside the swell does not
  });
});
