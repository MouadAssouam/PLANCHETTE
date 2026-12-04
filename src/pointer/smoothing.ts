// Pointer smoothing and slow-drift recentring (design, "Pointer mapping and drift").
// Pure: time arrives as `tMs` on every sample, and no clock is read here.
//
// Two parts, both carried in one state value:
// 1. A one-euro low-pass on the mapped board position. It smooths hard when the
//    head is slow (less jitter at rest) and lightly when it is fast (no lag on a reach).
// 2. A neutral-pose estimate, an exponential moving average of yaw and pitch with a
//    long time constant. It moves only while the head is still and close to the current
//    neutral estimate, so a reach or a dwell hold is never learned as neutral.
//    The caller subtracts the estimate with `recentre` before mapping the pose.
//
// The caller's loop per sample:
//   pose' = recentre(pose, state)            // uses the neutral from before this sample
//   position = mapper(pose') or null
//   state = smoothingStep(state, { tMs, position, pose }, config).position → filtered position

import type { HeadPose } from '../tracking/pose.ts';
import type { BoardPosition } from './sample.ts';
import { DEFAULT_RANGE } from './mapper.ts';
import type { RangeDeg } from './mapper.ts';

export type OneEuroConfig = {
  minCutoffHz: number;   // low cutoff: smoothing at rest (TUNE)
  beta: number;          // speed coefficient: how fast the cutoff rises with speed (TUNE)
  dCutoffHz: number;     // cutoff for the speed estimate itself (TUNE)
};

export type NeutralConfig = {
  tauMs: number;         // time constant of the neutral estimate: 30 s (TUNE, NEUTRAL_TAU_MS)
  stillDeg: number;      // head counts as still while yaw and pitch stay within this of a reference (TUNE; Head_Still is 2°)
  stillMs: number;       // ...for at least this long (TUNE; Head_Still is 1000 ms)
  nearDeg: number;       // the estimate moves only when the head is within this of it (TUNE)
  zoneHoldMs: number;    // ...or the pointer has rested in the Rest_Zone this long (TUNE; one Dwell_Time, GT-7i)
};

export type SmoothingConfig = { filter: OneEuroConfig; neutral: NeutralConfig };

// TUNE values (design.md, "Pointer mapping and drift", "TUNE values changed at task 6.3").
// ONE_EURO_BETA was 0.2 and NEUTRAL_TAU_MS was 60 s. Measured with the throwaway check at
// 1280x800 (W = 160): a 2 deg/min drift left the Rest_Zone for 60 min at tau 60 s (x excursion
// 16.4 units, the Rest_Zone is 14 units from centre), and a 2 deg 6 Hz tremor on yaw left it at beta 0.2 (13.2 units, too close).
export const ONE_EURO_MIN_CUTOFF_HZ = 1.0;
export const ONE_EURO_BETA = 0.02;
export const ONE_EURO_D_CUTOFF_HZ = 1.0;
export const NEUTRAL_TAU_MS = 30_000;
export const NEUTRAL_STILL_DEG = 2;
/**
 * How long the head must be still before the neutral estimate learns from it (TUNE; 1000 ms in first-slice). A dwell
 * hold is still too: with a 1000 ms test and a 1500 ms Dwell_Time, every Selection taught the estimate 500 ms of its
 * Target's direction, and over a session the pointer's rest point crept toward the Targets used most. Through a half
 * range, where every row of Targets sits inside the near gate, that creep was 11 Board_Units after ten minutes, enough
 * to land an aim in the Target below the one aimed at (spec camera-calibration, task 10). No Target hold lasts 3 s
 * before its Selection; every rest does. Drift following loses only the first 3 s after each move: at 2°/min that is
 * 0.1°.
 */
export const NEUTRAL_STILL_MS = 3000;
export const NEUTRAL_NEAR_DEG = 3;
/**
 * How long the pointer must have rested inside the Rest_Zone before the neutral estimate learns from it (TUNE: one
 * Dwell_Time). The still test above is 3000 ms so a Dwell_Time hold never teaches the estimate its Target's direction —
 * but no natural pause is that long, so in real use (rests of a second between aims, the ghost trial's Active_Use_Run,
 * counterexamples.md GT-7i) the estimate never moved at all: a drift of the resting pose carried the pointer's rest
 * point off the Rest_Zone, aims slid a tile, and an open Confirm_Offer never saw the rest its close waits for. The
 * Rest_Zone is already the board's own definition of "the head is at rest" (nothing there ever charges, SAF-4), and a
 * hold there cannot be a Dwell on a Target, so learning from it cannot creep. A hold also survives a tremor that would
 * reset the degree test every frame, which is the patient who needs drift following most.
 */
export const NEUTRAL_ZONE_HOLD_MS = 1500;

/**
 * A gap in the pointer's input longer than this starts the filter fresh; a shorter one keeps smoothing (TUNE, the
 * same "a gap" the neutral learner uses). The tracker loses the face for a frame or two all the time, and resetting
 * on every dropout handed the patient a raw, unfiltered sample on every regain: a head with a 2 degree tremor made
 * the pointer jump across the board, and no dwell survived the next dropout (ghost trial, counterexamples.md GT-7h).
 */
export const SMOOTHING_RESUME_GAP_MS = 500;

export const DEFAULT_SMOOTHING_CONFIG: SmoothingConfig = {
  filter: { minCutoffHz: ONE_EURO_MIN_CUTOFF_HZ, beta: ONE_EURO_BETA, dCutoffHz: ONE_EURO_D_CUTOFF_HZ },
  neutral: { tauMs: NEUTRAL_TAU_MS, stillDeg: NEUTRAL_STILL_DEG, stillMs: NEUTRAL_STILL_MS, nearDeg: NEUTRAL_NEAR_DEG, zoneHoldMs: NEUTRAL_ZONE_HOLD_MS },
};

/**
 * The smoothing for a calibrated range (spec camera-calibration, 9.6). Two of its constants were tuned in Board units
 * through the Default_Range, and a degree is twice the Board travel through a half range:
 *   - the neutral estimate follows a slow drift with a lag of tauMs × the drift rate, in degrees; the same lag put
 *     the pointer twice as far from the centre (measured at x = 96.6, past NO's edge at 96, one accidental Selection
 *     an hour);
 *   - the one-euro filter opens with the pointer's speed in Board units, so the same tremor was twice as fast and
 *     swept a Level 1 Target from edge to edge (measured x = 95.5 to 121.5 against NO's 96 to 121), resetting the
 *     Charge on every cycle.
 * Both scale with the range, so each behaves as it did through the Default_Range. At the Default_Range and above,
 * this is the default config unchanged.
 *
 * A dwell hold is still never learned as neutral: the still test needs 1000 ms and the Dwell_Time is 1500 ms, so
 * 500 ms of a hold can move the estimate, and at a 15 s constant that is 3% of the offset.
 */
export function smoothingConfigFor(range: RangeDeg): SmoothingConfig {
  const scale = Math.min(
    range.leftDeg / DEFAULT_RANGE.leftDeg, range.rightDeg / DEFAULT_RANGE.rightDeg,
    range.upDeg / DEFAULT_RANGE.upDeg, range.downDeg / DEFAULT_RANGE.downDeg,
  );
  if (scale >= 1) return DEFAULT_SMOOTHING_CONFIG;
  return {
    filter: { ...DEFAULT_SMOOTHING_CONFIG.filter, beta: ONE_EURO_BETA * scale },
    neutral: { ...DEFAULT_SMOOTHING_CONFIG.neutral, tauMs: NEUTRAL_TAU_MS * scale },
  };
}

type AxisFilter = { value: number; derivative: number };

export type SmoothingState = {
  filterMs: number | null;                 // time of the last filtered position; null = not started
  x: AxisFilter | null;
  y: AxisFilter | null;
  poseMs: number | null;                   // time of the last sample that carried a pose
  neutral: { yawDeg: number; pitchDeg: number };
  still: { refYawDeg: number; refPitchDeg: number; refMs: number } | null;
  zoneSinceMs: number | null;              // time the pointer entered the Rest_Zone, while it has stayed there
};

export type SmoothingInput = {
  tMs: number;
  position: BoardPosition | null;          // the mapped position, or null when there is none
  pose: HeadPose | null;                   // the raw pose, or null in Mouse_Mode or when the face is lost
  inRestZone: boolean;                     // the mapped position sits in the Rest_Zone (the caller knows its geometry)
};

export type SmoothingResult = { state: SmoothingState; position: BoardPosition | null };

/** The state before any sample: neutral at 0°, no filter history, nothing still yet. */
export function initialSmoothingState(): SmoothingState {
  return {
    filterMs: null,
    x: null,
    y: null,
    poseMs: null,
    neutral: { yawDeg: 0, pitchDeg: 0 },
    still: null,
    zoneSinceMs: null,
  };
}

/**
 * Subtracts the neutral estimate from a pose's yaw and pitch. Roll is never recentred:
 * neutral roll is 0° in this slice, so a slow roll is never absorbed into neutral.
 */
export function recentre(pose: HeadPose, state: SmoothingState): HeadPose {
  return {
    yawDeg: pose.yawDeg - state.neutral.yawDeg,
    pitchDeg: pose.pitchDeg - state.neutral.pitchDeg,
    rollDeg: pose.rollDeg,
  };
}

/** Smoothing factor of a one-euro low-pass with the given cutoff, for a step of dtS seconds. */
function alphaFor(cutoffHz: number, dtS: number): number {
  const tau = 1 / (2 * Math.PI * cutoffHz);
  return 1 / (1 + tau / dtS);
}

/** One step of the one-euro filter on one axis. */
function filterAxis(prev: AxisFilter | null, raw: number, dtS: number, cfg: OneEuroConfig): AxisFilter {
  if (prev === null) return { value: raw, derivative: 0 };
  const rawDerivative = (raw - prev.value) / dtS;
  const aD = alphaFor(cfg.dCutoffHz, dtS);
  const derivative = aD * rawDerivative + (1 - aD) * prev.derivative;
  const cutoff = cfg.minCutoffHz + cfg.beta * Math.abs(derivative);
  const a = alphaFor(cutoff, dtS);
  const value = a * raw + (1 - a) * prev.value;
  return { value, derivative };
}

function updateNeutral(state: SmoothingState, pose: HeadPose, tMs: number, cfg: NeutralConfig, inRestZone: boolean): SmoothingState {
  // Head_Still: yaw and pitch have stayed within stillDeg of a reference for stillMs.
  // A move of stillDeg or more makes the current pose the new reference.
  let still = state.still;
  if (still === null) {
    still = { refYawDeg: pose.yawDeg, refPitchDeg: pose.pitchDeg, refMs: tMs };
  } else if (
    Math.abs(pose.yawDeg - still.refYawDeg) >= cfg.stillDeg ||
    Math.abs(pose.pitchDeg - still.refPitchDeg) >= cfg.stillDeg
  ) {
    still = { refYawDeg: pose.yawDeg, refPitchDeg: pose.pitchDeg, refMs: tMs };
  }
  const isStill = tMs - still.refMs >= cfg.stillMs;

  // Or the pointer has rested in the Rest_Zone for a Dwell_Time (NEUTRAL_ZONE_HOLD_MS): the board's own
  // rest definition, which a Dwell on a Target can never satisfy and a tremoring head can hold.
  const zoneSinceMs = inRestZone ? state.zoneSinceMs ?? tMs : null;
  const zoneHeld = zoneSinceMs !== null && tMs - zoneSinceMs >= cfg.zoneHoldMs;

  let neutral = state.neutral;
  const dtMs = state.poseMs === null ? 0 : tMs - state.poseMs;
  const dyaw = pose.yawDeg - neutral.yawDeg;
  const dpitch = pose.pitchDeg - neutral.pitchDeg;
  const near = Math.hypot(dyaw, dpitch) <= cfg.nearDeg;
  if ((isStill || zoneHeld) && near && dtMs > 0) {
    const k = 1 - Math.exp(-dtMs / cfg.tauMs);
    neutral = { yawDeg: neutral.yawDeg + dyaw * k, pitchDeg: neutral.pitchDeg + dpitch * k };
  }
  return { ...state, poseMs: tMs, neutral, still, zoneSinceMs };
}

/**
 * Advances the smoothing by one sample. Returns the next state and the filtered position.
 * A null position keeps the filter's memory: the filter starts fresh only after a gap longer
 * than SMOOTHING_RESUME_GAP_MS, so a dropped frame does not hand the patient a raw, unfiltered
 * sample, while a real face-out gap still does not lag behind a jump. A time that does not move
 * forward leaves the filter as it was.
 */
export function smoothingStep(
  state: SmoothingState,
  input: SmoothingInput,
  config: SmoothingConfig,
): SmoothingResult {
  let next = state;

  if (input.pose === null) {
    // Face lost or Mouse_Mode: no neutral learning, and the head is no longer still.
    next = { ...next, still: null, zoneSinceMs: null };
  } else if (next.poseMs === null || input.tMs > next.poseMs) {
    next = updateNeutral(next, input.pose, input.tMs, config.neutral, input.inRestZone);
  }

  if (input.position === null) {
    return { state: next, position: null };
  }

  if (next.filterMs !== null && input.tMs <= next.filterMs) {
    // Time did not move forward: keep the filter where it is.
    const position = next.x && next.y ? { x: next.x.value, y: next.y.value } : input.position;
    return { state: next, position };
  }

  const sinceMs = next.filterMs === null ? null : input.tMs - next.filterMs;
  const fresh = sinceMs === null || sinceMs > SMOOTHING_RESUME_GAP_MS;
  const dtS = fresh ? 0 : sinceMs / 1000;
  const x = filterAxis(fresh ? null : next.x, input.position.x, dtS, config.filter);
  const y = filterAxis(fresh ? null : next.y, input.position.y, dtS, config.filter);
  return {
    state: { ...next, filterMs: input.tMs, x, y },
    position: { x: x.value, y: y.value },
  };
}
