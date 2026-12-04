// Geometry helpers (task 7.1). Requirements 1.11, 7.3, 10.10. Imports only selection/ files.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { Rect } from './types.ts';
import { pointInRect, rectsOverlap } from './geometry.ts';

const rectArb: fc.Arbitrary<Rect> = fc.record({
  x: fc.double({ min: -50, max: 150, noNaN: true }),
  y: fc.double({ min: -50, max: 150, noNaN: true }),
  w: fc.double({ min: 0, max: 60, noNaN: true }),
  h: fc.double({ min: 0, max: 60, noNaN: true }),
});

// Sizes of at least half a unit, so float rounding cannot collapse a rectangle to a line.
const sizedRectArb: fc.Arbitrary<Rect> = fc.record({
  x: fc.double({ min: -50, max: 150, noNaN: true }),
  y: fc.double({ min: -50, max: 150, noNaN: true }),
  w: fc.double({ min: 0.5, max: 60, noNaN: true }),
  h: fc.double({ min: 0.5, max: 60, noNaN: true }),
});

const R: Rect = { x: 10, y: 20, w: 30, h: 40 };

describe('pointInRect', () => {
  it('includes the left and top edges and excludes the right and bottom edges', () => {
    expect(pointInRect(10, 20, R)).toBe(true);
    expect(pointInRect(39.999, 59.999, R)).toBe(true);
    expect(pointInRect(40, 30, R)).toBe(false);
    expect(pointInRect(20, 60, R)).toBe(false);
  });

  it('excludes points just outside each edge', () => {
    expect(pointInRect(9.999, 30, R)).toBe(false);
    expect(pointInRect(20, 19.999, R)).toBe(false);
  });

  it('contains nothing when the rectangle has no area', () => {
    expect(pointInRect(10, 20, { x: 10, y: 20, w: 0, h: 5 })).toBe(false);
    expect(pointInRect(10, 20, { x: 10, y: 20, w: 5, h: 0 })).toBe(false);
  });

  it('a point on the shared edge of two touching rectangles belongs to exactly one of them', () => {
    const left: Rect = { x: 0, y: 0, w: 10, h: 10 };
    const right: Rect = { x: 10, y: 0, w: 10, h: 10 };
    expect(pointInRect(10, 5, left)).toBe(false);
    expect(pointInRect(10, 5, right)).toBe(true);
  });

  it('a point at a fraction in [0, 1) of a rectangle with area is inside it, and the far edges are outside (property)', () => {
    fc.assert(
      fc.property(
        sizedRectArb,
        fc.double({ min: 0, max: 0.999999, noNaN: true }),
        fc.double({ min: 0, max: 0.999999, noNaN: true }),
        (r, fx, fy) => {
          expect(pointInRect(r.x + fx * r.w, r.y + fy * r.h, r)).toBe(true);
          expect(pointInRect(r.x + r.w, r.y + fy * r.h, r)).toBe(false);
          expect(pointInRect(r.x + fx * r.w, r.y + r.h, r)).toBe(false);
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe('rectsOverlap', () => {
  it('two rectangles that share only an edge do not overlap', () => {
    expect(rectsOverlap({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 10, h: 10 })).toBe(false);
    expect(rectsOverlap({ x: 0, y: 0, w: 10, h: 10 }, { x: 0, y: 10, w: 10, h: 10 })).toBe(false);
  });

  it('two rectangles that share a corner point do not overlap', () => {
    expect(rectsOverlap({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 10, w: 5, h: 5 })).toBe(false);
  });

  it('a one-unit overlap at an edge counts as overlap', () => {
    expect(rectsOverlap({ x: 0, y: 0, w: 10, h: 10 }, { x: 9, y: 0, w: 10, h: 10 })).toBe(true);
  });

  it('a rectangle inside another overlaps it, and a zero-area rectangle overlaps nothing', () => {
    expect(rectsOverlap(R, { x: 12, y: 22, w: 2, h: 2 })).toBe(true);
    expect(rectsOverlap(R, { x: 12, y: 22, w: 0, h: 2 })).toBe(false);
  });

  it('overlap is symmetric (property)', () => {
    fc.assert(
      fc.property(rectArb, rectArb, (a, b) => {
        expect(rectsOverlap(a, b)).toBe(rectsOverlap(b, a));
      }),
      { numRuns: 200 },
    );
  });

  it('a rectangle always overlaps itself when it has area (property)', () => {
    fc.assert(
      fc.property(sizedRectArb, (a) => {
        expect(rectsOverlap(a, a)).toBe(true);
      }),
      { numRuns: 200 },
    );
  });
});
