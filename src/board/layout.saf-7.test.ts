// Feature: first-slice, Property 9: SAF-7a urgent targets, confirms and SPEAK sit above the rest zone
//
// SAF-7 / Requirement 1.7 (task 5.3): "entirely above the Rest_Zone" for the five protected rectangles --
// CALL, CAN'T BREATHE, both Confirm_Targets ("YES, CALL" and "YES, CAN'T BREATHE") and SPEAK -- so that a
// dropping or rolling head, which lands in or below the Rest_Zone (design.md, "The rest zone and the three
// bands"), can never reach them. Design's Property 9 ("Property 9: SAF-7a") states the assertion as
// `rect.y + rect.h < restZone.y`, strictly above, checked at the three required viewports (Requirement 1.6:
// 1280x800, 1366x768, 1920x1080). Design's own geometry note gives the actual numbers: all five bottoms sit
// at y <= 35, the Rest_Zone's top edge is y = 37 ("Above the rest zone (SAF-7, 1.7): ... have their bottom
// edge <= 35 < 37. [checked]").
//
// atWidth() (layout.ts) only ever shifts a reference rectangle's x by (W - REFERENCE_WIDTH_UNITS) / 2; y and
// h are left untouched at every width, and restZone() is built the same way. So for each of these five ids,
// both sides of `rect.y + rect.h < restZone.y` are width-invariant: whatever holds at the reference width
// (160 units) holds at every Board width a landscape or square viewport can produce (>= 100 units, the floor
// boardWidthUnits reaches for any portrait or square widthPx/heightPx pair). The property below checks that
// over a continuous spread of widths, not only the three named viewports. The three named viewports are kept
// as explicit examples so they run on every test pass.
//
// Pure: no DOM, no clock. Imports only this folder's own layout.ts and the selection types, staying inside
// the one-way chain (structure.md). Failing seeds are printed by fast-check in its failure message; any
// counterexample is fixed in code and recorded in docs/evidence/counterexamples.md with a named regression test.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Rect } from '../selection/types.ts';
import { boardWidthUnits, restZone, targetRect } from './layout.ts';

/** A target id as layout.ts knows it. Derived from targetRect's signature so this test imports no copy module. */
type TargetId = Parameters<typeof targetRect>[0];

/** CALL, CAN'T BREATHE, both Confirm_Targets and SPEAK: the five ids Requirement 1.7 names. */
const PROTECTED_IDS: readonly TargetId[] = ['call', 'cant-breathe', 'confirm-call', 'confirm-cant-breathe', 'speak'];

/** The three required viewports (Requirement 1.6), in Board_Units. */
const VIEWPORTS = [
  { name: '1280x800', widthUnits: boardWidthUnits(1280, 800) },
  { name: '1366x768', widthUnits: boardWidthUnits(1366, 768) },
  { name: '1920x1080', widthUnits: boardWidthUnits(1920, 1080) },
];

/** True when the rectangle's bottom edge lies strictly above the Rest_Zone's top edge. */
function bottomAboveRest(rect: Rect, restTopY: number): boolean {
  return rect.y + rect.h < restTopY;
}

describe("SAF-7 / Requirement 1.7: CALL, CAN'T BREATHE, both Confirm_Targets and SPEAK sit above the Rest_Zone", () => {
  it('holds, by name, at each of the three required viewports', () => {
    for (const { name, widthUnits } of VIEWPORTS) {
      const restTop = restZone(widthUnits).y;
      for (const id of PROTECTED_IDS) {
        const rect = targetRect(id, widthUnits);
        expect(rect.y + rect.h, `${id} at ${name}`).toBeLessThan(restTop);
      }
    }
  });

  // Property 9: SAF-7a. Generators: a continuous spread of Board widths, from the portrait/square floor
  // (100 units) through an ultra-wide span (600 units), and each of the five protected ids. Assertion:
  // rect.y + rect.h < restZone.y at that width, for that id. The three named viewports are passed as
  // examples so each one runs on every pass, with 200 random runs on top.
  it("property: every protected bottom edge stays strictly above the Rest_Zone's top edge at every landscape or square Board width", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 100, max: 600, noNaN: true }),
        fc.constantFrom(...PROTECTED_IDS),
        (widthUnits, id) => {
          const restTop = restZone(widthUnits).y;
          return bottomAboveRest(targetRect(id, widthUnits), restTop);
        },
      ),
      {
        numRuns: 200,
        examples: VIEWPORTS.flatMap(({ widthUnits }) =>
          PROTECTED_IDS.map((id): [number, TargetId] => [widthUnits, id]),
        ),
      },
    );
  });
});
