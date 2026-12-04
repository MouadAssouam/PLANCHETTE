// The Layout_Table (task 5.1, Requirement 1): the one source of positions for every Target and
// Confirm_Target, plus the Rest_Zone, the lines, the panels, the Nurse_Handle and the Nurse_Drawer.
//
// Board_Units: 1 unit = 1% of the Shorter_Side. On a landscape board the height is the shorter side,
// so the board is always BOARD_HEIGHT_UNITS = 100 tall and `W` units wide, where W = 100 x widthPx / heightPx.
//
// Anchoring (design, "Layout geometry"): the table is authored at the binding viewport 1280x800
// (REFERENCE_WIDTH_UNITS = 160, centre Wc = 80) and anchored on the centre. Every stored x is read as an
// offset from Wc, so `atWidth` shifts a rectangle by (W - 160) / 2: a wider board keeps every distance from
// the Rest_Zone and only gains side margin. Height, width and y never change with W. The only input to a
// rectangle besides its id is the Board width in Board_Units -- never a Level and never a Skin (1.2).
//
// This file is pure data and pure helpers: no DOM, no clock, no Vite-only syntax, erasable types only, so
// the dwell sweep can run it in plain Node through src/board/sim-runner.ts. Named exports only (structure.md).
//
// Candidate B (run 2): this table implements "Candidate B -- Front-loaded pages, reader strip,
// 4vmin notices" from reviews/layout-candidates.md, the layout the user approved with the ICU nurse's
// conditions. Read that file (and reviews/icu-nurse-layout.md, reviews/layout-options.md) for the full
// rationale; only the headline reasons are repeated here:
// - CALL, CAN'T BREATHE and both Confirm_Targets move to y = 9 (from the design's y = 4) so the top band can
//   hold a 4vmin Clock_Line, and widen to 44/48/64 units so CAN'T BREATHE's two-line label and both confirm
//   labels reach 6vmin without covering CALL (icu-nurse-layout.md blockers 1 and 3). Widening CAN'T BREATHE
//   also widens the band of slow right-rolls under the 10 degree Head_Held_Rolled threshold that park the
//   pointer on it, from 0.4 to about 1.47 degrees at every viewport (layout-candidates.md, "Where a dozing
//   roll lands") -- a real, quantified cost of this fix, not an unchanged one. See
//   src/board/roll-gap.saf-3.test.ts, which is a pre-engine geometry regression test for that band: it
//   cannot yet prove the full behavioural property (no Selection completes), because src/selection/engine.ts
//   (task 7) and the roll coupling in src/sim/ghost.ts (task 11.1) do not exist yet.
// - Twelve Level 2 needs cannot all reach the 15-unit floor on one screen (wall 1), so Level 2 pages: page 1
//   holds the eight most-used needs at 4.5vmin with no MORE needed; page 2 holds the four rarest, reached
//   through MORE. BACK returns to page 1. Neither carries a Usage_Tier (1.8): they are navigation controls,
//   not needs from clinical-context.md section 2, so 1.9's tier ordering has nothing to rank them against.
// - The Message_Strip is 5vmin steady and swells to 8vmin for 8 seconds after a selection (13.14, 13.15),
//   which is what frees enough of the bottom band for: the two Unconfirmed_Notices at a full 4vmin when no
//   Alert is active (17.11 as amended), and every one of the 29 Level 3 keys (A-Z, SPACE, DELETE, SPEAK) to
//   fit one page at 5vmin with room to spare -- Candidate A's full-time 8vmin strip leaves only 26 of 29
//   keys placeable and fails the Spelling_Line's own 5vmin floor (14.8) on every Level 3 screen; Candidate
//   B's narrower strip is what closes both gaps (layout-candidates.md, "Wall 5", "the Spelling_Line").
// - The top bar (Clock_Line, Visitor_Hint, Demo_Banner, Nurse_Handle) uses the numbers
//   validated in layout-candidates.md's "Nurse controls at the three viewports" (point 6): the Nurse_Handle
//   holds "Nurse" over "menu" at its accessibility-floor size, not widened to fit "Nurse menu" on one line.

import type { Level, Rect } from '../selection/types.ts';
import {
  CAMERA_SIGN, CANNOT_CALL_LINE, LETTER_TARGET_IDS, NEED_TARGET_IDS,
  ORIENTATION_OK_LABEL, PAIN_ACTION_LABELS, PAIN_CHANGE_NUMBER_LINES, PAIN_KIND_LABELS, PAIN_REGION_LABELS,
  UNCONFIRMED_HANDLE_TEXT,
} from '../copy/index.ts';
import type {
  BodyRegionId, ConfirmTargetId, LetterTargetId, NeedTargetId, PainKindId, TargetId, UrgentTargetId,
} from '../copy/index.ts';
import { BORDERLESS_PADDING, balancedLines, rowsHeight, rowsWidth } from './text-fit.ts';
import type { TextRow } from './text-fit.ts';

// ---------------------------------------------------------------------------------------------------------------
// Board geometry constants.
// ---------------------------------------------------------------------------------------------------------------

/** The width the table is authored at: the binding 1280x800 viewport. Wc (the centre) is half of this. */
export const REFERENCE_WIDTH_UNITS = 160;
/** The board is always 100 Board_Units tall (the height is the Shorter_Side on a landscape board). */
export const BOARD_HEIGHT_UNITS = 100;
/**
 * A Board narrower than this many Board_Units cannot show the Targets at their rectangles, so the
 * Selection_Engine holds a "screen too narrow" Pause (Requirement 3.8). The table needs the full reference
 * width, because Level 2's outer needs span x in [0, 160]. TUNE.
 */
export const NARROW_SCREEN_MIN_UNITS = 160;

/**
 * The Board width in Board_Units from CSS pixels. 1 unit = 1% of the Shorter_Side, so the width in units is
 * widthPx / (Shorter_Side / 100). A landscape board returns > 100; a square or portrait board returns 100.
 */
export function boardWidthUnits(widthPx: number, heightPx: number): number {
  const shorterSidePx = Math.min(widthPx, heightPx);
  return (widthPx / shorterSidePx) * 100;
}

/** True while the Board is a Narrow_Screen (Requirement 3.8): narrower than the table needs. */
export function isNarrowScreen(widthUnits: number): boolean {
  return widthUnits < NARROW_SCREEN_MIN_UNITS;
}

/** Where the Board stands in a window, in CSS px. */
export type BoardFit = { readonly left: number; readonly top: number; readonly width: number; readonly height: number };

/**
 * The Board's box in a window of widthPx x heightPx. A window as wide as the table needs (16:10 or wider) is the Board,
 * whole. A narrower one — a 4:3 laptop window, a half-screen window, a tablet held upright — holds a 16:10 Board as wide as
 * the window, centred, with blank space above and below. Before this change such a window got the "Screen too narrow" Pause
 * and nothing else: a judge opening the link in an ordinary window saw a moon and a refusal (the owner's review: "a moon and
 * a refusal as their first impression"). The Board is never narrower than NARROW_SCREEN_MIN_UNITS now, so that Pause holds
 * only where it is asked for directly.
 */
export function fittedBoard(widthPx: number, heightPx: number): BoardFit {
  const w = Math.max(1, widthPx);
  const h = Math.max(1, heightPx);
  const minAspect = NARROW_SCREEN_MIN_UNITS / BOARD_HEIGHT_UNITS;
  if (w / h >= minAspect) return { left: 0, top: 0, width: w, height: h };
  const height = w / minAspect;
  return { left: 0, top: (h - height) / 2, width: w, height };
}

/** Shift a reference-width rectangle to the Board width W, keeping it anchored on the centre. */
function atWidth(reference: Rect, widthUnits: number): Rect {
  return {
    x: reference.x + (widthUnits - REFERENCE_WIDTH_UNITS) / 2,
    y: reference.y,
    w: reference.w,
    h: reference.h,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// The Rest_Zone (Requirement 1.5, 3.5) and the word "REST" at its centre (7.11).
// ---------------------------------------------------------------------------------------------------------------

// 28 wide, 26 tall (both >= 20% of the Shorter_Side), centred: x in [Wc-14, Wc+14], y in [37, 63].
const REST_ZONE_REF: Rect = { x: REFERENCE_WIDTH_UNITS / 2 - 14, y: 37, w: 28, h: 26 };

/** The Rest_Zone rectangle at the Board width W. The centre of the Board (Requirement 1.5). */
export function restZone(widthUnits: number): Rect {
  return atWidth(REST_ZONE_REF, widthUnits);
}

/** The anchor of the word "REST": the centre of the Rest_Zone (Requirement 7.11). */
export function restWordAnchor(widthUnits: number): { x: number; y: number } {
  return { x: widthUnits / 2, y: 50 };
}

// ---------------------------------------------------------------------------------------------------------------
// The Layout_Table: one rectangle, kind, Usage_Tier, Levels and (Level 2 only) page per Target.
// ---------------------------------------------------------------------------------------------------------------

/** What a table entry is, for rendering and for the usage-tier tests. */
export type TargetKind = 'urgent' | 'answer' | 'confirm' | 'need' | 'letter' | 'spelling-key' | 'speak' | 'switch';

/**
 * A Usage_Tier orders non-urgent Targets from most used (1) to least used, following clinical-context.md
 * section 2 (Requirement 1.8). YES and NO are tier 1; the Level 2 needs are tiers 2 and 3; on Level 3 the
 * letters, SPACE, DELETE and SPEAK share the tier after YES and NO (tier 2). CALL and CAN'T BREATHE, both
 * Confirm_Targets, and MORE/BACK (navigation controls, not needs) SHALL have no Usage_Tier; Requirements
 * 1.7, 3 and 23.3 place the urgent targets and confirms, and MORE/BACK sit at the slot farthest from the
 * Rest_Zone that is free on every page they show on (layout-candidates.md, "MORE and BACK").
 */
export type UsageTier = 1 | 2 | 3 | null;

/** Which Level 2 page an entry shows on: 1, 2, or 'both' for a control shown on every page (Requirement 2.3). */
export type Level2Page = 1 | 2;

/** How many pages Level 2 has (Requirement 2.3 as amended: paging, not one twelve-need screen). */
export const LEVEL_2_PAGE_COUNT = 2;

/** One row of the Layout_Table. The rectangle is at the reference width; targetRect(id, W) anchors it. */
export type LayoutEntry = {
  id: TargetId;
  kind: TargetKind;
  tier: UsageTier;
  levels: readonly Level[];
  /**
   * Which Level 2 page(s) show this entry: a page number, 'both' (every page), or omitted when paging does
   * not apply (every Level other than 2). The single source of which id shows on which page (structure.md).
   */
  page?: Level2Page | 'both';
  /** The rectangle in Board_Units at REFERENCE_WIDTH_UNITS. Use targetRect(id, W) for any other width. */
  referenceRect: Rect;
};

const ALL_LEVELS: readonly Level[] = [1, 2, 3];

// ---------------------------------------------------------------------------------------------------------------
// Level 2 needs (spec candlelight-costume, CND-4): every need the same tile, 31 x 16.25, in tidy rows. The top band
// between CALL and CAN'T BREATHE holds two; each side column (x 0..37 and x 123..160, beside the Rest_Zone) holds a
// column of three rows. Tiers follow clinical-context.md section 2 and LAY-3a is read per page: the four tier-2 needs
// take the four nearest slots (the band pair, 36.9 from the centre, and side row 1, 64.8) and the four tier-3 needs
// the next two rows (65.8 and 72.0). The three longest labels break on two lines (TARGET_LABEL_LINES) so that one tile
// holds every need: at 16.25 tall a two-line label reaches 4.0vmin, a one-line label more. MORE and BACK, navigation
// controls with no tier, take the two bottom corners under the third row, at the 9-unit switch floor.
// The arithmetic that fixed these numbers is in .kiro/specs/6-candlelight-costume/design.md.
// ---------------------------------------------------------------------------------------------------------------

/** The one Level 2 need tile: every need on both pages is this size (CND-4). The side rows start at y 36, 54.25 and 72.5. */
export const NEED_TILE = { w: 31, h: 16.25 } as const;

const NEED_RECTS: Readonly<Record<NeedTargetId, { tier: 2 | 3; page: Level2Page; rect: Rect }>> = {
  'mouth-dry': { tier: 2, page: 1, rect: { x: 48, y: 9, w: 31, h: 16.25 } },
  pain: { tier: 2, page: 1, rect: { x: 81, y: 9, w: 31, h: 16.25 } },
  suction: { tier: 2, page: 1, rect: { x: 0, y: 36, w: 31, h: 16.25 } },
  'move-me': { tier: 2, page: 1, rect: { x: 129, y: 36, w: 31, h: 16.25 } },
  'too-cold': { tier: 3, page: 1, rect: { x: 0, y: 54.25, w: 31, h: 16.25 } },
  lights: { tier: 3, page: 1, rect: { x: 129, y: 54.25, w: 31, h: 16.25 } },
  'too-hot': { tier: 3, page: 1, rect: { x: 0, y: 72.5, w: 31, h: 16.25 } },
  toilet: { tier: 3, page: 1, rect: { x: 129, y: 72.5, w: 31, h: 16.25 } },
  glasses: { tier: 3, page: 2, rect: { x: 48, y: 9, w: 31, h: 16.25 } },
  'hearing-aid': { tier: 3, page: 2, rect: { x: 81, y: 9, w: 31, h: 16.25 } },
  noise: { tier: 3, page: 2, rect: { x: 0, y: 36, w: 31, h: 16.25 } },
  'the-tube': { tier: 3, page: 2, rect: { x: 129, y: 36, w: 31, h: 16.25 } },
};

// ---------------------------------------------------------------------------------------------------------------
// Level 3 (spec candlelight-costume, CND-1 to CND-3): the letters in reading order on an arch. A to O climb the left
// leg bottom to top, the column nearest the Rest_Zone first and then out to the board's edge; P to T run down the
// right leg's outer column, U to Y down its middle column, and Z ends high on the inner column beside the top band.
// SPACE, DELETE and SPEAK keep the top band (SAF-7 keeps SPEAK above the Rest_Zone).
//
// Why the letters are an arch and not two arcs over the Rest_Zone (CND-2, design.md): LAY-3a forbids any letter
// nearer the centre (80, 50) than YES and NO, 28.5 units, which closes the whole disc of that radius; the band over
// the Rest_Zone is 64 wide and holds six tiles, not thirteen. The room that is left for 29 keys is two legs and the
// top band, so the reading order follows the shape of that room. Every tile is 9 x 11.2 (M and W 9.9 wide, so their
// labels fit), every gap is exactly 2, the nearest letter centre is 54.16 from the board's centre, and the rows are
// exact in floating point: five rows of 11.2 with four gaps of 2 end at y = 100.
// ---------------------------------------------------------------------------------------------------------------

const LEVEL3_TILES: Readonly<Record<LetterTargetId | 'space' | 'delete', Rect>> = {
  space: { x: 48, y: 22.21, w: 27.31, h: 11.2 },
  delete: { x: 77.31, y: 9, w: 30.83, h: 11.2 },
  'letter-a': { x: 22.9, y: 88.8, w: 9, h: 11.2 },
  'letter-b': { x: 22.9, y: 75.6, w: 9, h: 11.2 },
  'letter-c': { x: 22.9, y: 62.4, w: 9, h: 11.2 },
  'letter-d': { x: 22.9, y: 49.2, w: 9, h: 11.2 },
  'letter-e': { x: 22.9, y: 36, w: 9, h: 11.2 },
  'letter-f': { x: 11.9, y: 88.8, w: 9, h: 11.2 },
  'letter-g': { x: 11.9, y: 75.6, w: 9, h: 11.2 },
  'letter-h': { x: 11.9, y: 62.4, w: 9, h: 11.2 },
  'letter-i': { x: 11.9, y: 49.2, w: 9, h: 11.2 },
  'letter-j': { x: 11.9, y: 36, w: 9, h: 11.2 },
  'letter-k': { x: 0, y: 88.8, w: 9, h: 11.2 },
  'letter-l': { x: 0, y: 75.6, w: 9, h: 11.2 },
  'letter-m': { x: 0, y: 62.4, w: 9.9, h: 11.2 },
  'letter-n': { x: 0, y: 49.2, w: 9, h: 11.2 },
  'letter-o': { x: 0, y: 36, w: 9, h: 11.2 },
  'letter-p': { x: 150.1, y: 36, w: 9, h: 11.2 },
  'letter-q': { x: 150.1, y: 49.2, w: 9, h: 11.2 },
  'letter-r': { x: 151, y: 62.4, w: 9, h: 11.2 },
  'letter-s': { x: 150.1, y: 75.6, w: 9, h: 11.2 },
  'letter-t': { x: 150.1, y: 88.8, w: 9, h: 11.2 },
  'letter-u': { x: 139.1, y: 36, w: 9, h: 11.2 },
  'letter-v': { x: 139.1, y: 49.2, w: 9, h: 11.2 },
  'letter-w': { x: 139.1, y: 62.4, w: 9.9, h: 11.2 },
  'letter-x': { x: 139.1, y: 75.6, w: 9, h: 11.2 },
  'letter-y': { x: 139.1, y: 88.8, w: 9, h: 11.2 },
  'letter-z': { x: 128.1, y: 36, w: 9, h: 11.2 },
};

// The SPEAK tile: in the top band beside DELETE, its bottom edge (20.21) above the Rest_Zone's top edge (37) (SAF-7).
const SPEAK_REF: Rect = { x: 48, y: 9, w: 27.31, h: 11.2 };

function buildTable(): readonly LayoutEntry[] {
  const entries: LayoutEntry[] = [
    // Fixed_Targets and Confirm_Targets: the shared frame every candidate in layout-candidates.md uses.
    { id: 'call', kind: 'urgent', tier: null, levels: ALL_LEVELS, referenceRect: { x: 2, y: 9, w: 44, h: 25 } },
    { id: 'cant-breathe', kind: 'urgent', tier: null, levels: ALL_LEVELS, referenceRect: { x: 114, y: 9, w: 44, h: 25 } },
    { id: 'yes', kind: 'answer', tier: 1, levels: ALL_LEVELS, referenceRect: { x: 39, y: 37, w: 25, h: 26 } },
    { id: 'no', kind: 'answer', tier: 1, levels: ALL_LEVELS, referenceRect: { x: 96, y: 37, w: 25, h: 26 } },
    { id: 'confirm-call', kind: 'confirm', tier: null, levels: ALL_LEVELS, referenceRect: { x: 48, y: 9, w: 48, h: 25 } },
    {
      id: 'confirm-cant-breathe', kind: 'confirm', tier: null, levels: ALL_LEVELS,
      referenceRect: { x: 48, y: 9, w: 64, h: 26 },
    },
    // SPEAK: Level 3 only, above the Rest_Zone (SAF-7). Hidden under a shown Confirm_Target (1.11, 10.10).
    { id: 'speak', kind: 'speak', tier: 2, levels: [3], referenceRect: SPEAK_REF },
    // MORE and BACK: Level 2 only, shown on every page (no Usage_Tier; see the UsageTier doc comment). In the two bottom
    // corners under the third side row (spec candlelight-costume, CND-4): navigation, so the farthest slots on the board.
    { id: 'more', kind: 'switch', tier: null, levels: [2], page: 'both', referenceRect: { x: 0, y: 90.75, w: 24, h: 9.25 } },
    { id: 'back', kind: 'switch', tier: null, levels: [2], page: 'both', referenceRect: { x: 136, y: 90.75, w: 24, h: 9.25 } },
  ];
  // Level 2 needs, each on its one page.
  for (const id of NEED_TARGET_IDS) {
    const { tier, page, rect } = NEED_RECTS[id];
    entries.push({ id, kind: 'need', tier, page, levels: [2], referenceRect: rect });
  }
  // Level 3 letters, SPACE and DELETE.
  for (const id of [...LETTER_TARGET_IDS, 'space', 'delete'] as const) {
    const rect = LEVEL3_TILES[id];
    if (rect === undefined) throw new Error(`layout: no Level 3 tile for ${id}`);
    const kind: TargetKind = id === 'space' || id === 'delete' ? 'spelling-key' : 'letter';
    entries.push({ id, kind, tier: 2, levels: [3], referenceRect: rect });
  }
  return entries;
}

/** The Layout_Table: every Target and Confirm_Target, each once (Requirement 1.1). */
export const LAYOUT_TABLE: readonly LayoutEntry[] = buildTable();

const ENTRY_BY_ID: ReadonlyMap<TargetId, LayoutEntry> = new Map(LAYOUT_TABLE.map((e) => [e.id, e]));

/** The table entry for an id, or undefined if the id is not a Target or Confirm_Target. */
export function layoutEntry(id: TargetId): LayoutEntry | undefined {
  return ENTRY_BY_ID.get(id);
}

/**
 * The rectangle of a Target or Confirm_Target at the Board width W, in Board_Units. Takes no Level and no
 * Skin (Requirement 1.2): a Target has exactly one rectangle, anchored on the Board centre.
 */
export function targetRect(id: TargetId, widthUnits: number): Rect {
  const entry = ENTRY_BY_ID.get(id);
  if (entry === undefined) throw new Error(`layout: no rectangle for ${id}`);
  return atWidth(entry.referenceRect, widthUnits);
}

/** The Confirm_Target rectangle for an Urgent_Target, at the Board width W (Requirement 10.1, 10.2). */
export function confirmRect(urgent: UrgentTargetId, widthUnits: number): Rect {
  const id: ConfirmTargetId = urgent === 'call' ? 'confirm-call' : 'confirm-cant-breathe';
  return targetRect(id, widthUnits);
}

// ---------------------------------------------------------------------------------------------------------------
// The Targets shown at a Level (and, at Level 2, a page).
// ---------------------------------------------------------------------------------------------------------------

/**
 * The ids shown as Targets at a Level, in table order, Confirm_Targets excluded (Requirement 2.2 to 2.4).
 * Level 1: YES, NO, CALL, CAN'T BREATHE. Level 2 adds one page of needs (`page`, default 1) plus MORE and
 * BACK. Level 3 adds the letters, SPACE, DELETE, SPEAK and shows no switch target (its one page holds every
 * key). The Confirm_Targets are not here; a confirm shows only after its Urgent_Target is selected
 * (confirmRect gives its rectangle). Switching Level always resets Level 2 to page 1 (task 5.1 decision);
 * callers that remember the current page do so themselves -- this function takes the page as an input and
 * keeps no state of its own, like every other export in this file.
 */
export function shownTargetIds(level: Level, page: Level2Page = 1): readonly TargetId[] {
  return LAYOUT_TABLE.filter((e) => {
    if (e.kind === 'confirm') return false;
    if (!e.levels.includes(level)) return false;
    if (level !== 2 || e.page === undefined) return true;
    return e.page === 'both' || e.page === page;
  }).map((e) => e.id);
}

/**
 * The shown Targets at a Level (and, at Level 2, a page) with their rectangles at the Board width W,
 * Confirm_Targets excluded. `src/board/model.ts` and `src/board/sim-runner.ts` read this each tick.
 */
export function rectsForLevel(
  level: Level,
  widthUnits: number,
  page: Level2Page = 1,
): readonly { id: TargetId; rect: Rect }[] {
  return shownTargetIds(level, page).map((id) => ({ id, rect: targetRect(id, widthUnits) }));
}

// ---------------------------------------------------------------------------------------------------------------
// The lines, the panels, the Nurse_Handle and the Nurse_Drawer.
//
// The lines (Clock_Line, Visitor_Hint, Demo_Banner, Message_Strip, Spelling_Line) and the Nurse_Handle sit
// outside every Target and Confirm_Target rectangle on every Level (Requirement 4.5, 17.1), except that the
// Message_Strip MAY cover a non-protected Target while it shows a sentence (4.5 as amended): a covered
// Target does not charge (1.11), and the strip never covers CALL, CAN'T BREATHE, YES, NO or either
// Confirm_Target, all of which sit at y <= 64.
//
// The panels and the drawer (pause message, Alert_Panel, Nurse_Drawer) cover no part of
// CALL, CAN'T BREATHE, YES, NO or either Confirm_Target -- all of which sit at y <= 64 -- so each panel
// lives in the bottom band (y >= 64), where it may cover needs, letters or the strip (1.11). Requirements
// 8.11, 11.6, 16.10, 17.7.
// ---------------------------------------------------------------------------------------------------------------

/** The Message_Strip's two states (13.14, 13.15): 5vmin steady, or 8vmin for 8 seconds after a selection. */
export type MessageStripState = 'steady' | 'swell';

// Steady: the width already held the longest 5vmin sentence with room to spare; the height was short by 0.004
// units, so the top moves up 0.5 to 80.08 (still below the Spelling_Line's bottom edge, 80). Inner height 16.92
// against 16.42 needed (13.14). Swell: 106 wide against 97.24 needed (was 100.24, zero margin), and the top moves
// up 1 to 69.72 for height margin (27.28 inner against 26.28 needed). The swell may cover non-protected Targets (4.5).
const MESSAGE_STRIP_STEADY_REF: Rect = { x: 48.11, y: 80.08, w: 63.78, h: 19.92 }; // 5vmin, two lines
const MESSAGE_STRIP_SWELL_REF: Rect = { x: 27, y: 69.72, w: 106, h: 30.28 }; // 8vmin, two lines, 8s
// Task 5.2 (amendment, design.md "Level 3 Spelling_Line gap"): the top edge moves from y 63 to y 65, so YES and NO
// (whose bottom edge is y 63) keep the 2-unit gap of Requirement 3.4. The bottom edge stays at 80, just above the
// strip's steady top (80.08). Clear of every Level 3 tile: the row-3 letters end at x 31 and resume at x 123, and
// letter-y and letter-z sit at y 82, 2 units below the line. Holds the line at 5vmin or more (Requirement 14.8).
const SPELLING_LINE_REF: Rect = { x: 39, y: 65, w: 82, h: 15 };
const CLOCK_LINE_REF: Rect = { x: 45.4, y: 0.2, w: 88.3, h: 7.6 };
const VISITOR_HINT_REF: Rect = { x: 9.7, y: 0.2, w: 35.2, h: 7.6 };
const DEMO_BANNER_REF: Rect = { x: 134.2, y: 0.2, w: 16.8, h: 7.6 };
const NURSE_HANDLE_REF: Rect = { x: 0, y: 0, w: 9.2, h: 8.5 }; // >= 44 x 44 CSS px at every viewport (3.7)
// The top-centre band: SPEAK, the tier-2 page-1 needs and a shown Confirm_Target all occupy part of it, and
// it is reused as the overlay fallback slot for two things that never coexist with those: the pause-reason
// exception (8.6, 22.2 as amended) and the Unconfirmed_Notices' fallback while an Alert_Panel holds the
// bottom band (17.11 as amended). See pauseReasonWithAlertRect and unconfirmedNoticesFallbackRect below.
const TOP_CENTRE_BAND_REF: Rect = { x: 48, y: 9, w: 64, h: 26 };
const ALERT_PANEL_REF: Rect = { x: 0, y: 64, w: 160, h: 36 }; // the full bottom band (icu-nurse-layout.md item 1)
const NURSE_DRAWER_REF: Rect = { x: 0, y: 64, w: 160, h: 36 };
const PAUSE_MESSAGE_REF: Rect = { x: 0, y: 64, w: 160, h: 36 }; // the full bottom band, alone (icu-nurse-layout.md item 7)

// The Unconfirmed_Notices rectangle (17.11 as amended): both lines, CAN'T BREATHE first, at >= 4vmin,
// computed from the real measured text (src/board/text-fit.ts) rather than a hand-picked box, so a future
// wording change to either notice re-sizes this rectangle instead of silently overflowing it.
const UNCONFIRMED_NOTICE_CAP = 4; // >= 4vmin (TUNE), Requirement 17.11 as amended
const UNCONFIRMED_NOTICE_ROWS: readonly TextRow[] = [
  { lines: [UNCONFIRMED_HANDLE_TEXT['cant-breathe']], cap: UNCONFIRMED_NOTICE_CAP }, // CAN'T BREATHE named first
  { lines: [UNCONFIRMED_HANDLE_TEXT.call], cap: UNCONFIRMED_NOTICE_CAP },
];
const UNCONFIRMED_NOTICES_WIDTH = rowsWidth(UNCONFIRMED_NOTICE_ROWS) + 2 * BORDERLESS_PADDING;
const UNCONFIRMED_NOTICES_HEIGHT = rowsHeight(UNCONFIRMED_NOTICE_ROWS) + 2 * BORDERLESS_PADDING;
const UNCONFIRMED_NOTICES_REF: Rect = {
  x: (REFERENCE_WIDTH_UNITS - UNCONFIRMED_NOTICES_WIDTH) / 2,
  y: 64,
  w: UNCONFIRMED_NOTICES_WIDTH,
  h: UNCONFIRMED_NOTICES_HEIGHT,
};

/** The Message_Strip rectangle (Requirement 13.14, 13.15): 5vmin steady, or 8vmin for 8s after a selection. */
export function messageStripRect(widthUnits: number, state: MessageStripState = 'steady'): Rect {
  return atWidth(state === 'swell' ? MESSAGE_STRIP_SWELL_REF : MESSAGE_STRIP_STEADY_REF, widthUnits);
}

// The swollen strip (x 27 to 133) reaches 4 units into the side columns, which start or end at 31 and 129 at the
// reference width. Before this change the whole rectangle was an overlay, so TOO HOT, TOO COLD, TOILET and LIGHTS drew whole
// on screen but could not charge for the 8 s after every sentence (with a sentence every 7.5 s, nearly all the time), and
// for good while speech was unavailable. The tiles are drawn over the strip's edges; only the band between the side
// columns blocks Targets. Every fixed sentence fits inside it but "I can't breathe. Please come now.", which comes with
// the Alert_Panel over the whole bottom band anyway.
const STRIP_TEXT_BAND_REF = { x0: 32, x1: 128 } as const;

/** The part of a Message_Strip rectangle that blocks Targets: the strip clipped to the band between the side columns. */
export function messageStripBlockingRect(strip: Rect, widthUnits: number): Rect {
  const shift = (widthUnits - REFERENCE_WIDTH_UNITS) / 2;
  const x0 = Math.max(strip.x, STRIP_TEXT_BAND_REF.x0 + shift);
  const x1 = Math.min(strip.x + strip.w, STRIP_TEXT_BAND_REF.x1 + shift);
  return { x: x0, y: strip.y, w: Math.max(0, x1 - x0), h: strip.h };
}
/** The Spelling_Line rectangle, shown at Level 3 (Requirement 14.8, 4.5). */
export function spellingLineRect(widthUnits: number): Rect { return atWidth(SPELLING_LINE_REF, widthUnits); }
/** The Clock_Line rectangle, shown on every screen (Requirement 4.1). */
export function clockLineRect(widthUnits: number): Rect { return atWidth(CLOCK_LINE_REF, widthUnits); }
/** The Visitor_Hint rectangle (Requirement 4.3); the pause message shows in its place (8.8). */
export function visitorHintRect(widthUnits: number): Rect { return atWidth(VISITOR_HINT_REF, widthUnits); }
/** The Demo_Banner rectangle, shown on every screen of a Demo_Session (Requirement 4.4). */
export function demoBannerRect(widthUnits: number): Rect { return atWidth(DEMO_BANNER_REF, widthUnits); }
/** The Nurse_Handle rectangle (Requirement 17.1): a fixed edge button, outside every Target. */
export function nurseHandleRect(widthUnits: number): Rect { return atWidth(NURSE_HANDLE_REF, widthUnits); }
/** The top-centre band shared by SPEAK, the tier-2 page-1 needs, a shown Confirm_Target, and the two overlay
 *  fallbacks below. Exported so callers can reason about the shared slot directly. */
export function topCentreBandRect(widthUnits: number): Rect { return atWidth(TOP_CENTRE_BAND_REF, widthUnits); }
/** The Alert_Panel rectangle (Requirement 11.1); covers no protected Target (11.6). */
export function alertPanelRect(widthUnits: number): Rect { return atWidth(ALERT_PANEL_REF, widthUnits); }
/** The Nurse_Drawer rectangle (Requirement 17.3); covers no protected Target (17.7). */
export function nurseDrawerRect(widthUnits: number): Rect { return atWidth(NURSE_DRAWER_REF, widthUnits); }
/** The pause-message panel rectangle (Requirement 8.6), alone in the bottom band; covers no protected Target (8.11). */
export function pauseMessageRect(widthUnits: number): Rect { return atWidth(PAUSE_MESSAGE_REF, widthUnits); }
/**
 * The pause-reason rectangle for the documented exception (Requirement 8.6, 22.2 as amended): while an
 * Alert_Panel also needs the bottom band, the reason line shows in the top-centre band instead, at >= 7vmin
 * rather than the usual 8vmin floor (layout-candidates.md, "Wall 3"). A Pause closes an open Confirm_Offer
 * (10.8), so this never has to share the top-centre band with a shown Confirm_Target.
 */
export function pauseReasonWithAlertRect(widthUnits: number): Rect { return topCentreBandRect(widthUnits); }
/** The Unconfirmed_Notices rectangle (17.11 as amended): both lines, CAN'T BREATHE first, at >= 4vmin, shown
 *  whenever no Alert_Panel holds the bottom band. */
export function unconfirmedNoticesRect(widthUnits: number): Rect { return atWidth(UNCONFIRMED_NOTICES_REF, widthUnits); }
/**
 * RETIRED by the task 5.2 amendment to Requirement 17.11 (design.md, "Unconfirmed_Notices while an Alert_Panel is
 * up"): while an Alert_Panel holds the bottom band, the on-screen notices are hidden, and the Nurse_Handle's notice
 * mark and the Nurse_Drawer carry the notice instead. Nothing draws this rectangle any more. It stays exported only
 * because layout.lay-1.test.ts names it in its Skin-and-Level argument scan (Requirement 1.2 applies to every
 * exported getter); the two must be removed together in a later cleanup.
 */
export function unconfirmedNoticesFallbackRect(widthUnits: number): Rect { return topCentreBandRect(widthUnits); }

// ---------------------------------------------------------------------------------------------------------------
// The camera's doorway pieces (spec camera-calibration; Requirements 3.5, 5.1, 6.3, 7.1; the icu nurse's
// blockers 1 and 2). The bottom band (y >= 64, clear of every protected Target) is the doorway slot: the one
// place a visitor reads from the door. Its ownership, highest first, each yielding to the ones above:
//   1. Alert_Panel, Nurse_Drawer (as in first slice; the sign and every camera piece yield).
//   2. The cannot-call line, while a patient's camera session is down (3.5): it owns the band at 8vmin, and the
//      camera state's own message shows in the Nurse_Drawer and at the handle instead.
//   3. The pause message, full band when it is alone, the lower slot when the camera sign is above it. While it
//      shows, the calibration view is hidden outright — a prompt painted beneath it is an invisible prompt.
//   4. The calibration view (7.1): a measuring step's word, patient line, nurse line and number (or the neutral
//      step's budget line) own the whole band at their pinned sizes — about 26 of its 36 units; the lower slot
//      under the sign holds only 22 and cut the budget line off (task 18's audit). The sign yields for the
//      measuring seconds; the thank-you, the too-small line and "Continue calibration?" are one line each and
//      sit in the lower slot beside it.
//   5. The camera sign, "Camera on" at 7vmin (5.1): the band's default occupant while the camera tracks.
// The sign yields, too, to the patient's own typed letters: at Level 3 the Spelling_Line's text sits in the
// same rows, and the word the patient is spelling is what this screen is for.
// ---------------------------------------------------------------------------------------------------------------

/** Where the doorway pieces start: the top of the bottom band, clear of every protected Target (y <= 64). */
const DOORWAY_Y = 64;
/** The lower doorway slot: under the sign, above the band's bottom edge (Requirement 8.6's band minus the sign). */
const DOORWAY_LOWER_Y = 78;

/** The camera sign's cap height: at least 7vmin (TUNE), the pause reason's doorway standard (5.1, blocker 2). */
const CAMERA_SIGN_CAP = 7;
const CAMERA_SIGN_ROWS: readonly TextRow[] = [{ lines: [CAMERA_SIGN], cap: CAMERA_SIGN_CAP }];
const CAMERA_SIGN_REF: Rect = {
  x: (REFERENCE_WIDTH_UNITS - (rowsWidth(CAMERA_SIGN_ROWS) + 2 * BORDERLESS_PADDING)) / 2,
  y: DOORWAY_Y,
  w: rowsWidth(CAMERA_SIGN_ROWS) + 2 * BORDERLESS_PADDING,
  h: rowsHeight(CAMERA_SIGN_ROWS) + 2 * BORDERLESS_PADDING,
};

/** The cannot-call line's cap height: 8vmin or more (3.5, blocker 1), on two balanced lines. */
const CANNOT_CALL_CAP = 8;
const CANNOT_CALL_ROWS: readonly TextRow[] = [{ lines: balancedLines(CANNOT_CALL_LINE, 2), cap: CANNOT_CALL_CAP }];
const CANNOT_CALL_REF: Rect = {
  x: (REFERENCE_WIDTH_UNITS - (rowsWidth(CANNOT_CALL_ROWS) + 2 * BORDERLESS_PADDING)) / 2,
  y: DOORWAY_Y,
  w: rowsWidth(CANNOT_CALL_ROWS) + 2 * BORDERLESS_PADDING,
  h: rowsHeight(CANNOT_CALL_ROWS) + 2 * BORDERLESS_PADDING,
};

/** The camera-on sign rectangle (Requirement 5.1): the doorway band's top slot, on every screen while the camera is on. */
export function cameraSignRect(widthUnits: number): Rect { return atWidth(CAMERA_SIGN_REF, widthUnits); }
/** The cannot-call line's rectangle (Requirement 3.5): the doorway band at 8vmin, while a patient's session is down. */
export function cannotCallRect(widthUnits: number): Rect { return atWidth(CANNOT_CALL_REF, widthUnits); }
/** The pause message in its lower doorway slot: the sign is above it, so it does not take the full band. */
export function pauseMessageLowRect(widthUnits: number): Rect {
  return { x: 0, y: DOORWAY_LOWER_Y, w: widthUnits, h: BOARD_HEIGHT_UNITS - DOORWAY_LOWER_Y };
}
/** The calibration view's rectangle (Requirement 7.1): the lower doorway slot, under the camera sign. */
export function calibrationViewRect(widthUnits: number): Rect { return pauseMessageLowRect(widthUnits); }

/**
 * The live preview's rectangle (Requirement 6.1, 6.3): the camera's own picture, shown only while the nurse adjusts
 * it or a Calibration_Session runs, with its reason line inside the top edge. It clears the protected Targets (all
 * at x <= 121 or y <= 34), every coexisting panel (the doorway band's owners, the spelling line, the strips) and
 * the Rest_Zone with its mirror, and never shows on the pain or ask screens (6.2 as amended), where it once covered
 * the top of the pain scale and an ask choice.
 *
 * The board has no free rectangle of usable size above the doorway band — the needs column (x 129..160), the
 * letters' legs, YES, NO and REST fill every band of y 36..64 — so the preview sits on the right column's first
 * row and covers the least it can: on Level 2 page 1 MOVE ME and on page 2 THE TUBE (one need per page), and on
 * Level 3 the letters P, Q, U, V and Z (the right leg's first two rows). LIGHTS (the owner's report: the picture
 * stood on it), TOILET, every other need and every other letter stay visible and charging, and Level 1 loses
 * nothing. The height stops 0.25 above LIGHTS' row (y 54.25); shrinking further to free Q and V (row 2 begins at
 * y 49.2) would leave a picture about seven units tall — too small for the nurse to aim a camera with — so the
 * five letters are the price of a picture that works. The width is the needs column's own 31, so the covered tile
 * and the picture line up.
 */
const PREVIEW_REF: Rect = { x: 129, y: 36, w: 31, h: 18 };
export function previewRect(widthUnits: number): Rect { return atWidth(PREVIEW_REF, widthUnits); }

/**
 * The face's frame (spec candlelight-costume, CND-75): the simulated patient's whole picture, 4 to 3, the same
 * 22 by 16.5 Board_Units in each of its three places — never cropped and never zoomed (CND-69) — and the caption under it,
 * two lines. Before, the face stood in a wide oval 64 units across, three times the width of its own picture.
 */
export const FACE_FRAME_UNITS = { w: 22, h: 16.5 } as const;
export const FACE_CAPTION_UNITS = 6.6;

/** The face's window — its frame and the caption under it — centred in `outer`, which keeps its own width. */
export function faceWindowIn(outer: Rect): Rect {
  const h = FACE_FRAME_UNITS.h + FACE_CAPTION_UNITS;
  return { x: outer.x + (outer.w - FACE_FRAME_UNITS.w) / 2, y: outer.y + (outer.h - h) / 2, w: FACE_FRAME_UNITS.w, h };
}

/**
 * The Pause-for-care control beside the Nurse_Handle (Requirement 11.4, blocker 2): a fixed edge button like the
 * handle, so care can pause selection without opening the drawer. Its 9.2 units of width are 44 CSS px or more at
 * every viewport the handle's own comment works at (3.7). It sits under the Visitor_Hint's rectangle, whose text
 * starts above it, so nothing moves in the first-slice table.
 */
const CARE_CONTROL_REF: Rect = { x: 9.2, y: 0, w: 9.2, h: 8.5 };
export function careControlRect(widthUnits: number): Rect { return atWidth(CARE_CONTROL_REF, widthUnits); }

// ---------------------------------------------------------------------------------------------------------------
// Spec 3 (pain-ask-orientation-log): Level 2 page 2 orientation triggers, Pain_Flow, Ask_Mode, Orientation_Card.
//
// Every rectangle is authored at REFERENCE_WIDTH_UNITS = 160 and shifted via atWidth(). None overlaps CALL,
// CAN'T BREATHE, Rest_Zone (with >= 2-unit gap), the head-drop zone below REST (x in [66, 94], y >= 63),
// Confirm_Offer (x in [48, 112], y in [9, 35]), Camera on (y in [64, 78] centred), or steady Message_Strip
// (x in [48.11, 111.89], y >= 80.08). No function takes a Skin argument (LAY-1).
// ---------------------------------------------------------------------------------------------------------------

export type ModeTargetLayout = {
  readonly id: string;
  readonly rect: Rect;
  readonly lines: readonly string[];
};

/** Level 2 page 2 orientation triggers (Requirements 4.6, 6.1): in the second side row, the size of a need tile, clear of
 * all page-2 needs, the drop zone and every overlay (spec candlelight-costume, CND-4). Their bottom edge stops above the
 * swollen Message_Strip (y 69.72): the tiles reached 0.78 units into it, a covered Target is not chargeable, and a sentence
 * held both for its 8 seconds — for good without speech (found in QA: WHERE AM I never answered after MORE). */
const LEVEL2_ORIENTATION_TRIGGERS_REF: readonly { readonly id: 'where-am-i' | 'what-day'; readonly rect: Rect; readonly lines: readonly string[] }[] = [
  { id: 'where-am-i', rect: { x: 0, y: 54.25, w: 31, h: 15.25 }, lines: ['WHERE', 'AM I'] },
  { id: 'what-day', rect: { x: 129, y: 54.25, w: 31, h: 15.25 }, lines: ['WHAT', 'DAY IS IT'] },
];

export function orientationTriggerTargets(widthUnits: number): readonly ModeTargetLayout[] {
  return LEVEL2_ORIENTATION_TRIGGERS_REF.map((entry) => ({
    id: entry.id,
    rect: atWidth(entry.rect, widthUnits),
    lines: entry.lines,
  }));
}

/** Shared prompt box at the top-centre band for Pain_Flow and Ask_Mode (yields whenever a Confirm_Offer is open). */
export function modePromptRect(widthUnits: number): Rect {
  return atWidth({ x: 48, y: 9, w: 64, h: 25 }, widthUnits);
}

/** Orientation_Card layout (Requirement 4.2, 4.3): OK sits beside REST, clear of the head-drop zone below REST. */
const ORIENTATION_OK_REF: Rect = { x: 96, y: 37, w: 28, h: 26 };
const ORIENTATION_CLOCK_REF: Rect = { x: 48, y: 9, w: 64, h: 25 };
const ORIENTATION_BODY_REF: Rect = { x: 10, y: 66, w: 140, h: 32 };
/** The try-it panel beside the wake-up card: the open band left of the Rest_Zone (x 66), under CALL, over the card's words. */
const TRY_IT_REF: Rect = { x: 6, y: 37, w: 56, h: 26 };

/** The try-it panel's rectangle (TRY_IT in the copy): click-only, on the wake-up card's screen only. */
export function tryItRect(widthUnits: number): Rect {
  return atWidth(TRY_IT_REF, widthUnits);
}

export function orientationCardLayout(widthUnits: number): {
  readonly okTarget: ModeTargetLayout;
  readonly clockRect: Rect;
  readonly bodyRect: Rect;
} {
  return {
    okTarget: { id: 'orientation-ok', rect: atWidth(ORIENTATION_OK_REF, widthUnits), lines: [ORIENTATION_OK_LABEL] },
    clockRect: atWidth(ORIENTATION_CLOCK_REF, widthUnits),
    bodyRect: atWidth(ORIENTATION_BODY_REF, widthUnits),
  };
}

/**
 * Pain_Flow step 1 (0..10 + NOT SURE + NOT NOW): large tiles (>= 19x13), 0 far left, 10 far right, drop zone empty.
 * The skip and exit tiles sit in the left column outside MESSAGE_STRIP_SWELL_REF (x in [27, 133]), as step 3 and Ask_Mode
 * do, so a swollen strip — 8 s after a sentence, and the whole time where speech is missing (13.9) — never disables
 * them: every step stays skippable while it shows (PAIN-2; icu-nurse second pass, finding 2).
 */
const PAIN_AMOUNT_REF: readonly ModeTargetLayout[] = [
  { id: 'pain-0', rect: { x: 2, y: 36, w: 19, h: 13 }, lines: ['0'] },
  { id: 'pain-1', rect: { x: 23, y: 36, w: 19, h: 13 }, lines: ['1'] },
  { id: 'pain-2', rect: { x: 44, y: 36, w: 19, h: 13 }, lines: ['2'] },
  { id: 'pain-3', rect: { x: 2, y: 51, w: 19, h: 13 }, lines: ['3'] },
  { id: 'pain-4', rect: { x: 23, y: 51, w: 19, h: 13 }, lines: ['4'] },
  { id: 'pain-5', rect: { x: 44, y: 51, w: 19, h: 13 }, lines: ['5'] },
  { id: 'pain-6', rect: { x: 97, y: 36, w: 19, h: 13 }, lines: ['6'] },
  { id: 'pain-7', rect: { x: 118, y: 36, w: 19, h: 13 }, lines: ['7'] },
  { id: 'pain-8', rect: { x: 139, y: 36, w: 19, h: 13 }, lines: ['8'] },
  { id: 'pain-9', rect: { x: 118, y: 51, w: 19, h: 13 }, lines: ['9'] },   // 9 and 10 the width of 0 to 8, under 7 and 8
  { id: 'pain-10', rect: { x: 139, y: 51, w: 19, h: 13 }, lines: ['10'] },
  { id: 'pain-skip-amount', rect: { x: 2, y: 66, w: 23, h: 15 }, lines: ['NOT', 'SURE'] },
  { id: 'pain-not-now', rect: { x: 2, y: 83, w: 23, h: 15 }, lines: ['NOT', 'NOW'] },
];

const REGION_RECTS_REF: Readonly<Record<BodyRegionId, Rect>> = {
  head: { x: 2, y: 36, w: 29, h: 13 },
  throat: { x: 33, y: 36, w: 30, h: 13 },
  chest: { x: 2, y: 51, w: 29, h: 13 },
  stomach: { x: 33, y: 51, w: 30, h: 13 },
  arms: { x: 2, y: 66, w: 21, h: 14 },
  legs: { x: 25, y: 66, w: 21, h: 14 },
  back: { x: 97, y: 36, w: 61, h: 13 },
  other: { x: 97, y: 51, w: 61, h: 13 },
  everywhere: { x: 114, y: 66, w: 44, h: 14 },
};

const PAIN_LOCATION_REF: readonly ModeTargetLayout[] = [
  ...(Object.keys(REGION_RECTS_REF) as BodyRegionId[]).map((region) => ({
    id: `pain-loc-${region}`,
    rect: REGION_RECTS_REF[region],
    lines: [PAIN_REGION_LABELS[region]],
  })),
  // CHANGE NUMBER and NOT NOW sit outside MESSAGE_STRIP_SWELL_REF (x in [27, 133]), as step 3 and Ask_Mode do, so a
  // swollen strip never disables the way back or the way out (PAIN-2; icu-nurse second pass, finding 2).
  // SKIP narrows to the swell's right edge so NOT NOW's safe slot stays free of it.
  { id: 'pain-change-number', rect: { x: 2, y: 82, w: 23, h: 16 }, lines: PAIN_CHANGE_NUMBER_LINES },
  { id: 'pain-not-now', rect: { x: 135, y: 82, w: 23, h: 16 }, lines: ['NOT', 'NOW'] },
  { id: 'pain-skip-location', rect: { x: 114, y: 82, w: 19, h: 16 }, lines: [PAIN_ACTION_LABELS.skip] },
];

const KIND_RECTS_REF: Readonly<Record<PainKindId, Rect>> = {
  sharp: { x: 2, y: 37, w: 60, h: 15 },
  burning: { x: 2, y: 54, w: 44, h: 15 },
  aching: { x: 98, y: 37, w: 60, h: 15 },
  pressure: { x: 114, y: 54, w: 44, h: 15 },
};

const PAIN_KIND_REF: readonly ModeTargetLayout[] = [
  ...(Object.keys(KIND_RECTS_REF) as PainKindId[]).map((kind) => ({
    id: `pain-kind-${kind}`,
    rect: KIND_RECTS_REF[kind],
    lines: [PAIN_KIND_LABELS[kind]],
  })),
  // Placed outside MESSAGE_STRIP_SWELL_REF (x in [27, 133]) so the 8 s swollen pain summary never covers NOT SURE or DONE.
  { id: 'pain-kind-not-sure', rect: { x: 2, y: 71, w: 23, h: 16 }, lines: ['NOT', 'SURE'] },
  { id: 'pain-done', rect: { x: 135, y: 71, w: 23, h: 16 }, lines: [PAIN_ACTION_LABELS.done] },
];

export function painModeTargets(step: 'amount' | 'location' | 'kind', widthUnits: number): readonly ModeTargetLayout[] {
  const list = step === 'amount' ? PAIN_AMOUNT_REF : step === 'location' ? PAIN_LOCATION_REF : PAIN_KIND_REF;
  return list.map((entry) => ({ ...entry, rect: atWidth(entry.rect, widthUnits) }));
}

/**
 * Ask_Mode choice slots (up to 5 choices: 1-3 primary choices + NOT SURE / SOMETHING ELSE + NOT NOW).
 * Bottom slots stay strictly outside MESSAGE_STRIP_SWELL_REF (x in [27, 133]) so a recent strip never covers them.
 */
const ASK_PRIMARY_SLOTS_REF: readonly Rect[] = [
  { x: 2, y: 37, w: 60, h: 25 },
  { x: 98, y: 37, w: 60, h: 25 },
  { x: 2, y: 64, w: 23, h: 15 },
];
const ASK_UNCERTAIN_SLOT_REF: Rect = { x: 2, y: 81, w: 23, h: 16 };
const ASK_NOT_NOW_SLOT_REF: Rect = { x: 135, y: 81, w: 23, h: 16 };

function askChoiceLines(label: string, narrowSlot: boolean): readonly string[] {
  if (!narrowSlot) return [label];
  if (label === 'NOT SURE') return ['NOT', 'SURE'];
  if (label === 'NOT NOW') return ['NOT', 'NOW'];
  if (label === 'SOMETHING ELSE') return ['SOMETHING', 'ELSE'];
  return [label];
}

export function askModeTargets(
  choices: readonly { readonly id: string; readonly label: string }[],
  widthUnits: number,
): readonly ModeTargetLayout[] {
  const count = choices.length;
  // Last two choices from createAskSession() are always [NOT SURE | SOMETHING ELSE, NOT NOW] (ATT-3).
  return choices.map((choice, index) => {
    let ref: Rect;
    let narrowSlot = false;
    if (index === count - 1) {
      ref = ASK_NOT_NOW_SLOT_REF;
      narrowSlot = true;
    } else if (index === count - 2) {
      ref = ASK_UNCERTAIN_SLOT_REF;
      narrowSlot = true;
    } else {
      ref = ASK_PRIMARY_SLOTS_REF[index] ?? ASK_PRIMARY_SLOTS_REF[0]!;
      narrowSlot = index === 2;
    }
    return { id: choice.id, rect: atWidth(ref, widthUnits), lines: askChoiceLines(choice.label, narrowSlot) };
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Spec 4 (night-language-ai-offline): Night_Mode WAKE target and Level 3 Completion_Strip.
// ---------------------------------------------------------------------------------------------------------------

/**
 * Night_Mode WAKE target (NGT-2, SAF-7, nurse item 9): centred horizontally, narrowed to 48 units wide, and placed
 * 9 units above the Rest_Zone (y in [9, 28] vs REST y in [37, 63]) so head drops, sideways rolls, and mild upward
 * pillow tilts during sleep never trigger accidental wakes. Takes no Skin argument (LAY-1).
 */
const WAKE_TARGET_REF: Rect = { x: 56, y: 9, w: 48, h: 19 };
export function wakeTargetRect(widthUnits: number): Rect { return atWidth(WAKE_TARGET_REF, widthUnits); }

/**
 * Level 3 local Completion_Strip slot (Spec 4 Req 6.2; nurse blocker 3): strictly clear of the head-drop zone
 * (x in [66, 94], y >= 63), all 29 Level 3 keys, REST, Camera on, and the steady Message_Strip (x in [48.11, 111.89],
 * y >= 80.08). suggest-0 yields automatically to Confirm_Offer.
 *
 * One slot, not two (spec candlelight-costume, CND-1): the letters in reading order on the arch leave exactly one
 * legal wide space, the right half of the top band's second row, and it holds any one-word completion of the
 * vocabulary at 4.4vmin or more. A second slot would have to sit where the swollen Message_Strip covers it for the
 * eight seconds after every selection, which is exactly when a suggestion appears, so Level 3 shows the best match
 * alone rather than two cramped or covered ones. Nothing else changes: the first match is still suggest-0.
 */
const LEVEL3_COMPLETION_SLOTS_REF: readonly Rect[] = [
  { x: 77.31, y: 22.21, w: 34.69, h: 11.2 },    // the top band's second row, right of SPACE, under DELETE
];

export function level3CompletionTargets(
  completions: readonly string[],
  widthUnits: number,
): readonly ModeTargetLayout[] {
  return completions.slice(0, LEVEL3_COMPLETION_SLOTS_REF.length).map((word, index) => ({
    id: `suggest-${index}`,
    rect: atWidth(LEVEL3_COMPLETION_SLOTS_REF[index]!, widthUnits),
    lines: [word],
  }));
}
