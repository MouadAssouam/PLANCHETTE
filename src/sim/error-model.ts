// A patient's own tracker error, measured on the camera pass and applied to the fast path (spec ghost-trial, tasks 4 and 5;
// GT-8, GT-9, GT-10).
//
// Pure. measureTrackerError() compares the tracker's output with the drawn pose, frame by frame, for the frames where the
// face was drawn in view. It keeps only numbers about the error, never the frames. applyErrorModel() then makes a fast-path
// trace for any other motion of the same patient: the drawn pose in, the pose the tracker would report out. Nothing in the
// model is invented: every number comes from this patient's own camera pass.
//
//   offset   measured = c + B · drawn, a least-squares fit per axis (c holds the camera angle and the model's own offset;
//            B is the gain and the cross-talk between axes);
//   jitter   the residual's standard deviation and its lag-1 correlation per axis;
//   lost     frames with no face while the face was in view, as a two-state chain so the bursts are the right length;
//   jumps    residuals beyond JUMP_DEG, with their sizes and run lengths;
//   lag      the delay in frames that best aligns the measured angles with the drawn ones;
//   box      where the face sat in the frame, and how it wobbled.

import { makeRng } from './face3d/patient.ts';
import { flagsOf, rowFor, trackerTimeline, TRACE_FORMAT, TRACE_VERSION } from './trace.ts';
import type { PoseTrace, TraceRow } from './trace.ts';
import type { HeadPose } from '../tracking/pose.ts';
import { stepTracker, initialTrackerState } from '../tracking/tracker.ts';
import type { TrackerState } from '../tracking/tracker.ts';

/** A residual beyond this many degrees on yaw or pitch is a jump (TUNE). */
export const JUMP_DEG = 6;

export type Axis3 = [number, number, number];

export type TrackerError = {
  /** Frames where the face was drawn in view. */
  framesInView: number;
  /** The share of them in which the tracker found it. */
  foundRate: number;
  /** measured_a = c[a] + B[a][0]·yaw + B[a][1]·pitch + B[a][2]·roll. */
  c: Axis3;
  B: [Axis3, Axis3, Axis3];
  /** Residual standard deviation and lag-1 correlation, per axis, after the fit. */
  sd: Axis3;
  rho: Axis3;
  /** Error of the raw reading (measured − drawn): the median and the 95th percentile of the absolute, per axis. */
  rawMedian: Axis3;
  raw95: Axis3;
  /** After the constant offset is removed. */
  centredMedian: Axis3;
  centred95: Axis3;
  /** The chance a found frame is followed by a lost one, and a lost frame by a lost one. */
  pLose: number;
  pStayLost: number;
  /** Jumps per found frame, and what they looked like. */
  jumpRate: number;
  jumps: { size: Axis3; run: number }[];
  /** Delay in frames, 0 to 6. */
  lagFrames: number;
  /** The face's place in the frame. */
  box: { mean: number; sd: number };
};

const MAX_LAG = 6;

function solve(A: number[][], b: number[]): number[] | null {
  // Gaussian elimination with partial pivoting on a small system.
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i] as number]);
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs((M[r] as number[])[i] as number) > Math.abs((M[p] as number[])[i] as number)) p = r;
    const pivot = (M[p] as number[])[i] as number;
    if (Math.abs(pivot) < 1e-9) return null;
    [M[i], M[p]] = [M[p] as number[], M[i] as number[]];
    for (let r = i + 1; r < n; r++) {
      const f = ((M[r] as number[])[i] as number) / ((M[i] as number[])[i] as number);
      for (let c = i; c <= n; c++) (M[r] as number[])[c] = ((M[r] as number[])[c] as number) - f * ((M[i] as number[])[c] as number);
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = (M[i] as number[])[n] as number;
    for (let c = i + 1; c < n; c++) s -= ((M[i] as number[])[c] as number) * (x[c] as number);
    x[i] = s / ((M[i] as number[])[i] as number);
  }
  return x;
}

export function quantile(values: readonly number[], q: number): number {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const a = sorted[lo] as number;
  const b = sorted[hi] as number;
  if (a === b) return a;   // also keeps Infinity (a failed call) from becoming NaN
  return a + (b - a) * (pos - lo);
}

const absAll = (xs: readonly number[]): number[] => xs.map(Math.abs);

type Pair = { drawn: Axis3; measured: Axis3 | null; centreX: number };

/** The in-view frames of a trial trace: the drawn pose and what the tracker said. */
function pairsOf(trace: PoseTrace): Pair[] {
  const out: Pair[] = [];
  const drawn = trace.drawn ?? [];
  trace.rows.forEach((row, i) => {
    const d = drawn[i];
    if (d === null || d === undefined) return;
    const m: Axis3 | null = row[1] === null || row[2] === null || row[3] === null ? null : [row[1], row[2], row[3]];
    out.push({ drawn: [d[0], d[1], d[2]], measured: m, centreX: row[5] });
  });
  return out;
}

/** Fits measured = c + B·drawn on the found frames. Falls back to the identity when there is too little to fit. */
function fitLinear(pairs: readonly Pair[]): { c: Axis3; B: [Axis3, Axis3, Axis3] } {
  const found = pairs.filter((p) => p.measured !== null);
  const identity: [Axis3, Axis3, Axis3] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  if (found.length < 30) return { c: [0, 0, 0], B: identity };
  const mean = [0, 0, 0];
  const meanM = [0, 0, 0];
  for (const p of found) for (let j = 0; j < 3; j++) { mean[j] = (mean[j] as number) + (p.drawn[j] as number) / found.length; meanM[j] = (meanM[j] as number) + ((p.measured as Axis3)[j] as number) / found.length; }
  // Normal equations on centred data with a small ridge, so a patient who never rolls still gets a stable fit.
  const A: number[][] = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const rhs: number[][] = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const p of found) {
    const x = [0, 1, 2].map((j) => (p.drawn[j] as number) - (mean[j] as number));
    const y = [0, 1, 2].map((j) => ((p.measured as Axis3)[j] as number) - (meanM[j] as number));
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) (A[i] as number[])[j] = ((A[i] as number[])[j] as number) + (x[i] as number) * (x[j] as number);
      for (let a = 0; a < 3; a++) (rhs[a] as number[])[i] = ((rhs[a] as number[])[i] as number) + (x[i] as number) * (y[a] as number);
    }
  }
  const ridge = 0.5 * found.length * 0.01 + 1e-6;
  for (let i = 0; i < 3; i++) (A[i] as number[])[i] = ((A[i] as number[])[i] as number) + ridge;
  const B: [Axis3, Axis3, Axis3] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let a = 0; a < 3; a++) {
    // Ridge toward the identity: minimise the squared error plus ridge times the distance of B from the identity.
    const target = rhs[a] as number[];
    const adjusted = [0, 1, 2].map((i) => (target[i] as number) + (a === i ? ridge : 0));
    const sol = solve(A, adjusted);
    if (sol !== null) B[a] = [sol[0] as number, sol[1] as number, sol[2] as number];
  }
  const c: Axis3 = [0, 0, 0];
  for (let a = 0; a < 3; a++) c[a] = (meanM[a] as number) - ((B[a] as Axis3)[0] * (mean[0] as number) + (B[a] as Axis3)[1] * (mean[1] as number) + (B[a] as Axis3)[2] * (mean[2] as number));
  return { c, B };
}

const predict = (c: Axis3, B: [Axis3, Axis3, Axis3], d: Axis3): Axis3 =>
  [0, 1, 2].map((a) => c[a] as number + (B[a] as Axis3)[0] * d[0] + (B[a] as Axis3)[1] * d[1] + (B[a] as Axis3)[2] * d[2]) as Axis3;

export function measureTrackerError(trace: PoseTrace): TrackerError {
  const pairs = pairsOf(trace);
  const found = pairs.filter((p) => p.measured !== null);
  const { c, B } = fitLinear(pairs);

  const rawErr: number[][] = [[], [], []];
  const resid: number[][] = [[], [], []];
  const residSeq: (Axis3 | null)[] = [];
  for (const p of pairs) {
    if (p.measured === null) { residSeq.push(null); continue; }
    const pred = predict(c, B, p.drawn);
    const r: Axis3 = [0, 1, 2].map((a) => (p.measured as Axis3)[a] as number - (pred[a] as number)) as Axis3;
    residSeq.push(r);
    for (let a = 0; a < 3; a++) {
      (rawErr[a] as number[]).push((p.measured[a] as number) - (p.drawn[a] as number));
      (resid[a] as number[]).push(r[a] as number);
    }
  }
  const sd: Axis3 = [0, 1, 2].map((a) => {
    const v = resid[a] as number[];
    if (v.length < 2) return 0;
    const m = v.reduce((x, y) => x + y, 0) / v.length;
    return Math.sqrt(v.reduce((x, y) => x + (y - m) ** 2, 0) / v.length);
  }) as Axis3;
  const rho: Axis3 = [0, 1, 2].map((a) => {
    let num = 0; let den = 0;
    for (let i = 1; i < residSeq.length; i++) {
      const p = residSeq[i - 1]; const q = residSeq[i];
      if (p === null || q === null || p === undefined || q === undefined) continue;
      num += (p[a] as number) * (q[a] as number);
      den += (q[a] as number) ** 2;
    }
    return den > 1e-9 ? Math.max(0, Math.min(0.98, num / den)) : 0;
  }) as Axis3;

  const rawMedian = [0, 1, 2].map((a) => quantile(absAll(rawErr[a] as number[]), 0.5)) as Axis3;
  const raw95 = [0, 1, 2].map((a) => quantile(absAll(rawErr[a] as number[]), 0.95)) as Axis3;
  const centred = [0, 1, 2].map((a) => {
    const v = rawErr[a] as number[];
    const m = quantile(v, 0.5);
    return v.map((x) => Math.abs(x - m));
  });
  const centredMedian = centred.map((v) => quantile(v, 0.5)) as Axis3;
  const centred95 = centred.map((v) => quantile(v, 0.95)) as Axis3;

  // lost bursts
  let foundFrames = 0; let toLost = 0; let lostFrames = 0; let stayLost = 0;
  for (let i = 0; i < pairs.length - 1; i++) {
    const here = (pairs[i] as Pair).measured !== null;
    const next = (pairs[i + 1] as Pair).measured !== null;
    if (here) { foundFrames++; if (!next) toLost++; } else { lostFrames++; if (!next) stayLost++; }
  }
  // jumps: runs where the residual leaves the band
  const jumps: { size: Axis3; run: number }[] = [];
  let run = 0; let start: Axis3 | null = null;
  const out = (r: Axis3 | null | undefined) => r !== null && r !== undefined && (Math.abs(r[0]) > JUMP_DEG || Math.abs(r[1]) > JUMP_DEG);
  for (const r of residSeq) {
    if (out(r)) { if (run === 0) start = r as Axis3; run++; } else { if (run > 0 && start !== null) jumps.push({ size: start, run }); run = 0; start = null; }
  }
  if (run > 0 && start !== null) jumps.push({ size: start, run });

  // lag: the shift that best aligns the measured yaw with the drawn one
  let bestLag = 0; let bestErr = Infinity;
  for (let lag = 0; lag <= MAX_LAG; lag++) {
    let s = 0; let n = 0;
    for (let i = lag; i < pairs.length; i++) {
      const p = pairs[i] as Pair; const q = pairs[i - lag] as Pair;
      if (p.measured === null) continue;
      const pred = predict(c, B, q.drawn);
      s += (p.measured[0] - pred[0]) ** 2 + (p.measured[1] - pred[1]) ** 2; n++;
    }
    if (n > 20 && s / n < bestErr - 1e-9) { bestErr = s / n; bestLag = lag; }
  }

  const xs = found.map((p) => p.centreX).filter((x) => x >= 0);
  const mean = xs.length === 0 ? 0.5 : xs.reduce((a, b) => a + b, 0) / xs.length;
  const boxSd = xs.length < 2 ? 0 : Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length);

  // A face the tracker never found is never found: the chain must say so, or the fast path would see the patient perfectly (GT-7e).
  const neverFound = found.length === 0;
  return {
    framesInView: pairs.length,
    foundRate: pairs.length === 0 ? 0 : found.length / pairs.length,
    c, B, sd, rho, rawMedian, raw95, centredMedian, centred95,
    pLose: neverFound ? 1 : foundFrames === 0 ? 0 : toLost / foundFrames,
    pStayLost: neverFound ? 1 : lostFrames === 0 ? 0.5 : stayLost / lostFrames,
    jumpRate: found.length === 0 ? 0 : jumps.length / found.length,
    jumps: jumps.slice(0, 60),
    lagFrames: bestLag,
    box: { mean, sd: boxSd },
  };
}

/** A standard normal from a uniform generator (Box–Muller). */
function normal(rng: () => number): number {
  const u = Math.max(1e-12, rng());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

/**
 * The fast path as a stream: one tracker frame at a time. step(tMs, drawn) says what the tracker reports for the drawn
 * pose at that frame (null drawn pose = the face is out of view), and keeps the real reducer's state (tracking/tracker.ts),
 * so the flags (yaw jump, box jump, slow) and the pose age come from the same code the camera path uses.
 */
export type ErrorStream = {
  step(tMs: number, drawn: HeadPose | null): TraceRow;
  readonly state: TrackerState;
};

export function createErrorStream(error: TrackerError, seed: number): ErrorStream {
  const rng = makeRng(seed, 77);
  const e: Axis3 = [0, 0, 0];
  let lost = false;
  let jumpLeft = 0;
  let jump: Axis3 = [0, 0, 0];
  let state: TrackerState = initialTrackerState();
  // the drawn poses of the last frames, for the lag
  const history: (Axis3 | null)[] = [];
  const stream: ErrorStream = {
    get state(): TrackerState {
      return state;
    },
    step(tMs: number, drawn: HeadPose | null): TraceRow {
      const d: Axis3 | null = drawn === null ? null : [drawn.yawDeg, drawn.pitchDeg, drawn.rollDeg];
      history.push(d);
      if (history.length > MAX_LAG + 1) history.shift();
      const lagged = history[Math.max(0, history.length - 1 - error.lagFrames)] ?? d;
      if (d === null || lagged === null || lagged === undefined) {
        state = stepTracker(state, { nowMs: tMs, pose: null, confidence: 0, face: null });
        return rowFor(tMs, null, flagsOf(state), -1);
      }
      lost = lost ? rng() < error.pStayLost : rng() < error.pLose;
      for (let a = 0; a < 3; a++) {
        const r = error.rho[a] as number;
        e[a] = r * (e[a] as number) + Math.sqrt(1 - r * r) * (error.sd[a] as number) * normal(rng);
      }
      if (jumpLeft === 0 && error.jumps.length > 0 && rng() < error.jumpRate) {
        const pick = error.jumps[Math.floor(rng() * error.jumps.length)] as { size: Axis3; run: number };
        jump = pick.size;
        jumpLeft = pick.run;
      }
      let pose: HeadPose | null = null;
      if (!lost) {
        const p = predict(error.c, error.B, lagged);
        const extra: Axis3 = jumpLeft > 0 ? jump : [0, 0, 0];
        pose = { yawDeg: p[0] + e[0] + extra[0], pitchDeg: p[1] + e[1] + extra[1], rollDeg: p[2] + e[2] };
      }
      if (jumpLeft > 0) jumpLeft--;
      const cx = Math.min(1, Math.max(0, error.box.mean + error.box.sd * normal(rng)));
      state = stepTracker(state, { nowMs: tMs, pose, confidence: pose === null ? 0 : 1, face: pose === null ? null : { centreX: cx, width: 0 } });
      return rowFor(tMs, pose, flagsOf(state), pose === null ? -1 : cx);
    },
  };
  return stream;
}

/**
 * The fast path as a trace: the pose the tracker would report for a drawn motion, given this patient's measured error.
 * `drawn` is the drawn pose at each frame time (null while the face is out of view).
 */
export function applyErrorModel(error: TrackerError, times: readonly number[], drawn: readonly (HeadPose | null)[], seed: number, fps: number): PoseTrace {
  const stream = createErrorStream(error, seed);
  const rows: TraceRow[] = times.map((t, i) => stream.step(t, drawn[i] ?? null));
  return { format: TRACE_FORMAT, version: TRACE_VERSION, source: 'fast-path', seed, fps, rows };
}

export { trackerTimeline };

/** What the tracker reads for a drawn pose, without noise: c + B · drawn. */
export function readingFor(error: TrackerError, drawn: HeadPose): HeadPose {
  const p = predict(error.c, error.B, [drawn.yawDeg, drawn.pitchDeg, drawn.rollDeg]);
  return { yawDeg: p[0], pitchDeg: p[1], rollDeg: p[2] };
}

/** The drawn pose the tracker would read as `reading`, without noise: B⁻¹ · (reading − c). The identity when B cannot be inverted. */
export function drawnFor(error: TrackerError, reading: HeadPose): HeadPose {
  const B = error.B;
  const a = B[0][0], b = B[0][1], c0 = B[0][2], d = B[1][0], e = B[1][1], f = B[1][2], g = B[2][0], h = B[2][1], i = B[2][2];
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c0 * (d * h - e * g);
  const y = [reading.yawDeg - error.c[0], reading.pitchDeg - error.c[1], reading.rollDeg - error.c[2]];
  if (!Number.isFinite(det) || Math.abs(det) < 0.2) return { yawDeg: y[0] as number, pitchDeg: y[1] as number, rollDeg: y[2] as number };
  const inv = [
    [(e * i - f * h) / det, (c0 * h - b * i) / det, (b * f - c0 * e) / det],
    [(f * g - d * i) / det, (a * i - c0 * g) / det, (c0 * d - a * f) / det],
    [(d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det],
  ] as const;
  const row = (r: readonly number[]): number => (r[0] as number) * (y[0] as number) + (r[1] as number) * (y[1] as number) + (r[2] as number) * (y[2] as number);
  return { yawDeg: row(inv[0]), pitchDeg: row(inv[1]), rollDeg: row(inv[2]) };
}

/** A tracker with no error at all: the drawn pose back, every frame. For tests and for a trace that needs a clean tracker. */
export function perfectError(): TrackerError {
  return {
    framesInView: 1, foundRate: 1, c: [0, 0, 0], B: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], sd: [0, 0, 0], rho: [0, 0, 0],
    rawMedian: [0, 0, 0], raw95: [0, 0, 0], centredMedian: [0, 0, 0], centred95: [0, 0, 0],
    pLose: 0, pStayLost: 0.5, jumpRate: 0, jumps: [], lagFrames: 0, box: { mean: 0.5, sd: 0 },
  };
}
