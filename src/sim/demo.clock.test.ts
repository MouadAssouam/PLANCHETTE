// The demo's own clock: wall-clock time in, time from the first call out.
//
// Pure: no DOM, no clock, no mocks. fast-check prints the seed on failure (tech.md).

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { demoClock } from './demo.ts';

describe('The demo clock', () => {
  it('reads zero on its first call, whatever the wall clock says, and counts on from there', () => {
    const wall = Date.now();                                        // about 1.7e12: the time main.ts passes
    const clock = demoClock();
    expect(clock(wall)).toBe(0);
    expect(clock(wall + 16)).toBe(16);
    expect(clock(wall + 2750)).toBe(2750);
  });

  it('a clock started at zero is the identity: nothing changes for a caller that already counts from zero', () => {
    const clock = demoClock();
    expect([0, 500, 1000, 60000].map(clock)).toEqual([0, 500, 1000, 60000]);
  });

  it('over any start and any non-decreasing times, the reading is the time passed since the first call', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 4e12 }), fc.array(fc.nat({ max: 1000 }), { maxLength: 30 }), (start, steps) => {
        const clock = demoClock();
        let now = start;
        expect(clock(now)).toBe(0);
        for (const dt of steps) { now += dt; expect(clock(now)).toBe(now - start); }
      }),
      { numRuns: 400 },
    );
  });

  it('each clock has its own zero', () => {
    const a = demoClock(); const b = demoClock();
    a(1000);
    expect(a(1500)).toBe(500);
    expect(b(9000)).toBe(0);
  });
});
