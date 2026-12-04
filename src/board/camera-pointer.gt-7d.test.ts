// GT-7d (counterexamples.md): with no neutral measured, the camera pointer learns it from the first still second. The semantic review of
// this change asked for three limits: the give-up clock runs only while a face is seen, a rolled head is not still, and a dropped, rolled
// or turned head is never taken as the neutral.
import { describe, expect, it } from 'vitest';
import { createCameraPointer, LEARN_GIVE_UP_MS, PLAUSIBLE_NEUTRAL } from '../pointer/camera-pointer.ts';
import type { HeadPose } from '../tracking/pose.ts';
import { initialTrackerState, stepTracker } from '../tracking/tracker.ts';
import type { TrackerState } from '../tracking/tracker.ts';
import { REFERENCE_WIDTH_UNITS } from './layout.ts';

const range = { leftDeg: 10, rightDeg: 10, upDeg: 8, downDeg: 8 };
const zero: HeadPose = { yawDeg: 0, pitchDeg: 0, rollDeg: 0 };
const W = REFERENCE_WIDTH_UNITS;

/** Feeds `pose(t)` (null = no face) at 30 fps from 0 to `untilMs`, and returns the pointer. */
function run(pose: (tMs: number) => HeadPose | null, untilMs: number) {
  const pointer = createCameraPointer({ range, neutral: zero }, { learnNeutral: true });
  let state: TrackerState = initialTrackerState();
  for (let t = 0; t <= untilMs; t += 1000 / 30) {
    const p = pose(t);
    state = stepTracker(state, { nowMs: t, pose: p, confidence: p === null ? 0 : 1, face: p === null ? null : { centreX: 0.5, width: 0.2 } });
    pointer.sample(state, t, W);
  }
  return pointer;
}

describe('GT-7d the camera pointer learns the neutral', () => {
  it('GT-7d: a head that is still for a second gives the neutral, and nothing is pointed at before', () => {
    const rest = { yawDeg: 2, pitchDeg: -15, rollDeg: 1 };
    expect(run(() => rest, 600).learned).toBeNull();
    const learned = run(() => rest, 1600).learned;
    expect(learned?.pitchDeg).toBeCloseTo(-15, 3);
  });

  it('GT-7d: the give-up clock runs only while a face is seen: 10 s with no face, then the first face frame, takes no neutral', () => {
    const wobble = (t: number): HeadPose => ({ yawDeg: 4 * Math.sin(t / 150), pitchDeg: -10 + 4 * Math.sin(t / 170), rollDeg: 0 });
    expect(run((t) => (t < 10_000 ? null : wobble(t)), 10_300).learned).toBeNull();
  });

  it('GT-7d: a head that never holds still is taken at the give-up, a head that wobbles and is plausible', () => {
    const wobble = (t: number): HeadPose => ({ yawDeg: 5 * Math.sin(t / 150), pitchDeg: -10 + 5 * Math.sin(t / 170), rollDeg: 0 });
    expect(run(wobble, LEARN_GIVE_UP_MS - 500).learned).toBeNull();
    expect(run(wobble, LEARN_GIVE_UP_MS + 500).learned).not.toBeNull();
  });

  it('GT-7d: a head that is dropped, rolled or turned far is never taken as the neutral, still or not', () => {
    const rolled = { yawDeg: 0, pitchDeg: -15, rollDeg: PLAUSIBLE_NEUTRAL.rollDeg + 5 };
    const dropped = { yawDeg: 0, pitchDeg: -15 - PLAUSIBLE_NEUTRAL.pitchDeg - 5, rollDeg: 0 };
    const turned = { yawDeg: PLAUSIBLE_NEUTRAL.yawDeg + 5, pitchDeg: -15, rollDeg: 0 };
    for (const pose of [rolled, dropped, turned]) expect(run(() => pose, LEARN_GIVE_UP_MS + 3000).learned).toBeNull();
  });

  it('GT-7d: a head that rolls while its yaw and pitch hold is not still', () => {
    const rolling = (t: number): HeadPose => ({ yawDeg: 0, pitchDeg: -15, rollDeg: 6 * Math.sin(t / 1500) });
    expect(run(rolling, 1500).learned).toBeNull();
  });
});
