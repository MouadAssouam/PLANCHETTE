// GT-7i (counterexamples.md): the neutral estimate only learned while the head held still for 3000 ms, and no natural
// pause is that long — in the ghost trial's Active_Use_Run the estimate never moved at all, so a drift of the resting
// pose carried the pointer's rest point off the Rest_Zone (aims slid a tile, and an open Confirm_Offer never saw the
// rest its close waits for). The estimate now also learns while the pointer has rested inside the Rest_Zone for a
// Dwell_Time: the board's own definition of "the head is at rest" (nothing there charges, SAF-4), which a Dwell on a
// Target can never satisfy and a tremoring head can hold.
import { describe, expect, it } from 'vitest';
import type { HeadPose } from '../tracking/pose.ts';
import { DEFAULT_RANGE, mapPoseToBoard } from './mapper.ts';
import { REFERENCE_WIDTH_UNITS } from '../board/layout.ts';
import { DEFAULT_SMOOTHING_CONFIG, initialSmoothingState, smoothingStep } from './smoothing.ts';
import type { SmoothingState } from './smoothing.ts';

const DT = 33;
const pose = (yawDeg: number, pitchDeg = 0): HeadPose => ({ yawDeg, pitchDeg, rollDeg: 0 });

/** One camera-pointer tick: the pose averaged over 300 ms goes in, as the real pointer feeds it. */
function feed(state: SmoothingState, tMs: number, raw: HeadPose, inRestZone: boolean, avg: { v: HeadPose | null }): SmoothingState {
  if (raw === null) { avg.v = null; return state; }
  const prev = avg.v;
  const k = 1 - Math.exp(-DT / 300);
  const next = prev === null ? raw : pose(prev.yawDeg + (raw.yawDeg - prev.yawDeg) * k, prev.pitchDeg + (raw.pitchDeg - prev.pitchDeg) * k);
  avg.v = next;
  return smoothingStep(state, { tMs, position: mapPoseToBoard({ yawDeg: raw.yawDeg, pitchDeg: raw.pitchDeg, rollDeg: 0 }, REFERENCE_WIDTH_UNITS, DEFAULT_RANGE), pose: next, inRestZone }, DEFAULT_SMOOTHING_CONFIG).state;
}

describe('GT-7i the neutral estimate follows a rest the pointer holds in the Rest_Zone', () => {
  it('a rest the pointer holds in the zone moves the estimate; the same hold off the zone does not', () => {
    // the head now rests at 1.5 degrees (about 12 Board_Units, still inside the Rest_Zone)
    let inZone = initialSmoothingState();
    let offZone = initialSmoothingState();
    const a1 = { v: null as HeadPose | null };
    const a2 = { v: null as HeadPose | null };
    for (let t = 0; t <= 6000; t += DT) {
      // the off-zone hold stops at 2500 ms: under the old rule alone the estimate moves only after 3000 ms of stillness
      if (t <= 2500) offZone = feed(offZone, t, pose(1.5), false, a2);
      inZone = feed(inZone, t, pose(1.5), true, a1);
    }
    // in the zone the estimate has started following the new resting pose (about 11% of the way after 4.5 s of hold)
    expect(inZone.neutral.yawDeg).toBeGreaterThan(0.1);
    // off the zone the old 3000 ms still test has not passed, and the estimate is where it was
    expect(offZone.neutral.yawDeg).toBe(0);
  });

  it('a tremoring rest still teaches through the zone hold', () => {
    let state = initialSmoothingState();
    const avg = { v: null as HeadPose | null };
    // a 3 degree, 6 Hz tremor under a resting pose of 1 degree: the raw pose never passes the degree still test
    for (let t = 0; t <= 6000; t += DT) {
      state = feed(state, t, pose(1 + 3 * Math.sin((2 * Math.PI * 6 * t) / 1000)), true, avg);
    }
    expect(state.neutral.yawDeg).toBeGreaterThan(0.05);
  });

  it('a hold that leaves the zone resets the hold, and a far pose is never learned', () => {
    let state = initialSmoothingState();
    const avg = { v: null as HeadPose | null };
    for (let t = 0; t <= 1400; t += DT) state = feed(state, t, pose(1.5), true, avg);
    // the pointer leaves the zone (an aim) for a moment, then comes back
    state = feed(state, 1433, pose(1.5), false, avg);
    for (let t = 1466; t <= 4500; t += DT) state = feed(state, t, pose(1.5), true, avg);
    // learned, but only from the hold after the return: the estimate is moving toward the pose, not there yet
    expect(state.neutral.yawDeg).toBeGreaterThan(0.02);
    expect(state.neutral.yawDeg).toBeLessThan(1.5);
    // a reach far away is never learned, zone or not
    let far = initialSmoothingState();
    const avgFar = { v: null as HeadPose | null };
    for (let t = 0; t <= 6000; t += DT) far = feed(far, t, pose(25), false, avgFar);
    expect(Math.abs(far.neutral.yawDeg)).toBeLessThan(1);
  });
});
