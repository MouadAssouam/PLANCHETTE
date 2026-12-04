// Rectangle geometry for the selection engine (task 7.1). Pure: no DOM, no clock.
// Rects are in Board_Units with a top-left corner and a size (selection/types.ts).
//
// Edge rule: a rectangle includes its left and top edges and excludes its right and bottom edges.
// So a point on a shared edge belongs to exactly one of two touching rectangles, and two
// rectangles that only touch along an edge do not overlap.

import type { Rect } from './types.ts';

export function pointInRect(x: number, y: number, rect: Rect): boolean {
  return x >= rect.x && x < rect.x + rect.w && y >= rect.y && y < rect.y + rect.h;
}

// Two rectangles overlap when their interiors share at least one point. A rectangle with no area overlaps nothing.
export function rectsOverlap(a: Rect, b: Rect): boolean {
  if (a.w <= 0 || a.h <= 0 || b.w <= 0 || b.h <= 0) return false;
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}
