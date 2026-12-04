// Feature: first-slice, Property 15: LAY-3a more-used tiers sit closer, and nothing sits in the rest zone
//
// LAY-3 (safety.md) and Requirements 1.6, 1.8, 1.9, 3.5: on every Level, a more-used Usage_Tier never sits
// farther from the Rest_Zone's centre than a less-used one, YES and NO (tier 1) are the closest tiered
// Targets, and every Target -- tiered or not -- keeps a gap of at least 2% of the Shorter_Side (2 Board_Units
// at the reference width) from the Rest_Zone.
//
// Requirement 1.9 was amended at task 5.1 for Level 2's two pages (layout-candidates.md, "Requirement change
// -- paging"): tier order is read per page, and MORE/BACK carry no Usage_Tier, so they are never compared.
// This test follows that: Level 2 is checked once per page (via shownTargetIds(2, page)), and every id whose
// `tier` is null (CALL, CAN'T BREATHE, both Confirm_Targets, MORE, BACK) is excluded from the ordering and
// nearest-target checks. They are still included in the gap-from-the-Rest_Zone check, because Requirement 1.6
// covers every Target *and* every Confirm_Target. The Confirm_Targets are added explicitly below because
// shownTargetIds never includes them (a Confirm_Target is shown only during a Confirm_Offer, Requirement 10.2),
// but each owns one Level-independent rectangle (Requirement 1.2).
//
// Centre distance does not depend on the Board width: atWidth() in layout.ts shifts a reference rectangle by
// the same (W - 160) / 2 as the Rest_Zone's own centre. All three required viewports are still generated and
// checked independently, so a future change to `atWidth` that breaks that invariance is still caught here.
//
// fast-check runs 200 times over the finite domain (level, Level-2 page, viewport) and prints the seed on
// failure (tech.md). Pure: no DOM, no clock. Imports only src/board/layout.ts and src/selection/types.ts, as
// tasks.md requires.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Level, Rect } from '../selection/types.ts';
import {
  boardWidthUnits,
  layoutEntry,
  restZone,
  shownTargetIds,
  targetRect,
  type Level2Page,
  type UsageTier,
} from './layout.ts';

type TargetIdLike = Parameters<typeof targetRect>[0];

const VIEWPORTS = [
  { name: '1280x800', widthUnits: boardWidthUnits(1280, 800) },
  { name: '1366x768', widthUnits: boardWidthUnits(1366, 768) },
  { name: '1920x1080', widthUnits: boardWidthUnits(1920, 1080) },
];

const LEVELS: readonly Level[] = [1, 2, 3];
// Read for Level 2 only; shownTargetIds(1 | 3, page) ignores the page argument (layout.ts, shownTargetIds).
const PAGES: readonly Level2Page[] = [1, 2];
// The two Confirm_Targets (Requirement 10.1). Never shown by shownTargetIds, so listed here explicitly.
const CONFIRM_IDS: readonly TargetIdLike[] = ['confirm-call', 'confirm-cant-breathe'];

const GAP_FLOOR_UNITS = 2; // Requirement 1.6, 3.5: >= 2% of the Shorter_Side
const EPS = 1e-6;

function centre(rect: Rect): { x: number; y: number } {
  return { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
}

function distance(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** True while `a` and `b` overlap by more than a sliver; rectangles that only touch at an edge do not. */
function overlaps(a: Rect, b: Rect, eps = 1e-9): boolean {
  return a.x < b.x + b.w - eps && b.x < a.x + a.w - eps && a.y < b.y + b.h - eps && b.y < a.y + a.h - eps;
}

/** `rect` grown by `margin` on every side, so "no overlap with the grown rect" means "a gap of at least margin". */
function expand(rect: Rect, margin: number): Rect {
  return { x: rect.x - margin, y: rect.y - margin, w: rect.w + 2 * margin, h: rect.h + 2 * margin };
}

function tierOf(id: TargetIdLike): UsageTier {
  const entry = layoutEntry(id);
  if (entry === undefined) throw new Error(`layout.lay-3.test: no Layout_Table entry for ${id}`);
  return entry.tier;
}

type TieredTarget = { readonly id: TargetIdLike; readonly tier: 1 | 2 | 3; readonly dist: number };

/** The shown, tiered targets at a Level/page, with their centre distance to the Rest_Zone's centre. */
function tieredTargets(level: Level, page: Level2Page, widthUnits: number, rzCentre: { x: number; y: number }): TieredTarget[] {
  const tiered: TieredTarget[] = [];
  for (const id of shownTargetIds(level, page)) {
    const tier = tierOf(id);
    if (tier === null) continue;
    const dist = distance(centre(targetRect(id, widthUnits)), rzCentre);
    tiered.push({ id, tier, dist });
  }
  return tiered;
}

describe('Property 15: LAY-3a - more-used tiers sit closer, and nothing sits in the rest zone', () => {
  it('LAY-3a: every Target and Confirm_Target keeps a 2-unit gap from the Rest_Zone, at every Level and viewport', () => {
    fc.assert(
      fc.property(fc.constantFrom(...LEVELS), fc.constantFrom(...PAGES), fc.constantFrom(...VIEWPORTS), (level, page, viewport) => {
        const rz = restZone(viewport.widthUnits);
        const grown = expand(rz, GAP_FLOOR_UNITS);
        const ids: readonly TargetIdLike[] = [...shownTargetIds(level, page), ...CONFIRM_IDS];
        for (const id of ids) {
          const rect = targetRect(id, viewport.widthUnits);
          expect(overlaps(rect, grown), `${id} at Level ${level} page ${page}, ${viewport.name}`).toBe(false);
        }
      }),
      { numRuns: 200 },
    );
  });

  it('LAY-3a: a more-used Usage_Tier is never farther from the Rest_Zone centre than a less-used one, per Level (per page on Level 2)', () => {
    fc.assert(
      fc.property(fc.constantFrom(...LEVELS), fc.constantFrom(...PAGES), fc.constantFrom(...VIEWPORTS), (level, page, viewport) => {
        const rzCentre = centre(restZone(viewport.widthUnits));
        const tiered = tieredTargets(level, page, viewport.widthUnits, rzCentre);
        const tiersPresent = [...new Set(tiered.map((t) => t.tier))].sort((a, b) => a - b);
        for (let i = 0; i < tiersPresent.length - 1; i++) {
          const curTier = tiersPresent[i];
          const nextTier = tiersPresent[i + 1];
          const curMax = Math.max(...tiered.filter((t) => t.tier === curTier).map((t) => t.dist));
          const nextMin = Math.min(...tiered.filter((t) => t.tier === nextTier).map((t) => t.dist));
          expect(
            curMax,
            `Level ${level} page ${page}, ${viewport.name}: tier ${curTier} farthest (${curMax.toFixed(2)}) vs tier ${nextTier} nearest (${nextMin.toFixed(2)})`,
          ).toBeLessThanOrEqual(nextMin + EPS);
        }
      }),
      { numRuns: 200 },
    );
  });

  it('LAY-3a: YES and NO are the nearest tiered Targets to the Rest_Zone centre, on every Level', () => {
    fc.assert(
      fc.property(fc.constantFrom(...LEVELS), fc.constantFrom(...PAGES), fc.constantFrom(...VIEWPORTS), (level, page, viewport) => {
        const rzCentre = centre(restZone(viewport.widthUnits));
        const tiered = tieredTargets(level, page, viewport.widthUnits, rzCentre);
        const minDist = Math.min(...tiered.map((t) => t.dist));
        const yesNo = tiered.filter((t) => t.id === 'yes' || t.id === 'no');
        expect(yesNo.length, `Level ${level} page ${page}, ${viewport.name}: YES and NO are shown and tiered`).toBe(2);
        for (const t of yesNo) {
          expect(
            t.dist,
            `Level ${level} page ${page}, ${viewport.name}: ${t.id} (${t.dist.toFixed(2)}) vs the nearest tiered Target (${minDist.toFixed(2)})`,
          ).toBeLessThanOrEqual(minDist + EPS);
        }
      }),
      { numRuns: 200 },
    );
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Regression test for the counterexample fast-check found (docs/evidence/counterexamples.md, row LAY-3a).
// Failing seeds from the first red run of the two Level-tier properties above: -549715819 (tier-order property,
// shrunk to Level 3, page 1, 1280x800) and 1120650571 (YES/NO property, same shrunk input). The shrunk input
// was the same each time: Level 3 at 1280x800; the viewport and page did not change the result.
// Cause: on Level 3 the tier-2 keys letter-a, letter-b, delete (and SPACE, which sat at 28.80, close to the
// floor) were nearer the Rest_Zone centre than YES/NO (28.50, tier 1), so they broke Requirement 1.9. Fix: the
// Level 3 tile table in layout.ts (task 5.5) moves those keys.
// ---------------------------------------------------------------------------------------------------------------

describe('Property 15: LAY-3a - regression for seeds -549715819 and 1120650571 (Level 3, tier-2 keys)', () => {
  it('LAY-3a regression: on Level 3, letter-a, letter-b, delete and space sit no nearer the Rest_Zone centre than YES and NO, at every viewport', () => {
    for (const viewport of VIEWPORTS) {
      const rzCentre = centre(restZone(viewport.widthUnits));
      const yesDist = distance(centre(targetRect('yes', viewport.widthUnits)), rzCentre);
      const noDist = distance(centre(targetRect('no', viewport.widthUnits)), rzCentre);
      expect(Math.abs(yesDist - noDist), `${viewport.name}: YES and NO are equidistant`).toBeLessThan(EPS);
      for (const id of ['letter-a', 'letter-b', 'delete', 'space'] as const) {
        const dist = distance(centre(targetRect(id, viewport.widthUnits)), rzCentre);
        expect(dist, `${id} at ${viewport.name} (Requirement 1.9, tier 2 vs YES/NO tier 1)`).toBeGreaterThanOrEqual(yesDist - EPS);
      }
    }
  });
});
