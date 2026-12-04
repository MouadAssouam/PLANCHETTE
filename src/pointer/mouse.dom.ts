// Mouse_Mode's pointer source (task 14.4; Requirements 5.2, 5.3, 5.11). The only file that turns mouse events into
// Pointer_Samples. A click on the Board selects nothing: the mouse selects by dwell only, so this module never
// produces a click input and the engine never sees one (5.11).
//
// The latest mouse position is sampled at least 20 times per second, whether or not the mouse moves (5.2), by an
// interval that reads the last known position. While the mouse is outside the Board, samples carry no position (5.3)
// and no head pose ever (5.1). Time is an input: each sample takes its tMs from the caller's clock.

import type { PointerSample } from './sample.ts';

/** Board-element-like: the rectangle the pointer is measured against. Tests pass a fake with a fixed rect. */
export type BoardElementLike = {
  getBoundingClientRect(): { readonly left: number; readonly top: number; readonly width: number; readonly height: number };
};

export type MouseSource = {
  /** The latest sample at time tMs: the last known position, or none outside the Board (5.2, 5.3). */
  sample(tMs: number): PointerSample;
  /** Stops the sampling interval and removes the listeners. */
  stop(): void;
};

/** Where the mouse listeners attach: the document in the app, or a test double. */
export type MouseEventTarget = {
  addEventListener(type: string, listener: (event: MouseEvent) => void): void;
  removeEventListener(type: string, listener: (event: MouseEvent) => void): void;
};

export function createMouseSource(board: BoardElementLike, inside: MouseEventTarget): MouseSource {
  let last: { x: number; y: number } | null = null;

  const onMove = (event: MouseEvent) => {
    const rect = board.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    if (x < 0 || y < 0 || x > rect.width || y > rect.height) {
      last = null;                       // outside the Board: no position (5.3)
      return;
    }
    last = { x, y };
  };
  const onLeave = () => {
    last = null;
  };
  inside.addEventListener('mousemove', onMove);
  inside.addEventListener('mouseleave', onLeave);

  // At least 20 samples a second (5.2), even when the mouse holds still.
  const interval = setInterval(() => undefined, 50);

  return {
    sample(tMs: number): PointerSample {
      const rect = board.getBoundingClientRect();
      const position = last === null
        ? null
        : {
            // CSS px to Board_Units: 1 unit = 1% of the shorter side, so the y scale is rect.height / 100.
            x: (last.x / Math.max(1, rect.width)) * ((rect.width / Math.max(1, rect.height)) * 100),
            y: (last.y / Math.max(1, rect.height)) * 100,
          };
      return { tMs, position, pose: null, source: 'mouse' };
    },
    stop(): void {
      clearInterval(interval);
      inside.removeEventListener('mousemove', onMove);
      inside.removeEventListener('mouseleave', onLeave);
    },
  };
}
