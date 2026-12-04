// SAF-4 (pointer part of task 6.4): the smoothing and neutral estimate, without the board layout.
// The board half, which reads the Rest_Zone and the Targets from board/layout.ts, is in
// src/board/smoothing.saf-4.test.ts.
//
// Pure: time is passed in as tMs. The Board is 1280x800, so W = 160 Board_Units wide.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { HeadPose } from '../tracking/pose.ts';
import { mapPoseToBoard } from './mapper.ts';
import {
  DEFAULT_SMOOTHING_CONFIG,
  initialSmoothingState,
  recentre,
  smoothingStep,
  type SmoothingState,
} from './smoothing.ts';

const W = 160;
const pose = (yawDeg: number, pitchDeg = 0): HeadPose => ({ yawDeg, pitchDeg, rollDeg: 0 });

/** One loop iteration of the caller: recentre with the neutral from before this sample, map, then smooth. */
function feed(state: SmoothingState, tMs: number, raw: HeadPose) {
  const centred = recentre(raw, state);
  const position = mapPoseToBoard(centred, W);
  return smoothingStep(state, { tMs, position, pose: raw, inRestZone: false }, DEFAULT_SMOOTHING_CONFIG);
}

/** Feeds a list of frames at hz for seconds, starting at startMs, with pose(tMs) for each frame. */
function run(
  state: SmoothingState,
  startMs: number,
  seconds: number,
  hz: number,
  poseAt: (tMs: number) => HeadPose,
) {
  let s = state;
  let last: ReturnType<typeof feed> | null = null;
  const frames = Math.round(seconds * hz);
  for (let k = 0; k <= frames; k++) {
    const tMs = startMs + Math.round((k * 1000) / hz);
    last = feed(s, tMs, poseAt(tMs));
    s = last.state;
  }
  return { state: s, last };
}

/** Smoothstep ease from `from` to `to` over durationMs, starting at startMs, held at `to` afterwards. */
function reach(from: HeadPose, to: HeadPose, startMs: number, durationMs: number) {
  return (tMs: number): HeadPose => {
    const u = Math.min(1, Math.max(0, (tMs - startMs) / durationMs));
    const e = u * u * (3 - 2 * u);
    return {
      yawDeg: from.yawDeg + (to.yawDeg - from.yawDeg) * e,
      pitchDeg: from.pitchDeg + (to.pitchDeg - from.pitchDeg) * e,
      rollDeg: 0,
    };
  };
}

describe('smoothing: reach to the mapped goal', () => {
  // The design measured 0.98 of the goal reached in 1 s for a 6° reach (smoothstep), at 20, 30 and 60 frames/s.
  // The tolerance below is 2 Board_Units, about 1.25% of the 160-unit width.
  const GOAL_TOLERANCE_UNITS = 2;

  for (const hz of [20, 30, 60]) {
    it(`SAF-4 a reach of 6° within 1 s brings the smoothed position to the mapped goal within 1 s (${hz} frames/s)`, () => {
      const start = pose(0);
      const goal = pose(6);
      const goalPos = mapPoseToBoard(goal, W);
      // Hold at neutral for 2 s first so the filter has settled before the reach starts.
      const settled = run(initialSmoothingState(), 0, 2, hz, () => start).state;
      const reachStart = 2000;
      const { last } = run(settled, reachStart, 1, hz, reach(start, goal, reachStart, 1000));
      expect(last).not.toBeNull();
      const p = last!.position!;
      expect(Math.abs(p.x - goalPos.x)).toBeLessThanOrEqual(GOAL_TOLERANCE_UNITS);
      expect(Math.abs(p.y - goalPos.y)).toBeLessThanOrEqual(GOAL_TOLERANCE_UNITS);
    });
  }
});

describe('smoothing: a hold off neutral never moves the neutral estimate', () => {
  it('SAF-4 a 1.5 s hold 6° off neutral leaves the neutral estimate where it was', () => {
    // Learn a small non-zero neutral first, so the check is not trivially 0 = 0.
    const learned = run(initialSmoothingState(), 0, 10, 30, () => pose(1, 0)).state;
    expect(learned.neutral.yawDeg).toBeGreaterThan(0);
    const before = learned.neutral;

    const holdStart = 10_000;
    const { state } = run(learned, holdStart, 1.5, 30, () => pose(before.yawDeg + 6, 0));
    expect(state.neutral).toEqual(before);
  });

  it('SAF-4 any hold more than the 3° near-gate off neutral, for 1.5 s or longer, leaves the neutral unchanged', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 3.5, max: 20, noNaN: true, noDefaultInfinity: true }),
        fc.boolean(),
        fc.integer({ min: 1500, max: 4000 }),
        (offsetDeg, onYaw, holdMs) => {
          const learned = run(initialSmoothingState(), 0, 10, 30, () => pose(1, 0)).state;
          const before = learned.neutral;
          const held = onYaw ? pose(offsetDeg, 0) : pose(0, offsetDeg);
          const { state } = run(learned, 10_000, holdMs / 1000, 30, () => held);
          expect(state.neutral).toEqual(before);
        },
      ),
    );
  });
});
