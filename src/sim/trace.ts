// The pose-trace format (spec ghost-trial, tasks 4 and 10; GT-7, GT-19).
//
// One trace is one session's tracker output, frame by frame: the head angles the tracker reported, the tracker's flags
// and where the face sat in the frame. Never an image, never a landmark. The camera pass of the trial writes it, the
// dev-only pose recorder writes it from a real camera, and the board runs on either the same way.
//
// Pure. Rows are arrays to keep a 60 to 170 s trace small: [tMs, yawDeg, pitchDeg, rollDeg, flags, centreX]. A frame
// with no face has null angles and a centreX of -1. Flags: bit 0 yaw jump, bit 1 box jump, bit 2 slow (the tracker's
// own, see tracking/tracker.ts); a reader that wants them fresh can step the tracker over the rows again.
//
// A trial trace may also carry the drawn (true) pose of each frame and the marks of the script that made it. A recorder
// trace carries neither.

import type { HeadPose } from '../tracking/pose.ts';
import { initialTrackerState, stepTracker, TRACKER_CONFIG } from '../tracking/tracker.ts';
import type { TrackerConfig, TrackerState } from '../tracking/tracker.ts';

export const TRACE_FORMAT = 'planchette-pose-trace';
export const TRACE_VERSION = 1;

export type TraceRow = [tMs: number, yaw: number | null, pitch: number | null, roll: number | null, flags: number, centreX: number];

export type TraceMark = {
  /** calibration | call | aims | doze | gap | rest */
  kind: string;
  startMs: number;
  endMs: number;
  level?: 1 | 2 | 3;
};

export type PoseTrace = {
  format: typeof TRACE_FORMAT;
  version: typeof TRACE_VERSION;
  /** Where the trace came from. */
  source: 'trial' | 'recorder' | 'fast-path';
  seed?: number;
  /** The camera's frame rate. */
  fps?: number;
  note?: string;
  rows: TraceRow[];
  /** Trial only: the drawn pose of each row, [yaw, pitch, roll] as the camera sees it, or null with the face out. */
  drawn?: ([number, number, number] | null)[];
  /** Trial only: the script's marks. */
  marks?: TraceMark[];
};

export type TraceResult = { ok: true; trace: PoseTrace } | { ok: false; problems: string[] };

const round2 = (x: number): number => Math.round(x * 100) / 100;

export function rowFor(tMs: number, pose: HeadPose | null, flags: number, centreX: number): TraceRow {
  return pose === null
    ? [Math.round(tMs), null, null, null, flags, -1]
    : [Math.round(tMs), round2(pose.yawDeg), round2(pose.pitchDeg), round2(pose.rollDeg), flags, Math.round(centreX * 10000) / 10000];
}

export function rowPose(row: TraceRow): HeadPose | null {
  const [, yaw, pitch, roll] = row;
  return yaw === null || pitch === null || roll === null ? null : { yawDeg: yaw, pitchDeg: pitch, rollDeg: roll };
}

/** Checks a parsed JSON value as a trace. Collects every problem; never throws. */
export function validateTrace(value: unknown): TraceResult {
  const problems: string[] = [];
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return { ok: false, problems: ['trace: expected an object'] };
  const v = value as Record<string, unknown>;
  if (v['format'] !== TRACE_FORMAT) problems.push(`format: expected "${TRACE_FORMAT}"`);
  if (v['version'] !== TRACE_VERSION) problems.push(`version: expected ${TRACE_VERSION}`);
  if (v['source'] !== 'trial' && v['source'] !== 'recorder' && v['source'] !== 'fast-path') problems.push('source: expected trial, recorder or fast-path');
  const rows = v['rows'];
  if (!Array.isArray(rows)) {
    problems.push('rows: expected an array');
  } else {
    let last = -Infinity;
    rows.forEach((row, i) => {
      if (!Array.isArray(row) || row.length !== 6) { problems.push(`rows[${i}]: expected 6 entries`); return; }
      const [t, yaw, pitch, roll, flags, cx] = row as unknown[];
      if (typeof t !== 'number' || !Number.isFinite(t)) problems.push(`rows[${i}]: tMs must be a number`);
      else if (t < last) problems.push(`rows[${i}]: time goes backwards`);
      else last = t;
      const angles = [yaw, pitch, roll];
      const none = angles.every((a) => a === null);
      const all = angles.every((a) => typeof a === 'number' && Number.isFinite(a));
      if (!none && !all) problems.push(`rows[${i}]: angles must all be numbers or all null`);
      if (typeof flags !== 'number') problems.push(`rows[${i}]: flags must be a number`);
      if (typeof cx !== 'number') problems.push(`rows[${i}]: centreX must be a number`);
    });
  }
  // Nothing but numbers and flags: a trace carries no image and no landmark.
  for (const key of Object.keys(v)) {
    if (!['format', 'version', 'source', 'seed', 'fps', 'note', 'rows', 'drawn', 'marks'].includes(key)) problems.push(`${key}: unknown field`);
  }
  return problems.length > 0 ? { ok: false, problems } : { ok: true, trace: v as unknown as PoseTrace };
}

/** The tracker's state after each row, from the real reducer (tracking/tracker.ts), as the camera path of main.ts keeps it. */
export function trackerTimeline(rows: readonly TraceRow[], config: TrackerConfig = TRACKER_CONFIG): TrackerState[] {
  let state = initialTrackerState();
  const out: TrackerState[] = [];
  for (const row of rows) {
    const pose = rowPose(row);
    state = stepTracker(state, { nowMs: row[0], pose, confidence: pose === null ? 0 : 1, face: pose === null ? null : { centreX: row[5], width: 0 } }, config);
    out.push(state);
  }
  return out;
}

/** The index of the newest row at or before tMs, or -1. Binary search. */
export function rowIndexAt(rows: readonly TraceRow[], tMs: number): number {
  let lo = 0;
  let hi = rows.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if ((rows[mid] as TraceRow)[0] <= tMs) { found = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return found;
}

export const FLAG_YAW_JUMP = 1;
export const FLAG_BOX_JUMP = 2;
export const FLAG_SLOW = 4;

export function flagsOf(state: TrackerState): number {
  return (state.yawJump ? FLAG_YAW_JUMP : 0) | (state.boxJump ? FLAG_BOX_JUMP : 0) | (state.slow ? FLAG_SLOW : 0);
}
