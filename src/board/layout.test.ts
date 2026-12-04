// Geometry tests for the Layout_Table (task 5.2, against task 5.1's Candidate B build of src/board/layout.ts).
//
// Scope: Requirements 1.5, 2.1-2.4, 3.1-3.6, 3.8, 4.5, 7.11, 10.2 and 13.14, as the current layout.ts, text-fit.ts
// and copy/index.ts implement them (not the task's original wording where the two differ -- see the file-level
// comments in layout.ts for what Candidate B changed and why). The named-property tests for Requirements 1.2/1.4/16.2
// (LAY-1a), 1.7 (SAF-7a) and 1.8/1.9 (LAY-3a) are separate tasks (5.3-5.5); this file does not repeat them.
//
// Three scoping decisions, made against the design and the 1.11/10.10 hiding rule rather than assumed:
//
// 1. Requirement 3.4's gap floor "including a shown Confirm_Target" is checked two ways: (a) among the Targets
//    `shownTargetIds`/`rectsForLevel` actually return together for a Level and page -- a set that never includes a
//    Confirm_Target, because a Confirm_Target shows only after its Urgent_Target is selected (Requirement 10.1); and
//    (b) between a shown Confirm_Target and CALL, CAN'T BREATHE, YES and NO, the four Targets Requirement 10.10 keeps
//    shown and selectable while it is open. A Target whose rectangle instead overlaps the Confirm_Target (for
//    example a Level 2 need in the top-centre band) is hidden, not "shown at the same time" (Requirement 1.11,
//    10.10), so Requirement 3.4 does not ask for a gap to it; checking for one would fail on working, specified
//    behaviour, not a bug.
// 2. Requirement 4.5 places the Clock_Line, the Visitor_Hint and the Demo_Banner outside every Target and
//    Confirm_Target unconditionally (they show on every screen, Requirement 4.1-4.4), so they are checked against
//    every entry in the Layout_Table. The Spelling_Line shows only at Level 3 (Requirement 14), so it is checked
//    against Level 3's shown Targets and either Confirm_Target (which can open at any Level); MORE and BACK, which
//    never show at Level 3, are correctly left out of that check, not missed by it.
// 3. MORE and BACK carry no Requirement 3 floor of their own (they are navigation controls, not Fixed_Targets, needs
//    or Level 3 keys) and are not nurse controls, so Requirement 3.7's 44x44 CSS px floor does not apply to them
//    either. They are held to Level 3's "at least 9%" floor as the lowest a patient-facing Target should ever go,
//    and their own gaps are covered by the per-Level-and-page gap property, which includes them like any other
//    shown Target.
//
// Pure: no DOM, no clock. Imports src/board/, src/copy/ and src/selection/types.ts only, so it stays inside the
// one-way chain (structure.md). The overlap and gap helpers below are ported from
// docs/experiments/layout-candidates-check.mjs's `overlaps()` and `gap()` -- the functions task 5.1's own geometry
// analysis was checked with -- rather than duplicated by eye; src/board/roll-gap.saf-3.test.ts notes that a shared
// geometry module does not exist yet (it is left to src/selection/geometry.ts, task 7.1).
//
// fast-check runs 200 times by default (tech.md) and vitest's `expect(value, message)` carries the failing id and
// viewport, so a counterexample is readable without a custom matcher.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Level, Rect } from '../selection/types.ts';
import {
  CONFIRM_TARGET_IDS,
  FIXED_TARGET_IDS,
  LETTER_TARGET_IDS,
  NEED_TARGET_IDS,
  SENTENCES,
  SPELLING_TARGET_IDS,
  SWITCH_TARGET_IDS,
  URGENT_TARGET_IDS,
} from '../copy/index.ts';
import type { TargetId, UrgentTargetId } from '../copy/index.ts';
import { BORDERED_PADDING, balancedLines, rowsFit } from './text-fit.ts';
import {
  BOARD_HEIGHT_UNITS,
  LAYOUT_TABLE,
  LEVEL_2_PAGE_COUNT,
  NARROW_SCREEN_MIN_UNITS,
  alertPanelRect,
  boardWidthUnits,
  clockLineRect,
  confirmRect,
  demoBannerRect,
  isNarrowScreen,
  messageStripBlockingRect,
  messageStripRect,
  nurseDrawerRect,
  nurseHandleRect,
  orientationTriggerTargets,
  pauseMessageRect,
  pauseReasonWithAlertRect,
  rectsForLevel,
  restWordAnchor,
  restZone,
  shownTargetIds,
  spellingLineRect,
  targetRect,
  topCentreBandRect,
  unconfirmedNoticesFallbackRect,
  unconfirmedNoticesRect,
  visitorHintRect,
} from './layout.ts';
import type { Level2Page, LayoutEntry, TargetKind } from './layout.ts';

// ---------------------------------------------------------------------------------------------------------------
// Geometry helpers (Board_Units; 1 unit = 1% of the Shorter_Side, so a gap in units is the percentage Requirement
// 3.4 asks for directly). EPS absorbs float rounding in the Layout_Table's decimal literals, never a real gap.
// ---------------------------------------------------------------------------------------------------------------

const EPS = 1e-9;

function rectRight(rect: Rect): number {
  return rect.x + rect.w;
}

function rectBottom(rect: Rect): number {
  return rect.y + rect.h;
}

/** True while two rectangles truly overlap; touching edges do not count. */
function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < rectRight(b) - EPS && b.x < rectRight(a) - EPS && a.y < rectBottom(b) - EPS && b.y < rectBottom(a) - EPS;
}

/**
 * The gap between two rectangles, in Board_Units: the straight distance between their closest edges on whichever
 * axis keeps them apart, or -1 while they overlap.
 */
function gapBetween(a: Rect, b: Rect): number {
  if (rectsOverlap(a, b)) return -1;
  const dx = Math.max(b.x - rectRight(a), a.x - rectRight(b), 0);
  const dy = Math.max(b.y - rectBottom(a), a.y - rectBottom(b), 0);
  return Math.max(dx, dy);
}

/** Calls `fn` once for every unordered pair of distinct items, without triggering noUncheckedIndexedAccess. */
function forEachPair<T>(items: readonly T[], fn: (a: T, b: T) => void): void {
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i];
      const b = items[j];
      if (a === undefined || b === undefined) continue; // unreachable: i, j always index inside items
      fn(a, b);
    }
  }
}

/** The Requirement 3 smaller-side floor for one kind of table entry. See scoping decision 3 above for 'switch'. */
function smallerSideFloor(kind: TargetKind): number {
  switch (kind) {
    case 'urgent':
    case 'answer':
    case 'confirm':
      return 25; // Requirement 3.1: each Fixed_Target and each Confirm_Target.
    case 'need':
      return 15; // Requirement 3.2.
    case 'letter':
    case 'spelling-key':
    case 'speak':
      return 9; // Requirement 3.3: each Level 3 letter, SPACE, DELETE and SPEAK.
    case 'switch':
      return 9; // MORE / BACK: held to the Level 3 floor at minimum (scoping decision 3).
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The three required viewports (Requirement 3.6) and the Targets Requirement 4.5 (etc.) names as protected.
// ---------------------------------------------------------------------------------------------------------------

const VIEWPORTS: readonly { readonly name: string; readonly widthUnits: number }[] = [
  { name: '1280x800', widthUnits: boardWidthUnits(1280, 800) },
  { name: '1366x768', widthUnits: boardWidthUnits(1366, 768) },
  { name: '1920x1080', widthUnits: boardWidthUnits(1920, 1080) },
];

/** CALL, CAN'T BREATHE, YES, NO and both Confirm_Targets: never covered by a panel or line (4.5, 8.11, 11.6, 16.10, 17.7). */
const PROTECTED_TARGET_IDS = [...FIXED_TARGET_IDS, ...CONFIRM_TARGET_IDS] as const;

type LevelPage = { readonly level: Level; readonly page: Level2Page };
const LEVEL_PAGES: readonly LevelPage[] = [
  { level: 1, page: 1 },
  { level: 2, page: 1 },
  { level: 2, page: 2 },
  { level: 3, page: 1 },
];

// =================================================================================================================
// Target and Confirm_Target sizes (Requirement 3.1, 3.2, 3.3)
// =================================================================================================================

describe('SAF-1: every Target and Confirm_Target meets its accessibility size floor (3.1, 3.2, 3.3)', () => {
  it('SAF-1: the smaller side of every entry in the Layout_Table is at or above its Requirement 3 floor, at every required viewport', () => {
    for (const { name, widthUnits } of VIEWPORTS) {
      fc.assert(
        fc.property(fc.constantFrom<LayoutEntry>(...LAYOUT_TABLE), (entry) => {
          const rect = targetRect(entry.id, widthUnits);
          const smallerSide = Math.min(rect.w, rect.h);
          expect(smallerSide, `${entry.id} at ${name}`).toBeGreaterThanOrEqual(smallerSideFloor(entry.kind) - EPS);
        }),
        { numRuns: 200 },
      );
    }
  });

  it('SAF-1: every Level 2 need meets the 15%-of-the-Shorter_Side floor on both of its pages, at every viewport (3.2)', () => {
    for (const { name, widthUnits } of VIEWPORTS) {
      for (const page of [1, 2] as const) {
        const needsOnPage = rectsForLevel(2, widthUnits, page)
          .filter(({ id }) => (NEED_TARGET_IDS as readonly string[]).includes(id));
        // Candidate B: page 1 holds the eight most-used needs, page 2 the four rarest (design.md, "Level 2 -- two
        // pages, not one screen"). Pinned here so a future rebalance between pages cannot silently empty one.
        expect(needsOnPage.length, `page ${page} at ${name}`).toBe(page === 1 ? 8 : 4);
        for (const { id, rect } of needsOnPage) {
          expect(Math.min(rect.w, rect.h), `${id} on page ${page} at ${name}`).toBeGreaterThanOrEqual(15 - EPS);
        }
      }
    }
  });
});

// =================================================================================================================
// Gaps of at least 2% of the Shorter_Side (Requirement 3.4, 10.2, 10.10)
// =================================================================================================================

describe('SAF-1: Targets shown together keep a gap of at least 2% of the Shorter_Side (3.4, 10.2, 10.10)', () => {
  it('SAF-1: every pair of Targets shown together on a Level (and, on Level 2, a page) keeps the gap, at every viewport', () => {
    for (const { name, widthUnits } of VIEWPORTS) {
      fc.assert(
        fc.property(fc.constantFrom<LevelPage>(...LEVEL_PAGES), ({ level, page }) => {
          const shown = rectsForLevel(level, widthUnits, page);
          forEachPair(shown, (a, b) => {
            expect(gapBetween(a.rect, b.rect), `${a.id} <-> ${b.id} on Level ${level} page ${page} at ${name}`)
              .toBeGreaterThanOrEqual(2 - EPS);
          });
        }),
        { numRuns: 200 },
      );
    }
  });

  it("SAF-1: a shown Confirm_Target keeps the gap from CALL, CAN'T BREATHE, YES and NO, and so from its own Urgent_Target beside it, at every viewport (3.4, 10.2, 10.10)", () => {
    for (const { name, widthUnits } of VIEWPORTS) {
      fc.assert(
        fc.property(fc.constantFrom<UrgentTargetId>(...URGENT_TARGET_IDS), (urgent) => {
          const confirm = confirmRect(urgent, widthUnits);
          for (const id of FIXED_TARGET_IDS) {
            const gap = gapBetween(confirm, targetRect(id, widthUnits));
            expect(gap, `confirm-${urgent} <-> ${id} at ${name}`).toBeGreaterThanOrEqual(2 - EPS);
          }
        }),
        { numRuns: 200 },
      );
    }
  });
});

// =================================================================================================================
// The Rest_Zone and the "REST" anchor (Requirement 1.5, 3.5, 7.11)
// =================================================================================================================

describe('LAY-1: the Rest_Zone sits at the Board\'s centre, and "REST" is anchored at its centre (1.5, 3.5, 7.11)', () => {
  it('LAY-1: the Rest_Zone is at least 20% of the Shorter_Side across and centred on the Board, at every viewport', () => {
    for (const { name, widthUnits } of VIEWPORTS) {
      const rect = restZone(widthUnits);
      expect(Math.min(rect.w, rect.h), name).toBeGreaterThanOrEqual(20 - EPS);
      expect(rect.x + rect.w / 2, name).toBeCloseTo(widthUnits / 2, 6);
      expect(rect.y + rect.h / 2, name).toBeCloseTo(50, 6);
    }
  });

  it('LAY-1: "REST" is anchored at the Rest_Zone\'s centre, at every viewport and at every other Board width (7.11)', () => {
    for (const { name, widthUnits } of VIEWPORTS) {
      const rect = restZone(widthUnits);
      const anchor = restWordAnchor(widthUnits);
      expect(anchor.x, name).toBeCloseTo(rect.x + rect.w / 2, 6);
      expect(anchor.y, name).toBeCloseTo(rect.y + rect.h / 2, 6);
    }
    fc.assert(
      fc.property(fc.double({ min: 50, max: 400, noNaN: true, noDefaultInfinity: true }), (widthUnits) => {
        const rect = restZone(widthUnits);
        const anchor = restWordAnchor(widthUnits);
        expect(anchor.x).toBeCloseTo(rect.x + rect.w / 2, 6);
        expect(anchor.y).toBeCloseTo(rect.y + rect.h / 2, 6);
      }),
      { numRuns: 200 },
    );
  });
});

// =================================================================================================================
// The Targets shown at each Level, and on each Level 2 page (Requirement 2.1, 2.2, 2.3, 2.4)
// =================================================================================================================

describe('LAY-1: each Level (and, on Level 2, each page) shows exactly its own Targets (2.1, 2.2, 2.3, 2.4)', () => {
  it("LAY-1: Level 1 shows exactly YES, NO, CALL and CAN'T BREATHE, and no other Target (2.1, 2.2)", () => {
    expect(new Set(shownTargetIds(1))).toEqual(new Set(FIXED_TARGET_IDS));
  });

  it('LAY-1: Level 2 shows the Fixed_Targets plus MORE and BACK on both of its pages (2.1, 2.3)', () => {
    for (const page of [1, 2] as const) {
      const shown = new Set(shownTargetIds(2, page));
      for (const id of FIXED_TARGET_IDS) expect(shown.has(id), `${id} on page ${page}`).toBe(true);
      for (const id of SWITCH_TARGET_IDS) expect(shown.has(id), `${id} on page ${page}`).toBe(true);
    }
  });

  it('LAY-1: across its two pages, Level 2 shows all twelve needs, each at one rectangle on exactly one page (2.3)', () => {
    const needIdSet = new Set<string>(NEED_TARGET_IDS);
    const page1Needs = shownTargetIds(2, 1).filter((id) => needIdSet.has(id));
    const page2Needs = shownTargetIds(2, 2).filter((id) => needIdSet.has(id));
    expect(LEVEL_2_PAGE_COUNT).toBe(2);
    expect(new Set([...page1Needs, ...page2Needs])).toEqual(new Set(NEED_TARGET_IDS));
    expect(page1Needs.some((id) => page2Needs.includes(id))).toBe(false);
  });

  it('LAY-1: Level 2 shows page 1 when no page is given, with no page remembered from an earlier visit (task 5.1 decision)', () => {
    expect(shownTargetIds(2)).toEqual(shownTargetIds(2, 1));
    const widthUnits = boardWidthUnits(1280, 800);
    expect(rectsForLevel(2, widthUnits)).toEqual(rectsForLevel(2, widthUnits, 1));
  });

  it("LAY-1: Level 3 shows the Fixed_Targets, A-Z, SPACE, DELETE and SPEAK, and shows neither MORE nor BACK (2.4)", () => {
    const shown = shownTargetIds(3);
    expect(new Set(shown)).toEqual(new Set([...FIXED_TARGET_IDS, ...LETTER_TARGET_IDS, ...SPELLING_TARGET_IDS]));
    for (const id of SWITCH_TARGET_IDS) expect(shown.includes(id), id).toBe(false);
  });

  it('LAY-1: no Confirm_Target is ever among the Targets shown at a Level; it shows only through confirmRect (2.1-2.4, 10.1)', () => {
    const confirmIdSet = new Set<string>(CONFIRM_TARGET_IDS);
    for (const level of [1, 2, 3] as const) {
      for (const page of [1, 2] as const) {
        for (const id of shownTargetIds(level, page)) {
          expect(confirmIdSet.has(id), `${id} on Level ${level} page ${page}`).toBe(false);
        }
      }
    }
  });
});

// =================================================================================================================
// Lines and panels never cover the Targets Requirement 4.5 (and 8.11, 11.6, 16.10, 17.7) protect
// =================================================================================================================

describe('SAF-1: lines and panels never cover the Targets Requirement 4.5 protects (4.5, 8.11, 11.6, 16.10, 17.7)', () => {
  it('SAF-1: the Clock_Line, the Visitor_Hint, the Demo_Banner, and the Nurse_Handle sit outside every Target and Confirm_Target, at every viewport', () => {
    for (const { name, widthUnits } of VIEWPORTS) {
      const topBar: readonly [string, Rect][] = [
        ['Clock_Line', clockLineRect(widthUnits)],
        ['Visitor_Hint', visitorHintRect(widthUnits)],
        ['Demo_Banner', demoBannerRect(widthUnits)],
        ['Nurse_Handle', nurseHandleRect(widthUnits)],
      ];
      fc.assert(
        fc.property(fc.constantFrom<LayoutEntry>(...LAYOUT_TABLE), (entry) => {
          const rect = targetRect(entry.id, widthUnits);
          for (const [lineName, line] of topBar) {
            expect(rectsOverlap(line, rect), `${lineName} <-> ${entry.id} at ${name}`).toBe(false);
          }
        }),
        { numRuns: 200 },
      );
    }
  });

  it("SAF-1: the Message_Strip never covers CALL, CAN'T BREATHE, YES, NO or either Confirm_Target, in either state, at every viewport (4.5, 13.14)", () => {
    for (const { name, widthUnits } of VIEWPORTS) {
      for (const state of ['steady', 'swell'] as const) {
        const strip = messageStripRect(widthUnits, state);
        for (const id of PROTECTED_TARGET_IDS) {
          expect(rectsOverlap(strip, targetRect(id, widthUnits)), `strip(${state}) <-> ${id} at ${name}`).toBe(false);
        }
      }
    }
  });

  it('4.5: the part of the Message_Strip that blocks Targets touches no shown Target on any Level or page, in either state', () => {
    // Found in QA on the simulated patient's Level 2: the swollen strip's edges reached 4 units
    // into the side columns, so TOO HOT, TOO COLD, TOILET and LIGHTS drew whole on screen but could not charge.
    for (const { name, widthUnits } of VIEWPORTS) {
      for (const state of ['steady', 'swell'] as const) {
        const blocking = messageStripBlockingRect(messageStripRect(widthUnits, state), widthUnits);
        const shown: { id: string; rect: Rect }[] = [];
        for (const level of [1, 2, 3] as const) {
          for (const page of [1, 2] as const) {
            for (const id of shownTargetIds(level, page)) shown.push({ id, rect: targetRect(id, widthUnits) });
          }
        }
        for (const trigger of orientationTriggerTargets(widthUnits)) shown.push(trigger);
        for (const { id, rect } of shown) {
          expect(rectsOverlap(blocking, rect), `strip(${state}) blocks ${id} at ${name}`).toBe(false);
        }
      }
    }
  });

  it('SAF-1: the Spelling_Line sits outside every Level 3 Target and either Confirm_Target, at every viewport (4.5)', () => {
    for (const { name, widthUnits } of VIEWPORTS) {
      const line = spellingLineRect(widthUnits);
      const ids: readonly TargetId[] = [...shownTargetIds(3), ...CONFIRM_TARGET_IDS];
      for (const id of ids) {
        expect(rectsOverlap(line, targetRect(id, widthUnits)), `Spelling_Line <-> ${id} at ${name}`).toBe(false);
      }
    }
  });

  it('LAY-1: every Target shown on Level 3, YES and NO included, keeps a gap of at least 2 units from the Spelling_Line, at every viewport (3.4)', () => {
    // Task 5.2 decision 3: YES and NO used to touch the Spelling_Line (gap 0). The Spelling_Line's top edge moved
    // down to y 65 (design.md, "Level 3 Spelling_Line gap"), so every Level 3 Target now keeps the 2-unit gap.
    for (const { name, widthUnits } of VIEWPORTS) {
      const line = spellingLineRect(widthUnits);
      for (const id of shownTargetIds(3)) {
        expect(gapBetween(line, targetRect(id, widthUnits)), `Spelling_Line <-> ${id} at ${name}`)
          .toBeGreaterThanOrEqual(2 - EPS);
      }
    }
  });

  it("SAF-1: the Alert_Panel, the Nurse_Drawer, the bottom-band pause message and the Unconfirmed_Notices cover no part of CALL, CAN'T BREATHE, YES, NO or either Confirm_Target, at every viewport (8.11, 11.6, 16.10, 17.7)", () => {
    // The top-centre band is not a panel: SPEAK, the page-1 needs and a shown Confirm_Target all occupy it by design.
    // The one panel that shares it, the pause reason while an Alert_Panel is up, is checked by a dynamic test below.
    for (const { name, widthUnits } of VIEWPORTS) {
      const panels: readonly [string, Rect][] = [
        ['Alert_Panel', alertPanelRect(widthUnits)],
        ['Nurse_Drawer', nurseDrawerRect(widthUnits)],
        ['pause message', pauseMessageRect(widthUnits)],
        ['Unconfirmed_Notices', unconfirmedNoticesRect(widthUnits)],
      ];
      for (const [panelName, panel] of panels) {
        for (const id of PROTECTED_TARGET_IDS) {
          expect(rectsOverlap(panel, targetRect(id, widthUnits)), `${panelName} <-> ${id} at ${name}`).toBe(false);
        }
      }
    }
  });
});

// =================================================================================================================
// isNarrowScreen (Requirement 3.6, 3.8)
// =================================================================================================================

describe('SAF-1: isNarrowScreen marks every portrait screen, and the 160-unit boundary, correctly (3.6, 3.8)', () => {
  it('SAF-1: none of the three required viewports is a Narrow_Screen (3.6)', () => {
    for (const { name, widthUnits } of VIEWPORTS) {
      expect(isNarrowScreen(widthUnits), name).toBe(false);
    }
  });

  it('SAF-1: every portrait or square screen (width <= height) is 100 Board_Units wide, and so a Narrow_Screen (3.8)', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 1, max: 4000, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: 1, max: 4000, noNaN: true, noDefaultInfinity: true }),
        (pxA, pxB) => {
          const width = Math.min(pxA, pxB);
          const height = Math.max(pxA, pxB);
          const widthUnits = boardWidthUnits(width, height);
          expect(widthUnits).toBeCloseTo(100, 6);
          expect(isNarrowScreen(widthUnits)).toBe(true);
        },
      ),
      { numRuns: 200 },
    );
  });

  it('SAF-1: a Board narrower than 160 units is a Narrow_Screen; at exactly 160 units and just above it, it is not (3.8)', () => {
    expect(isNarrowScreen(NARROW_SCREEN_MIN_UNITS)).toBe(false);
    fc.assert(
      fc.property(fc.double({ min: 0.001, max: 50, noNaN: true, noDefaultInfinity: true }), (delta) => {
        expect(isNarrowScreen(NARROW_SCREEN_MIN_UNITS - delta)).toBe(true);
        expect(isNarrowScreen(NARROW_SCREEN_MIN_UNITS + delta)).toBe(false);
      }),
      { numRuns: 200 },
    );
  });
});

// =================================================================================================================
// The Message_Strip holds every fixed sentence on two lines, in both of its states (Requirement 13.14)
// =================================================================================================================

describe('SAF-1: the Message_Strip holds every fixed sentence on two lines in both of its states (13.14)', () => {
  it('SAF-1: the swollen Message_Strip (8vmin) holds every fixed sentence on two lines, at every viewport', () => {
    for (const { name, widthUnits } of VIEWPORTS) {
      const box = messageStripRect(widthUnits, 'swell');
      for (const sentence of Object.values(SENTENCES)) {
        const lines = balancedLines(sentence, 2);
        expect(rowsFit(box, [{ lines, cap: 8 }], BORDERED_PADDING), `"${sentence}" at ${name}`).toBe(true);
      }
    }
  });

  it('SAF-1: the steady Message_Strip (5vmin) holds every fixed sentence on two lines, at every viewport', () => {
    for (const { name, widthUnits } of VIEWPORTS) {
      const box = messageStripRect(widthUnits, 'steady');
      for (const sentence of Object.values(SENTENCES)) {
        const lines = balancedLines(sentence, 2);
        expect(rowsFit(box, [{ lines, cap: 5 }], BORDERED_PADDING), `"${sentence}" at ${name}`).toBe(true);
      }
    }
  });
});

// =================================================================================================================
// Everything lies inside the Board (Requirement 1.1, 3.6)
// =================================================================================================================

describe('LAY-1: every Target, Confirm_Target, line and panel lies inside the Board (1.1, 3.6)', () => {
  it('LAY-1: no rectangle in the Layout_Table or its overlays runs off the Board, at every viewport', () => {
    for (const { name, widthUnits } of VIEWPORTS) {
      const rects: readonly [string, Rect][] = [
        ...LAYOUT_TABLE.map((entry): [string, Rect] => [entry.id, targetRect(entry.id, widthUnits)]),
        ['Rest_Zone', restZone(widthUnits)],
        ['Clock_Line', clockLineRect(widthUnits)],
        ['Visitor_Hint', visitorHintRect(widthUnits)],
        ['Demo_Banner', demoBannerRect(widthUnits)],
        ['Nurse_Handle', nurseHandleRect(widthUnits)],
        ['Message_Strip steady', messageStripRect(widthUnits, 'steady')],
        ['Message_Strip swell', messageStripRect(widthUnits, 'swell')],
        ['Spelling_Line', spellingLineRect(widthUnits)],
        ['top-centre band', topCentreBandRect(widthUnits)],
        ['pause-reason-with-alert', pauseReasonWithAlertRect(widthUnits)],
        ['Alert_Panel', alertPanelRect(widthUnits)],
        ['Nurse_Drawer', nurseDrawerRect(widthUnits)],
        ['pause message', pauseMessageRect(widthUnits)],
        ['Unconfirmed_Notices', unconfirmedNoticesRect(widthUnits)],
        ['Unconfirmed_Notices fallback', unconfirmedNoticesFallbackRect(widthUnits)],
      ];
      for (const [rectName, rect] of rects) {
        expect(rect.x, `${rectName} at ${name}`).toBeGreaterThanOrEqual(-EPS);
        expect(rect.y, `${rectName} at ${name}`).toBeGreaterThanOrEqual(-EPS);
        expect(rectRight(rect), `${rectName} at ${name}`).toBeLessThanOrEqual(widthUnits + EPS);
        expect(rectBottom(rect), `${rectName} at ${name}`).toBeLessThanOrEqual(BOARD_HEIGHT_UNITS + EPS);
      }
    }
  });
});

// =================================================================================================================
// The pause reason and a Confirm_Target share the top-centre band only while an Alert_Panel is up (8.6, 8.11, 10.8)
// =================================================================================================================

/** The on-screen events the state model below drives. */
type ScreenEvent = 'pause-start' | 'pause-message-gone' | 'confirm-open' | 'confirm-close';

/**
 * What the screen shows, as the rules of 8.11 and 10.8 allow it. A Pause starts with its message up and closes any
 * open Confirm_Offer (10.8). The message stays up while it fades (8.11), and no Confirm_Offer may open while a
 * message is up or fading. This model is the rule the Selection_Engine must enforce (tasks 7.3 and 7.5); this test
 * checks that the layout needs the rule and that the rule keeps the two panels apart.
 */
type ScreenState = { readonly pauseMessageUp: boolean; readonly confirmOpen: boolean };

function applyScreenEvent(state: ScreenState, event: ScreenEvent): ScreenState {
  switch (event) {
    case 'pause-start':
      return { pauseMessageUp: true, confirmOpen: false };
    case 'pause-message-gone':
      return { ...state, pauseMessageUp: false };
    case 'confirm-open':
      return state.pauseMessageUp ? state : { ...state, confirmOpen: true };
    case 'confirm-close':
      return { ...state, confirmOpen: false };
  }
}

describe('SAF-1: the pause reason and a Confirm_Target never share the screen (8.6, 8.11, 10.8)', () => {
  it('SAF-1: the reason shown while an Alert_Panel is up covers the Confirm_Target rectangle, but the reason shown alone does not', () => {
    for (const { name, widthUnits } of VIEWPORTS) {
      for (const urgent of URGENT_TARGET_IDS) {
        const confirm = confirmRect(urgent, widthUnits);
        // Static fact, so the rule above is needed: the two share the top-centre band.
        expect(rectsOverlap(pauseReasonWithAlertRect(widthUnits), confirm), `reason with alert <-> confirm-${urgent} at ${name}`)
          .toBe(true);
        // Without an Alert_Panel the reason takes the full bottom band, clear of every Confirm_Target.
        expect(rectsOverlap(pauseMessageRect(widthUnits), confirm), `pause message <-> confirm-${urgent} at ${name}`)
          .toBe(false);
      }
    }
  });

  it('SAF-1: over random orders of pauses, message fades and Confirm_Offer events, no screen state shows a pause message and an open Confirm_Offer together', () => {
    const events = fc.constantFrom<ScreenEvent>('pause-start', 'pause-message-gone', 'confirm-open', 'confirm-close');
    fc.assert(
      fc.property(fc.array(events, { maxLength: 60 }), (sequence) => {
        let state: ScreenState = { pauseMessageUp: false, confirmOpen: false };
        for (const event of sequence) {
          state = applyScreenEvent(state, event);
          expect(state.pauseMessageUp && state.confirmOpen, `after ${sequence.join(', ')}`).toBe(false);
        }
      }),
      { numRuns: 200 },
    );
  });
});

// =================================================================================================================
// The Unconfirmed_Notices hide while an Alert_Panel is up (17.11 as amended, task 5.2 decision 2)
// =================================================================================================================

function rectContains(outer: Rect, inner: Rect): boolean {
  return inner.x >= outer.x - EPS && inner.y >= outer.y - EPS
    && rectRight(inner) <= rectRight(outer) + EPS && rectBottom(inner) <= rectBottom(outer) + EPS;
}

describe('SAF-1: the Unconfirmed_Notices sit inside the Alert_Panel, so an Alert hides them (17.11 as amended)', () => {
  it('SAF-1: at every viewport the notices lie inside the Alert_Panel, so no notice can be on screen while an Alert_Panel is up', () => {
    for (const { name, widthUnits } of VIEWPORTS) {
      expect(rectContains(alertPanelRect(widthUnits), unconfirmedNoticesRect(widthUnits)), name).toBe(true);
    }
  });

  it("SAF-1: the Nurse_Handle, which carries the notice mark while an Alert_Panel hides the notices, sits outside every Target at every viewport (17.9, 17.11)", () => {
    for (const { name, widthUnits } of VIEWPORTS) {
      for (const id of PROTECTED_TARGET_IDS) {
        expect(rectsOverlap(nurseHandleRect(widthUnits), targetRect(id, widthUnits)), `Nurse_Handle <-> ${id} at ${name}`)
          .toBe(false);
      }
    }
  });
});
