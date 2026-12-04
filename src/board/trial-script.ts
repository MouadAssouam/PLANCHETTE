// The camera-pass script of one simulated patient (spec ghost-trial, tasks 3 and 4; GT-5, GT-6).
//
// Pure: time is an input. A script says what the head does from the first frame to the last: the calibration sweep, a
// call attempt on every Level (aim CALL, then its confirm), aims at random Targets, a doze if the patient dozes, a face-out
// gap if the patient has one, and rest. drawnAt(t) is the pose the camera sees (null while the face is out of view): the
// ground truth the tracker is compared with.
//
// The patient's head moves the way a patient's would: smoothly (minimum jerk) from one pose to the next, never in a
// single frame. The ghost simulator (sim/ghost.ts) adds its own tremor, drift, fatigue, doze and face loss on top.
//
// The calibration sweep is planned closed-loop on the ideal poses: a patient who answers the prompts of the real
// calibration reducer (board/calibration.ts), moving to the extreme of their own range one second after each prompt and
// resting when it ends. The plan is then fixed, so the render is open-loop and the real tracker may still see something
// slightly different. The patient's range is the Ghost_Profile's.
//
// The aims go to Targets of Level 2, page 1 (the needs). The motion of a call attempt is the same on every Level
// (LAY-1: the Targets keep their places), and each Level gets its own attempt, so each has its own tracker noise.

import { DEFAULT_DWELL_MS } from '../selection/engine.ts';
import type { RangeDeg } from '../pointer/mapper.ts';
import { pose as ghostPose } from '../sim/ghost.ts';
import { addPoses } from '../sim/face3d/rotation.ts';
import { makeRng, restAsSeen } from '../sim/face3d/patient.ts';
import type { Patient } from '../sim/face3d/patient.ts';
import type { GhostProfile } from '../sim/pose-types.ts';
import type { TraceMark } from '../sim/trace.ts';
import type { HeadPose } from '../tracking/pose.ts';
import type { TargetId } from '../copy/index.ts';
import { CALIBRATION_CONFIG, initialCalibrationState, stepCalibration } from './calibration.ts';
import type { CalibrationState } from './calibration.ts';
import { poseForPosition } from '../pointer/mapper.ts';
import { drawnFor, readingFor } from '../sim/error-model.ts';
import type { TrackerError } from '../sim/error-model.ts';
import { layoutEntry, REFERENCE_WIDTH_UNITS, shownTargetIds, targetRect } from './layout.ts';
import type { TrialCalibration } from './trial-board.ts';
import { goalPoseFor } from './sim-runner.ts';
import type { Segment } from './sim-runner.ts';

/** The length of each part of the pass (all TUNE). Shortening them is how a pass is made cheaper. */
export type PassConfig = {
  /** Aims at random Targets. */
  aims: number;
  /** Rest before each aim. */
  aimRestMs: number;
  /** One aim: reaching the Target, the dwell and a margin. */
  aimHoldMs: number;
  /** A call attempt: rest, then CALL, then its confirm. */
  callRestMs: number;
  callHoldMs: number;
  confirmHoldMs: number;
  /** The head rests this long at the very end. */
  finalRestMs: number;
  /** Rest before and after a doze or a gap. */
  marginMs: number;
  /** The longest a doze or a face-out gap is kept in the pass. */
  maxWindowMs: number;
  /** A sweep that has not finished by now is skipped by the nurse (the reducer would time out only after a minute). */
  calibrationCapMs: number;
};

export const PASS_CONFIG: PassConfig = {
  aims: 6,
  aimRestMs: 400,
  aimHoldMs: 2500,
  callRestMs: 500,
  callHoldMs: 2300,
  confirmHoldMs: 2300,
  finalRestMs: 10_000,
  marginMs: 1000,
  maxWindowMs: 6000,
  calibrationCapMs: 22_000,
};

/** A pose relative to the neutral, yaw and pitch only. */
export type Goal = readonly [yaw: number, pitch: number];
type Waypoint = { t0: number; t1: number; from: Goal; to: Goal };

export const REST_GOAL: Goal = [0, 0];

/** Minimum-jerk blend, 0 to 1. */
export function minJerk(s: number): number {
  const x = Math.min(1, Math.max(0, s));
  return x * x * x * (10 - 15 * x + 6 * x * x);
}

/** How long a head takes to go from one pose to another: 40°/s, never under half a second (TUNE). */
export function moveMs(from: Goal, to: Goal): number {
  const dist = Math.hypot(to[0] - from[0], to[1] - from[1]);
  return Math.max(500, (dist / 40) * 1000);
}

export class Mover {
  private readonly points: Waypoint[] = [];
  /** Where the head is meant to be at t (the goal the ghost simulator clamps and wobbles). Waypoints are in time order. */
  goalAt(t: number): Goal {
    let lo = 0;
    let hi = this.points.length - 1;
    let found = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if ((this.points[mid] as Waypoint).t0 <= t) { found = mid; lo = mid + 1; } else hi = mid - 1;
    }
    const last = found < 0 ? undefined : this.points[found];
    if (last === undefined) return REST_GOAL;
    if (t >= last.t1) return last.to;
    const s = minJerk((t - last.t0) / (last.t1 - last.t0));
    return [last.from[0] + (last.to[0] - last.from[0]) * s, last.from[1] + (last.to[1] - last.from[1]) * s];
  }
  /** Starts a move at t0 to `to`; returns when it ends. */
  moveTo(t0: number, to: Goal): number {
    const from = this.goalAt(t0);
    const t1 = t0 + moveMs(from, to);
    this.points.push({ t0, t1, from, to });
    return t1;
  }
}

/** The range the patient would aim for with a perfect calibration: their own range, never under the Usable_Floor. */
export function idealRange(profile: GhostProfile): RangeDeg {
  const f = CALIBRATION_CONFIG.floorDeg;
  return {
    leftDeg: Math.max(profile.rangeDeg.left, f.leftDeg),
    rightDeg: Math.max(profile.rangeDeg.right, f.rightDeg),
    upDeg: Math.max(profile.rangeDeg.up, f.upDeg),
    downDeg: Math.max(profile.rangeDeg.down, f.downDeg),
  };
}

export function goalFor(id: TargetId, range: RangeDeg): Goal {
  const pose = goalPoseFor(id, REFERENCE_WIDTH_UNITS, range);
  return [pose.yawDeg, pose.pitchDeg];
}

/** The pose relative to the neutral that the ghost simulator gives for a goal at ghost time t. Never null (no face loss). */
function relativeAt(base: GhostProfile, goal: Goal, t: number): HeadPose {
  const p = ghostPose(base, base.seed, 'aim', { yawDeg: goal[0], pitchDeg: goal[1], rollDeg: 0 }, t);
  return p ?? { yawDeg: 0, pitchDeg: 0, rollDeg: 0 };
}

/** The profile with the doze and the face loss off: the part of the motion that is always there. */
export function baseProfile(profile: GhostProfile): GhostProfile {
  return { ...profile, dozing: null, faceLost: null };
}

export type CallPlan = {
  level: 1 | 2 | 3;
  startMs: number;
  /** When the head starts to move to CALL. */
  aimStartMs: number;
  /** When the head starts to move to the confirm. */
  confirmStartMs: number;
  endMs: number;
};

export type PassScript = {
  patient: Patient;
  durationMs: number;
  marks: TraceMark[];
  calibration: { startMs: number; endMs: number };
  calls: CallPlan[];
  aims: { startMs: number; endMs: number; segments: Segment[] };
  doze: { startMs: number; endMs: number } | null;
  gap: { startMs: number; endMs: number } | null;
  rest: { startMs: number; endMs: number };
  /** The pose the camera sees, or null while the face is out of view. */
  drawnAt: (tMs: number) => HeadPose | null;
};

/** The non-urgent Targets of a Level, page 1: what an Active_Use_Run and the pass aim at (the paging switches are left out). */
export function nonUrgentTargets(level: 1 | 2 | 3): TargetId[] {
  return shownTargetIds(level, 1).filter((id) => {
    const entry = layoutEntry(id);
    return entry !== undefined && entry.kind !== 'urgent' && entry.kind !== 'switch';
  });
}

/** `count` Targets in a seeded order, made of shuffled copies of `ids` one after another. */
export function cycleTargets(ids: readonly TargetId[], seed: number, salt: number, count: number): TargetId[] {
  const rng = makeRng(seed, salt);
  const out: TargetId[] = [];
  while (out.length < count) {
    const cycle = [...ids];
    for (let i = cycle.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const a = cycle[i] as TargetId;
      cycle[i] = cycle[j] as TargetId;
      cycle[j] = a;
    }
    out.push(...cycle);
  }
  return out.slice(0, count);
}

/** The Targets the pass aims at: the non-urgent Targets of Level 2, page 1, in a seeded order. */
export function aimTargets(seed: number, count: number): TargetId[] {
  return cycleTargets(nonUrgentTargets(2), seed, 6, count);
}

/** Plans the calibration sweep by answering the real reducer's prompts on the patient's ideal poses (no tracker error). */
function planCalibration(patient: Patient, mover: Mover, capMs: number): number {
  const base = baseProfile(patient.profile);
  const rest = restAsSeen(patient);
  const range = patient.profile.rangeDeg;
  const targets: Record<string, Goal> = {
    right: [range.right, 0],
    left: [-range.left, 0],
    up: [0, range.up],
    down: [0, -range.down],
  };
  const dt = 1000 / 30;
  let state: CalibrationState = stepCalibration(initialCalibrationState(), { kind: 'start', nowMs: 0 });
  let step = state.step;
  let stepStartMs = 0;
  let moved = false;
  for (let t = 0; t < capMs; t += dt) {
    const rel = relativeAt(base, mover.goalAt(t), t);
    const seen = addPoses(rest, rel);
    state = stepCalibration(state, { kind: 'pose', nowMs: t, pose: seen });
    if (state.phase === 'too-small') state = stepCalibration(state, { kind: 'go-on', nowMs: t });
    if (state.phase === 'done' || state.phase === 'stopped' || state.phase === 'timed-out') {
      mover.moveTo(t, REST_GOAL);
      return t + CALIBRATION_CONFIG.thanksMs + 500;
    }
    if (state.step !== step) {
      step = state.step;
      stepStartMs = t;
      moved = false;
      mover.moveTo(t, REST_GOAL);   // let the head rest after each step
    }
    if (!moved && step !== 'neutral' && t - stepStartMs >= 1300) {
      mover.moveTo(t, targets[step] ?? REST_GOAL);
      moved = true;
    }
  }
  mover.moveTo(capMs, REST_GOAL);
  return capMs + 1500;
}

/** What a patient who watches the pointer knows once the sweep is over: the calibration the board is on and how the tracker reads their head. */
export type ClosedLoopAid = { readonly calibration: TrialCalibration; readonly error: TrackerError };

/**
 * Where the head must go, relative to its rest, for the pointer to land on a Target: what a patient watching the pointer finds by moving
 * it. The board maps the pose the tracker reads, through the calibrated range and neutral, so the patient moves until the tracker's
 * reading is the one that maps to the Target; with a tracker that reads a pitch of 0.8 of the real one, the head goes 1.25 times as far.
 * An open-loop patient (no aid) aims at the range they would have with a perfect calibration instead, and a head that overshoots the
 * board's edge there is the patient's blindness, not the board's.
 */
export function closedLoopGoal(id: TargetId, patient: Patient, error: TrackerError, calibration: TrialCalibration): Goal {
  const rect = targetRect(id, REFERENCE_WIDTH_UNITS);
  const wanted = poseForPosition({ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 }, REFERENCE_WIDTH_UNITS, calibration.range);
  const rest = restAsSeen(patient);
  const restReading = readingFor(error, rest);
  const neutral = calibration.neutralKnown ? calibration.neutral : restReading;
  const reading = { yawDeg: neutral.yawDeg + wanted.yawDeg, pitchDeg: neutral.pitchDeg + wanted.pitchDeg, rollDeg: neutral.rollDeg };
  const drawn = drawnFor(error, reading);
  return [drawn.yawDeg - rest.yawDeg, drawn.pitchDeg - rest.pitchDeg];
}

/** The goal of an aim for a patient with or without the aid. */
function aimGoal(id: TargetId, patient: Patient, ideal: RangeDeg, aid: ClosedLoopAid | undefined): Goal {
  return aid === undefined ? goalFor(id, ideal) : closedLoopGoal(id, patient, aid.error, aid.calibration);
}

export function buildPassScript(patient: Patient, config: PassConfig = PASS_CONFIG, aid?: ClosedLoopAid): PassScript {
  const mover = new Mover();
  const base = baseProfile(patient.profile);
  const rest = restAsSeen(patient);
  const ideal = idealRange(patient.profile);
  const marks: TraceMark[] = [];
  // A patient who watches the pointer takes a slow drift of the resting pose off the aim, in proportion to how far the head is from rest.
  const driftOnly = { ...patient.profile, tremor: { amplitudeDeg: 0, frequencyHz: 0 }, dozing: null, faceLost: null, fatigue: { rangeLossPctPerMin: 0 } };

  // 1. The calibration sweep.
  const calEnd = planCalibration(patient, mover, config.calibrationCapMs);
  marks.push({ kind: 'calibration', startMs: 0, endMs: calEnd });
  let t = calEnd;

  // 2. A call attempt on every Level.
  const calls: CallPlan[] = [];
  const callGoal = aimGoal('call', patient, ideal, aid);
  const confirmGoal = aimGoal('confirm-call', patient, ideal, aid);
  for (const level of [1, 2, 3] as const) {
    const startMs = t;
    mover.moveTo(t, REST_GOAL);
    t += config.callRestMs;
    const aimStartMs = t;
    mover.moveTo(t, callGoal);
    t += config.callHoldMs;
    const confirmStartMs = t;
    mover.moveTo(t, confirmGoal);
    t += config.confirmHoldMs;
    mover.moveTo(t, REST_GOAL);
    t += 1000;
    calls.push({ level, startMs, aimStartMs, confirmStartMs, endMs: t });
    marks.push({ kind: 'call', level, startMs, endMs: t });
  }

  // 3. The aims, each after a rest long enough for the engine to re-arm.
  const aimsStart = t;
  const segments: Segment[] = [];
  for (const id of aimTargets(patient.seed, config.aims)) {
    mover.moveTo(t, REST_GOAL);
    segments.push({ startMs: t, endMs: t + config.aimRestMs, mode: 'rest', goal: null, targetId: null });
    t += config.aimRestMs;
    const goal = aimGoal(id, patient, ideal, aid);
    mover.moveTo(t, goal);
    segments.push({ startMs: t, endMs: t + config.aimHoldMs, mode: 'aim', goal: { yawDeg: goal[0], pitchDeg: goal[1], rollDeg: 0 }, targetId: id });
    t += config.aimHoldMs;
  }
  mover.moveTo(t, REST_GOAL);
  segments.push({ startMs: t, endMs: t + 1000, mode: 'rest', goal: null, targetId: null });
  t += 1000;
  const aimsEnd = t;
  marks.push({ kind: 'aims', level: 2, startMs: aimsStart, endMs: aimsEnd });

  // 4. A doze, when the patient dozes: the ghost's own window, with rest before and after.
  let doze: PassScript['doze'] = null;
  const dozing = patient.profile.dozing;
  const dozeStart = t;
  const dozeLenMs = dozing === null ? 0 : Math.min(dozing.durationS * 1000, config.maxWindowMs);
  if (dozing !== null) {
    mover.moveTo(t, REST_GOAL);
    t += config.marginMs + dozeLenMs + config.marginMs;
    doze = { startMs: dozeStart, endMs: t };
    marks.push({ kind: 'doze', startMs: dozeStart, endMs: t });
  }
  const dozeOnly: GhostProfile | null = dozing === null ? null
    : { ...patient.profile, tremor: { amplitudeDeg: 0, frequencyHz: 0 }, driftDegPerMin: 0, fatigue: { rangeLossPctPerMin: 0 }, faceLost: null,
        dozing: { ...dozing, durationS: dozeLenMs / 1000 } };

  // 5. A face-out gap, when the patient has one.
  let gap: PassScript['gap'] = null;
  const lost = patient.profile.faceLost;
  const gapStart = t;
  const gapLenMs = lost === null ? 0 : Math.min(lost.durationS * 1000, config.maxWindowMs);
  if (lost !== null) {
    t += config.marginMs + gapLenMs + config.marginMs;
    gap = { startMs: gapStart, endMs: t };
    marks.push({ kind: 'gap', startMs: gapStart, endMs: t });
  }
  const gapOnly: GhostProfile | null = lost === null ? null
    : { ...patient.profile, tremor: { amplitudeDeg: 0, frequencyHz: 0 }, driftDegPerMin: 0, fatigue: { rangeLossPctPerMin: 0 }, dozing: null,
        faceLost: { everyMin: lost.everyMin, durationS: gapLenMs / 1000 } };

  // 6. Rest.
  const restStart = t;
  t += config.finalRestMs;
  marks.push({ kind: 'rest', startMs: restStart, endMs: t });
  const durationMs = t;

  const drawnAt = (tMs: number): HeadPose | null => {
    let goal = mover.goalAt(tMs);
    if (aid !== undefined && tMs >= calEnd && patient.profile.driftDegPerMin > 0) {
      const drift = ghostPose(driftOnly, patient.seed, 'aim', { yawDeg: 0, pitchDeg: 0, rollDeg: 0 }, tMs)?.yawDeg ?? 0;
      goal = [goal[0] - drift * Math.min(1, Math.hypot(goal[0], goal[1]) / 2), goal[1]];
    }
    let rel = relativeAt(base, goal, tMs);
    if (dozeOnly !== null && dozing !== null && doze !== null && tMs >= doze.startMs && tMs < doze.endMs) {
      // The doze window of the ghost starts at its first period; the pass slides into it after a margin of rest.
      const ghostT = dozing.everyMin * 60_000 - config.marginMs + (tMs - doze.startMs);
      const delta = ghostPose(dozeOnly, patient.seed, 'rest', null, ghostT);
      if (delta !== null) rel = addPoses(rel, delta);
    }
    if (gapOnly !== null && lost !== null && gap !== null && tMs >= gap.startMs && tMs < gap.endMs) {
      const ghostT = lost.everyMin * 60_000 - config.marginMs + (tMs - gap.startMs);
      if (ghostPose(gapOnly, patient.seed, 'rest', null, ghostT) === null) return null;
    }
    return addPoses(rest, rel);
  };

  return { patient, durationMs, marks, calibration: { startMs: 0, endMs: calEnd }, calls, aims: { startMs: aimsStart, endMs: aimsEnd, segments }, doze, gap, rest: { startMs: restStart, endMs: t }, drawnAt };
}

/** The dwell the pass is built for: its holds are long enough for a selection at this dwell. */
export const PASS_DWELL_MS = DEFAULT_DWELL_MS;
