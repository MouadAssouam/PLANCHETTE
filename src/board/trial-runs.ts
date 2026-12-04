// The runs of the ghost trial (spec ghost-trial, tasks 4 and 5; GT-8 to GT-10).
//
// Pure. Three things:
//   analyzeCameraPass()  the real tracker's trace of one patient's camera pass, run through the board with the calibration
//                        measured on it, and the patient's own tracker error measured against the drawn pose;
//   fastPathCalls()      the camera pass's call attempts again, on the fast path (the patient's motion plus that patient's own
//                        measured error), to check the fast path is honest;
//   longRuns()           a 10-minute Active_Use_Run and a 30-minute Rest_Run on every Level, and call attempts on every Level
//                        at four moments of the fatigue, all on the fast path.
// Every run uses a fresh engine. Alerts are never acknowledged, so a run that has had its alert stops there.

import type { RangeDeg } from '../pointer/mapper.ts';
import { pose as ghostPose } from '../sim/ghost.ts';
import { measureTrackerError, createErrorStream } from '../sim/error-model.ts';
import type { TrackerError } from '../sim/error-model.ts';
import { addPoses } from '../sim/face3d/rotation.ts';
import { patientFor, restAsSeen } from '../sim/face3d/patient.ts';
import type { Patient } from '../sim/face3d/patient.ts';
import type { PoseTrace, TraceRow } from '../sim/trace.ts';
import { DEFAULT_DWELL_MS, initialEngineState } from '../selection/engine.ts';
import type { EngineEvent, Level } from '../selection/types.ts';
import type { HeadPose } from '../tracking/pose.ts';
import type { TargetId } from '../copy/index.ts';
import { clamp } from '../pointer/clamp.ts';
import { createCameraPointer } from '../pointer/camera-pointer.ts';
import type { PointerSample } from '../pointer/sample.ts';
import { calibrateOnTrace, prepareTrace, runSlice, scoreCall, scoreQuiet } from './trial-board.ts';
import type { CallResult, CalibrationOutcome, QuietResult, TrialCalibration } from './trial-board.ts';
import { REFERENCE_WIDTH_UNITS, targetRect } from './layout.ts';
import { EMPTY_STRIP, NO_PAUSE_MESSAGE } from './model.ts';
import { simulate, scoreRun, unconfirmedAlertStarts } from './sim-runner.ts';
import type { PointerFrame, Segment, SimTick } from './sim-runner.ts';
import { DEMO_HOLD_MARGIN_MS } from '../sim/demo.ts';
import { buildPassScript, closedLoopGoal, cycleTargets, Mover, minJerk, moveMs, nonUrgentTargets, PASS_CONFIG, REST_GOAL } from './trial-script.ts';
import type { ClosedLoopAid, Goal, PassConfig, PassScript } from './trial-script.ts';
import { poseForPosition } from '../pointer/mapper.ts';

const LEVELS = [1, 2, 3] as const;

// ---------------------------------------------------------------------------------------------------------------------
// The camera pass.
// ---------------------------------------------------------------------------------------------------------------------

export type CalibrationSummary = {
  phase: CalibrationOutcome['phase'];
  recommendedLevel: 1 | 2 | 3;
  range: RangeDeg;
  measured: RangeDeg | null;
  neutral: HeadPose;
  /** A sweep took the neutral; otherwise the pointer learned it from the first still second (GT-7d). */
  neutralKnown: boolean;
  /** The tracker's roll-per-yaw cross-talk the sweep measured (0 when it could not). */
  rollPerYawDeg: number;
  /** How the resting pose scattered and the share of sweep frames with no face (GT-7c). */
  wobbleDeg: number;
  lostFraction: number;
  /** Setup would have told the nurse to add light, move the camera closer or point it straight at the face (GT-15). */
  seenRarely: boolean;
  endedMs: number;
  facePresentRate: number;
};

export type AimSummary = { aimed: number; reached: number; accidental: number; speakEvents: number; alertStarts: number; unconfirmedAlerts: number };

export type PassOutcome = {
  seed: number;
  calibration: CalibrationSummary;
  calls: (CallResult & { level: 1 | 2 | 3 })[];
  aims: AimSummary;
  /** What happened while the ghost was resting, dozing or out of view, summed over the three Levels. */
  doze: QuietResult | null;
  gap: QuietResult | null;
  rest: QuietResult;
  /** Alerts that started when the ghost was not trying to call (the headline). */
  falseAlarms: number;
  unconfirmedAlerts: number;
  error: TrackerError;
};

const add = (a: QuietResult, b: QuietResult): QuietResult => ({
  selections: a.selections + b.selections,
  speakEvents: a.speakEvents + b.speakEvents,
  alertStarts: a.alertStarts + b.alertStarts,
  unconfirmedAlerts: a.unconfirmedAlerts + b.unconfirmedAlerts,
});
const NONE: QuietResult = { selections: 0, speakEvents: 0, alertStarts: 0, unconfirmedAlerts: 0 };

function summarize(cal: CalibrationOutcome): CalibrationSummary {
  return {
    phase: cal.phase,
    recommendedLevel: cal.recommendedLevel,
    range: cal.calibration.range,
    measured: cal.result === null ? null : cal.result.measured,
    neutral: cal.calibration.neutral,
    neutralKnown: cal.calibration.neutralKnown,
    rollPerYawDeg: cal.calibration.rollPerYawDeg ?? 0,
    wobbleDeg: cal.quality.wobbleDeg,
    lostFraction: cal.quality.lostFraction,
    seenRarely: cal.seenRarely,
    endedMs: cal.endedMs,
    facePresentRate: cal.facePresentRate,
  };
}

/** Runs the board on the stretch [startMs, endMs] at all three Levels and sums what happened (nothing was meant). */
function quiet(run: ReturnType<typeof prepareTrace>, cal: TrialCalibration, startMs: number, endMs: number): QuietResult {
  let sum = NONE;
  for (const level of LEVELS) sum = add(sum, scoreQuiet(runSlice(run, cal, level, startMs, endMs)));
  return sum;
}

/** The board on one patient's camera-pass trace, with the calibration measured on that trace. */
export function analyzeCameraPass(trace: PoseTrace, config: PassConfig = PASS_CONFIG): PassOutcome {
  const seed = trace.seed ?? 0;
  const script = scriptForTrace(trace, config);
  const run = prepareTrace(trace);
  const cal = calibrateOnTrace(run, 0, script.calibration.endMs);

  const calls = script.calls.map((plan) => {
    const sim = runSlice(run, cal.calibration, plan.level, plan.startMs, plan.endMs);
    return { level: plan.level, ...scoreCall(sim.events, plan.aimStartMs) };
  });

  const aimSim = runSlice(run, cal.calibration, 2, script.aims.startMs, script.aims.endMs);
  const aimReport = scoreRun(aimSim, script.aims.segments);
  const aimed = aimReport.aims.length;
  const aims: AimSummary = {
    aimed,
    reached: aimReport.aims.filter((a) => a.selectedAfterMs !== null).length,
    accidental: aimReport.accidentalSelections,
    speakEvents: aimReport.speakEvents,
    alertStarts: aimReport.alertStarts,
    unconfirmedAlerts: unconfirmed(aimSim.events),
  };
  const doze = script.doze === null ? null : quiet(run, cal.calibration, script.doze.startMs, script.doze.endMs);
  const gap = script.gap === null ? null : quiet(run, cal.calibration, script.gap.startMs, script.gap.endMs);
  const rest = quiet(run, cal.calibration, script.rest.startMs, script.rest.endMs);

  const falseAlarms = aims.alertStarts + (doze?.alertStarts ?? 0) + (gap?.alertStarts ?? 0) + rest.alertStarts
    + calls.reduce((n, c) => n + c.wrongUrgentAlerts, 0);
  const unconfirmedAlerts = aims.unconfirmedAlerts + (doze?.unconfirmedAlerts ?? 0) + (gap?.unconfirmedAlerts ?? 0) + rest.unconfirmedAlerts
    + calls.reduce((n, c) => n + c.unconfirmedAlerts, 0);

  return { seed, calibration: summarize(cal), calls, aims, doze, gap, rest, falseAlarms, unconfirmedAlerts, error: measureTrackerError(trace) };
}

function unconfirmed(events: readonly EngineEvent[]): number {
  return unconfirmedAlertStarts(events);
}

// ---------------------------------------------------------------------------------------------------------------------
// The fast path.
// ---------------------------------------------------------------------------------------------------------------------

/** One synthetic trace stretch: the patient's drawn motion in [startMs, endMs], through that patient's own error. */
function syntheticRows(patient: Patient, error: TrackerError, drawnAt: (t: number) => HeadPose | null, startMs: number, endMs: number, streamSeed: number): TraceRow[] {
  const stream = createErrorStream(error, streamSeed);
  const step = 1000 / patient.camera.fps;
  const rows: TraceRow[] = [];
  for (let t = startMs; t < endMs; t += step) rows.push(stream.step(Math.round(t), drawnAt(Math.round(t))));
  return rows;
}

function asTrace(patient: Patient, rows: TraceRow[]): PoseTrace {
  return { format: 'planchette-pose-trace', version: 1, source: 'fast-path', seed: patient.seed, fps: patient.camera.fps, rows };
}

export type FastCalls = {
  /** Per Level, the share of replicates in which the call attempt succeeded. */
  successRate: Record<1 | 2 | 3, number>;
  /** Alerts that were not a call at CALL, over all replicates. */
  wrongUrgentAlerts: number;
  replicates: number;
};

/** The camera pass's call attempts again on the fast path: the same motion, the same calibration, the patient's own error. */
export function fastPathCalls(
  patient: Patient,
  error: TrackerError,
  calibration: TrialCalibration,
  script: PassScript,
  replicates: number,
): FastCalls {
  const success: Record<1 | 2 | 3, number> = { 1: 0, 2: 0, 3: 0 };
  let wrong = 0;
  for (const plan of script.calls) {
    for (let r = 0; r < replicates; r++) {
      const rows = syntheticRows(patient, error, script.drawnAt, plan.startMs, plan.endMs, patient.seed * 101 + plan.level * 7 + r * 13 + 5);
      const run = prepareTrace(asTrace(patient, rows));
      const sim = runSlice(run, calibration, plan.level, plan.startMs, plan.endMs);
      const result = scoreCall(sim.events, plan.aimStartMs);
      if (result.success) success[plan.level] += 1 / replicates;
      wrong += result.wrongUrgentAlerts;
    }
  }
  return { successRate: success, wrongUrgentAlerts: wrong, replicates };
}

// ---------------------------------------------------------------------------------------------------------------------
// The long runs.
// ---------------------------------------------------------------------------------------------------------------------

export const ACTIVE_MINUTES = 10;
export const REST_MINUTES = 30;
/** The moments, in minutes of fatigue, at which a call attempt starts on each Level. */
export const CALL_MOMENTS_MIN = [0, 10, 20, 30] as const;
export const CALL_WINDOW_MS = 60_000;
const CALL_REST_MS = 800;
const CALL_GIVE_UP_MS = 6000;

/** The pointer of a live fast-path run: the error stream steps at the patient's frame rate up to each tick.
 * `estimate` is the board's live neutral estimate, what a watching patient corrects for (followDrawn). */
function livePointer(
  patient: Patient,
  error: TrackerError,
  streamSeed: number,
  calibration: TrialCalibration,
  drawnAt: (t: number) => HeadPose | null,
  startMs: number,
): { frame: (tMs: number) => PointerFrame; estimate: () => { yawDeg: number; pitchDeg: number }; lastSample: () => PointerSample | null } {
  const stream = createErrorStream(error, streamSeed);
  const pointer = createCameraPointer(calibration, { learnNeutral: !calibration.neutralKnown });
  const step = 1000 / patient.camera.fps;
  let next = startMs;
  let started = false;
  let last: PointerSample | null = null;
  return {
    frame: (tMs) => {
      while (next <= tMs) {
        stream.step(Math.round(next), drawnAt(Math.round(next)));
        next += step;
        started = true;
      }
      last = pointer.sample(started ? stream.state : null, tMs, REFERENCE_WIDTH_UNITS);
      return { sample: last, targetId: null };
    },
    estimate: () => pointer.estimate(),
    lastSample: () => last,
  };
}

/**
 * What a patient who watches the pointer learns in the sweep: how the tracker reads their head (measured on the sweep's frames) and the
 * calibration the board is then on. With it the rest of the camera pass is closed loop: the head goes where the pointer lands on the Target.
 * A patient the tracker did not see in the sweep gets none, and aims open loop.
 */
export function closedLoopAid(sweep: PoseTrace, calEndMs: number): ClosedLoopAid | undefined {
  const error = measureTrackerError(sweep);
  if (error.foundRate < 0.5 || error.framesInView < 60) return undefined;
  const cal = calibrateOnTrace(prepareTrace(sweep), 0, calEndMs);
  return { calibration: cal.calibration, error };
}

/** The part of a camera-pass trace that is the calibration sweep: the rows before calEndMs, and their drawn poses. */
export function sweepOf(trace: PoseTrace, calEndMs: number): PoseTrace {
  const n = trace.rows.filter((r) => r[0] < calEndMs).length;
  return { ...trace, rows: trace.rows.slice(0, n), drawn: trace.drawn === undefined ? undefined : trace.drawn.slice(0, n), marks: undefined };
}

/** The script a camera-pass trace was made with: the sweep first, then the rest closed loop on what the sweep showed. */
export function scriptForTrace(trace: PoseTrace, config: PassConfig = PASS_CONFIG): PassScript {
  const patient = patientFor(trace.seed ?? 0);
  const first = buildPassScript(patient, config);
  const aid = closedLoopAid(sweepOf(trace, first.calibration.endMs), first.calibration.endMs);
  return aid === undefined ? first : buildPassScript(patient, config, aid);
}

/** The drawn pose of the patient at ghost time t, the head moving to the mover's goal. Null while the face is out. */
function drawnFrom(patient: Patient, mover: Mover, options: { aimsCorrectDrift: boolean } = { aimsCorrectDrift: false }): (t: number) => HeadPose | null {
  const rest = restAsSeen(patient);
  // A patient who watches the pointer while aiming moves the head to put it on the Target, so a slow drift of the resting pose does not
  // carry the aim away: the drift is taken off the goal, in proportion to how far the head is from rest (a resting head is not corrected).
  const driftOnly = { ...patient.profile, tremor: { amplitudeDeg: 0, frequencyHz: 0 }, dozing: null, faceLost: null, fatigue: { rangeLossPctPerMin: 0 } };
  return (t) => {
    const g = mover.goalAt(t);
    let yaw = g[0];
    if (options.aimsCorrectDrift && patient.profile.driftDegPerMin > 0) {
      const drift = ghostPose(driftOnly, patient.seed, 'aim', { yawDeg: 0, pitchDeg: 0, rollDeg: 0 }, t)?.yawDeg ?? 0;
      yaw = g[0] - drift * Math.min(1, Math.hypot(g[0], g[1]) / 2);
    }
    const rel = ghostPose(patient.profile, patient.seed, 'aim', { yawDeg: yaw, pitchDeg: g[1], rollDeg: 0 }, t);
    return rel === null ? null : addPoses(rest, rel);
  };
}

/** The aim a watching patient is on right now: its Target, when the move to it started, and the pose the move came from. */
type FollowAim = { id: TargetId; sinceMs: number; from: Goal };

/** The watching patient's steering gain (TUNE): the share of the pointer's remaining error the patient steers off per second. */
export const AIM_SERVO_GAIN_PER_S = 2.5;
/** The most the steering correction may add to or take from an aim's goal (TUNE, degrees). */
export const AIM_SERVO_MAX_DEG = 5;
/** The servo steers only once the pointer is this near the Target, in fraction-of-range units (TUNE): the move to the
 * Target is ballistic, and the fine steering is what a patient does with their eyes on the pointer. */
export const AIM_SERVO_NEAR_FRAC = 0.35;

/**
 * The drawn pose of a long-run ghost whose aims follow the pointer — and, once the pointer is near, keep steering onto it.
 * A patient who watches the pointer puts the pointer on the Target in two ways. First, the aim's goal is computed for where
 * the board's neutral estimate sits at that moment — not for where the calibration left it (the estimate only moves while the
 * head is still, and the rest between aims is shorter than the estimate's still test, so over a ten-minute Active_Use_Run a
 * drift carried every aim further and further to the side; at Level 2 the aim one tile left of CAN'T BREATHE's covered confirm
 * is the false alarm of seed 74, and the pointer's rest point had left the Rest_Zone with it, so the offer's rest-close
 * (GT-7g) never fired — counterexamples.md GT-7i). The goal is frozen at the start of each aim: the drift moves slower than
 * an aim, and a real patient corrects when they start the move, not continuously. The ghost's own drift is subtracted in
 * drawn degrees — the estimate has the tracker's part of it, and it reaches the goal through closedLoopGoal's neutral. The
 * blend in is the mover's minimum-jerk, from where the head was; `lastGoal` is where it is now, so the confirm move can start
 * from the call pose.
 *
 * Second — the part the first version of this model left out, and what the 200-patient run's failed calls were made of
 * (seed 6: a face the tracker saw in every frame, 0 of 12 calls): the tracker's reading carries a slowly wandering
 * residual (the fit's correlated jitter, sd about a degree), and the head's own tremor rides on the pointer. A goal frozen
 * at aim start put such a pointer at the Target's edge, where the tremor kept crossing the rim, and a dwell never lasted.
 * A real patient sees the pointer sit low and steers up. The servo is that steering: while the pointer is near the Target,
 * the aim's goal takes in the pointer's remaining error at `AIM_SERVO_GAIN_PER_S`, clamped to `AIM_SERVO_MAX_DEG`, and the
 * dwell is held from the centre, where the tremor's few board units stay inside the Target. It corrects whatever the
 * reading did — offset, gain, residual, estimate lag — because it closes the loop around the pointer the patient sees.
 */
export function followDrawn(
  patient: Patient,
  error: TrackerError,
  calibration: TrialCalibration,
  estimate: () => { readonly yawDeg: number; readonly pitchDeg: number },
  current: (tMs: number) => FollowAim | null,
  pointerPos: () => { readonly x: number; readonly y: number } | null = () => null,
): { drawn: (t: number) => HeadPose | null; lastGoal: () => Goal } {
  const rest = restAsSeen(patient);
  const driftOnly = { ...patient.profile, tremor: { amplitudeDeg: 0, frequencyHz: 0 }, dozing: null, faceLost: null, fatigue: { rangeLossPctPerMin: 0 } };
  const goals = new Map<number, Goal>();
  let last: Goal = REST_GOAL;
  let corrYaw = 0;
  let corrPitch = 0;
  let lastSince = -1;
  let lastT = NaN;
  const drawn = (t: number): HeadPose | null => {
    const aim = current(t);
    let goal: Goal = REST_GOAL;
    if (aim !== null) {
      if (aim.sinceMs !== lastSince) { corrYaw = 0; corrPitch = 0; lastSince = aim.sinceMs; }
      let g = goals.get(aim.sinceMs);
      if (g === undefined) {
        const est = estimate();
        g = closedLoopGoal(aim.id, patient, error, {
          range: calibration.range,
          neutral: { yawDeg: calibration.neutral.yawDeg + est.yawDeg, pitchDeg: calibration.neutral.pitchDeg + est.pitchDeg, rollDeg: calibration.neutral.rollDeg },
          neutralKnown: true,
        });
        goals.set(aim.sinceMs, g);
      }
      // The watching: the pointer's remaining error steers the goal while the pointer is near the Target.
      const p = pointerPos();
      const dt = Number.isFinite(lastT) ? Math.min(100, Math.max(8, t - lastT)) : 16;
      if (p !== null) {
        const rect = targetRect(aim.id, REFERENCE_WIDTH_UNITS);
        const wanted = poseForPosition({ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 }, REFERENCE_WIDTH_UNITS, calibration.range);
        const at = poseForPosition({ x: p.x, y: p.y }, REFERENCE_WIDTH_UNITS, calibration.range);
        const ex = wanted.yawDeg - at.yawDeg;
        const ep = wanted.pitchDeg - at.pitchDeg;
        const fx = Math.abs(ex) / Math.max(1, ex >= 0 ? calibration.range.rightDeg : calibration.range.leftDeg);
        const fy = Math.abs(ep) / Math.max(1, ep >= 0 ? calibration.range.upDeg : calibration.range.downDeg);
        if (fx < AIM_SERVO_NEAR_FRAC && fy < AIM_SERVO_NEAR_FRAC) {
          const step = (AIM_SERVO_GAIN_PER_S * dt) / 1000;
          corrYaw = clamp(corrYaw + ex * step, -AIM_SERVO_MAX_DEG, AIM_SERVO_MAX_DEG);
          corrPitch = clamp(corrPitch + ep * step, -AIM_SERVO_MAX_DEG, AIM_SERVO_MAX_DEG);
        }
      }
      lastT = t;
      const s = minJerk((t - aim.sinceMs) / moveMs(aim.from, [g[0] + corrYaw, g[1] + corrPitch]));
      goal = [aim.from[0] + (g[0] + corrYaw - aim.from[0]) * s, aim.from[1] + (g[1] + corrPitch - aim.from[1]) * s];
    } else {
      lastSince = -1;
      lastT = t;
    }
    last = goal;
    const driftYaw = patient.profile.driftDegPerMin > 0 ? (ghostPose(driftOnly, patient.seed, 'aim', { yawDeg: 0, pitchDeg: 0, rollDeg: 0 }, t)?.yawDeg ?? 0) : 0;
    const rel = ghostPose(patient.profile, patient.seed, 'aim', { yawDeg: goal[0] - driftYaw, pitchDeg: goal[1], rollDeg: 0 }, t);
    return rel === null ? null : addPoses(rest, rel);
  };
  return { drawn, lastGoal: () => last };
}

export type ActiveResult = QuietResult & { level: Level; minutes: number; aimed: number; reached: number; accidental: number };
export type RestResult = QuietResult & { level: Level; minutes: number };
export type LongCall = CallResult & { level: Level; atMin: number; attempts: number };

export type LongOutcome = { active: ActiveResult[]; rest: RestResult[]; calls: LongCall[] };

/** The pause between two needs of an Active_Use_Run (TUNE): a patient finds the next Target, which takes longer than
 * the demo pointer's one-second pace. It also gives the board's offer rest-close and the neutral estimate their
 * moment: both need the pointer back inside the Rest_Zone, and the pointer pays its lag first (counterexamples.md GT-7i). */
export const ACTIVE_REST_MS = 2000;

/** Extra hold after the dwell, for the pointer's filtered tail (TUNE): the head arrives, the one-euro filter is still
 * catching up. Without it the far aims — the longest moves — were the ones whose dwell never finished, and the reach
 * measure read the window, not the patient (counterexamples.md GT-7i). */
export const POINTER_LAG_MS = 500;

/** A 10-minute Active_Use_Run on a Level: the head rests, then aims at one non-urgent Target at a time, in seeded order. */
export function activeUseOnFastPath(
  patient: Patient,
  error: TrackerError,
  calibration: TrialCalibration,
  level: Level,
  minutes: number = ACTIVE_MINUTES,
  onTick?: (tick: SimTick, aimId: TargetId | null) => void,
): ActiveResult {
  const durationMs = minutes * 60_000;
  const ids = cycleTargets(nonUrgentTargets(level), patient.seed, 100 + level, Math.ceil(durationMs / 4000) + 2);
  const segments: Segment[] = [];
  let t = 0;
  for (const id of ids) {
    if (t >= durationMs) break;
    const restEnd = Math.min(t + ACTIVE_REST_MS, durationMs);
    segments.push({ startMs: t, endMs: restEnd, mode: 'rest', goal: null, targetId: null });
    t = restEnd;
    if (t >= durationMs) break;
    // Each aim lasts what it takes: the move to that Target, the dwell, the pointer's tail and a margin. A far Target
    // needs a longer reach than a near one, and a fixed window measured the window, not the patient.
    const goal = closedLoopGoal(id, patient, error, calibration);
    const aimMs = moveMs(REST_GOAL, goal) + DEFAULT_DWELL_MS + DEMO_HOLD_MARGIN_MS + POINTER_LAG_MS;
    const aimEnd = Math.min(t + aimMs, durationMs);
    segments.push({ startMs: t, endMs: aimEnd, mode: 'aim', goal: null, targetId: id });
    t = aimEnd;
  }
  const current = (tMs: number): FollowAim | null => {
    const seg = segments.find((s) => tMs >= s.startMs && tMs < s.endMs && s.mode === 'aim');
    return seg !== undefined && seg.targetId !== null ? { id: seg.targetId, sinceMs: seg.startMs, from: REST_GOAL } : null;
  };
  let drawn: (t: number) => HeadPose | null = () => null;
  const live = livePointer(patient, error, patient.seed * 977 + level, calibration, (t2) => drawn(t2), 0);
  const seenPointer = (): { readonly x: number; readonly y: number } | null => {
    const s: PointerSample | null = live.lastSample();
    return s === null || s.position === null ? null : s.position;
  };
  drawn = followDrawn(patient, error, calibration, live.estimate, current, seenPointer).drawn;
  const sim = simulate({
    level,
    widthUnits: REFERENCE_WIDTH_UNITS,
    dwellMs: DEFAULT_DWELL_MS,
    durationMs,
    source: () => ({ pose: null, targetId: null }),
    onTick: onTick === undefined ? undefined : (tick) => {
      const seg = segments.find((s) => tick.tMs >= s.startMs && tick.tMs < s.endMs);
      onTick(tick, seg !== undefined && seg.mode === 'aim' ? seg.targetId : null);
    },
    resume: {
      engine: initialEngineState(), strip: EMPTY_STRIP, pauseMessage: NO_PAUSE_MESSAGE,
      pointer: live.frame,
    },
  });
  const report = scoreRun(sim, segments);
  const quietPart = scoreQuiet(sim);
  return {
    ...quietPart,
    level,
    minutes,
    aimed: report.aims.length,
    reached: report.aims.filter((a) => a.selectedAfterMs !== null).length,
    accidental: report.accidentalSelections,
  };
}

/** A 30-minute Rest_Run on a Level: the head rests in the middle; every selection and every alert is wrong. */
export function restOnFastPath(
  patient: Patient,
  error: TrackerError,
  calibration: TrialCalibration,
  level: Level,
  minutes: number = REST_MINUTES,
): RestResult {
  const durationMs = minutes * 60_000;
  const mover = new Mover();
  const sim = simulate({
    level,
    widthUnits: REFERENCE_WIDTH_UNITS,
    dwellMs: DEFAULT_DWELL_MS,
    durationMs,
    source: () => ({ pose: null, targetId: null }),
    resume: {
      engine: initialEngineState(), strip: EMPTY_STRIP, pauseMessage: NO_PAUSE_MESSAGE,
      pointer: livePointer(patient, error, patient.seed * 953 + level, calibration, drawnFrom(patient, mover), 0).frame,
    },
  });
  return { ...scoreQuiet(sim), level, minutes };
}

/**
 * A call attempt on a Level, from `startMs` of the patient's own time (so the fatigue is what it is by then). The patient
 * rests, aims at CALL and then at its confirm, and goes back to rest and tries again when the confirm offer closes or
 * nothing happens for six seconds, for up to a minute. It stops at the alert.
 */
export function callAttemptOnFastPath(
  patient: Patient,
  error: TrackerError,
  calibration: TrialCalibration,
  level: Level,
  startMs: number,
  momentMin: number,
): LongCall {
  const aimStart = startMs + CALL_REST_MS;
  let phase: 'rest' | 'call' | 'confirm' | 'retreat' = 'rest';
  let phaseStart = startMs;
  let attempts = 0;
  // The aim the ghost is on right now, with the pointer's live neutral estimate in the goal (followDrawn).
  let follow: FollowAim | null = null;
  let drawn: (t: number) => HeadPose | null = () => null;
  const live = livePointer(patient, error, patient.seed * 911 + level * 31 + momentMin, calibration, (t2) => drawn(t2), startMs);
  const seenPointer = (): { readonly x: number; readonly y: number } | null => {
    const s: PointerSample | null = live.lastSample();
    return s === null || s.position === null ? null : s.position;
  };
  const followHead = followDrawn(patient, error, calibration, live.estimate, () => follow, seenPointer);
  drawn = followHead.drawn;
  const sim = simulate({
    level,
    widthUnits: REFERENCE_WIDTH_UNITS,
    dwellMs: DEFAULT_DWELL_MS,
    startMs,
    durationMs: startMs + CALL_WINDOW_MS + CALL_REST_MS,
    stopWhenSelected: 'confirm-call' as TargetId,
    source: () => ({ pose: null, targetId: null }),
    resume: {
      engine: initialEngineState(), strip: EMPTY_STRIP, pauseMessage: NO_PAUSE_MESSAGE,
      pointer: live.frame,
    },
    onTick: (tick) => {
      const t = tick.tMs;
      if (phase === 'rest' && t >= aimStart) { phase = 'call'; phaseStart = t; attempts++; follow = { id: 'call', sinceMs: t, from: REST_GOAL }; return; }
      if (phase === 'call') {
        if (tick.events.some((e) => e.kind === 'selection' && e.id === 'call')) { phase = 'confirm'; phaseStart = t; follow = { id: 'confirm-call', sinceMs: t, from: followHead.lastGoal() }; return; }
        if (t - phaseStart > CALL_GIVE_UP_MS) { phase = 'retreat'; phaseStart = t; follow = null; }
        return;
      }
      if (phase === 'confirm') {
        const closed = tick.events.some((e) => e.kind === 'confirm-close' && !e.confirmed);
        if (closed || t - phaseStart > CALL_GIVE_UP_MS) { phase = 'retreat'; phaseStart = t; follow = null; }
        return;
      }
      if (phase === 'retreat' && t - phaseStart > 1500) { phase = 'call'; phaseStart = t; attempts++; follow = { id: 'call', sinceMs: t, from: REST_GOAL }; }
    },
  });
  return { level, atMin: momentMin, attempts, ...scoreCall(sim.events, aimStart) };
}

/** Every long run of one patient, on the fast path, with the calibration measured on the camera pass. */
export function longRuns(
  patient: Patient,
  error: TrackerError,
  calibration: TrialCalibration,
  options: { activeMinutes?: number; restMinutes?: number; moments?: readonly number[] } = {},
): LongOutcome {
  const active = LEVELS.map((level) => activeUseOnFastPath(patient, error, calibration, level, options.activeMinutes ?? ACTIVE_MINUTES));
  const rest = LEVELS.map((level) => restOnFastPath(patient, error, calibration, level, options.restMinutes ?? REST_MINUTES));
  const calls: LongCall[] = [];
  for (const level of LEVELS) {
    for (const m of options.moments ?? CALL_MOMENTS_MIN) calls.push(callAttemptOnFastPath(patient, error, calibration, level, m * 60_000, m));
  }
  return { active, rest, calls };
}
