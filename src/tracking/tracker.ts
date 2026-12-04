// The tracker reducer (spec camera-calibration, task 3; Requirements 1, 16 and 18).
//
// Pure: no DOM, no camera, no clock. The adapter (tracking/landmarker.dom.ts) feeds one frame at a time: the head
// pose the landmark model gave (or null), a confidence, and where the face sits in the frame. The reducer decides
// what the rest of the board may trust, and never guesses:
//
//   - Confidence. A pose below the confidence floor is not passed on: it is reported as low confidence and treated
//     exactly like no face (1.7), so a doubtful frame can never charge a Target.
//   - Discontinuity. Between two confident frames close enough in time to be the same face, a yaw change beyond
//     yawJumpDeg, or a jump of the face's place in the frame beyond boxJumpFraction, raises a flag for one frame
//     (16.1). The engine turns that flag into the "camera view changed" Pause. This compares sizes, speeds and
//     places; it does not identify or remember any face (16.4, NEV-3).
//   - Frame rate. The rolling median of the last windowFrames frame gaps gives frameIntervalMs; below slowFps the
//     camera is reported slow (18.3). The age of the newest confident pose is the staleness rule's input (18.1).
//
// It holds no pose history beyond the last confident frame, and nothing it keeps is ever logged (Requirement 10).

import type { HeadPose } from './pose.ts';

/** Where the face is in the frame, as fractions of the frame's width. */
export type FaceBox = {
  /** The horizontal centre of the face, 0 at the left edge and 1 at the right. */
  readonly centreX: number;
  /** The width of the face, as a fraction of the frame's width. */
  readonly width: number;
};

/** One frame from the landmark model. `pose` is null when it found no face. */
export type TrackerFrame = {
  readonly nowMs: number;
  readonly pose: HeadPose | null;
  /** 0 to 1, as the adapter derives it from the landmarks; 0 when there is no face. */
  readonly confidence: number;
  readonly face: FaceBox | null;
};

/** The tracker's TUNE values (design.md, "TUNE table"). */
export type TrackerConfig = {
  /** Below this a pose is low confidence and is not passed on (TUNE 0.5). */
  readonly confidenceFloor: number;
  /** A yaw change beyond this between two confident frames is a discontinuity (TUNE 20). */
  readonly yawJumpDeg: number;
  /** A jump of the face's place beyond this fraction of the frame is a discontinuity (TUNE 0.2). */
  readonly boxJumpFraction: number;
  /** How many frame gaps the rolling frame-rate window holds (TUNE 20). */
  readonly windowFrames: number;
  /** Below this many frames a second the camera is slow (TUNE 15). */
  readonly slowFps: number;
  /** A face back within this gap is compared with the one before it; after a longer loss there is nothing to compare. */
  readonly faceGapMs: number;
};

export const TRACKER_CONFIG: TrackerConfig = {
  confidenceFloor: 0.5,
  yawJumpDeg: 20,
  boxJumpFraction: 0.2,
  windowFrames: 20,
  slowFps: 15,
  faceGapMs: 500,
};

export type TrackerState = {
  /** The newest confident pose, or null: no face, or the face is low confidence. */
  readonly pose: HeadPose | null;
  /** When the newest confident pose arrived. */
  readonly poseMs: number | null;
  /** The rolling median of the last frame gaps, or null before two frames. */
  readonly frameIntervalMs: number | null;
  /** The measured frame rate is below slowFps. */
  readonly slow: boolean;
  /** This frame carried a face the model was not confident about. */
  readonly lowConfidence: boolean;
  /** This frame's yaw jumped against the last confident frame (16.1). Holds for this frame only. */
  readonly yawJump: boolean;
  /** This frame's face jumped across the frame (16.1). Holds for this frame only. */
  readonly boxJump: boolean;
  /** The last frame gaps, oldest first, at most windowFrames of them. */
  readonly gaps: readonly number[];
  /** The time of the last frame of any kind. */
  readonly lastFrameMs: number | null;
  /** The last confident frame, kept only long enough for the discontinuity check. */
  readonly lastFace: { readonly pose: HeadPose; readonly centreX: number | null; readonly atMs: number } | null;
};

export function initialTrackerState(): TrackerState {
  return {
    pose: null,
    poseMs: null,
    frameIntervalMs: null,
    slow: false,
    lowConfidence: false,
    yawJump: false,
    boxJump: false,
    gaps: [],
    lastFrameMs: null,
    lastFace: null,
  };
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const hi = sorted[mid];
  const lo = sorted[mid - 1];
  if (hi === undefined) return null;
  return sorted.length % 2 === 1 || lo === undefined ? hi : (lo + hi) / 2;
}

/** True when this frame may be trusted: a pose, at or above the confidence floor. */
export function isConfident(frame: TrackerFrame, config: TrackerConfig = TRACKER_CONFIG): boolean {
  return frame.pose !== null && frame.confidence >= config.confidenceFloor;
}

/** How old the newest confident pose is at nowMs; null when there has been none (18.1). */
export function poseAgeMs(state: TrackerState, nowMs: number): number | null {
  return state.poseMs === null ? null : Math.max(0, nowMs - state.poseMs);
}

/** Advances the tracker by one frame. */
export function stepTracker(prev: TrackerState, frame: TrackerFrame, config: TrackerConfig = TRACKER_CONFIG): TrackerState {
  // The frame-rate window: one gap per frame, of any kind, so a camera that stops finding a face is still measured.
  const gaps = prev.lastFrameMs === null
    ? [...prev.gaps]
    : [...prev.gaps, Math.max(0, frame.nowMs - prev.lastFrameMs)].slice(-config.windowFrames);
  const frameIntervalMs = median(gaps);
  const slow = frameIntervalMs !== null && 1000 / frameIntervalMs < config.slowFps;

  const common: TrackerState = {
    ...prev,
    gaps,
    frameIntervalMs,
    slow,
    lastFrameMs: frame.nowMs,
    lowConfidence: false,
    yawJump: false,
    boxJump: false,
  };

  const pose = frame.pose;
  const confident = pose !== null && frame.confidence >= config.confidenceFloor;

  if (!confident) {
    // No face, or one the model doubts: nothing is passed on (1.7). The last confident frame is kept for the
    // discontinuity check, and only for as long as the face-gap rule can still compare against it.
    const lastFace = prev.lastFace !== null && frame.nowMs - prev.lastFace.atMs <= config.faceGapMs ? prev.lastFace : null;
    return {
      ...common,
      pose: null,
      lowConfidence: pose !== null,
      lastFace,
    };
  }

  // Two confident frames close enough in time are compared; after a longer loss there is nothing to compare with.
  const last = prev.lastFace;
  const comparable = last !== null && frame.nowMs - last.atMs <= config.faceGapMs;
  const yawJump = comparable && last !== null && Math.abs(pose.yawDeg - last.pose.yawDeg) > config.yawJumpDeg;
  const boxJump =
    comparable
    && last !== null
    && last.centreX !== null
    && frame.face !== null
    && Math.abs(frame.face.centreX - last.centreX) > config.boxJumpFraction;

  return {
    ...common,
    pose,
    poseMs: frame.nowMs,
    yawJump,
    boxJump,
    lastFace: { pose, centreX: frame.face === null ? null : frame.face.centreX, atMs: frame.nowMs },
  };
}
