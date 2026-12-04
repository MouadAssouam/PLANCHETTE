// The frost's ferns: laid out along the frame, the same way every time; and the patches that keep the frost off every word.
//
// Pure: no DOM, no clock, no mocks.

import { describe, expect, it } from 'vitest';
import { initialEngineState } from '../selection/engine.ts';
import type { EngineEnv, Rect } from '../selection/types.ts';
import { FROST_FEATHER_UNITS, frostPatchesFor } from '../board/costume.ts';
import { buildScreen, EMPTY_STRIP, NO_PAUSE_MESSAGE, type ScreenModel } from '../board/model.ts';
import { REFERENCE_WIDTH_UNITS } from '../board/layout.ts';
import { frostFerns } from './frost-ferns.ts';
import { startSkins } from './skin.ts';

const W = REFERENCE_WIDTH_UNITS;
const inside = (outer: Rect, inner: Rect): boolean =>
  outer.x <= inner.x && outer.y <= inner.y && outer.x + outer.w >= inner.x + inner.w && outer.y + outer.h >= inner.y + inner.h;

describe('The frost\'s ferns (CND-32)', () => {
  it('the same width gives the same ferns, twice over', () => {
    expect(frostFerns(W)).toEqual(frostFerns(W));
    expect(frostFerns(W).length).toBeGreaterThanOrEqual(150);
  });

  it('every fern stands on or outside the frame and points in, at any width', () => {
    for (const width of [100, 128, W, 178, 220]) {
      for (const f of frostFerns(width)) {
        const onLeft = f.x <= 0; const onRight = f.x >= width; const onTop = f.y <= 0; const onBottom = f.y >= 100;
        expect(onLeft || onRight || onTop || onBottom, `root ${f.x},${f.y} at width ${width}`).toBe(true);
        const rad = (f.angle * Math.PI) / 180;
        const dx = Math.cos(rad); const dy = Math.sin(rad);
        if (onLeft) expect(dx, `left fern points in, at ${width}`).toBeGreaterThan(0);
        if (onRight) expect(dx, `right fern points in, at ${width}`).toBeLessThan(0);
        if (onTop) expect(dy, `top fern points in, at ${width}`).toBeGreaterThan(0);
        if (onBottom) expect(dy, `bottom fern points in, at ${width}`).toBeLessThan(0);
        expect(f.scale).toBeGreaterThan(0);
        expect(f.scale).toBeLessThanOrEqual(16 + 1e-9);
        expect(f.opacity).toBeGreaterThanOrEqual(0.55);
        expect(f.opacity).toBeLessThan(0.95);
        expect([0, 1, 2]).toContain(f.kind);
      }
    }
  });

  it('a narrower board gets smaller ferns, a wider one keeps the reference', () => {
    const largest = (width: number): number => Math.max(...frostFerns(width).map((f) => f.scale));
    expect(largest(100)).toBeLessThanOrEqual(16 * (100 / 160) + 1e-9);
    expect(largest(128)).toBeLessThanOrEqual(16 * 0.8 + 1e-9);
    expect(largest(W)).toBeGreaterThan(largest(128));
    expect(largest(220)).toBeGreaterThan(largest(W) * 0.9);
  });
});

describe('CND-32: the frost keeps off the words on the glass', () => {
  const ENV: EngineEnv = { tabHidden: false, narrowScreen: false, pausedForCare: false, careEndsAtMs: null, hasInput: true, soundUnlocked: false };
  const screen = (overrides: Partial<Parameters<typeof buildScreen>[0]> = {}): ScreenModel =>
    buildScreen({ engine: initialEngineState(), env: ENV, level: 1, page: 1, widthUnits: W, skin: startSkins({ demoSession: true }), tMs: 0, utcOffsetMin: 0, speechAvailable: true, strip: EMPTY_STRIP, pauseMessage: NO_PAUSE_MESSAGE, selectionCue: null, ...overrides });

  it('on the Board, the clock line, the demo plaque, the visitor hint and the nurse\'s two controls each sit inside a blocked patch', () => {
    const s = screen();
    const patches = frostPatchesFor(s, null, W);
    for (const [name, rect] of [
      ['clock', s.clock.rect], ['demo banner', s.demoBanner?.rect ?? null], ['visitor hint', s.visitorHint?.rect ?? null],
      ['nurse handle', s.nurseHandle.rect], ['care control', s.careControl.rect],
    ] as const) {
      expect(rect, name).not.toBe(null);
      expect(patches.some((p) => inside(p, rect as Rect)), `${name} blocked`).toBe(true);
    }
  });

  it('the patch is the feather wide on every side, and nothing is blocked for a piece that is not there', () => {
    const s = screen();
    const patches = frostPatchesFor(s, null, W);
    const clock = s.clock.rect;
    const patch = patches.find((p) => inside(p, clock));
    expect(patch).toBeDefined();
    expect(patch?.x).toBeCloseTo(clock.x - FROST_FEATHER_UNITS, 5);
    expect(patch?.y).toBeCloseTo(clock.y - FROST_FEATHER_UNITS, 5);
    expect(patch?.w).toBeCloseTo(clock.w + 2 * FROST_FEATHER_UNITS, 5);
    const withoutDemo = frostPatchesFor(screen({ skin: startSkins({ demoSession: false }) }), null, W);
    expect(withoutDemo).toHaveLength(patches.length - 1);            // only the demo plaque went
  });
});
