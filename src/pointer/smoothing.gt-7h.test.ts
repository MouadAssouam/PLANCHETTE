// GT-7h (counterexamples.md): the tracker loses the face for a frame or two all the time, and the smoothing used to
// reset on every dropped frame, so the first sample after each dropout was the raw, unfiltered reading. A head with a
// 2 degree tremor made the pointer jump across the board on every regain, and no dwell survived the next dropout —
// the ghost trial's seed 3 (72% of frames found, in bursts) aimed at six Targets and selected nothing. The filter now
// keeps its memory across a short dropout and starts fresh only after SMOOTHING_RESUME_GAP_MS, so a real face-out gap
// still does not lag behind a jump.
import { describe, expect, it } from 'vitest';
import type { HeadPose } from '../tracking/pose.ts';
import { mapPoseToBoard, DEFAULT_RANGE } from './mapper.ts';
import { REFERENCE_WIDTH_UNITS } from '../board/layout.ts';
import { DEFAULT_SMOOTHING_CONFIG, initialSmoothingState, smoothingStep } from './smoothing.ts';
import type { SmoothingState } from './smoothing.ts';

const DT = 33;
const pose = (yawDeg: number, pitchDeg = 0): HeadPose => ({ yawDeg, pitchDeg, rollDeg: 0 });

function feed(state: SmoothingState, tMs: number, raw: HeadPose | null) {
  if (raw === null) return smoothingStep(state, { tMs, position: null, pose: null, inRestZone: false }, DEFAULT_SMOOTHING_CONFIG);
  return smoothingStep(state, { tMs, position: mapPoseToBoard({ yawDeg: raw.yawDeg, pitchDeg: raw.pitchDeg, rollDeg: 0 }, REFERENCE_WIDTH_UNITS, DEFAULT_RANGE), pose: raw, inRestZone: false }, DEFAULT_SMOOTHING_CONFIG);
}

/** A 2 degree, 6 Hz yaw tremor under a steady aim at 5 degrees, sampled at 30 Hz. Peak at 41.7 ms + 166.7 ms k. */
const tremorAt = (tMs: number): HeadPose => pose(5 + 2 * Math.sin((2 * Math.PI * 6 * tMs) / 1000));

describe('GT-7h a dropped frame does not hand the patient a raw sample', () => {
  it('a single dropped frame keeps the filter: the pointer stays near where it was, not on the raw tremor', () => {
    let state = initialSmoothingState();
    let p = { x: NaN, y: NaN };
    for (let t = 0; t <= 2000; t += DT) {
      const next = feed(state, t, tremorAt(t));
      state = next.state;
      p = next.position ?? p;
    }
    const before = p;
    // the face is lost for one frame, and the head is at the tremor's peak when it comes back
    const dropped = feed(state, 2033, null);
    expect(dropped.position).toBeNull();
    const after = feed(dropped.state, 2042, tremorAt(2042));
    expect(after.position).not.toBeNull();
    // the raw reading at the peak sits well outside the filtered pointer, so this test bites
    const rawMapped = mapPoseToBoard({ yawDeg: tremorAt(2042).yawDeg, pitchDeg: 0, rollDeg: 0 }, REFERENCE_WIDTH_UNITS, DEFAULT_RANGE);
    expect(Math.abs(rawMapped.x - before.x)).toBeGreaterThan(5);
    // the one-euro filter resumes part-way toward the raw reading; the old code jumped all the way
    expect(Math.abs(after.position!.x - before.x)).toBeLessThan(Math.abs(rawMapped.x - before.x) * 0.5);
  });

  it('a gap longer than SMOOTHING_RESUME_GAP_MS still starts fresh: the first position is the raw one, no lag', () => {
    let state = initialSmoothingState();
    for (let t = 0; t <= 2000; t += DT) state = feed(state, t, tremorAt(t)).state;
    // the face is out for a second: nulls, then the head has moved elsewhere
    for (let t = 2033; t < 3000; t += DT) state = feed(state, t, null).state;
    const fresh = feed(state, 3033, pose(-20));
    expect(fresh.position!.x).toBeCloseTo(mapPoseToBoard({ yawDeg: -20, pitchDeg: 0, rollDeg: 0 }, REFERENCE_WIDTH_UNITS, DEFAULT_RANGE).x, 6);
    expect(fresh.position!.y).toBeCloseTo(50, 6);
  });
});
