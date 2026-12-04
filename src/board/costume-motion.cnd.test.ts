// Spec candlelight-costume (CND-27, CND-28): the two motion rules, measured on the painted Candlelight board.
//
// The measurements live in scripts/costume-motion.mjs (they need Playwright and a running board, which is why they are not in
// src/). This file turns them into named tests so the rules are part of the suite. It needs the dev server; when none is up
// the tests are skipped, never failed, so `npm run check:task` does not depend on a server. Run them with the server up:
//   npm run dev   then   npx vitest run src/board/costume-motion.cnd.test.ts
// or directly:   node scripts/costume-motion.mjs

import { describe, expect, it } from 'vitest';
import {
  boardServerUp,
  measureLuminanceDrift,
  measureReducedMotion,
  passesCnd27,
  passesCnd28,
} from '../../scripts/costume-motion.mjs';

const up = await boardServerUp();

describe.skipIf(!up)('CND-27 every decorative motion stops under prefers-reduced-motion', () => {
  it('CND-27: with reduce, nothing animates or transitions inside the board, awake or charging; without it, the candle glow breathes', async () => {
    const result = await measureReducedMotion();
    expect(result.reduced, 'running under reduce, awake').toEqual([]);
    expect(result.reducedCharging, 'running under reduce, charging').toEqual([]);
    // Not vacuous: the same page without the setting has its decorative motions running.
    expect(result.normal.length + result.normalCharging.length).toBeGreaterThan(0);
    expect(passesCnd27(result)).toBe(true);
  }, 120_000);
});

describe.skipIf(!up)('CND-28 nothing changes luminance by more than 10% in under 3 s', () => {
  for (const level of [1, 2, 3]) {
    it(`CND-28: level ${level}, the worst pixel within any 3 s window stays under 10%, and the clock is still`, async () => {
      const result = await measureLuminanceDrift(`skin=candlelight&mouse=1&level=${level}`);
      expect(result.worst.ratio, `worst pixel at ${result.worst.x},${result.worst.y}`).toBeLessThanOrEqual(0.10);
      expect(result.worstClock, 'the clock box, with the time pinned').toBeLessThanOrEqual(0.10);
      expect(passesCnd28(result)).toBe(true);
    }, 240_000);
  }
});
