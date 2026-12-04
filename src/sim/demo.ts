// The demo pointer's schedule (task 11.2, Requirements 6.5 and 6.6, design.md "The ghost simulator and the one-way chain").
//
// Pure: given a list of goal poses, a dwell time and a time, it says whether the simulated head is resting or aiming,
// which goal it aims at, and the head pose the ghost simulator gives for that moment. Time is an input.
//
// The schedule alternates rest and aim: rest, aim at goal 0, rest, aim at goal 1, and so on, then starts again.
// Each aim holds long enough for the engine to select at the given Dwell_Time, with room for the head to reach the
// goal. The demo never sees a Target id. The caller turns ids into goal poses (src/board/sim-runner.ts), so this
// module cannot aim at a Confirm_Target or an Urgent_Target unless the caller gives it a goal pose for one. The
// demo script in src/board/demo-script.ts keeps them out.
//
// Imports only the ghost simulator, the head-pose type and the profile type, as the chain allows for sim/.

import type { HeadPose } from '../tracking/pose.ts';
import { pose as ghostPose, type GhostMode } from './ghost.ts';
import type { GhostProfile } from './pose-types.ts';

/** Rest between two aims (TUNE). Longer than the Re_Arm time (400 ms), so each aim starts from the Rest_Zone. */
export const DEMO_REST_MS = 1000;
/** Time allowed for the head to reach its goal before the dwell starts counting (TUNE). */
export const DEMO_REACH_MS = 1000;
/** Extra hold after the dwell, so the engine's selection lands inside the aim (TUNE). */
export const DEMO_HOLD_MARGIN_MS = 250;

/** What the demo is doing at one moment. `goalIndex` is null while resting. `pose` is null while the face is out. */
/**
 * The demo's own clock, for a caller that passes wall-clock time (src/main.ts does). The ghost simulator's fatigue and
 * drift count from time zero, so a wall-clock time — about 1.7 trillion milliseconds — is a patient tired past all
 * movement: the range left after fatigue loss was nothing, the head could not leave neutral, and on a demo link the
 * planchette never moved (found in QA; every test passes times from zero, so none saw it). The first call sets time
 * zero. Pure: a time is an input.
 */
export function demoClock(): (tMs: number) => number {
  let startedAt: number | null = null;
  return (tMs) => {
    startedAt ??= tMs;
    return tMs - startedAt;
  };
}

export type DemoFrame = {
  mode: GhostMode;
  goalIndex: number | null;
  pose: HeadPose | null;
};

/** How long one aim lasts: the reach time, then the dwell time, then a margin. */
export function aimDurationMs(dwellMs: number): number {
  return DEMO_REACH_MS + dwellMs + DEMO_HOLD_MARGIN_MS;
}

/** The length of one rest-and-aim pair. */
function pairDurationMs(dwellMs: number): number {
  return DEMO_REST_MS + aimDurationMs(dwellMs);
}

/**
 * The demo frame at time `tMs`. Throws when there are no goals or when `dwellMs` is not a positive finite number,
 * because the schedule has nothing to run in those cases. A negative time reads as time zero.
 */
export function demoFrame(
  profile: GhostProfile,
  seed: number,
  goals: readonly HeadPose[],
  dwellMs: number,
  tMs: number,
): DemoFrame {
  if (goals.length === 0) throw new Error('demo: needs at least one goal pose');
  if (!(Number.isFinite(dwellMs) && dwellMs > 0)) {
    throw new Error(`demo: dwellMs must be a positive number, got ${dwellMs}`);
  }
  const t = Math.max(0, tMs);
  const pair = pairDurationMs(dwellMs);
  const cycle = pair * goals.length;
  const inCycle = t % cycle;
  const pairIndex = Math.floor(inCycle / pair);
  const inPair = inCycle - pairIndex * pair;

  let mode: GhostMode;
  let goalIndex: number | null;
  let goal: HeadPose | null;
  if (inPair < DEMO_REST_MS) {
    mode = 'rest';
    goalIndex = null;
    goal = null;
  } else {
    mode = 'aim';
    goalIndex = pairIndex;
    goal = goals[pairIndex] ?? null;
  }
  const pose = ghostPose(profile, seed, mode, goal, t);
  return { mode, goalIndex, pose };
}

/**
 * The head pose stream for a time series, in the same order as the times. A convenience for the simulation runner
 * and the tests; it is {@link demoFrame} applied to each time.
 */
export function demoPoses(
  profile: GhostProfile,
  seed: number,
  goals: readonly HeadPose[],
  dwellMs: number,
  timesMs: readonly number[],
): (HeadPose | null)[] {
  return timesMs.map((t) => demoFrame(profile, seed, goals, dwellMs, t).pose);
}
