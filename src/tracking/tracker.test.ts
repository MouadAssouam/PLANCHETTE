// The tracker reducer's tests (spec camera-calibration, task 3; Requirements 1, 16 and 18).
//
// The confidence floor, the discontinuity flags at their TUNE boundaries, the rolling frame-rate window and the
// slow-camera flag, each at its boundary; then a property over random frame streams against a plain restatement of
// the rules. fast-check runs 200 times and prints the seed on failure. Pure: no DOM, no clock. Imports tracking/ only.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { HeadPose } from './pose.ts';
import {
  initialTrackerState, isConfident, poseAgeMs, stepTracker, TRACKER_CONFIG,
} from './tracker.ts';
import type { TrackerConfig, TrackerFrame, TrackerState } from './tracker.ts';

const POSE: HeadPose = { yawDeg: 3, pitchDeg: -2, rollDeg: 1 };
const FACE = { centreX: 0.5, width: 0.2 };

function frame(nowMs: number, patch: Partial<TrackerFrame> = {}): TrackerFrame {
  return { nowMs, pose: POSE, confidence: 1, face: FACE, ...patch };
}

/** Feeds frames in order and returns the state after the last one. */
function feed(frames: readonly TrackerFrame[], config: TrackerConfig = TRACKER_CONFIG): TrackerState {
  let state = initialTrackerState();
  for (const f of frames) state = stepTracker(state, f, config);
  return state;
}

/** Frames every `gapMs`, starting at startMs. */
function every(count: number, gapMs: number, startMs = 1000, patch: Partial<TrackerFrame> = {}): TrackerFrame[] {
  return Array.from({ length: count }, (_, i) => frame(startMs + i * gapMs, patch));
}

describe('the tracker: confidence (Requirement 1.7)', () => {
  it('CAM-6: a confident frame passes its pose on', () => {
    const state = feed([frame(1000)]);
    expect(state.pose).toEqual(POSE);
    expect(state.poseMs).toBe(1000);
    expect(state.lowConfidence).toBe(false);
  });

  it('CAM-6: a pose below the confidence floor is not passed on, and is reported low confidence', () => {
    const state = feed([frame(1000, { confidence: TRACKER_CONFIG.confidenceFloor - 0.001 })]);
    expect(state.pose).toBeNull();
    expect(state.lowConfidence).toBe(true);
  });

  it('CAM-6: the floor is inclusive: a pose at exactly the floor is confident, a hair under is not', () => {
    expect(isConfident(frame(0, { confidence: TRACKER_CONFIG.confidenceFloor }))).toBe(true);
    expect(isConfident(frame(0, { confidence: TRACKER_CONFIG.confidenceFloor - 1e-9 }))).toBe(false);
  });

  it('CAM-6: no face is no pose, and is not called low confidence', () => {
    const state = feed([frame(1000, { pose: null, confidence: 0, face: null })]);
    expect(state.pose).toBeNull();
    expect(state.lowConfidence).toBe(false);
  });

  it('CAM-6: a doubtful frame after a good one clears the pose, so nothing rests on a stale good frame', () => {
    const state = feed([frame(1000), frame(1033, { confidence: 0.2 })]);
    expect(state.pose).toBeNull();
    // The age still counts from the last confident pose, which is what the staleness rule reads (18.1).
    expect(poseAgeMs(state, 1033)).toBe(33);
  });
});

describe('the tracker: discontinuity (Requirement 16)', () => {
  const turned = (deg: number): HeadPose => ({ yawDeg: POSE.yawDeg + deg, pitchDeg: POSE.pitchDeg, rollDeg: POSE.rollDeg });

  it('CAM-16: a yaw change of exactly 20 degrees is not a jump; just over it is', () => {
    expect(feed([frame(1000), frame(1033, { pose: turned(20) })]).yawJump).toBe(false);
    expect(feed([frame(1000), frame(1033, { pose: turned(20.01) })]).yawJump).toBe(true);
    expect(feed([frame(1000), frame(1033, { pose: turned(-20.01) })]).yawJump).toBe(true);
  });

  it('CAM-16: a small turn is not a jump', () => {
    expect(feed([frame(1000), frame(1033, { pose: turned(5) })]).yawJump).toBe(false);
  });

  it('CAM-16: the face moving just over 20 percent of the frame is a jump; just under it is not', () => {
    expect(feed([frame(1000), frame(1033, { face: { centreX: 0.9, width: 0.2 } })]).boxJump).toBe(true);
    expect(feed([frame(1000), frame(1033, { face: { centreX: 0.5 + 0.2 - 1e-6, width: 0.2 } })]).boxJump).toBe(false);
    expect(feed([frame(1000), frame(1033, { face: { centreX: 0.5 + 0.2 + 1e-6, width: 0.2 } })]).boxJump).toBe(true);
    expect(feed([frame(1000), frame(1033, { face: { centreX: 0.5 - 0.2 - 1e-6, width: 0.2 } })]).boxJump).toBe(true);
    expect(feed([frame(1000), frame(1033, { face: { centreX: 0.5 - 0.2 + 1e-6, width: 0.2 } })]).boxJump).toBe(false);
  });

  it('CAM-16: the flags hold for one frame only', () => {
    const state = feed([frame(1000), frame(1033, { pose: turned(30) }), frame(1066, { pose: turned(30) })]);
    expect(state.yawJump).toBe(false);
    expect(state.boxJump).toBe(false);
  });

  it('CAM-16: a face back within 500 ms is compared with the one before the gap', () => {
    const frames = [frame(1000), frame(1033, { pose: null, confidence: 0, face: null }), frame(1300, { pose: turned(35) })];
    expect(feed(frames).yawJump).toBe(true);
  });

  it('CAM-16: a face back after more than 500 ms raises no flag, because there is nothing to compare with', () => {
    const frames = [frame(1000), frame(1033, { pose: null, confidence: 0, face: null }), frame(1600, { pose: turned(35) })];
    const state = feed(frames);
    expect(state.yawJump).toBe(false);
    expect(state.boxJump).toBe(false);
    // The late face is passed on all the same: the engine's own Face_Out_Of_View pause handled the gap.
    expect(state.pose?.yawDeg).toBe(POSE.yawDeg + 35);
  });

  it('CAM-16: the first frame of a session is never a jump', () => {
    const state = feed([frame(1000, { pose: turned(60), face: { centreX: 0.95, width: 0.2 } })]);
    expect(state.yawJump).toBe(false);
    expect(state.boxJump).toBe(false);
  });

  it('CAM-16, 10.2: the tracker keeps only the last confident frame, and no landmark or image', () => {
    const state = feed(every(50, 33));
    expect(state.lastFace).not.toBeNull();
    expect(Object.keys(state.lastFace ?? {}).sort()).toEqual(['atMs', 'centreX', 'pose']);
    expect(state.gaps.length).toBeLessThanOrEqual(TRACKER_CONFIG.windowFrames);
  });
});

describe('the tracker: frame rate and staleness (Requirement 18)', () => {
  it('CAM-18: before two frames there is no frame interval and the camera is not called slow', () => {
    const state = feed([frame(1000)]);
    expect(state.frameIntervalMs).toBeNull();
    expect(state.slow).toBe(false);
  });

  it('CAM-18: the frame interval is the median of the gaps, so one stalled frame does not make the camera slow', () => {
    // Ten frames at 33 ms and one stall of 400 ms: the median stays 33.
    const frames = [...every(11, 33), frame(1000 + 10 * 33 + 400)];
    expect(feed(frames).frameIntervalMs).toBe(33);
    expect(feed(frames).slow).toBe(false);
  });

  it('CAM-18: the window keeps the last 20 gaps and no more', () => {
    expect(feed(every(50, 33)).gaps.length).toBe(TRACKER_CONFIG.windowFrames);
  });

  it('CAM-18: the slow line falls between 66 ms per frame (15.2 a second) and 67 ms (14.9)', () => {
    expect(feed(every(5, 33)).slow).toBe(false);
    expect(feed(every(5, 50)).slow).toBe(false);
    expect(feed(every(5, 66)).slow).toBe(false);
    expect(feed(every(5, 67)).slow).toBe(true);
    expect(feed(every(5, 200)).slow).toBe(true);
  });

  it('CAM-18: frames without a face still count, so a camera that stopped finding a face is measured too', () => {
    const state = feed(every(6, 200, 1000, { pose: null, confidence: 0, face: null }));
    expect(state.frameIntervalMs).toBe(200);
    expect(state.slow).toBe(true);
  });

  it('CAM-18: the age of the newest confident pose counts from when it arrived, and stops at zero', () => {
    const state = feed([frame(1000), frame(1033)]);
    expect(poseAgeMs(state, 1033)).toBe(0);
    expect(poseAgeMs(state, 1200)).toBe(167);
    expect(poseAgeMs(state, 1000)).toBe(0);
    expect(poseAgeMs(initialTrackerState(), 1000)).toBeNull();
  });
});

// ---- The property ------------------------------------------------------------------------------------------

/** What one frame carries. Its time is added afterwards, because a camera's frames never run backwards in time. */
type FrameFacts = Omit<TrackerFrame, 'nowMs'>;

const factsArb: fc.Arbitrary<FrameFacts> = fc.record({
  pose: fc.option(fc.record({ yawDeg: fc.double({ min: -45, max: 45 }), pitchDeg: fc.double({ min: -45, max: 45 }), rollDeg: fc.double({ min: -45, max: 45 }) })),
  confidence: fc.double({ min: 0, max: 1, noNaN: true }),
  face: fc.option(fc.record({ centreX: fc.double({ min: 0, max: 1 }), width: fc.double({ min: 0.05, max: 0.9 }) })),
});

/** A stream of frames with monotonic timestamps, 0 to 2 s apart, as a camera delivers them. */
const streamArb: fc.Arbitrary<TrackerFrame[]> = fc.array(fc.record({ dtMs: fc.nat({ max: 2000 }), facts: factsArb }), { maxLength: 30 })
  .map((steps) => {
    const out: TrackerFrame[] = [];
    let nowMs = 0;
    for (const { dtMs, facts } of steps) {
      nowMs += dtMs;
      out.push({ nowMs, ...facts });
    }
    return out;
  });

/** The median of a list, as the rules state it. */
function plainMedian(values: readonly number[]): number | null {
  if (values.length < 1) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const hi = sorted[mid] as number;
  const lo = sorted[mid - 1];
  return sorted.length % 2 === 1 || lo === undefined ? hi : (lo + hi) / 2;
}

describe('TRK-1: the tracker reducer over random frame streams', () => {
  it('TRK-1: for all frame streams, a pose is passed on exactly when the frame is confident, the flags rise only on confident frames, and the window is the median of the last gaps', () => {
    fc.assert(
      fc.property(streamArb, (frames) => {
        let state = initialTrackerState();
        // An independent note of the frame times, to restate the window from.
        const times: number[] = [];
        let lastConfidentAt: number | null = null;
        let lastConfidentYaw = 0;
        for (const f of frames) {
          times.push(f.nowMs);
          state = stepTracker(state, f);
          const confident = f.pose !== null && f.confidence >= TRACKER_CONFIG.confidenceFloor;

          expect(state.pose, `pose at ${f.nowMs}`).toEqual(confident ? f.pose : null);
          expect(state.lowConfidence, `lowConfidence at ${f.nowMs}`).toBe(f.pose !== null && !confident);
          expect(state.lastFrameMs).toBe(f.nowMs);
          // The window holds the last gaps between frame times, oldest first, at most windowFrames of them.
          const expectedGaps = times.slice(1).map((t, i) => Math.max(0, t - (times[i] as number))).slice(-TRACKER_CONFIG.windowFrames);
          expect([...state.gaps]).toEqual(expectedGaps);
          expect(state.frameIntervalMs).toBe(plainMedian(expectedGaps));
          if (state.frameIntervalMs === null) expect(state.slow).toBe(false);
          else expect(state.slow).toBe(1000 / state.frameIntervalMs < TRACKER_CONFIG.slowFps);

          if (!confident) {
            expect(state.yawJump).toBe(false);
            expect(state.boxJump).toBe(false);
            expect(state.poseMs).toBe(lastConfidentAt);
            continue;
          }
          const pose = f.pose as HeadPose;
          // The discontinuity is judged against the last confident frame when it is within the face gap.
          const comparable = lastConfidentAt !== null && f.nowMs - lastConfidentAt <= TRACKER_CONFIG.faceGapMs;
          const expectedYawJump = comparable && Math.abs(pose.yawDeg - lastConfidentYaw) > TRACKER_CONFIG.yawJumpDeg;
          expect(state.yawJump, `yawJump at ${f.nowMs}`).toBe(expectedYawJump);
          // The box jump needs both places; without them it cannot rise.
          if (f.face === null) expect(state.boxJump).toBe(false);
          expect(state.poseMs).toBe(f.nowMs);
          lastConfidentAt = f.nowMs;
          lastConfidentYaw = pose.yawDeg;
        }
      }),
      { numRuns: 200 },
    );
  });
});
