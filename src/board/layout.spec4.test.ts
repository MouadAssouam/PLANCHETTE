// Geometry property tests for Spec 4 layouts (NGT-2 WAKE target + Level 3 Completion_Strip; blocker 3, item 9).
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Rect } from '../selection/types.ts';
import {
  cameraSignRect,
  level3CompletionTargets,
  messageStripRect,
  rectsForLevel,
  restZone,
  spellingLineRect,
  wakeTargetRect,
} from './layout.ts';

function rectGap(a: Rect, b: Rect): number {
  const dx = Math.max(0, b.x - (a.x + a.w), a.x - (b.x + b.w));
  const dy = Math.max(0, b.y - (a.y + a.h), a.y - (b.y + b.h));
  return Math.max(dx, dy);
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

const widthArb = fc.double({ min: 160, max: 240, noNaN: true });

describe('Spec 4 layout invariants (NGT-2, SAF-1, SAF-4, SAF-7, LAY-1, blocker 3)', () => {
  it('NGT-2, SAF-7: WAKE sits well above Rest_Zone (>= 8 units gap), centred horizontally, and clear of the drop zone', () => {
    fc.assert(
      fc.property(widthArb, (W) => {
        const wake = wakeTargetRect(W);
        const rest = restZone(W);
        const dropZone: Rect = { x: rest.x, y: rest.y + rest.h, w: rest.w, h: 100 - (rest.y + rest.h) };
        expect(wake.y + wake.h).toBeLessThanOrEqual(rest.y - 8);
        expect(overlaps(wake, dropZone)).toBe(false);
        expect(Math.abs((wake.x + wake.w / 2) - W / 2)).toBeLessThan(1e-6);
      }),
      { numRuns: 100 },
    );
  });

  it('blocker 3, LAY-1: the Level 3 Completion_Strip slot clears ALL 29 Level 3 keys, REST, drop zone, Spelling_Line, Camera on, and steady strip with >= 2 gaps', () => {
    fc.assert(
      fc.property(widthArb, (W) => {
        const rest = restZone(W);
        const dropZone: Rect = { x: rest.x, y: rest.y + rest.h, w: rest.w, h: 100 - (rest.y + rest.h) };
        const sign = cameraSignRect(W);
        const strip = messageStripRect(W, 'steady');
        const spelling = spellingLineRect(W);
        const l3 = rectsForLevel(3, W);
        // One slot (spec candlelight-costume, CND-1): the letters in reading order leave one legal wide space.
        const suggestions = level3CompletionTargets(['WATER', 'BREATHE'], W);
        expect(suggestions).toHaveLength(1);

        for (const s of suggestions) {
          expect(s.rect.x).toBeGreaterThanOrEqual(0);
          expect(s.rect.x + s.rect.w).toBeLessThanOrEqual(W + 1e-6);
          expect(s.rect.y + s.rect.h).toBeLessThanOrEqual(100 + 1e-6);
          expect(rectGap(s.rect, rest), `${s.id} vs rest`).toBeGreaterThanOrEqual(2 - 1e-6);
          expect(overlaps(s.rect, dropZone), `${s.id} in drop zone`).toBe(false);
          expect(overlaps(s.rect, sign), `${s.id} under Camera on`).toBe(false);
          expect(overlaps(s.rect, strip), `${s.id} under steady strip`).toBe(false);
          expect(overlaps(s.rect, spelling), `${s.id} under spelling line`).toBe(false);
          for (const { id, rect } of l3) {
            expect(rectGap(s.rect, rect), `${s.id} vs ${id}`).toBeGreaterThanOrEqual(2 - 1e-6);
          }
        }
      }),
      { numRuns: 100 },
    );
  });
});
