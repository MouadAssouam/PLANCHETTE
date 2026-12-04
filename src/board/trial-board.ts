// The board on a pose trace (spec ghost-trial, tasks 4, 5 and 10; GT-8, GT-9, GT-18, GT-19).
//
// Pure. A trace is the tracker's output frame by frame (sim/trace.ts): from the camera pass, from the fast path, or from the
// dev-only recorder. This module runs the real board on it the way src/main.ts runs it with a camera:
//   - the calibration session (board/calibration.ts) is fed the tracker's pose on every tick; a nurse who sees "too small" goes
//     on, and one who sees a sweep that is not finishing skips it at the cap, which lands on the Default_Range and Level 1 and keeps
//     the neutral the sweep had already taken;
//   - each tick the pointer sample is built by the camera pointer (pointer/camera-pointer.ts), the same code main.ts runs;
//   - the engine, the screen model and the overlay rules are the ones the app uses (board/sim-runner.ts simulate()).

import type { RangeDeg } from '../pointer/mapper.ts';
import { createCameraPointer } from '../pointer/camera-pointer.ts';
import { DEFAULT_DWELL_MS, initialEngineState } from '../selection/engine.ts';
import type { EngineEvent, Level } from '../selection/types.ts';
import type { TrackerState } from '../tracking/tracker.ts';
import type { HeadPose } from '../tracking/pose.ts';
import { rowIndexAt, trackerTimeline } from '../sim/trace.ts';
import type { PoseTrace } from '../sim/trace.ts';
import { DEFAULT_CALIBRATION, faceSeenRarely, initialCalibrationState, qualityOf, stepCalibration } from './calibration.ts';
import type { CalibrationPhase, CalibrationQuality, CalibrationResult } from './calibration.ts';
import { REFERENCE_WIDTH_UNITS } from './layout.ts';
import { EMPTY_STRIP, NO_PAUSE_MESSAGE } from './model.ts';
import { simulate, unconfirmedAlertStarts } from './sim-runner.ts';
import type { PointerFrame, SimTrace } from './sim-runner.ts';

/** The tick of the frame loop in these runs (the sim runner's 30 Hz). */
export const TICK_MS = 1000 / 30;

/** A trace with its tracker states, ready to run on. */
export type TraceRun = {
  readonly trace: PoseTrace;
  readonly timeline: readonly TrackerState[];
};

export function prepareTrace(trace: PoseTrace): TraceRun {
  return { trace, timeline: trackerTimeline(trace.rows) };
}

/** The tracker state a tick at tMs sees: the state after the newest frame at or before it. */
export function stateAt(run: TraceRun, tMs: number): TrackerState | null {
  const i = rowIndexAt(run.trace.rows, tMs);
  return i < 0 ? null : (run.timeline[i] ?? null);
}

/** What the board maps through: the range, the neutral, and whether a sweep took the neutral (or the pointer must learn it). */
export type TrialCalibration = {
  readonly range: RangeDeg;
  readonly neutral: HeadPose;
  readonly neutralKnown: boolean;
  /** The tracker's roll-per-yaw cross-talk this sweep measured (0 when it could not). The camera pointer takes it off. */
  readonly rollPerYawDeg?: number;
};

export type CalibrationOutcome = {
  /** done, or the phase the sweep ended in; skipped when the nurse skipped it at the cap. */
  phase: CalibrationPhase | 'skipped';
  calibration: TrialCalibration;
  /** What the sweep measured before the floors, or null. */
  result: CalibrationResult | null;
  recommendedLevel: 1 | 2 | 3;
  /** What the sweep saw of the pose and the view (GT-7c). */
  quality: CalibrationQuality;
  /** Setup would tell the nurse what to change: the camera lost the face too often (GT-15). */
  seenRarely: boolean;
  /** When it ended, in trace time. */
  endedMs: number;
  /** The share of ticks in the sweep that had a face. */
  facePresentRate: number;
};

/** Runs the real calibration session on a stretch of the trace. */
export function calibrateOnTrace(run: TraceRun, startMs: number, capMs: number): CalibrationOutcome {
  let state = stepCalibration(initialCalibrationState(), { kind: 'start', nowMs: startMs });
  let ticks = 0;
  let withFace = 0;
  let endedMs = capMs;
  for (let t = startMs; t < capMs; t += TICK_MS) {
    const tracker = stateAt(run, t);
    const pose = tracker === null ? null : tracker.pose;
    ticks++;
    if (pose !== null) withFace++;
    state = stepCalibration(state, { kind: 'pose', nowMs: t, pose });
    if (state.phase === 'too-small') state = stepCalibration(state, { kind: 'go-on', nowMs: t });
    if (state.phase === 'done' || state.phase === 'timed-out' || state.phase === 'stopped') { endedMs = t; break; }
  }
  const facePresentRate = ticks === 0 ? 0 : withFace / ticks;
  if (state.phase === 'done' && state.result !== null) {
    const r = state.result;
    return {
      phase: 'done', calibration: { range: r.range, neutral: r.neutral, neutralKnown: true, rollPerYawDeg: r.rollPerYawDeg }, result: r, recommendedLevel: r.recommendedLevel,
      quality: r.quality, seenRarely: faceSeenRarely(state), endedMs, facePresentRate,
    };
  }
  // Not finished at the cap: the nurse presses Skip, which lands on the Default_Range and Level 1 (7.6, 7.10) and keeps the neutral
  // the sweep had taken, if it had (GT-7d).
  const ended = state.phase === 'timed-out' || state.phase === 'stopped' ? state : stepCalibration(state, { kind: 'stop', nowMs: capMs });
  const phase: CalibrationOutcome['phase'] = state.phase === 'timed-out' || state.phase === 'stopped' ? state.phase : 'skipped';
  const neutral = ended.neutral;
  return {
    phase,
    calibration: { range: DEFAULT_CALIBRATION.range, neutral: neutral ?? DEFAULT_CALIBRATION.neutral, neutralKnown: neutral !== null },
    result: null, recommendedLevel: 1, quality: qualityOf(ended), seenRarely: faceSeenRarely(ended), endedMs, facePresentRate,
  };
}

/** The pointer of the camera path over a trace and a calibration: main.ts's camera pointer, one tick at a time. */
export function traceSampler(
  run: TraceRun,
  calibration: TrialCalibration,
  widthUnits: number = REFERENCE_WIDTH_UNITS,
  options: { smoothing?: boolean } = {},
): (tMs: number) => PointerFrame {
  const pointer = createCameraPointer(calibration, { learnNeutral: !calibration.neutralKnown, smoothing: options.smoothing });
  return (tMs) => ({ sample: pointer.sample(stateAt(run, tMs), tMs, widthUnits), targetId: null });
}

/** One board run on a stretch of the trace, with a fresh engine, at a Level. */
export function runSlice(
  run: TraceRun,
  calibration: TrialCalibration,
  level: Level,
  startMs: number,
  endMs: number,
  options: { dwellMs?: number; widthUnits?: number; smoothing?: boolean } = {},
): SimTrace {
  const widthUnits = options.widthUnits ?? REFERENCE_WIDTH_UNITS;
  const dwellMs = options.dwellMs ?? DEFAULT_DWELL_MS;
  return simulate({
    level,
    widthUnits,
    dwellMs,
    durationMs: endMs,
    startMs,
    source: () => ({ pose: null, targetId: null }),
    calibration: undefined,
    resume: {
      engine: initialEngineState(),
      strip: EMPTY_STRIP,
      pauseMessage: NO_PAUSE_MESSAGE,
      pointer: traceSampler(run, calibration, widthUnits, { smoothing: options.smoothing }),
    },
  });
}

export type CallResult = {
  /** An Alert for CALL started inside the attempt. */
  success: boolean;
  /** From the head starting toward CALL to the alert, or null. */
  timeToAlertMs: number | null;
  /** Alerts for CAN'T BREATHE during an attempt at CALL: a false alarm that passed confirmation. */
  wrongUrgentAlerts: number;
  /** Alert starts that lack the SAF-2 chain. */
  unconfirmedAlerts: number;
  /** Selections of anything but CALL and its confirm. */
  otherSelections: number;
};

/** Scores a call attempt's events: the ghost was trying to call CALL from aimStartMs on. */
export function scoreCall(events: readonly EngineEvent[], aimStartMs: number): CallResult {
  let timeToAlertMs: number | null = null;
  let wrongUrgentAlerts = 0;
  let other = 0;
  for (const e of events) {
    if (e.kind === 'alert-start') {
      if (e.urgent === 'call') { if (timeToAlertMs === null) timeToAlertMs = Math.max(0, e.tMs - aimStartMs); } else wrongUrgentAlerts++;
    } else if (e.kind === 'selection' && e.id !== 'call' && e.id !== 'confirm-call') other++;
  }
  return { success: timeToAlertMs !== null, timeToAlertMs, wrongUrgentAlerts, unconfirmedAlerts: unconfirmedAlertStarts(events), otherSelections: other };
}

export type QuietResult = { selections: number; speakEvents: number; alertStarts: number; unconfirmedAlerts: number };

/** What happened while the ghost was not trying to say or call anything: every selection and alert counts. */
export function scoreQuiet(trace: Pick<SimTrace, 'events'>): QuietResult {
  let selections = 0; let speakEvents = 0; let alertStarts = 0;
  for (const e of trace.events) {
    if (e.kind === 'selection') selections++;
    else if (e.kind === 'speak') speakEvents++;
    else if (e.kind === 'alert-start') alertStarts++;
  }
  return { selections, speakEvents, alertStarts, unconfirmedAlerts: unconfirmedAlertStarts(trace.events) };
}
