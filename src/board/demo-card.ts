// The simulated patient's wake-up card (the owner's decision: the judge's first screen).
//
// A simulated patient is already oriented, and never presses OK: its script keeps to the Board's Targets. On a demo link
// the wake-up card would then stay up until someone found the nurse menu, with the face hidden behind it. So the card
// stays only as long as it takes to see the face, then lifts by itself. A real patient's card is not touched: it waits
// for OK or the nurse, as spec 3 asks.
//
// Pure: a time is an input; nothing here reads the clock.

/** How long the simulated patient's wake-up card stays up before it lifts by itself (TUNE). */
export const DEMO_CARD_MS = 4500;

/**
 * How long the card waits for a face that is still being made ready before it lifts without it (TUNE). The face is drawn
 * by a ray-marched shader whose compilation takes seconds on a real GPU (src/sim/face3d/renderer.dom.ts), and
 * the card is the judge's first screen: it holds until the face is there, but never all shift for a face that never comes.
 */
export const DEMO_FACE_WAIT_MS = 9000;

/** The simulated patient's face, as far as the card is concerned: still being made ready, drawn at least once, or none to draw. */
export type DemoFace = 'pending' | 'drawn' | 'none';

/**
 * The time the card began waiting for the face, for the next frame. Null while nothing is waited for, the time it began
 * while the wait goes on.
 */
export function nextDemoFaceWait(previous: number | null, waiting: boolean, nowMs: number): number | null {
  if (!waiting) return null;
  return previous ?? nowMs;
}

/** Whether this is the frame the card gives up waiting for the face. */
export function demoCardStopsWaiting(waitSince: number | null, nowMs: number): boolean {
  return waitSince !== null && nowMs - waitSince >= DEMO_FACE_WAIT_MS;
}

/**
 * The time the card was first seen, for the next frame. Null while the card is not up, and null again once it has been
 * up long enough, so a card that comes back starts over.
 */
export function nextDemoCardSince(previous: number | null, up: boolean, nowMs: number): number | null {
  if (!up) return null;
  if (previous === null) return nowMs;
  return nowMs - previous >= DEMO_CARD_MS ? null : previous;
}

/** Whether this is the frame the card lifts. */
export function demoCardLifts(previous: number | null, up: boolean, nowMs: number): boolean {
  return up && previous !== null && nowMs - previous >= DEMO_CARD_MS;
}
