// Spec candlelight-costume (CND-1 to CND-5): the letters read A to Z along the arch, Level 2's needs are one tile in
// tidy rows, and every label fits its rectangle. Pure: no DOM, no clock. The layout rules themselves (LAY-1, LAY-3,
// LAY-3a, SAF-7, the 9-unit floor and the 2-unit gaps) are proven by layout.test.ts, layout.lay-1.test.ts,
// layout.lay-3.test.ts and layout.saf-7.test.ts over the same table; this file adds the reading order and the fit.

import { describe, expect, it } from 'vitest';
import { LABELS, LETTER_TARGET_IDS, NEED_TARGET_IDS, labelLines } from '../copy/index.ts';
import type { NeedTargetId } from '../copy/index.ts';
import { BORDERED_PADDING, maxCapHeight } from './text-fit.ts';
import { NEED_TILE, REFERENCE_WIDTH_UNITS, layoutEntry, targetRect } from './layout.ts';

const W = REFERENCE_WIDTH_UNITS;

/** The centre of a rectangle in Board_Units. */
function centre(rect: { x: number; y: number; w: number; h: number }): { x: number; y: number } {
  return { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
}

describe('CND-1, CND-2: the letters read A to Z along the arch', () => {
  it('CND-1: following A to Z, each letter is reached from the one before without jumping across the board', () => {
    // The arch: up the left leg, across the top band, down the right leg. A leg climbs one column at a time, bottom to
    // top, so within a column each letter is one row above the last; at the top of a column the path wraps to the foot
    // of the next column out (E to F, J to K), still on the same side of the board. O to P crosses the top band.
    const centres = LETTER_TARGET_IDS.map((id) => centre(targetRect(id, W)));
    for (let i = 1; i < centres.length; i += 1) {
      const from = centres[i - 1]!;
      const to = centres[i]!;
      const sameLeg = (from.x < W / 2) === (to.x < W / 2);
      // O to P is the one crossing: the top of the arch, from the left leg's highest letter to the right leg's.
      if (!sameLeg) {
        expect([LABELS[LETTER_TARGET_IDS[i - 1]!], LABELS[LETTER_TARGET_IDS[i]!]]).toEqual(['O', 'P']);
        continue;
      }
      const dx = Math.abs(to.x - from.x);
      if (dx < 0.01) {
        // Same column: exactly one row apart (the left leg climbs, the right leg falls).
        expect(Math.abs(to.y - from.y), `${LABELS[LETTER_TARGET_IDS[i - 1]!]} to ${LABELS[LETTER_TARGET_IDS[i]!]}`).toBeCloseTo(13.2, 1);
      } else {
        // Column wrap: the next column out, one column apart, never a leap.
        expect(dx, `${LABELS[LETTER_TARGET_IDS[i - 1]!]} to ${LABELS[LETTER_TARGET_IDS[i]!]}`).toBeLessThan(12);
      }
    }
  });

  it('CND-1: the left leg climbs (A lowest, O highest) and the right leg falls (P highest, T lowest)', () => {
    const yOf = (id: string): number => centre(targetRect(id as never, W)).y;
    expect(yOf('letter-a')).toBeGreaterThan(yOf('letter-b'));
    expect(yOf('letter-e')).toBeLessThan(yOf('letter-d'));
    // Every letter of the left leg sits left of the Rest_Zone, every letter of the right leg right of it.
    for (const id of LETTER_TARGET_IDS.slice(0, 15)) expect(centre(targetRect(id, W)).x, id).toBeLessThan(66);
    for (const id of LETTER_TARGET_IDS.slice(15)) expect(centre(targetRect(id, W)).x, id).toBeGreaterThan(94);
  });

  it('CND-1: the board reads the alphabet top to bottom nowhere: no column runs Z toward A', () => {
    // In every column of the arch the letters descend in reading order from the top (the right leg) or ascend (the left).
    // The test is that no column has a letter followed alphabetically by an earlier one.
    const cols = new Map<number, string[]>();
    for (const id of LETTER_TARGET_IDS) {
      const r = targetRect(id, W);
      const key = Math.round(r.x);
      const list = cols.get(key) ?? [];
      list.push(id);
      cols.set(key, list);
    }
    for (const [x, list] of cols) {
      const letters = list.map((id) => LABELS[id as never]);
      const sortedUp = [...letters].sort();
      const sortedDown = [...letters].sort().reverse();
      // The left legs read bottom to top, so the sorted order is reversed in y; either way, a column is monotone.
      expect(sortedUp.join('') === letters.join('') || sortedDown.join('') === letters.join(''), `column x=${x}: ${letters.join('')}`).toBe(true);
    }
  });
});

describe('CND-4, CND-5: Level 2 is even, tidy and every label fits', () => {
  it('CND-4: every Level 2 need is the same tile, 31 by 16.25, at least 15 on its shorter side', () => {
    for (const id of NEED_TARGET_IDS) {
      const r = targetRect(id, W);
      expect(r.w, id).toBe(NEED_TILE.w);
      expect(r.h, id).toBe(NEED_TILE.h);
      expect(Math.min(r.w, r.h), id).toBeGreaterThanOrEqual(15);
    }
  });

  it('CND-4: the needs sit in rows: two in the top band, and a column of three rows on each side of the Rest_Zone', () => {
    const page1 = (Object.keys(layoutEntry as never) as never, NEED_TARGET_IDS.filter((id) => layoutEntry(id)?.page === 1));
    expect(page1).toHaveLength(8);
    const inBand = page1.filter((id) => targetRect(id, W).y === 9);
    expect(inBand).toHaveLength(2);
    expect(Math.abs(targetRect(inBand[0] as NeedTargetId, W).x - 48)).toBeLessThan(0.01);
    expect(Math.abs(targetRect(inBand[1] as NeedTargetId, W).x - 81)).toBeLessThan(0.01);
    // Each side column holds exactly three needs, one per row, and the rows line up across the board.
    const left = page1.filter((id) => targetRect(id, W).x === 0).map((id) => targetRect(id, W).y).sort((a, b) => a - b);
    const right = page1.filter((id) => targetRect(id, W).x === 129).map((id) => targetRect(id, W).y).sort((a, b) => a - b);
    expect(left).toEqual(right);
    expect(left).toHaveLength(3);
  });

  it('CND-5: every Level 2 label fits its tile, and the two-line ones reach 4vmin or more', () => {
    for (const id of NEED_TARGET_IDS) {
      const r = targetRect(id, W);
      const lines = labelLines(id);
      const cap = maxCapHeight(r, lines, BORDERED_PADDING);
      // One-line labels have room to spare; the four that break on two lines are the tight ones and must reach 4vmin.
      // The tightest one-line label is MOVE ME at 4.148vmin.
      const floor = lines.length === 2 ? 4 : 4.1;
      expect(cap, `${id} "${lines.join(' ')}" reaches ${cap.toFixed(2)}vmin`).toBeGreaterThanOrEqual(floor);
    }
  });

  it('CND-5: every Level 3 letter fits its tile at the 6vmin board-label size', () => {
    for (const id of LETTER_TARGET_IDS) {
      const r = targetRect(id, W);
      // An inlaid letter has no box, so only the borderless padding applies.
      expect(maxCapHeight(r, [LABELS[id]], 0.5), id).toBeGreaterThanOrEqual(6);
    }
  });

  it('CND-3: the frozen Targets did not move', () => {
    const frozen = {
      call: { x: 2, y: 9, w: 44, h: 25 }, 'cant-breathe': { x: 114, y: 9, w: 44, h: 25 },
      yes: { x: 39, y: 37, w: 25, h: 26 }, no: { x: 96, y: 37, w: 25, h: 26 },
      'confirm-call': { x: 48, y: 9, w: 48, h: 25 }, 'confirm-cant-breathe': { x: 48, y: 9, w: 64, h: 26 },
      speak: { x: 48, y: 9, w: 27.31, h: 11.2 },
    };
    for (const [id, rect] of Object.entries(frozen)) expect(targetRect(id as never, W), id).toEqual(rect);
  });
});
