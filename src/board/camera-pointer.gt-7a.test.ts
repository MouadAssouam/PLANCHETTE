// GT-7a (counterexamples.md): the camera pointer follows the pipeline the simulations checked. A resting head with a tracker's jitter,
// a tremor or a slow drift stays in the Rest_Zone and selects nothing (SAF-4); the old camera path (no smoothing, no recentring) did not.
import { describe, expect, it } from 'vitest';
import { createCameraPointer } from '../pointer/camera-pointer.ts';
import type { TrackerState } from '../tracking/tracker.ts';
import { initialTrackerState, stepTracker } from '../tracking/tracker.ts';
import { REFERENCE_WIDTH_UNITS, restZone } from './layout.ts';

const range = { leftDeg: 10, rightDeg: 10, upDeg: 8, downDeg: 8 };
const neutral = { yawDeg: 3, pitchDeg: -15, rollDeg: 1 };
const W = REFERENCE_WIDTH_UNITS;

/** A resting head at the calibrated neutral, plus a tremor and a drift, seen by the tracker at `fps`. */
function restingRun(smoothing: boolean, o: { tremorDeg: number; tremorHz: number; driftDegPerMin: number; minutes: number; fps: number; jitterDeg: number }): { inside: number; total: number; worstX: number } {
  const pointer = createCameraPointer({ range, neutral }, { smoothing });
  let state: TrackerState = initialTrackerState();
  const zone = restZone(W);
  let inside = 0; let total = 0; let worstX = 0;
  let seed = 12345;
  const noise = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed / 0x7fffffff - 0.5) * 2; };
  const stepMs = 1000 / o.fps;
  for (let t = 0; t < o.minutes * 60_000; t += stepMs) {
    const phase = 2 * Math.PI * o.tremorHz * (t / 1000);
    const drift = o.driftDegPerMin * (t / 60_000);
    const pose = {
      yawDeg: neutral.yawDeg + drift + o.tremorDeg * Math.sin(phase) + o.jitterDeg * noise(),
      pitchDeg: neutral.pitchDeg + o.tremorDeg * Math.sin(phase + Math.PI / 2) + o.jitterDeg * noise(),
      rollDeg: neutral.rollDeg,
    };
    state = stepTracker(state, { nowMs: t, pose, confidence: 1, face: { centreX: 0.5, width: 0.2 } });
    const s = pointer.sample(state, t, W);
    if (t < 20_000 || s.position === null) continue;   // the filter and the neutral estimate settle in the first seconds
    total++;
    const p = s.position;
    if (p.x >= zone.x && p.x <= zone.x + zone.w && p.y >= zone.y && p.y <= zone.y + zone.h) inside++;
    worstX = Math.max(worstX, Math.abs(p.x - W / 2));
  }
  return { inside, total, worstX };
}

describe('GT-7a the camera pointer keeps a resting head in the Rest_Zone', () => {
  it('GT-7a: a tracker jitter of 1 degree and a 2 degree tremor at 6 Hz stay in the Rest_Zone', () => {
    const r = restingRun(true, { tremorDeg: 2, tremorHz: 6, driftDegPerMin: 0, minutes: 2, fps: 30, jitterDeg: 1 });
    expect(r.inside / r.total).toBeGreaterThan(0.99);
  });

  it('GT-7a: the same without the smoothing leaves the Rest_Zone (the camera path as it was)', () => {
    const r = restingRun(false, { tremorDeg: 2, tremorHz: 6, driftDegPerMin: 0, minutes: 2, fps: 30, jitterDeg: 1 });
    expect(r.inside / r.total).toBeLessThan(0.9);
  });

  it('GT-7a: a slow drift of 2 degrees a minute is followed, so the pointer stays in the Rest_Zone for 10 minutes', () => {
    const r = restingRun(true, { tremorDeg: 0, tremorHz: 0, driftDegPerMin: 2, minutes: 10, fps: 30, jitterDeg: 0.3 });
    expect(r.inside / r.total).toBeGreaterThan(0.99);
  });

  it('GT-7a: a drift of 2 degrees a minute walks out of the Rest_Zone without the neutral estimate', () => {
    const r = restingRun(false, { tremorDeg: 0, tremorHz: 0, driftDegPerMin: 2, minutes: 10, fps: 30, jitterDeg: 0.3 });
    expect(r.inside / r.total).toBeLessThan(0.7);
  });

  it('GT-7a: the sample carries the pose relative to the calibrated neutral, the age of the pose and the view-changed flag', () => {
    const pointer = createCameraPointer({ range, neutral });
    let state = initialTrackerState();
    state = stepTracker(state, { nowMs: 0, pose: { yawDeg: 5, pitchDeg: -15, rollDeg: 1 }, confidence: 1, face: { centreX: 0.5, width: 0.2 } });
    state = stepTracker(state, { nowMs: 33, pose: { yawDeg: 40, pitchDeg: -15, rollDeg: 1 }, confidence: 1, face: { centreX: 0.5, width: 0.2 } });
    const s = pointer.sample(state, 50, W);
    expect(s.source).toBe('camera');
    expect(s.pose?.yawDeg).toBeCloseTo(37, 5);
    expect(s.poseAgeMs).toBe(17);
    expect(s.viewChanged).toBe(true);
  });

  it('GT-7a: no face gives no position and a pose of null', () => {
    const pointer = createCameraPointer({ range, neutral });
    let state = initialTrackerState();
    state = stepTracker(state, { nowMs: 0, pose: null, confidence: 0, face: null });
    const s = pointer.sample(state, 10, W);
    expect(s.position).toBeNull();
    expect(s.pose).toBeNull();
  });
});
