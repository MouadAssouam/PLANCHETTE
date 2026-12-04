// The face landmarker's browser adapter (task 11; Requirements 1, 10; CAM-1; tech.md "Camera handling").
// The only module that loads the landmark model: MediaPipe Face Landmarker from the self-hosted files in
// public/models/ (1.2 — FilesetResolver.forVisionTasks('/models/wasm'), the bundled face_landmarker.task,
// runningMode 'VIDEO', numFaces 1, delegate GPU with a CPU fallback; nothing from a CDN). It reads the frames of the
// video element camera.dom.ts exposes and runs detectForVideo at most once per NEW video frame, from the frame
// loop, skipping rather than queueing (1.3); each detection becomes one TrackerFrame for the pure tracker reducer,
// whose state the rest of the board reads as data (pose, freshness, discontinuity, measured frame rate).
//
// The camera is opened by camera.dom.ts (the machine's mediaDevices adapter); this module never touches
// navigator.mediaDevices, so the state machine stays the one authority over when the camera runs.
//
// Faces never leave the device: the landmarker keeps its results for the one line that turns them into a pose and
// a face box, stores nothing, logs nothing and sends nothing (10.1, 10.2). A detection error is reported as a
// failure, never with frame data (10.4), and tracking then simply stops producing poses — the engine holds its
// Face_Out_Of_View pause while the camera sign stays on, and the nurse can Stop camera and Start camera again.
//
// The npm bundle loads on the first load() (a dynamic import, so a mouse-mode session never downloads the vision
// code). Browser objects arrive as arguments (video, clock, module), so a fake drives this adapter without a
// browser or the model; the end-to-end set is its correctness proof (task 16).

import type { HeadPose } from './pose.ts';
import {
  initialTrackerState,
  poseAgeMs,
  stepTracker,
  TRACKER_CONFIG,
  type FaceBox,
  type TrackerConfig,
  type TrackerFrame,
  type TrackerState,
} from './tracker.ts';

/** The self-hosted model files (1.2). The WASM runtime is copied from node_modules by scripts/copy-wasm.mjs. */
export const MODEL_PATH = '/models/face_landmarker.task';
export const WASM_PATH = '/models/wasm';

/** One landmark, in normalized image coordinates (x and y in 0..1, x right, y down). */
export type LandmarkLike = {
  readonly x: number;
  readonly y: number;
  readonly z?: number;
};

/** The part of the landmarker's result this adapter reads. */
export type LandmarkerResultLike = {
  readonly faceLandmarks?: readonly (readonly LandmarkLike[])[];
  readonly facialTransformationMatrixes?: readonly {
    readonly rows: number;
    readonly columns: number;
    readonly data: readonly number[];
  }[];
};

/** The part of a FaceLandmarker this adapter uses. */
export type FaceLandmarkerLike = {
  detectForVideo(video: TrackerVideoLike, timestampMs: number): LandmarkerResultLike;
  close(): void;
};

/** The part of a video element the detector reads: a new frame is a changed currentTime. */
export type TrackerVideoLike = {
  readonly currentTime: number;
  /** HAVE_CURRENT_DATA (2) or more when a frame is ready; omitted when a fake does not model it. */
  readonly readyState?: number;
};

/** The part of @mediapipe/tasks-vision this adapter uses, for fakes. */
export type VisionModuleLike = {
  FilesetResolver: { forVisionTasks(basePath: string): Promise<object> };
  FaceLandmarker: {
    createFromOptions(fileset: object, options: LandmarkerOptionsLike): Promise<FaceLandmarkerLike>;
  };
};

export type LandmarkerOptionsLike = {
  readonly baseOptions?: {
    readonly modelAssetPath?: string;
    readonly delegate?: 'CPU' | 'GPU';
  };
  readonly runningMode?: 'IMAGE' | 'VIDEO';
  readonly numFaces?: number;
  readonly minFaceDetectionConfidence?: number;
  readonly minFacePresenceConfidence?: number;
  readonly minTrackingConfidence?: number;
  readonly outputFaceBlendshapes?: boolean;
  readonly outputFacialTransformationMatrixes?: boolean;
};

export type FaceTrackerOptions = {
  /** The video element whose frames are detected (camera.dom.ts's). */
  readonly video: TrackerVideoLike;
  /** Loads the vision module. Omit to import the self-hosted @mediapipe/tasks-vision bundle. */
  readonly vision?: () => Promise<VisionModuleLike>;
  /** The clock of the tracker's frames and ages. Omit to use Date.now(), like the rest of the board. */
  readonly nowMs?: () => number;
  /** The tracker's TUNE values. Omit to use TRACKER_CONFIG. */
  readonly config?: TrackerConfig;
  /** One call when the model cannot be loaded (a missing or broken file), for the log (10.4). */
  readonly onLoadFailure?: (error: unknown) => void;
  /** One call on the first detection failure; later ones are silent, so a broken model cannot flood the log. */
  readonly onDetectFailure?: (error: unknown) => void;
};

export type FaceTracker = {
  /** Loads the model once; resolves true when tracking can run. Safe to call again. */
  load(): Promise<boolean>;
  /** True once load() has succeeded. */
  readonly loaded: boolean;
  /** One step of the frame loop: at most one detectForVideo, and only for a NEW video frame (1.3). */
  poll(tMs: number): void;
  /** The tracker's current state: the pose to sample with, freshness and discontinuity flags. */
  readonly state: TrackerState;
  /** How old the newest confident pose is, on the tracker's own clock; null when there has been none (18.1). */
  poseAge(): number | null;
  /** Frees the model. The video element stays with its owner (camera.dom.ts). */
  close(): void;
};

/**
 * The head pose from MediaPipe's facial transformation matrix's rotation part, in tracking/pose.ts's conventions
 * (1.4). The matrix is column-major in OpenGL camera space (x right in the image, y UP, z toward the viewer —
 * verified against the real self-hosted face_landmarker.task via a 3D synthetic head probe across
 * 7 ground-truth poses; see docs/evidence/counterexamples.md). Column 1 is the head's up axis (+y at rest);
 * column 2 is the face's forward axis, out of the nose (+z at rest):
 *   yaw   — the nose swings to the image's left (-x) when the patient turns to their right, so forward-x is negated
 *           (+ yaw is the patient's right, screen +x);
 *   pitch — the nose swings up (+y) when the chin lifts and down (-y) when the chin drops, so forward-y is positive
 *           (+ pitch is up, - pitch is down / doze);
 *   roll  — the crown tips toward the image's left (-x) with uy > 0 when the patient tilts to their right, so
 *           atan2(-ux, uy) gives 0° at rest, + roll to the right, - roll to the left.
 * Returns null when the matrix is too short to hold a rotation.
 */
export function poseFromMatrix(data: readonly number[]): HeadPose | null {
  if (data.length < 11) return null;
  const fx = data[8] ?? 0;
  const fy = data[9] ?? 0;
  const fz = data[10] ?? 0;
  const forward = Math.hypot(fx, fy, fz);
  if (!Number.isFinite(forward) || forward === 0) return null;
  const ux = data[4] ?? 0;
  const uy = data[5] ?? 0;
  const yawDeg = -Math.asin(Math.min(1, Math.max(-1, fx / forward))) * (180 / Math.PI);
  const pitchDeg = Math.asin(Math.min(1, Math.max(-1, fy / forward))) * (180 / Math.PI);
  const rollDeg = Math.atan2(-ux, uy) * (180 / Math.PI);
  if (![yawDeg, pitchDeg, rollDeg].every(Number.isFinite)) return null;
  return { yawDeg, pitchDeg, rollDeg };
}

/** Where the face sits in the frame: the landmarks' horizontal extent, as fractions of the frame's width. */
export function landmarkBox(landmarks: readonly LandmarkLike[]): FaceBox | null {
  let minX = 1;
  let maxX = 0;
  for (const landmark of landmarks) {
    if (landmark.x < minX) minX = landmark.x;
    if (landmark.x > maxX) maxX = landmark.x;
  }
  if (minX > maxX) return null;   // no landmarks, or only ones outside 0..1
  return { centreX: (minX + maxX) / 2, width: maxX - minX };
}

/** Imports the vision bundle. A dynamic import: a session that never starts the camera never loads it. */
async function loadVisionModule(): Promise<VisionModuleLike> {
  return (await import('@mediapipe/tasks-vision')) as unknown as VisionModuleLike;
}

/** The landmarker's options, at the TUNE confidence thresholds the tracker's floor mirrors (1.7, design TUNE table). */
function landmarkerOptions(delegate: 'CPU' | 'GPU'): LandmarkerOptionsLike {
  return {
    baseOptions: { modelAssetPath: MODEL_PATH, delegate },
    runningMode: 'VIDEO',
    numFaces: 1,   // one face only (11.1): a nurse leaning in is a changed face, never a second patient
    minFaceDetectionConfidence: 0.5,
    minFacePresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
    outputFaceBlendshapes: false,
    outputFacialTransformationMatrixes: true,
  };
}

/**
 * Runs the landmarker over the video's frames and feeds the pure tracker. load() creates the landmarker with the
 * GPU delegate and falls back to CPU once (1.2); poll() detects at most once per new video frame (1.3) and steps
 * the reducer; state and poseAge() expose what the engine and the notices need (16, 18). One face per frame is the
 * landmarker's numFaces 1 (11.1). The landmarker's own confidence gates (0.5) already drop doubtful faces before
 * this adapter sees them, so a reported face is full confidence and an unreported one is no face (1.7).
 */
export function createFaceTracker(options: FaceTrackerOptions): FaceTracker {
  const video = options.video;
  const now = options.nowMs ?? (() => Date.now());
  const config = options.config ?? TRACKER_CONFIG;
  let trackerState: TrackerState = initialTrackerState();
  let landmarker: FaceLandmarkerLike | null = null;
  let lastVideoTime: number | null = null;
  let lastDetectTs = 0;   // MediaPipe needs strictly increasing timestamps; the clock may repeat within a millisecond
  let detectFailed = false;

  const load = async (): Promise<boolean> => {
    if (landmarker !== null) return true;
    try {
      const vision = options.vision === undefined ? await loadVisionModule() : await options.vision();
      const fileset = await vision.FilesetResolver.forVisionTasks(WASM_PATH);
      try {
        landmarker = await vision.FaceLandmarker.createFromOptions(fileset, landmarkerOptions('GPU'));
      } catch {
        // No GPU path on this device: the CPU delegate keeps the board working at a lower frame rate (1.2).
        landmarker = await vision.FaceLandmarker.createFromOptions(fileset, landmarkerOptions('CPU'));
      }
      return true;
    } catch (error) {
      options.onLoadFailure?.(error);
      return false;
    }
  };

  const poll = (tMs: number): void => {
    if (landmarker === null) return;
    if (video.readyState !== undefined && video.readyState < 2) return;   // no frame data yet
    if (video.currentTime === lastVideoTime) return;   // not a new frame: skip, never queue (1.3)
    lastVideoTime = video.currentTime;

    let result: LandmarkerResultLike;
    try {
      lastDetectTs = Math.max(lastDetectTs + 1, tMs);
      result = landmarker.detectForVideo(video, lastDetectTs);
    } catch (error) {
      if (!detectFailed) {
        detectFailed = true;
        options.onDetectFailure?.(error);
      }
      return;
    }

    const faces = result.faceLandmarks ?? [];
    const face = faces.length > 0 ? faces[0] : undefined;
    const matrix = result.facialTransformationMatrixes?.[0];
    const pose = face !== undefined && face.length > 0 && matrix !== undefined ? poseFromMatrix(matrix.data) : null;
    // A face without a matrix produces no pose: the adapter never guesses one from raw landmarks (tracker contract).
    const frame: TrackerFrame = {
      nowMs: tMs,
      pose,
      confidence: pose === null ? 0 : 1,
      face: pose === null ? null : landmarkBox(face ?? []),
    };
    trackerState = stepTracker(trackerState, frame, config);
  };

  return {
    load,
    get loaded(): boolean {
      return landmarker !== null;
    },
    poll,
    get state(): TrackerState {
      return trackerState;
    },
    poseAge(): number | null {
      return poseAgeMs(trackerState, now());
    },
    close(): void {
      try { landmarker?.close(); } catch { /* an already-closed landmarker is fine */ }
      landmarker = null;
    },
  };
}
