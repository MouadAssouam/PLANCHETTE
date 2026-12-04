// SAF-4 (board part of task 6.4): the smoothed pointer, read against the Rest_Zone and the Targets from
// src/board/layout.ts. The pointer-only checks are in src/pointer/smoothing.test.ts.
//
// Pipeline per frame, as the caller runs it: recentre the raw pose with the neutral estimate from before the
// frame, map it to the Board, then smooth. The check reads the smoothed position, the one the pointer shows.
//
// Board: 1280x800, so W = 160 Board_Units. Rest_Zone at W = 160: x 66–94, y 37–63.

import { describe, expect, it } from 'vitest';
import { mapPoseToBoard, poseForPosition } from '../pointer/mapper.ts';
import { DEFAULT_SMOOTHING_CONFIG, initialSmoothingState, recentre, smoothingStep } from '../pointer/smoothing.ts';
import type { SmoothingState } from '../pointer/smoothing.ts';
import type { HeadPose } from '../tracking/pose.ts';
import { restZone, shownTargetIds, targetRect } from './layout.ts';
import type { Rect } from '../selection/types.ts';

const W = 160;
const pose = (yawDeg: number, pitchDeg = 0): HeadPose => ({ yawDeg, pitchDeg, rollDeg: 0 });

function inside(p: { x: number; y: number }, r: Rect): boolean {
  return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
}

/** One caller step: recentre, map, smooth. Returns the next state and the smoothed position. */
function feed(state: SmoothingState, tMs: number, raw: HeadPose) {
  const position = mapPoseToBoard(recentre(raw, state), W);
  return smoothingStep(state, { tMs, position, pose: raw, inRestZone: false }, DEFAULT_SMOOTHING_CONFIG);
}

/**
 * Runs frames at hz for seconds from startMs. Calls onFrame with each smoothed position (or null), and
 * returns the final state.
 */
function simulate(
  start: SmoothingState,
  startMs: number,
  seconds: number,
  hz: number,
  poseAt: (tMs: number) => HeadPose,
  onFrame: (p: { x: number; y: number } | null, tMs: number) => void = () => {},
): SmoothingState {
  let s = start;
  const frames = Math.round(seconds * hz);
  for (let k = 0; k <= frames; k++) {
    const tMs = startMs + Math.round((k * 1000) / hz);
    const r = feed(s, tMs, poseAt(tMs));
    onFrame(r.position, tMs);
    s = r.state;
  }
  return s;
}

describe('SAF-4 smoothing: at rest, the pointer stays in the Rest_Zone', () => {
  const rest = restZone(W);

  it('SAF-4 a yaw drift of 2° per minute keeps the pointer inside the Rest_Zone for 60 simulated minutes', () => {
    let worst = 0;
    simulate(initialSmoothingState(), 0, 60 * 60, 30, (t) => pose(2 * (t / 60_000), 0), (p) => {
      expect(p).not.toBeNull();
      expect(inside(p!, rest)).toBe(true);
      worst = Math.max(worst, Math.abs(p!.x - (rest.x + rest.w / 2)));
    });
    // The lag at tau 30 s is about 1° (8.3 units); the half-width of the Rest_Zone is 14 units.
    expect(worst).toBeLessThan(rest.w / 2);
  }, 60_000);

  it('SAF-4 a pitch drift of 2° per minute keeps the pointer inside the Rest_Zone for 60 simulated minutes', () => {
    simulate(initialSmoothingState(), 0, 60 * 60, 30, (t) => pose(0, 2 * (t / 60_000)), (p) => {
      expect(p).not.toBeNull();
      expect(inside(p!, rest)).toBe(true);
    });
  }, 60_000);

  it('SAF-4 the tremor profile (2° at 6 Hz) keeps the pointer inside the Rest_Zone on yaw', () => {
    simulate(initialSmoothingState(), 0, 60, 30, (t) => pose(2 * Math.sin((2 * Math.PI * 6 * t) / 1000), 0), (p) => {
      expect(p).not.toBeNull();
      expect(inside(p!, rest)).toBe(true);
    });
  }, 30_000);

  it('SAF-4 the tremor profile (2° at 6 Hz) keeps the pointer inside the Rest_Zone on pitch', () => {
    simulate(initialSmoothingState(), 0, 60, 30, (t) => pose(0, 2 * Math.sin((2 * Math.PI * 6 * t) / 1000)), (p) => {
      expect(p).not.toBeNull();
      expect(inside(p!, rest)).toBe(true);
    });
  }, 30_000);
});

describe('SAF-4 smoothing: a reach reaches its Target', () => {
  // Every Target a patient can aim at, on each Level and page. Confirm_Targets are excluded: they show only
  // after an Urgent_Target is selected, and they are never aimed at from neutral.
  const targets = [
    ...shownTargetIds(1),
    ...shownTargetIds(2, 1),
    ...shownTargetIds(2, 2),
    ...shownTargetIds(3),
  ];
  const unique = [...new Set(targets)];

  for (const id of unique) {
    it(`SAF-4 a reach from neutral reaches the Target ${id} within 1 s`, () => {
      const rect = targetRect(id, W);
      const centre = { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
      const goal = poseForPosition(centre, W);
      const reachStart = 2000;
      // Hold at neutral for 2 s so the filter has settled before the reach starts.
      const settled = simulate(initialSmoothingState(), 0, 2, 30, () => pose(0, 0));
      let endPosition: { x: number; y: number } | null = null;
      simulate(settled, reachStart, 1, 30, (t) => {
        const u = Math.min(1, Math.max(0, (t - reachStart) / 1000));
        const e = u * u * (3 - 2 * u);
        return pose(goal.yawDeg * e, goal.pitchDeg * e);
      }, (p, t) => {
        if (t === reachStart + 1000) endPosition = p;
      });
      expect(endPosition).not.toBeNull();
      expect(inside(endPosition!, rect)).toBe(true);
    });
  }
});
