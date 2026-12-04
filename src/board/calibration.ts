// The Calibration_Session reducer (spec camera-calibration, task 9; Requirements 7 and 8).
//
// Pure: no DOM, no clock. The adapter feeds the tracker's pose (or null) with the time; the nurse's controls arrive as
// inputs. It measures the patient's own range of head movement and the pose the head rests in, and returns them as
// data. It never decides anything about the patient: the recommended Level compares four angles (8.3, NEV-3).
//
// The session, step by step (Requirement 7):
//   1. neutral: the head rests, eyes on the board. The step ends once the pose has been still for stillWindowMs on
//      every axis, and the neutral is the median of that window (7.1, the nurse's blocker 4).
//   2. right, left, up, down: each step records a robust extreme, a value the pose held for holdMs, so one cough or
//      one tremor spike cannot set the range (7.2, SHOULD 8). The step ends by itself when the extreme has not grown
//      by plateauDeg over the last plateauMs (7.3, SHOULD 8). That rule arms at the step's first growth: before it the
//      step waits for the patient to start, up to startGraceMs, so nobody slow to begin is cut off with nothing measured.
//   3. A direction below its Usable_Floor says so and offers one repeat; a repeat that is still small, or a direction
//      the patient cannot move at all, takes the floor (7.4, the nurse's blocker 5).
//   4. done: the range (each direction at the larger of its measurement and its floor), the neutral, and the
//      recommended Level (7.5, 8.1).
// An interruption holds the session at "Continue calibration?" until the nurse goes on (7.9). Stop ends it on the
// Default_Range and Level 1 with the preview closed, and so does a minute without a step advancing, so no preview is
// ever left up by an abandoned session (7.10).
//
// Every window is anchored the way the engine's Head_Still is: the trace keeps a margin past the window's length, and
// the window starts at the newest sample at least that old. A window filtered to exactly its length would find no such
// sample at a real frame rate, whose intervals jitter.

import type { HeadPose } from '../tracking/pose.ts';
import type { CalibrationStepId } from '../copy/index.ts';
import type { PauseReason } from '../selection/types.ts';
import { DEFAULT_RANGE } from '../pointer/mapper.ts';
import type { RangeDeg } from '../pointer/mapper.ts';

/** Which engine events interrupt a running calibration (7.9, as amended). A Head_Held_Rolled pause does
 * not: the sweep's own first step — the neutral rest — is what re-anchors the Calibrated_Neutral that the roll gate
 * reads from, so interrupting on that pause made every recalibration die before the new neutral could be learned,
 * and a head resting away from a stale neutral could never recalibrate at all (found live). A held roll
 * does not spoil the sweep's windows (the sweep measures directions, not rest), and selection already holds while a
 * calibration runs (SAF-8). Every other pause — face out of view, head below range, a changed camera view, care —
 * still does, and an urgent selection's Confirm_Offer still does.
 *
 * As amended again (spec candlelight-costume, CND-62): a Head_Below_Range pause does not interrupt the
 * DOWN step. That pause holds when the pitch is more than belowRangeDeg below the range in force (9.3), and the DOWN
 * step is the patient lowering their head past exactly that line: a head whose comfortable reach lay 3° or more past
 * the range in force held the sweep at "Continue calibration?" every time it came back down, and the step could not be
 * finished without the nurse (found on the simulated patient, whose sweep looped there). On any other step the pause
 * still interrupts: there, a head below range is a head that dropped, not one that is being measured. `step` is the
 * step being measured; it defaults to the neutral step for a caller that has none. */
export function interruptsCalibration(
  event: { readonly kind: string; readonly reason?: PauseReason },
  step: CalibrationStepId = 'neutral',
): boolean {
  if (event.kind === 'confirm-open') return true;
  if (event.kind !== 'pause-start') return false;
  if (event.reason === 'head-held-rolled') return false;
  return !(event.reason === 'head-below-range' && step === 'down');
}

/** The TUNE values of a session (design.md, "TUNE table"). */
export type CalibrationConfig = {
  /** A value counts only if the pose held it this long (7.2). */
  readonly holdMs: number;
  /** A step ends when the extreme has not grown by plateauDeg over the last plateauMs (7.3). */
  readonly plateauMs: number;
  readonly plateauDeg: number;
  /** No step is shorter, so its prompt is seen and the number has time to show (7.1, 7.2). */
  readonly minStepMs: number;
  /**
   * How long a step where nothing has grown yet waits for the patient to start. The plateau rule arms at the first
   * growth: with the clock running from the step's first frame, a patient slow to start was cut off with nothing
   * measured (7.2's no time limit, 7.3).
   */
  readonly startGraceMs: number;
  /** The session ends by itself after this long without a step advancing (7.10). */
  readonly noProgressMs: number;
  /** The neutral is taken once the pose has been still by this much, on every axis, for stillWindowMs (7.1). */
  readonly stillDeg: number;
  readonly stillWindowMs: number;
  /** The smallest range per direction that still steers (7.4). */
  readonly floorDeg: RangeDeg;
  /** How long "Thank you. Let your head rest." shows after a step ends (7.3). */
  readonly thanksMs: number;
  /** How long a trace keeps samples past its window, so the window's anchor sample is there (see the header). */
  readonly marginMs: number;
  /**
   * The neutral step judges stillness on the pose averaged over this long (GT-7b). A tracker's own jitter (about 1° on a rendered
   * face) and a tremor of a few degrees at 3 to 8 Hz both average out over 300 ms, so a head that is at rest passes the still test,
   * and one that is moving slowly or leaning still does not. Raw readings, 1° apart on every frame, never stayed inside stillDeg.
   */
  readonly stillSmoothMs: number;
  /**
   * What the sweep measured about the patient's pose and the camera's view lowers the recommended Level (GT-7c, TUNE). `wobbleDeg` is how
   * far the resting pose scatters around its own 300 ms average (tremor and tracker jitter together); `lostFraction` is the share of the
   * sweep's frames with no face. Above the first number a Level cannot be recommended; the Level above it is not offered.
   */
  readonly wobbleForLevel3Deg: number;
  readonly wobbleForLevel2Deg: number;
  readonly lostForLevel3: number;
  readonly lostForLevel2: number;
  /** The sweep lost the face in more than this share of frames: setup tells the nurse what to change (GT-15). */
  readonly seenRarelyBelow: number;
};

export const CALIBRATION_CONFIG: CalibrationConfig = {
  holdMs: 500,
  plateauMs: 500,
  plateauDeg: 0.5,
  minStepMs: 3000,
  startGraceMs: 5000,
  noProgressMs: 60_000,
  stillDeg: 2,
  stillWindowMs: 1000,
  floorDeg: { leftDeg: 4, rightDeg: 4, upDeg: 3, downDeg: 3 },
  thanksMs: 1500,
  marginMs: 200,
  stillSmoothMs: 300,
  wobbleForLevel3Deg: 0.8,
  wobbleForLevel2Deg: 1.6,
  lostForLevel3: 0.03,
  lostForLevel2: 0.12,
  seenRarelyBelow: 0.75,
};

/** The patient's own head pose, measured (7.4, 7.5, 8.1). */
export type CalibrationResult = {
  /** Each direction at the larger of its measurement and its Usable_Floor. */
  readonly range: RangeDeg;
  /** What was measured, before the floor was applied. */
  readonly measured: RangeDeg;
  readonly neutral: HeadPose;
  /** Which directions took the floor. */
  readonly floorApplied: { leftDeg: boolean; rightDeg: boolean; upDeg: boolean; downDeg: boolean };
  /** What the sweep saw of the pose and of the camera's view (GT-7c): numbers only, no judgement of the patient. */
  readonly quality: CalibrationQuality;
  /** The Level the range, and what the sweep saw, suit (8.1): advice for the nurse, nothing more. */
  readonly recommendedLevel: 1 | 2 | 3;
  /** How much roll the tracker reports per degree of yaw, fitted over this sweep's left and right steps (degrees of
   *  roll per degree of yaw; 0 when the sweep could not measure it). A face turned sideways reads as slightly rolled —
   *  yaw and roll are nearly degenerate in a face landmark model. Left alone, that cross-talk puts a plain leftward aim
   *  past the held-roll gate and pauses selection mid-call; the pointer takes it off the pose before the gate, the way
   *  the neutral takes the resting roll off. A head genuinely held rolled has yaw near its rest, where the correction
   *  is zero, so the pause keeps its meaning. */
  readonly rollPerYawDeg: number;
};

/** What a sweep measured besides the range: how the resting pose scatters, and how often the camera lost the face. */
export type CalibrationQuality = {
  /** How far the resting pose scatters around its own 300 ms average, in degrees (yaw and pitch, the larger). 0 when not measured. */
  readonly wobbleDeg: number;
  /** The share of the sweep's frames with no face, 0 to 1. */
  readonly lostFraction: number;
};

export const NO_QUALITY: CalibrationQuality = { wobbleDeg: 0, lostFraction: 0 };

export type CalibrationPhase =
  /** No session has run. */
  | 'idle'
  /** A step is taking its measurement. */
  | 'measuring'
  /** A direction measured below its floor: the repeat is offered (7.4). */
  | 'too-small'
  /** Held at "Continue calibration?" until the nurse goes on (7.9). */
  | 'interrupted'
  | 'done'
  /** Stopped by the nurse (7.10). */
  | 'stopped'
  /** Ended by itself after noProgressMs without a step advancing (7.10). */
  | 'timed-out';

export type CalibrationState = {
  readonly phase: CalibrationPhase;
  /** The current step, or the last one. */
  readonly step: CalibrationStepId;
  readonly neutral: HeadPose | null;
  /** The last completed measurement of each direction; 0 where none yet. */
  readonly measured: RangeDeg;
  /** This direction step's samples, for the hold window (7.2). */
  readonly window: readonly { readonly tMs: number; readonly value: number }[];
  /** This direction step's robust extreme over the last plateauMs, for the plateau rule (7.3). */
  readonly growth: readonly { readonly tMs: number; readonly deg: number }[];
  /** The neutral step's samples, for its still window (7.1). */
  readonly neutralTrace: readonly { readonly tMs: number; readonly pose: HeadPose }[];
  /** The robust extreme of the current direction step so far: the number shown growing (7.2). */
  readonly currentDeg: number;
  /** When the extreme last grew by plateauDeg or more over plateauMs; null until the step's first growth. */
  readonly lastGrowthMs: number | null;
  readonly stepStartedMs: number;
  /** When a step last advanced, for the no-progress end (7.10). */
  readonly lastAdvanceMs: number;
  /** The current direction step is a repeat (7.4). */
  readonly repeated: boolean;
  /** How the resting pose scattered around its average when the neutral was taken (GT-7c); 0 until then. */
  readonly wobbleDeg: number;
  /** Frames the session fed, and how many of them had no face (GT-7c). They survive Stop and the minute with no progress. */
  readonly poseFrames: number;
  readonly lostFrames: number;
  /** The left and right steps' (yaw, roll) poses relative to the neutral, for the tracker's roll-per-yaw fit. They
   *  survive the between-steps thank-you and the repeat offer, and only a Start clears them. */
  readonly rollSamples: readonly { readonly yaw: number; readonly roll: number }[];
  /** "Thank you. Let your head rest." shows until this time, or until the next step's first growth (7.3). */
  readonly thanksUntilMs: number | null;
  readonly result: CalibrationResult | null;
};

export type CalibrationInput =
  /** The nurse pressed Calibrate or Recalibrate. */
  | { readonly kind: 'start'; readonly nowMs: number }
  /** One frame from the tracker. */
  | { readonly kind: 'pose'; readonly nowMs: number; readonly pose: HeadPose | null }
  /** An urgent Selection or a camera Pause interrupted the session (7.9). */
  | { readonly kind: 'interrupt'; readonly nowMs: number }
  /** The nurse pressed Continue. */
  | { readonly kind: 'continue'; readonly nowMs: number }
  /** The nurse pressed Skip calibration or Stop calibration. */
  | { readonly kind: 'stop'; readonly nowMs: number }
  /** The nurse pressed Repeat this step. */
  | { readonly kind: 'repeat'; readonly nowMs: number }
  /** The nurse pressed Go on. */
  | { readonly kind: 'go-on'; readonly nowMs: number };

const ZERO_RANGE: RangeDeg = { leftDeg: 0, rightDeg: 0, upDeg: 0, downDeg: 0 };
const ZERO_POSE: HeadPose = { yawDeg: 0, pitchDeg: 0, rollDeg: 0 };

/** Whether a session is open: its preview is up (7.11) and its no-progress clock runs (7.10). */
export function calibrationIsRunning(phase: CalibrationPhase): boolean {
  return phase === 'measuring' || phase === 'too-small' || phase === 'interrupted';
}

export const STEPS: readonly CalibrationStepId[] = ['neutral', 'right', 'left', 'up', 'down'];

export function initialCalibrationState(): CalibrationState {
  return {
    phase: 'idle',
    step: 'neutral',
    neutral: null,
    measured: ZERO_RANGE,
    window: [],
    growth: [],
    neutralTrace: [],
    currentDeg: 0,
    lastGrowthMs: null,
    stepStartedMs: 0,
    lastAdvanceMs: 0,
    repeated: false,
    wobbleDeg: 0,
    poseFrames: 0,
    lostFrames: 0,
    rollSamples: [],
    thanksUntilMs: null,
    result: null,
  };
}

/** The sweep's quality so far: the resting pose's scatter, and the share of frames with no face. */
export function qualityOf(state: Pick<CalibrationState, 'wobbleDeg' | 'poseFrames' | 'lostFrames'>): CalibrationQuality {
  return { wobbleDeg: state.wobbleDeg, lostFraction: state.poseFrames === 0 ? 0 : state.lostFrames / state.poseFrames };
}

/** True when the camera lost the face in so many frames that setup should tell the nurse what to change (GT-15). */
export function faceSeenRarely(state: Pick<CalibrationState, 'poseFrames' | 'lostFrames'>, config: CalibrationConfig = CALIBRATION_CONFIG): boolean {
  if (state.poseFrames < 30) return false;   // under a second of frames says nothing
  return 1 - state.lostFrames / state.poseFrames < config.seenRarelyBelow;
}

/** What a session leaves the board on when it ends without a result (7.6, 7.10): the Default_Range and a neutral of zero. */
export const DEFAULT_CALIBRATION: CalibrationResult = {
  range: DEFAULT_RANGE,
  measured: ZERO_RANGE,
  neutral: ZERO_POSE,
  floorApplied: { leftDeg: false, rightDeg: false, upDeg: false, downDeg: false },
  quality: NO_QUALITY,
  rollPerYawDeg: 0,
  recommendedLevel: 1,
};

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const hi = sorted[Math.floor(sorted.length / 2)] ?? 0;
  const lo = sorted[Math.floor(sorted.length / 2) - 1];
  return sorted.length % 2 === 1 || lo === undefined ? hi : (lo + hi) / 2;
}

/** The spread of a list. */
function spread(values: readonly number[]): number {
  return values.length === 0 ? 0 : Math.max(...values) - Math.min(...values);
}

/** The mean pose of the samples in the spanMs that end at tMs (a boxcar; the sample at tMs is always in it). */
function averageAround(trace: readonly { readonly tMs: number; readonly pose: HeadPose }[], tMs: number, spanMs: number): HeadPose {
  let n = 0;
  let yaw = 0;
  let pitch = 0;
  let roll = 0;
  for (const p of trace) {
    if (p.tMs > tMs || (tMs - p.tMs >= spanMs && p.tMs !== tMs)) continue;   // the sample at tMs is always in, so a span of 0 is no smoothing
    n++;
    yaw += p.pose.yawDeg;
    pitch += p.pose.pitchDeg;
    roll += p.pose.rollDeg;
  }
  return n === 0 ? ZERO_POSE : { yawDeg: yaw / n, pitchDeg: pitch / n, rollDeg: roll / n };
}

/** The index of the newest sample at least spanMs old: where a window of spanMs ending now starts. */
function anchorIndex(trace: readonly { readonly tMs: number }[], nowMs: number, spanMs: number): number {
  let index = -1;
  trace.forEach((p, i) => {
    if (nowMs - p.tMs >= spanMs) index = i;
  });
  return index;
}

/** The value of a direction step for one pose, relative to the neutral: positive when moved that way. */
export function calibrationValue(step: CalibrationStepId, pose: HeadPose, neutral: HeadPose): number {
  switch (step) {
    case 'right': return pose.yawDeg - neutral.yawDeg;
    case 'left': return neutral.yawDeg - pose.yawDeg;
    case 'up': return pose.pitchDeg - neutral.pitchDeg;
    case 'down': return neutral.pitchDeg - pose.pitchDeg;
    case 'neutral': return 0;
  }
}

/** The pose that shows a direction's value: the neutral moved by that value in that direction. */
export function poseForValue(step: CalibrationStepId, value: number, neutral: HeadPose): HeadPose {
  switch (step) {
    case 'right': return { ...neutral, yawDeg: neutral.yawDeg + value };
    case 'left': return { ...neutral, yawDeg: neutral.yawDeg - value };
    case 'up': return { ...neutral, pitchDeg: neutral.pitchDeg + value };
    case 'down': return { ...neutral, pitchDeg: neutral.pitchDeg - value };
    case 'neutral': return { ...neutral };
  }
}

/** Which floor a direction step uses. */
function floorFor(step: CalibrationStepId, config: CalibrationConfig): number {
  switch (step) {
    case 'right': return config.floorDeg.rightDeg;
    case 'left': return config.floorDeg.leftDeg;
    case 'up': return config.floorDeg.upDeg;
    case 'down': return config.floorDeg.downDeg;
    case 'neutral': return 0;
  }
}

function recordIn(measured: RangeDeg, step: CalibrationStepId, value: number): RangeDeg {
  switch (step) {
    case 'right': return { ...measured, rightDeg: value };
    case 'left': return { ...measured, leftDeg: value };
    case 'up': return { ...measured, upDeg: value };
    case 'down': return { ...measured, downDeg: value };
    case 'neutral': return measured;
  }
}

/**
 * The Level a range suits (8.1): two comparisons of angles against the Default_Range and half of it. With the sweep's quality (GT-7c),
 * a resting pose that scatters too much, or a camera that loses the face too often, caps the Level: more targets need a steadier pointer.
 * Numbers only; nothing here says anything about the patient (NEV-3), only about what the camera saw. The quality is optional so that
 * a caller with a range alone gets the old answer.
 */
export function recommendedLevelFor(range: RangeDeg, quality: CalibrationQuality = NO_QUALITY, config: CalibrationConfig = CALIBRATION_CONFIG): 1 | 2 | 3 {
  const d = DEFAULT_RANGE;
  const reaches = (scale: number) =>
    range.leftDeg >= d.leftDeg * scale && range.rightDeg >= d.rightDeg * scale
    && range.upDeg >= d.upDeg * scale && range.downDeg >= d.downDeg * scale;
  const steady3 = quality.wobbleDeg <= config.wobbleForLevel3Deg && quality.lostFraction <= config.lostForLevel3;
  const steady2 = quality.wobbleDeg <= config.wobbleForLevel2Deg && quality.lostFraction <= config.lostForLevel2;
  if (reaches(1) && steady3) return 3;
  if (reaches(0.5) && steady2) return 2;
  return 1;
}

/** The result of a finished session (7.4, 7.5, 8.1). */
function finish(state: CalibrationState, config: CalibrationConfig): CalibrationState {
  const m = state.measured;
  const f = config.floorDeg;
  const floorApplied = {
    leftDeg: m.leftDeg < f.leftDeg, rightDeg: m.rightDeg < f.rightDeg,
    upDeg: m.upDeg < f.upDeg, downDeg: m.downDeg < f.downDeg,
  };
  const range: RangeDeg = {
    leftDeg: Math.max(m.leftDeg, f.leftDeg), rightDeg: Math.max(m.rightDeg, f.rightDeg),
    upDeg: Math.max(m.upDeg, f.upDeg), downDeg: Math.max(m.downDeg, f.downDeg),
  };
  const quality = qualityOf(state);
  // The tracker's roll-per-yaw slope, fitted through the origin over the left and right steps' poses relative to the
  // neutral. A least-squares slope with no intercept (the neutral already carries the resting roll); 0 when the sweep
  // spread too little yaw or saw too few frames to say anything, and clamped so a wild fit cannot invent a large bias.
  let rollPerYawDeg = 0;
  let sy = 0;
  let syy = 0;
  for (const p of state.rollSamples) {
    sy += p.yaw * p.roll;
    syy += p.yaw * p.yaw;
  }
  if (state.rollSamples.length >= 30 && syy >= 100) rollPerYawDeg = Math.max(-0.5, Math.min(0.5, sy / syy));
  return {
    ...state,
    phase: 'done',
    result: { range, measured: m, neutral: state.neutral ?? ZERO_POSE, floorApplied, quality, recommendedLevel: recommendedLevelFor(range, quality, config), rollPerYawDeg },
    window: [],
    growth: [],
    neutralTrace: [],
    thanksUntilMs: null,
  };
}

/** The state of a step about to start. */
function stepBeginning(state: CalibrationState, step: CalibrationStepId, nowMs: number, repeated = false): CalibrationState {
  return {
    ...state,
    phase: 'measuring',
    step,
    window: [],
    growth: [],
    neutralTrace: [],
    currentDeg: 0,
    lastGrowthMs: null,
    stepStartedMs: nowMs,
    lastAdvanceMs: nowMs,
    repeated,
  };
}

/** Moves a finished direction step on: to the repeat offer, to the next step, or to the result. */
function afterDirectionStep(state: CalibrationState, nowMs: number, config: CalibrationConfig): CalibrationState {
  const step = state.step;
  const recorded: CalibrationState = { ...state, measured: recordIn(state.measured, step, state.currentDeg) };
  if (state.currentDeg < floorFor(step, config) && !state.repeated) {
    // 7.4: say so, and offer one repeat of this step. The measurement stays recorded for a Go on.
    return { ...recorded, phase: 'too-small', window: [], growth: [], thanksUntilMs: null };
  }
  return nextStep(recorded, step, nowMs, config);
}

/** The step after `step`, with its thank-you line, or the result after the last one (7.3, 7.5). */
function nextStep(state: CalibrationState, step: CalibrationStepId, nowMs: number, config: CalibrationConfig): CalibrationState {
  const following = STEPS[STEPS.indexOf(step) + 1];
  const base = following === undefined ? finish(state, config) : stepBeginning(state, following, nowMs);
  return { ...base, thanksUntilMs: nowMs + config.thanksMs };
}

/** Applies one input and returns the next state. */
export function stepCalibration(
  prev: CalibrationState,
  input: CalibrationInput,
  config: CalibrationConfig = CALIBRATION_CONFIG,
): CalibrationState {
  switch (input.kind) {
    case 'start':
      return stepBeginning({ ...initialCalibrationState(), step: 'neutral' }, 'neutral', input.nowMs);

    case 'stop':
      // 7.6, 7.10: Skip (from idle) and Stop land on the Default_Range and Level 1, with the preview closed. A finished
      // or already-ended session has nothing to stop.
      if (prev.phase === 'done' || prev.phase === 'stopped' || prev.phase === 'timed-out') return prev;
      // The neutral already taken, and the frames counted, are kept (GT-7d): Skip drops the range, not what the head's rest was.
      return { ...initialCalibrationState(), phase: 'stopped', neutral: prev.neutral, wobbleDeg: prev.wobbleDeg, poseFrames: prev.poseFrames, lostFrames: prev.lostFrames };

    case 'interrupt':
      // 7.9: an urgent Selection or a camera Pause holds the session; it never resumes on its own. The no-progress
      // clock (7.10) keeps running from the step's last advance, so a session nobody comes back to still ends.
      if (prev.phase !== 'measuring' && prev.phase !== 'too-small') return prev;
      return { ...prev, phase: 'interrupted', window: [], growth: [], neutralTrace: [], thanksUntilMs: null };

    case 'continue': {
      // 7.9: one click resumes the step it was on, with that step's measurement so far kept and its windows restarted.
      // The plateau rule is not armed again until the patient moves: the step gets its start grace back.
      if (prev.phase !== 'interrupted') return prev;
      return { ...prev, phase: 'measuring', stepStartedMs: input.nowMs, lastGrowthMs: null, lastAdvanceMs: input.nowMs };
    }

    case 'repeat':
      // 7.4: the step again from zero. Whatever it measures this time stands.
      if (prev.phase !== 'too-small') return prev;
      return stepBeginning({ ...prev, measured: recordIn(prev.measured, prev.step, 0) }, prev.step, input.nowMs, true);

    case 'go-on': {
      if (prev.phase !== 'too-small') return prev;
      return nextStep(prev, prev.step, input.nowMs, config);
    }

    case 'pose': {
      const nowMs = input.nowMs;
      // 7.10: a minute without a step advancing ends the session, so no preview is left up, whoever walked away: the
      // rule runs while a step measures, while the repeat is offered, and while the session holds interrupted.
      if (calibrationIsRunning(prev.phase) && nowMs - prev.lastAdvanceMs >= config.noProgressMs) {
        return { ...initialCalibrationState(), phase: 'timed-out', neutral: prev.neutral, wobbleDeg: prev.wobbleDeg, poseFrames: prev.poseFrames, lostFrames: prev.lostFrames };
      }
      if (prev.phase !== 'measuring') return prev;
      const pose = input.pose;
      // Every frame of a measuring step is counted, with or without a face (GT-7c).
      const counted = { poseFrames: prev.poseFrames + 1, lostFrames: prev.lostFrames + (pose === null ? 1 : 0) };
      if (pose === null) return { ...prev, ...counted };   // no face this frame: nothing to measure
      prev = { ...prev, ...counted };

      if (prev.step === 'neutral') {
        // 7.1: the neutral is the median of a still window on every axis: a resting measurement, not an extreme.
        // GT-7b: stillness is judged on the pose averaged over stillSmoothMs, so a tracker's jitter and a tremor do not keep a resting
        // head from ever counting as still. The trace keeps stillSmoothMs more than the window, for the first averages.
        const trace = [...prev.neutralTrace, { tMs: nowMs, pose }]
          .filter((p) => nowMs - p.tMs <= config.stillWindowMs + config.marginMs + config.stillSmoothMs);
        const start = anchorIndex(trace, nowMs, config.stillWindowMs);
        const state: CalibrationState = { ...prev, neutralTrace: trace };
        if (start < 0) return state;
        const averaged = trace.slice(start).map((p) => ({ raw: p.pose, avg: averageAround(trace, p.tMs, config.stillSmoothMs) }));
        const yaw = averaged.map((p) => p.avg.yawDeg);
        const pitch = averaged.map((p) => p.avg.pitchDeg);
        const roll = averaged.map((p) => p.avg.rollDeg);
        if (spread(yaw) >= config.stillDeg || spread(pitch) >= config.stillDeg || spread(roll) >= config.stillDeg) {
          return state;
        }
        // The neutral is still the median of the raw readings of the window (7.1): a resting measurement, not an average of averages.
        const neutral = {
          yawDeg: median(averaged.map((p) => p.raw.yawDeg)),
          pitchDeg: median(averaged.map((p) => p.raw.pitchDeg)),
          rollDeg: median(averaged.map((p) => p.raw.rollDeg)),
        };
        // How far the resting pose scatters around its own average: tremor and tracker jitter together (GT-7c).
        const spreadOf = (xs: number[]): number => Math.sqrt(xs.reduce((s, x) => s + x * x, 0) / Math.max(1, xs.length));
        const wobbleDeg = Math.max(
          spreadOf(averaged.map((p) => p.raw.yawDeg - p.avg.yawDeg)),
          spreadOf(averaged.map((p) => p.raw.pitchDeg - p.avg.pitchDeg)),
        );
        const first = STEPS[1];
        if (first === undefined) return finish({ ...state, neutral, wobbleDeg }, config);
        return stepBeginning({ ...state, neutral, wobbleDeg }, first, nowMs);
      }

      // A direction step (7.2, 7.3).
      const value = calibrationValue(prev.step, pose, prev.neutral ?? ZERO_POSE);

      // The left and right steps feed the tracker's roll-per-yaw fit: the pose relative to the neutral, on the axis the
      // sweep turned and the roll it read there. The up and down steps carry no yaw and are left out.
      const rollSamples = prev.step === 'left' || prev.step === 'right'
        ? [...prev.rollSamples, { yaw: pose.yawDeg - (prev.neutral ?? ZERO_POSE).yawDeg, roll: pose.rollDeg - (prev.neutral ?? ZERO_POSE).rollDeg }]
        : prev.rollSamples;

      // The robust extreme: the lowest value over the stretch of holdMs ending now, and never lower than before.
      const window = [...prev.window, { tMs: nowMs, value }].filter((w) => nowMs - w.tMs <= config.holdMs + config.marginMs);
      const holdStart = anchorIndex(window, nowMs, config.holdMs);
      const held = holdStart < 0
        ? prev.currentDeg
        : Math.max(prev.currentDeg, Math.min(...window.slice(holdStart).map((w) => w.value)));

      // The plateau rule: the extreme grew when it stands plateauDeg or more above where it stood plateauMs ago.
      const growth = [...prev.growth, { tMs: nowMs, deg: held }].filter((g) => nowMs - g.tMs <= config.plateauMs + config.marginMs);
      const growthStart = anchorIndex(growth, nowMs, config.plateauMs);
      const grew = growthStart >= 0 && held - (growth[growthStart]?.deg ?? held) >= config.plateauDeg;
      const lastGrowthMs = grew ? nowMs : prev.lastGrowthMs;

      // The thank-you line yields to the patient's first movement in the new step, and ends on its own (7.3).
      const thanksUntilMs = prev.thanksUntilMs === null
        ? null
        : value >= config.plateauDeg || nowMs >= prev.thanksUntilMs ? null : prev.thanksUntilMs;

      const measuring: CalibrationState = { ...prev, rollSamples, window, growth, currentDeg: held, lastGrowthMs, thanksUntilMs };
      // 7.3: once the extreme has grown, the step ends by itself 500 ms after it stops growing. Before any growth the
      // rule is not armed, and the step waits for the patient to start, up to its start grace.
      const waited = lastGrowthMs === null
        ? nowMs - prev.stepStartedMs >= config.startGraceMs
        : nowMs - lastGrowthMs >= config.plateauMs;
      if (nowMs - prev.stepStartedMs >= config.minStepMs && waited) {
        return afterDirectionStep(measuring, nowMs, config);
      }
      return measuring;
    }
  }
}
