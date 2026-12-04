// The camera pointer: the tracker's pose to a Pointer_Sample (spec ghost-trial, task 7; counterexamples.md, "GT-7a" and "GT-7d").
//
// Pure. One pipeline for the camera, shared by src/main.ts and by the ghost trial, so the trial measures what the app does:
//   1. the pose relative to the Calibrated_Neutral (9.1). When no neutral was measured (calibration skipped before the sweep took it),
//      the first second of a still head is taken as the neutral instead, and nothing can be pointed at until then (GT-7d);
//   2. the slow neutral estimate taken off (pointer/smoothing.ts `recentre`), so a head that creeps away from where it was
//      calibrated is followed and the Rest_Zone stays where the head rests;
//   3. the mapping through the calibrated range (pointer/mapper.ts);
//   4. the one-euro filter, which smooths a tremor and the tracker's own jitter at rest and does not lag a reach.
// The sample carries the pose relative to the neutral (not recentred), the age of the newest confident pose, the frame interval and
// the tracker's "view changed" flag, as the engine reads them (camera-calibration 16 and 18).
//
// Before this module the camera path of main.ts did steps 1 and 3 only, with a neutral of zero when calibration was skipped. The
// first-slice simulations and the demo pointer ran steps 2 and 4 (board/sim-runner.ts createPointerStream), so the camera was driven
// by a pipeline the simulations never checked.

import type { TrackerState } from '../tracking/tracker.ts';
import { poseAgeMs } from '../tracking/tracker.ts';
import type { HeadPose } from '../tracking/pose.ts';
import { restZone } from '../board/layout.ts';
import { mapPoseToBoard } from './mapper.ts';
import type { RangeDeg } from './mapper.ts';
import type { PointerSample } from './sample.ts';
import { initialSmoothingState, recentre, smoothingConfigFor, smoothingStep } from './smoothing.ts';
import type { SmoothingState } from './smoothing.ts';

export type CameraCalibration = {
  readonly range: RangeDeg;
  readonly neutral: HeadPose;
  /** The tracker's roll-per-yaw cross-talk, measured by the sweep that produced this calibration (degrees of roll per
   *  degree of yaw; 0 or absent when it was not measured). A face turned sideways reads as slightly rolled, which alone
   *  puts a held leftward aim past the held-roll gate; the pointer takes the yaw-proportional part off the roll before
   *  the engine and the mapper see the pose, around the neutral's own yaw so a resting head reads exactly as calibrated. */
  readonly rollPerYawDeg?: number;
};

export type CameraPointerOptions = {
  /** Apply steps 2 and 4. false is the camera path as it was before this module, for the trial's "before" numbers only. */
  readonly smoothing?: boolean;
  /** No neutral was measured: take it from the first still second (GT-7d). */
  readonly learnNeutral?: boolean;
};

/** How a still head is told when the neutral is learned (TUNE): within this of where it was, for this long, on the 300 ms average. */
export const LEARN_STILL_DEG = 2;
export const LEARN_STILL_MS = 1000;
const LEARN_AVERAGE_MS = 300;
/** A gap in the face longer than this starts the still second again (TUNE). */
export const LEARN_GAP_MS = 500;
/** After this long without a still second the pose the head has is taken as the neutral (TUNE). */
export const LEARN_GIVE_UP_MS = 6000;

/**
 * The poses a resting head can have, relative to the default neutral (TUNE). The tracker reads a pitch of about -15 degrees for a head
 * that rests straight, so the band is wide on pitch and narrow on roll, which the roll gate pauses at 3 degrees anyway.
 */
export const PLAUSIBLE_NEUTRAL = { yawDeg: 30, pitchDeg: 40, rollDeg: 8 } as const;

function plausibleNeutral(pose: HeadPose): boolean {
  return Math.abs(pose.yawDeg) <= PLAUSIBLE_NEUTRAL.yawDeg && Math.abs(pose.pitchDeg) <= PLAUSIBLE_NEUTRAL.pitchDeg && Math.abs(pose.rollDeg) <= PLAUSIBLE_NEUTRAL.rollDeg;
}

export type CameraPointer = {
  /** One tick: the sample for the tracker's state at tMs. `state` is null before the first frame. Times must not go backwards. */
  sample(state: TrackerState | null, tMs: number, widthUnits: number): PointerSample;
  /** The neutral learned from the first still second, or null (always null when the neutral was given). */
  readonly learned: HeadPose | null;
  /** The board's live neutral estimate in degrees, what the pointer recentres by right now. Zero before the first sample,
   *  and it only moves while the head is still, so it lags a drift by up to the estimate's time constant. A patient who
   *  watches the pointer compensates exactly this, which is why the trial's aims read it (counterexamples.md GT-7i). */
  readonly estimate: () => { yawDeg: number; pitchDeg: number };
};

const ZERO: HeadPose = { yawDeg: 0, pitchDeg: 0, rollDeg: 0 };

export function createCameraPointer(calibration: CameraCalibration, options: CameraPointerOptions = {}): CameraPointer {
  const smooth = options.smoothing ?? true;
  const learning = options.learnNeutral ?? false;
  const config = smoothingConfigFor(calibration.range);
  let state: SmoothingState = initialSmoothingState();
  let learned: HeadPose | null = null;
  // the average and the reference of the still test while learning
  let avg: HeadPose | null = null;
  let lastAvgMs = 0;
  let ref: { yawDeg: number; pitchDeg: number; rollDeg: number; sinceMs: number } | null = null;

  // the 300 ms running average of the relative pose, for the neutral estimate's still test
  let runAvg: HeadPose | null = null;
  let runAvgMs = 0;
  const averagePose = (relative: HeadPose | null, tMs: number): HeadPose | null => {
    if (relative === null) { runAvg = null; return null; }
    if (runAvg === null) {
      runAvg = relative;
    } else {
      const k = 1 - Math.exp(-Math.max(0, tMs - runAvgMs) / LEARN_AVERAGE_MS);
      runAvg = {
        yawDeg: runAvg.yawDeg + (relative.yawDeg - runAvg.yawDeg) * k,
        pitchDeg: runAvg.pitchDeg + (relative.pitchDeg - runAvg.pitchDeg) * k,
        rollDeg: runAvg.rollDeg + (relative.rollDeg - runAvg.rollDeg) * k,
      };
    }
    runAvgMs = tMs;
    return runAvg;
  };

  let learnStartMs: number | null = null;
  let lastPoseMs: number | null = null;
  const learn = (relative: HeadPose | null, tMs: number): void => {
    if (relative === null) {
      // One dropped frame does not start the second again; half a second with no face does.
      if (lastPoseMs !== null && tMs - lastPoseMs > LEARN_GAP_MS) { avg = null; ref = null; }
      return;
    }
    lastPoseMs = tMs;
    // The give-up clock runs only while a face is seen: a camera that is still being placed must not hand the board a neutral (nurse review).
    if (learnStartMs === null) learnStartMs = tMs;
    if (avg === null) {
      avg = relative;
    } else {
      const k = 1 - Math.exp(-Math.max(0, tMs - lastAvgMs) / LEARN_AVERAGE_MS);
      avg = {
        yawDeg: avg.yawDeg + (relative.yawDeg - avg.yawDeg) * k,
        pitchDeg: avg.pitchDeg + (relative.pitchDeg - avg.pitchDeg) * k,
        rollDeg: avg.rollDeg + (relative.rollDeg - avg.rollDeg) * k,
      };
    }
    lastAvgMs = tMs;
    if (ref === null || Math.abs(avg.yawDeg - ref.yawDeg) >= LEARN_STILL_DEG || Math.abs(avg.pitchDeg - ref.pitchDeg) >= LEARN_STILL_DEG
      || Math.abs(avg.rollDeg - ref.rollDeg) >= LEARN_STILL_DEG) {
      ref = { yawDeg: avg.yawDeg, pitchDeg: avg.pitchDeg, rollDeg: avg.rollDeg, sinceMs: tMs };
    } else if (tMs - ref.sinceMs >= LEARN_STILL_MS && plausibleNeutral(avg)) {
      learned = avg;
    }
    // A head that never holds still must not leave the board dead: after LEARN_GIVE_UP_MS of seeing the face, the pose it has is taken,
    // if it is a pose a resting head can have. A dropped, rolled or turned head is never taken as the neutral (nurse review).
    if (learned === null && tMs - learnStartMs >= LEARN_GIVE_UP_MS && plausibleNeutral(avg)) learned = avg;
  };

  return {
    get learned(): HeadPose | null {
      return learned;
    },
    estimate: () => state.neutral,
    sample(tracker, tMs, widthUnits): PointerSample {
      const pose = tracker === null ? null : tracker.pose;
      const base = learned === null ? ZERO : learned;
      // The tracker's yaw-to-roll cross-talk, taken off around the neutral's own yaw (a resting head reads as calibrated).
      const rollDebiased = pose === null ? 0
        : pose.rollDeg - (calibration.rollPerYawDeg ?? 0) * (pose.yawDeg - calibration.neutral.yawDeg);
      const fromCalibration: HeadPose | null = pose === null ? null : {
        yawDeg: pose.yawDeg - calibration.neutral.yawDeg,
        pitchDeg: pose.pitchDeg - calibration.neutral.pitchDeg,
        rollDeg: rollDebiased - calibration.neutral.rollDeg,
      };
      const common = {
        tMs,
        source: 'camera' as const,
        poseAgeMs: tracker === null ? null : poseAgeMs(tracker, tMs),
        inputIntervalMs: tracker === null ? null : tracker.frameIntervalMs,
        viewChanged: tracker === null ? false : tracker.yawJump || tracker.boxJump,
      };
      if (learning && learned === null) {
        learn(fromCalibration, tMs);
        if (learned === null) {
          // Still looking for the rest pose: the head counts as at rest, and nothing can be pointed at yet.
          return { ...common, position: null, pose: fromCalibration === null ? null : ZERO };
        }
      }
      const relative: HeadPose | null = fromCalibration === null ? null : {
        yawDeg: fromCalibration.yawDeg - base.yawDeg,
        pitchDeg: fromCalibration.pitchDeg - base.pitchDeg,
        rollDeg: fromCalibration.rollDeg - base.rollDeg,
      };
      let position: PointerSample['position'];
      if (smooth) {
        const mapped = relative === null ? null : mapPoseToBoard(recentre(relative, state), widthUnits, calibration.range);
        // The neutral estimate learns from the pose averaged over 300 ms, not from raw readings: a tracker that jitters by a degree or two
        // never passes the estimate's still test on raw readings, and then a slow drift is never followed (GT-7f).
        const averaged = averagePose(relative, tMs);
        const zone = restZone(widthUnits);
        const inRestZone = mapped !== null && mapped.x >= zone.x && mapped.x <= zone.x + zone.w && mapped.y >= zone.y && mapped.y <= zone.y + zone.h;
        const next = smoothingStep(state, { tMs, position: mapped, pose: averaged, inRestZone }, config);
        state = next.state;
        position = next.position;
      } else {
        position = relative === null ? null : mapPoseToBoard(relative, widthUnits, calibration.range);
      }
      return { ...common, position, pose: relative };
    },
  };
}
