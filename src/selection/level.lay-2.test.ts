// Feature: first-slice, Property 14: LAY-2a a level control acts in one step and resets the charge
//
// **Validates: Requirements 2.6, 2.7**
//
// LAY-2 (safety.md) and Requirements 2.6 and 2.7: for every Level and any starting Charge in [0, 1), one Level
// change shows that Level at once, and the Charge is zero afterwards. fast-check runs 200 times and prints the
// seed on failure (tech.md). Pure: no DOM, no clock.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { changeLevel, type LevelState } from './level.ts';
import { initialEngineState } from './engine.ts';
import type { Level } from './types.ts';

const LEVELS: readonly Level[] = [1, 2, 3];

// A state that has been charging a Target: the Charge is `charge`, the Target is 'call'.
function chargingAt(level: Level, charge: number): LevelState {
  return { level, engine: { ...initialEngineState(), chargingId: 'call', charge } };
}

describe('Property 14: LAY-2a - a level control acts in one step and resets the charge', () => {
  it('LAY-2a: for every Level and any starting Charge in [0,1), one Level change gives that Level and a Charge of zero', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...LEVELS),
        fc.constantFrom(...LEVELS),
        fc.double({ min: 0, max: 1, maxExcluded: true, noNaN: true }),
        (from, target, charge) => {
          const after = changeLevel(chargingAt(from, charge), target);
          expect(after.level).toBe(target);
          expect(after.engine.charge).toBe(0);
          expect(after.engine.chargingId).toBeNull();
        },
      ),
      { numRuns: 200 },
    );
  });
});
