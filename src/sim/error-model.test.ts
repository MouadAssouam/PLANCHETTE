// GT-8, GT-9: a patient's own tracker error is measured against the drawn pose, and the fast path applies only that.
import { describe, expect, it } from 'vitest';
import { applyErrorModel, measureTrackerError, perfectError } from './error-model.ts';
import { rowFor, TRACE_FORMAT, TRACE_VERSION } from './trace.ts';
import type { PoseTrace, TraceRow } from './trace.ts';
import type { HeadPose } from '../tracking/pose.ts';

const times = Array.from({ length: 900 }, (_, i) => Math.round(i * (1000 / 30)));
const drawnAt = (t: number): HeadPose => ({ yawDeg: 12 * Math.sin(t / 700), pitchDeg: 6 * Math.sin(t / 900 + 1), rollDeg: 2 * Math.sin(t / 1100) });

/** A trial trace whose tracker reads gain 0.8 on pitch, a constant -15 degrees of pitch and 3 degrees of yaw offset, and loses 1 frame in 20. */
function biasedTrace(): PoseTrace {
  const rows: TraceRow[] = [];
  const drawn: ([number, number, number] | null)[] = [];
  times.forEach((t, i) => {
    const d = drawnAt(t);
    drawn.push([d.yawDeg, d.pitchDeg, d.rollDeg]);
    const lost = i % 20 === 7;
    rows.push(lost ? rowFor(t, null, 0, -1) : rowFor(t, { yawDeg: d.yawDeg + 3, pitchDeg: 0.8 * d.pitchDeg - 15, rollDeg: d.rollDeg }, 0, 0.5));
  });
  return { format: TRACE_FORMAT, version: TRACE_VERSION, source: 'trial', seed: 1, fps: 30, rows, drawn };
}

describe('GT-8 tracker error is measured from the camera pass', () => {
  it('GT-8: offset, gain and the share of frames lost are recovered', () => {
    const e = measureTrackerError(biasedTrace());
    expect(e.foundRate).toBeCloseTo(0.95, 2);
    expect(e.c[0]).toBeCloseTo(3, 0);
    expect(e.c[1]).toBeCloseTo(-15, 0);
    expect(e.B[1][1]).toBeCloseTo(0.8, 1);
    expect(e.B[0][0]).toBeCloseTo(1, 1);
    expect(e.sd[0]).toBeLessThan(0.3);
    expect(e.pLose).toBeCloseTo(1 / 19, 1);
  });

  it('GT-8: a tracker that never loses the face has no lost bursts and no jumps', () => {
    const t = biasedTrace();
    t.rows = t.rows.map((r, i) => (r[1] === null ? rowFor(r[0], { yawDeg: (t.drawn?.[i] as number[])[0] as number + 3, pitchDeg: 0, rollDeg: 0 }, 0, 0.5) : r));
    const e = measureTrackerError(t);
    expect(e.foundRate).toBe(1);
    expect(e.pLose).toBe(0);
  });

  it('GT-8: frames drawn with the face out of view are not counted against the tracker', () => {
    const t = biasedTrace();
    t.drawn = (t.drawn ?? []).map((d, i) => (i >= 300 && i < 400 ? null : d));
    const e = measureTrackerError(t);
    expect(e.framesInView).toBe(800);
  });
});

describe('GT-9 the fast path uses only the measured error', () => {
  it('GT-9: with no error the fast path returns the drawn pose', () => {
    const trace = applyErrorModel(perfectError(), times, times.map(drawnAt), 5, 30);
    trace.rows.forEach((row, i) => {
      const d = drawnAt(times[i] as number);
      expect(row[1]).toBeCloseTo(d.yawDeg, 1);
      expect(row[2]).toBeCloseTo(d.pitchDeg, 1);
    });
  });

  it('GT-9: a face drawn out of view is a frame with no face, whatever the model', () => {
    const drawn = times.map((t, i) => (i % 10 === 0 ? null : drawnAt(t)));
    const trace = applyErrorModel(perfectError(), times, drawn, 5, 30);
    trace.rows.forEach((row, i) => { if (i % 10 === 0) expect(row[1]).toBeNull(); else expect(row[1]).not.toBeNull(); });
  });

  it('GT-9: the same seed gives the same trace, another seed another', () => {
    const e = { ...perfectError(), sd: [0.5, 0.5, 0.2] as [number, number, number], rho: [0.5, 0.5, 0.5] as [number, number, number], pLose: 0.02 };
    const a = applyErrorModel(e, times, times.map(drawnAt), 5, 30);
    const b = applyErrorModel(e, times, times.map(drawnAt), 5, 30);
    const c = applyErrorModel(e, times, times.map(drawnAt), 6, 30);
    expect(a.rows).toEqual(b.rows);
    expect(a.rows).not.toEqual(c.rows);
  });

  it('GT-9: measuring a fast-path trace gives back the error it was made with', () => {
    const e = { ...perfectError(), c: [2, -9, 0] as [number, number, number], sd: [0.6, 0.4, 0.2] as [number, number, number], rho: [0.4, 0.4, 0.4] as [number, number, number], pLose: 0.03, pStayLost: 0.6 };
    const many = Array.from({ length: 6000 }, (_, i) => Math.round(i * 33.3));
    const trace = applyErrorModel(e, many, many.map(drawnAt), 9, 30);
    trace.drawn = many.map((t) => { const d = drawnAt(t); return [d.yawDeg, d.pitchDeg, d.rollDeg]; });
    const m = measureTrackerError(trace);
    expect(m.c[0]).toBeCloseTo(2, 0);
    expect(m.c[1]).toBeCloseTo(-9, 0);
    expect(m.sd[0]).toBeGreaterThan(0.4);
    expect(m.sd[0]).toBeLessThan(0.8);
    expect(m.foundRate).toBeGreaterThan(0.9);
    expect(m.foundRate).toBeLessThan(0.99);
  });
});
