// Spec candlelight-costume, CND-32: the frost on the Breathing Window pane may never sit over a letter, the Rest_Zone or
// the notices. The renderer builds the frost's mask from frostMaskBlocks(); this test proves, over every Level, viewport
// and copy-table label, that every Target's rectangle lands inside a blocked patch — with the growth margin that keeps
// the frost's own soft edge from crossing a tile's rim. The painted battery (CND-36) is the backstop.

import { describe, expect, it } from 'vitest';
import { initialEngineState } from '../selection/engine.ts';
import type { EngineEnv, Rect } from '../selection/types.ts';
import { startSkins } from '../skins/skin.ts';
import { FROST_FEATHER_UNITS, frostMaskBlocks, frostPatchesFor, frostSignature, frostThawFor, THAW_RADIUS_UNITS } from './costume.ts';
import { buildScreen, EMPTY_STRIP, NO_PAUSE_MESSAGE, type ScreenModel } from './model.ts';
import {
  LAYOUT_TABLE,
  LEVEL_2_PAGE_COUNT,
  REFERENCE_WIDTH_UNITS,
  boardWidthUnits,
  restZone,
  shownTargetIds,
  targetRect,
  unconfirmedNoticesRect,
  type Level2Page,
} from './layout.ts';

const W = REFERENCE_WIDTH_UNITS;
const VIEWPORTS = [
  { name: '1280x800', widthUnits: boardWidthUnits(1280, 800) },
  { name: '1366x768', widthUnits: boardWidthUnits(1366, 768) },
  { name: '1920x1080', widthUnits: boardWidthUnits(1920, 1080) },
];

function containsRect(outer: Rect, inner: Rect): boolean {
  return inner.x >= outer.x - 1e-9 && inner.y >= outer.y - 1e-9
    && inner.x + inner.w <= outer.x + outer.w + 1e-9
    && inner.y + inner.h <= outer.y + outer.h + 1e-9;
}

describe('CND-32 the frost never covers a choice', () => {
  it('CND-32: over every Level, page, viewport and Target, the Target lands inside a blocked frost patch', () => {
    const pages: readonly Level2Page[] = [1, 2];
    for (const { name, widthUnits } of VIEWPORTS) {
      for (const level of [1, 2, 3] as const) {
        for (const page of level === 2 ? pages : [1 as Level2Page]) {
          const ids = shownTargetIds(level, page);
          const rects = ids.map((id) => targetRect(id, widthUnits));
          const rest = restZone(widthUnits);
          const notices = unconfirmedNoticesRect(widthUnits);
          const blocks = frostMaskBlocks(rects, rest, notices);
          for (const id of ids) {
            const r = targetRect(id, widthUnits);
            expect(
              blocks.some((b) => containsRect(b, r)),
              `${id} on Level ${level} page ${page} at ${name} is not inside any frost block`,
            ).toBe(true);
          }
          // The Rest_Zone (the word REST and the moon) is blocked with its own margin.
          expect(
            blocks.some((b) => containsRect(b, rest)),
            `the Rest_Zone at ${name} is not inside a frost block`,
          ).toBe(true);
          void W;
        }
      }
    }
  });

  it('CND-32: the Layout_Table entries at the reference width are all covered, each by its own grown patch', () => {
    const rects = LAYOUT_TABLE.map((entry) => targetRect(entry.id, W));
    const blocks = frostMaskBlocks(rects, restZone(W), unconfirmedNoticesRect(W));
    rects.forEach((r, i) => {
      expect(containsRect(blocks[i]!, r), `${LAYOUT_TABLE[i]!.id}`).toBe(true);
    });
    // The growth margin carries the feather: each patch is blurred by one unit, so the frost is back to nothing well
    // inside a tile's rim, and melts outward into the pane.
    const grown = blocks[0]!;
    expect(grown.w - LAYOUT_TABLE[0]!.referenceRect.w).toBeCloseTo(2 * FROST_FEATHER_UNITS, 6);
  });

  it('CND-32: the notices are blocked whenever they show, and nothing is blocked when nothing is passed', () => {
    const notices = unconfirmedNoticesRect(W);
    const withNotices = frostMaskBlocks([], restZone(W), notices);
    expect(withNotices.some((b) => containsRect(b, notices))).toBe(true);
    expect(frostMaskBlocks([], restZone(W), null).length).toBe(1);   // the Rest_Zone alone
  });

  it('CND-32: every Level 2 page shows its own needs, so the frost blocks re-derive per page', () => {
    expect(LEVEL_2_PAGE_COUNT).toBe(2);
    for (const page of [1, 2] as const) {
      const rects = shownTargetIds(2, page).map((id) => targetRect(id, W));
      expect(rects.length).toBeGreaterThan(0);
      const blocks = frostMaskBlocks(rects, restZone(W), null);
      rects.forEach((r, i) => expect(containsRect(blocks[i]!, r), `need ${i} page ${page}`).toBe(true));
    }
  });
});

// The mask was once built from the Level alone, on the first frame — while the Orientation_Card was up, with no letter
// on screen — and never rebuilt: on Level 3 the frost lay over every letter. These run frostPatchesFor()
// over the real screen model, the way the renderer does.
describe('CND-32 the frost mask is built from the screen it draws', () => {
  const ENV: EngineEnv = { tabHidden: false, narrowScreen: false, pausedForCare: false, careEndsAtMs: null, hasInput: true, soundUnlocked: true };
  const ORIENTATION = { pain: null, ask: null, orientationOpen: true, orientationPlace: 'hospital' as const, drawerTab: 'board' as const, clearLogArmed: false, logEntries: [] };
  const screen = (overrides: Partial<Parameters<typeof buildScreen>[0]> = {}): ScreenModel => buildScreen({
    engine: initialEngineState(), env: ENV, level: 3, page: 1, widthUnits: W,
    skin: startSkins({ demoSession: true, addressCandlelight: true }), tMs: 0, utcOffsetMin: 0, speechAvailable: true,
    strip: EMPTY_STRIP, pauseMessage: NO_PAUSE_MESSAGE, selectionCue: null, ...overrides,
  });
  const patchesOf = (s: ScreenModel): Rect[] => frostPatchesFor(s, s.strip.rect, W);

  it('CND-32: with the Orientation_Card up on Level 3 no letter is cleared; when the letters arrive, every one is', () => {
    const card = screen({ clinical: ORIENTATION });
    const board = screen();
    expect(card.targets.some((t) => t.id.startsWith('letter-'))).toBe(false);
    expect(patchesOf(card).length).toBeLessThan(patchesOf(board).length);
    // What the renderer compares, so it rebuilds the moment the screen changes.
    expect(frostSignature(patchesOf(card))).not.toBe(frostSignature(patchesOf(board)));
    const letters = board.targets.filter((t) => t.id.startsWith('letter-'));
    expect(letters).toHaveLength(26);
    for (const t of letters) {
      expect(patchesOf(board).some((p) => containsRect(p, t.rect)), t.id).toBe(true);
    }
  });

  it('CND-32: the spelled line sits on the glass, so it is cleared the moment there is one', () => {
    const spelled = screen({ engine: { ...initialEngineState(), spelling: 'HELLO' } });
    expect(spelled.spelling?.text).toBe('HELLO');
    expect(patchesOf(spelled).some((p) => containsRect(p, spelled.spelling!.rect))).toBe(true);
  });

  it('CND-32: the patches follow the width, and the same screen gives the same signature', () => {
    const wide = 177.86;
    const narrow = screen({ widthUnits: wide });
    expect(frostSignature(patchesOf(screen()))).not.toBe(frostSignature(frostPatchesFor(narrow, narrow.strip.rect, wide)));
    expect(frostSignature(patchesOf(screen()))).toBe(frostSignature(patchesOf(screen())));
  });
});

describe('CND-50 the thaw the pointer\'s light makes', () => {
  it('is a circle of THAW_RADIUS_UNITS on the pointer, in Board_Units, and nothing without a pointer', () => {
    expect(frostThawFor({ x: 12.5, y: 40.25 })).toEqual({ x: 12.5, y: 40.25, r: THAW_RADIUS_UNITS });
    expect(frostThawFor({ x: 0, y: 100 })).toEqual({ x: 0, y: 100, r: THAW_RADIUS_UNITS });
    expect(frostThawFor(null)).toBeNull();
    expect(frostThawFor(undefined)).toBeNull();
  });

  it('is the pointer\'s own numbers, never a reference to it', () => {
    const pointer = { x: 3, y: 4 };
    const thaw = frostThawFor(pointer)!;
    expect(thaw).not.toBe(pointer);
  });

  it('is smaller than the pool of light it rides in, and no wider than a third of the pane', () => {
    // The pool is a 24vmin radius (candlelight.css); the pane is 100 units tall.
    expect(THAW_RADIUS_UNITS).toBeLessThan(24);
    expect(THAW_RADIUS_UNITS).toBeLessThanOrEqual(100 / 3);
    expect(THAW_RADIUS_UNITS).toBeGreaterThan(FROST_FEATHER_UNITS);
  });
});
