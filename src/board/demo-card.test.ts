// The simulated patient's wake-up card: it lifts by itself once the face has been seen, and only then.
//
// Pure: no DOM, no clock, no mocks. fast-check prints the seed on failure (tech.md).

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  DEMO_CARD_MS, DEMO_FACE_WAIT_MS, demoCardLifts, demoCardStopsWaiting, nextDemoCardSince, nextDemoFaceWait, type DemoFace,
} from './demo-card.ts';

describe('The simulated patient\'s wake-up card', () => {
  it('is never "first seen" while it is not up, whatever went before', () => {
    expect(nextDemoCardSince(null, false, 0)).toBe(null);
    expect(nextDemoCardSince(1200, false, 1201)).toBe(null);
    expect(demoCardLifts(1200, false, 1201 + DEMO_CARD_MS)).toBe(false);
  });

  it('stays exactly DEMO_CARD_MS: one frame less and it is up, that frame and it lifts', () => {
    let since = nextDemoCardSince(null, true, 1000);
    expect(since).toBe(1000);
    expect(demoCardLifts(since, true, 1000 + DEMO_CARD_MS - 1)).toBe(false);
    expect(nextDemoCardSince(since, true, 1000 + DEMO_CARD_MS - 1)).toBe(1000);
    expect(demoCardLifts(since, true, 1000 + DEMO_CARD_MS)).toBe(true);
  });

  it('starts over when it comes back', () => {
    const since = nextDemoCardSince(null, true, 0);
    expect(nextDemoCardSince(since, false, 10)).toBe(null);
    expect(demoCardLifts(since, true, 50)).toBe(false);            // a card back at once is a new card
    expect(nextDemoCardSince(null, true, 50)).toBe(50);
    expect(demoCardLifts(50, true, 50 + DEMO_CARD_MS)).toBe(true);
  });

  it('over any run of frames with a clock that never goes back, it lifts only once the card has been up that long', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 60 }), fc.array(fc.record({ up: fc.boolean(), dt: fc.nat() }), { maxLength: 40 }), (first, frames) => {
        let since: number | null = null;
        let now = first;
        let elapsed: number | null = null;                          // the time since the card was first seen, counted here
        let owed = false;                                           // a lift owes a frame with the card down, as the app does
        for (const { up: drawn, dt } of frames) {
          now += dt;
          const up = !owed && drawn;                                // the frame after a lift, the card is down
          owed = false;
          const firstSeen: boolean = up && elapsed === null;
          const lifts = demoCardLifts(since, up, now);
          // Counted independently of the code under test: not on the frame it appears, and only once the delay has passed.
          expect(lifts, `at ${now}`).toBe(up && !firstSeen && (elapsed ?? 0) + dt >= DEMO_CARD_MS);
          if (lifts) { expect(since, 'seen on an earlier frame than this').toBeLessThan(now); owed = true; }
          elapsed = up ? (firstSeen ? 0 : (elapsed ?? 0) + dt) : null;
          since = nextDemoCardSince(since, up, now);
          // Up and not lifting, it is still "first seen" on that first frame; lifting or down, the record is clear.
          if (up && !lifts) expect(since, `at ${now}`).not.toBe(null);
          else expect(since, `at ${now}`).toBe(null);
        }
      }),
      { numRuns: 400 },
    );
  });
});

// ---- The card waits for the face ------------------------------------------------------------------------
//
// The face is drawn by a ray-marched shader that compiles for seconds on a real GPU, in the background since that day
// (src/sim/face3d/renderer.dom.ts). The card is the judge's first screen: it holds until the face is there, then stays its
// DEMO_CARD_MS; and it never holds past DEMO_FACE_WAIT_MS for a face that never comes.

describe('The simulated patient\'s wake-up card waits for the face', () => {
  /** Runs the app's own loop — the three decisions of src/main.ts, in its order — and returns when the card lifted. */
  function liftTime(faceArrivesAt: number | null, dt: number): number {
    let since: number | null = null;
    let waitSince: number | null = null;
    for (let now = 0; now <= 20000; now += dt) {
      const shown = true;
      const face: DemoFace = faceArrivesAt === null ? 'pending' : now < faceArrivesAt ? 'pending' : 'drawn';
      const up = shown && face !== 'pending';
      if (demoCardStopsWaiting(waitSince, now)) return now;
      waitSince = nextDemoFaceWait(waitSince, shown && face === 'pending', now);
      if (demoCardLifts(since, up, now)) return now;
      since = nextDemoCardSince(since, up, now);
    }
    throw new Error('the card never lifted');
  }

  it('nextDemoFaceWait begins the wait when the face is pending and forgets it when there is nothing to wait for', () => {
    expect(nextDemoFaceWait(null, false, 500)).toBe(null);
    expect(nextDemoFaceWait(null, true, 500)).toBe(500);
    expect(nextDemoFaceWait(500, true, 900)).toBe(500);
    expect(nextDemoFaceWait(500, false, 900)).toBe(null);
    expect(demoCardStopsWaiting(null, 1e9)).toBe(false);
    expect(demoCardStopsWaiting(500, 500 + DEMO_FACE_WAIT_MS - 1)).toBe(false);
    expect(demoCardStopsWaiting(500, 500 + DEMO_FACE_WAIT_MS)).toBe(true);
  });

  it('stays its whole DEMO_CARD_MS once a face that took its time is there: seen at 7 s, lifted at 11.5 s', () => {
    expect(liftTime(7000, 100)).toBe(7000 + DEMO_CARD_MS);
  });

  it('lifts as it always did when there is no face to draw, and at DEMO_FACE_WAIT_MS when none ever comes', () => {
    expect(liftTime(0, 100)).toBe(DEMO_CARD_MS);
    expect(liftTime(null, 100)).toBe(DEMO_FACE_WAIT_MS);
  });

  it('over any arrival time of the face: lifted DEMO_CARD_MS after it is there, or DEMO_FACE_WAIT_MS after the card came up', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 300 }), fc.integer({ min: 25, max: 250 }), (steps, dt) => {
        const arrivesAt = steps * dt;                                   // on a frame of the run, or never
        const liftsAt = liftTime(arrivesAt <= 2 * DEMO_FACE_WAIT_MS ? arrivesAt : null, dt);
        const due = arrivesAt < DEMO_FACE_WAIT_MS ? arrivesAt + DEMO_CARD_MS : DEMO_FACE_WAIT_MS;
        expect(liftsAt).toBe(Math.ceil(due / dt) * dt);                 // the first frame at or after the time it is due
      }),
      { numRuns: 600 },
    );
  });
});
