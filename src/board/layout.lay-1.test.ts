// Feature: first-slice, Property 13: LAY-1a a target keeps one rectangle across levels and skins
// **Validates: Requirements 1.2, 1.4, 16.2**
//
// Requirement 1.2: the Layout_Table gives each Target exactly one rectangle, and takes no Level and no Skin as
// input when it returns that rectangle. Requirement 1.4: when the Level or the Skin changes, the Board keeps
// every Target that is shown before and after the change at the same on-screen rectangle, within 1 CSS px.
// Requirement 16.2: the Skins change only colour tokens and CSS, and leave every Target, Confirm_Target,
// Rest_Zone and text rectangle the same.
//
// Skins (src/skins/, task 14) do not exist yet in this codebase state, so "across Skins" cannot be tested by
// driving a real Skin-aware renderer. src/board/layout.ts (task 5.1, Candidate B) already settles the question
// Requirement 1.2 asks before that: targetRect, confirmRect, restZone and every other rectangle getter in that
// file take an id (and, for rectsForLevel/shownTargetIds, a Level, because listing what a Level shows is their
// declared job) and the Board width only -- never a Skin. This file proves that in two independent ways, so a
// Skin parameter added later (by task 14, or by a careless edit before it) cannot slip in unnoticed:
//
//   1. A static scan of layout.ts's own exported function signatures, read as raw text with Vite's `?raw`
//      import (the same technique src/safety-hook.test.ts and src/copy/copy.lng-1.test.ts use), asserts that no
//      parameter list contains the word "skin", and pins the exact parameter lists of targetRect, confirmRect
//      and restZone so none of them grows a Level parameter either.
//   2. A compile-time check: calling targetRect, confirmRect, restZone, shownTargetIds or rectsForLevel with one
//      extra argument is marked `@ts-expect-error`. `npm run typecheck` (part of `npm run check:task`) fails if
//      TypeScript ever stops rejecting that extra argument -- i.e. the day a Skin parameter is actually added.
//
// The other half of the property -- "a target keeps one rectangle across Levels" -- is real and tested
// directly. Level 2 is paged (task 5.1, Candidate B), so an id such as MOUTH DRY shows on one page and GLASSES
// on the other, and MORE/BACK show on both. For every id `shownTargetIds` returns, on every Level (and, at
// Level 2, every page) that shows it, this file checks that `targetRect(id, width)` is the one rectangle
// `rectsForLevel` reports for every one of those occurrences, that two calls return the same rectangle (the
// table is pure data, not a stateful lookup), and -- following the design's Property 13 generator exactly
// ("target ids and the level/skin pairs that show them") -- that passing a pretend Level or Skin as an extra
// argument changes nothing. The Confirm_Targets get the matching treatment for Level (Requirement 2.8: a
// Confirm_Offer survives a Level change because its rectangle never depended on the Level in the first place).
//
// Pure: no DOM, no clock. Imports copy/ (outside the one-way chain) and this folder's own layout.ts and
// selection/types.ts, so it stays inside the rule in tasks.md's "Rules for every task". fast-check runs 200
// times per property and prints the seed on failure (project rule).

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Level, Rect } from '../selection/types.ts';
import { TARGET_IDS, URGENT_TARGET_IDS, type TargetId, type UrgentTargetId } from '../copy/index.ts';
import {
  boardWidthUnits,
  confirmRect,
  layoutEntry,
  rectsForLevel,
  restZone,
  shownTargetIds,
  targetRect,
  type Level2Page,
} from './layout.ts';
import layoutSource from './layout.ts?raw';

// ---------------------------------------------------------------------------------------------------------------
// The three required viewports (accessibility.md "Target size", Requirement 3.6), and Board_Units -> CSS px, so
// the property can be checked literally "within 1 CSS px", not only as exact equality of Board_Units.
// ---------------------------------------------------------------------------------------------------------------

const VIEWPORTS: readonly { name: string; widthPx: number; heightPx: number }[] = [
  { name: '1280x800', widthPx: 1280, heightPx: 800 },
  { name: '1366x768', widthPx: 1366, heightPx: 768 },
  { name: '1920x1080', widthPx: 1920, heightPx: 1080 },
];

/** Board_Units to CSS px at a viewport: 1 Board_Unit = 1% of the Shorter_Side (layout.ts's header comment). */
function toCssPx(rect: Rect, widthPx: number, heightPx: number): Rect {
  const pxPerUnit = Math.min(widthPx, heightPx) / 100;
  return { x: rect.x * pxPerUnit, y: rect.y * pxPerUnit, w: rect.w * pxPerUnit, h: rect.h * pxPerUnit };
}

/** Requirement 1.4's tolerance: the same on-screen rectangle, within 1 CSS px, at a fixed viewport. */
function expectSameOnScreen(actual: Rect, expected: Rect, widthPx: number, heightPx: number): void {
  const a = toCssPx(actual, widthPx, heightPx);
  const e = toCssPx(expected, widthPx, heightPx);
  expect(Math.abs(a.x - e.x), 'x').toBeLessThanOrEqual(1);
  expect(Math.abs(a.y - e.y), 'y').toBeLessThanOrEqual(1);
  expect(Math.abs(a.w - e.w), 'w').toBeLessThanOrEqual(1);
  expect(Math.abs(a.h - e.h), 'h').toBeLessThanOrEqual(1);
}

// ---------------------------------------------------------------------------------------------------------------
// Every Level/page occurrence, and the union of ids `shownTargetIds` returns across all of them (the task's
// "all ids returned by shownTargetIds across every Level and, for Level 2, every page"). `page` is ignored by
// shownTargetIds outside Level 2, so 1 is a harmless placeholder for Levels 1 and 3.
// ---------------------------------------------------------------------------------------------------------------

const OCCURRENCES: readonly { level: Level; page: Level2Page }[] = [
  { level: 1, page: 1 },
  { level: 2, page: 1 },
  { level: 2, page: 2 },
  { level: 3, page: 1 },
];

function occurrencesShowing(id: TargetId): readonly { level: Level; page: Level2Page }[] {
  return OCCURRENCES.filter(({ level, page }) => shownTargetIds(level, page).includes(id));
}

const ALL_SHOWN_IDS: readonly TargetId[] = [
  ...new Set(OCCURRENCES.flatMap(({ level, page }) => shownTargetIds(level, page))),
];

const idArb = fc.constantFrom<TargetId>(...ALL_SHOWN_IDS);
const viewportArb = fc.constantFrom(...VIEWPORTS);
// Stand-ins for the "Level/Skin pairs" the design's Property 13 generator asks for: a pretend Level and a
// pretend Skin that a caller might try to pass as a third/fourth positional argument. JavaScript ignores extra
// positional arguments, so this is also exactly what the static scan and the @ts-expect-error block below
// prove at the type level: there is no parameter there to read in the first place.
const pretendLevelArb = fc.constantFrom<Level>(1, 2, 3);
const pretendSkinArb = fc.constantFrom('ward', 'candlelight');

describe('LAY-1a: every shown id keeps one rectangle across every Level and page that shows it', () => {
  it('LAY-1a: equals every Target id except the two Confirm_Targets (shownTargetIds excludes confirm-kind entries)', () => {
    const expected = new Set(TARGET_IDS.filter((id) => id !== 'confirm-call' && id !== 'confirm-cant-breathe'));
    expect(new Set(ALL_SHOWN_IDS)).toEqual(expected);
  });

  it('LAY-1a: MOUTH DRY shows only on Level 2 page 1, and GLASSES only on Level 2 page 2 (Requirement 2.3 as amended)', () => {
    expect(shownTargetIds(2, 1)).toContain('mouth-dry');
    expect(shownTargetIds(2, 2)).not.toContain('mouth-dry');
    expect(shownTargetIds(2, 2)).toContain('glasses');
    expect(shownTargetIds(2, 1)).not.toContain('glasses');
  });

  it('LAY-1a: MORE and BACK show on both Level 2 pages (task 5.1 decision: navigation controls, not needs)', () => {
    expect(shownTargetIds(2, 1)).toEqual(expect.arrayContaining(['more', 'back']));
    expect(shownTargetIds(2, 2)).toEqual(expect.arrayContaining(['more', 'back']));
  });

  it('LAY-1a: targetRect matches rectsForLevel on every occurrence of a shown id, twice over, at every viewport', () => {
    fc.assert(
      fc.property(idArb, viewportArb, (id, vp) => {
        const widthUnits = boardWidthUnits(vp.widthPx, vp.heightPx);
        const canonical = targetRect(id, widthUnits);

        // Stable across repeated calls: the table is pure data, not a stateful lookup (Requirement 1.2).
        expect(targetRect(id, widthUnits)).toEqual(canonical);
        expect(targetRect(id, widthUnits)).toEqual(canonical);

        // Shown somewhere, by construction of ALL_SHOWN_IDS.
        const showings = occurrencesShowing(id);
        expect(showings.length, id).toBeGreaterThan(0);

        // Across every Level/page combination where this id is shown, rectsForLevel reports the one rectangle
        // targetRect gives for it -- the literal "within 1 CSS px" of Requirement 1.4.
        for (const { level, page } of showings) {
          const fromLevel = rectsForLevel(level, widthUnits, page).find((entry) => entry.id === id);
          expect(fromLevel, `${id} at level ${level} page ${page}`).toBeDefined();
          if (fromLevel === undefined) continue;
          expectSameOnScreen(fromLevel.rect, canonical, vp.widthPx, vp.heightPx);
        }
      }),
      { numRuns: 200 },
    );
  });

  it('LAY-1a: targetRect ignores a pretend extra Level or Skin argument, for every Target id', () => {
    const targetRectWithExtras = targetRect as (...args: unknown[]) => Rect;
    fc.assert(
      fc.property(
        fc.constantFrom<TargetId>(...TARGET_IDS),
        viewportArb,
        pretendLevelArb,
        pretendSkinArb,
        (id, vp, pretendLevel, pretendSkin) => {
          const widthUnits = boardWidthUnits(vp.widthPx, vp.heightPx);
          const canonical = targetRect(id, widthUnits);
          expect(targetRectWithExtras(id, widthUnits, pretendLevel, pretendSkin)).toEqual(canonical);
          expect(targetRectWithExtras(id, widthUnits, pretendSkin, pretendLevel)).toEqual(canonical);
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe('LAY-1a: ids shown on more than one Level/page are exactly the fixed targets, MORE and BACK', () => {
  const idsShownMoreThanOnce = ALL_SHOWN_IDS.filter((id) => occurrencesShowing(id).length > 1);

  it('LAY-1a: is exactly {yes, no, call, cant-breathe, more, back}', () => {
    expect(new Set(idsShownMoreThanOnce)).toEqual(new Set(['yes', 'no', 'call', 'cant-breathe', 'more', 'back']));
  });

  it.each(VIEWPORTS.map((vp) => [vp.name, vp.widthPx, vp.heightPx] as const))(
    'LAY-1a: at %s, every one of those rectangles is identical across every occurrence',
    (_name, widthPx, heightPx) => {
      const widthUnits = boardWidthUnits(widthPx, heightPx);
      for (const id of idsShownMoreThanOnce) {
        const canonical = targetRect(id, widthUnits);
        for (const { level, page } of occurrencesShowing(id)) {
          const fromLevel = rectsForLevel(level, widthUnits, page).find((entry) => entry.id === id);
          expect(fromLevel, `${id} at level ${level} page ${page}`).toBeDefined();
          if (fromLevel === undefined) continue;
          expect(fromLevel.rect).toEqual(canonical);
        }
      }
    },
  );
});

describe('LAY-1a: the Confirm_Targets keep one rectangle regardless of Level or Skin (Requirement 2.8)', () => {
  it('LAY-1a: confirm-call and confirm-cant-breathe are associated with every Level in the table', () => {
    expect(layoutEntry('confirm-call')?.levels).toEqual(expect.arrayContaining([1, 2, 3]));
    expect(layoutEntry('confirm-cant-breathe')?.levels).toEqual(expect.arrayContaining([1, 2, 3]));
  });

  it('LAY-1a: confirmRect ignores a pretend extra Level or Skin argument, at every viewport', () => {
    const confirmRectWithExtras = confirmRect as (...args: unknown[]) => Rect;
    fc.assert(
      fc.property(
        fc.constantFrom<UrgentTargetId>(...URGENT_TARGET_IDS),
        viewportArb,
        pretendLevelArb,
        pretendSkinArb,
        (urgent, vp, pretendLevel, pretendSkin) => {
          const widthUnits = boardWidthUnits(vp.widthPx, vp.heightPx);
          const canonical = confirmRect(urgent, widthUnits);
          expect(confirmRectWithExtras(urgent, widthUnits, pretendLevel, pretendSkin)).toEqual(canonical);
          expect(confirmRectWithExtras(urgent, widthUnits, pretendSkin, pretendLevel)).toEqual(canonical);
          // One source of truth: the same rectangle the Target lookup gives for its own Confirm_Target id.
          const asTarget = targetRect(urgent === 'call' ? 'confirm-call' : 'confirm-cant-breathe', widthUnits);
          expect(canonical).toEqual(asTarget);
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe('LAY-1a: restZone ignores a pretend extra Level or Skin argument', () => {
  it('LAY-1a: restZone(width) is stable across repeated calls and unchanged by a pretend extra argument', () => {
    const restZoneWithExtras = restZone as (...args: unknown[]) => Rect;
    fc.assert(
      fc.property(viewportArb, pretendLevelArb, pretendSkinArb, (vp, pretendLevel, pretendSkin) => {
        const widthUnits = boardWidthUnits(vp.widthPx, vp.heightPx);
        const canonical = restZone(widthUnits);
        expect(restZone(widthUnits)).toEqual(canonical);
        expect(restZoneWithExtras(widthUnits, pretendLevel, pretendSkin)).toEqual(canonical);
      }),
      { numRuns: 200 },
    );
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The static half of Requirement 1.2: no exported rectangle getter in layout.ts has a Skin parameter, and
// targetRect/confirmRect/restZone keep exactly their current, Level-free parameter lists. A raw-text scan, the
// same technique src/safety-hook.test.ts and src/copy/copy.lng-1.test.ts use to read a file as plain text.
// ---------------------------------------------------------------------------------------------------------------

type ExportedSignature = { name: string; params: string };

/** Every `export function name(params)` signature in `source`, params exactly as written (may span lines). */
function exportedFunctionSignatures(source: string): readonly ExportedSignature[] {
  const pattern = /export function (\w+)\s*\(([^)]*)\)/g;
  return [...source.matchAll(pattern)].map((match) => ({ name: match[1] ?? '', params: match[2] ?? '' }));
}

const EXPORTED_SIGNATURES = exportedFunctionSignatures(layoutSource);

describe('LAY-1a: the static scan reaches layout.ts and its exported functions', () => {
  it('LAY-1a: finds the source text and at least the rectangle getters this property relies on', () => {
    expect(layoutSource.length).toBeGreaterThan(0);
    expect(layoutSource).toContain('export function targetRect');
    const names = EXPORTED_SIGNATURES.map((signature) => signature.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'targetRect', 'confirmRect', 'restZone', 'rectsForLevel', 'shownTargetIds', 'boardWidthUnits', 'layoutEntry',
      ]),
    );
  });

  it.each(EXPORTED_SIGNATURES.map((signature) => [signature.name, signature.params] as const))(
    'LAY-1a: %s takes no Skin parameter',
    (name, params) => {
      expect(/skin/i.test(params), `${name}(${params})`).toBe(false);
    },
  );

  it('LAY-1a: targetRect, confirmRect and restZone take only an id (or an Urgent_Target id) and the Board width -- no Level', () => {
    const paramsOf = (name: string) =>
      EXPORTED_SIGNATURES.find((signature) => signature.name === name)?.params.replace(/\s+/g, '');
    expect(paramsOf('targetRect')).toBe('id:TargetId,widthUnits:number');
    expect(paramsOf('confirmRect')).toBe('urgent:UrgentTargetId,widthUnits:number');
    expect(paramsOf('restZone')).toBe('widthUnits:number');
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The compile-time half: TypeScript itself must reject an extra Level or Skin argument. `npm run typecheck`
// (part of `npm run check:task`) fails -- "Unused '@ts-expect-error' directive" -- the day one of these calls
// stops being a type error, i.e. the day a Level or a Skin parameter is actually added.
// ---------------------------------------------------------------------------------------------------------------

describe('LAY-1a: TypeScript rejects an extra Level or Skin argument to the rectangle getters', () => {
  it('LAY-1a: compiles only while every @ts-expect-error below is a real type error', () => {
    // @ts-expect-error - targetRect takes an id and the Board width only; no Level, no Skin.
    targetRect('yes', 160, 'ward');
    // @ts-expect-error - confirmRect takes an Urgent_Target id and the Board width only; no Level, no Skin.
    confirmRect('call', 160, 1);
    // @ts-expect-error - restZone takes the Board width only; no Level, no Skin.
    restZone(160, 'candlelight');
    // @ts-expect-error - shownTargetIds takes a Level and, at Level 2, a page only; no Skin.
    shownTargetIds(1, 1, 'ward');
    // @ts-expect-error - rectsForLevel takes a Level, the Board width and, at Level 2, a page only; no Skin.
    rectsForLevel(1, 160, 1, 'ward');
    expect(true).toBe(true);
  });
});
