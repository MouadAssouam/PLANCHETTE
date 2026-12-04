// GT-7e, GT-8: the closed-loop camera pass. The aid a patient learns from the sweep, and the script that is rebuilt from a saved trace.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { applyErrorModel, drawnFor, perfectError, readingFor } from '../sim/error-model.ts';
import type { TrackerError } from '../sim/error-model.ts';
import { frameTimes, patientFor } from '../sim/face3d/patient.ts';
import { rowFor, TRACE_FORMAT, TRACE_VERSION } from '../sim/trace.ts';
import type { PoseTrace } from '../sim/trace.ts';
import { closedLoopAid, scriptForTrace, sweepOf } from './trial-runs.ts';
import { buildPassScript } from './trial-script.ts';

function seenTrace(seed: number, error: TrackerError): PoseTrace {
  const patient = patientFor(seed);
  const first = buildPassScript(patient);
  const times = frameTimes(patient, first.durationMs).filter((t) => t < first.calibration.endMs);
  const drawn = times.map((t) => first.drawnAt(t));
  const trace = applyErrorModel(error, times, drawn, seed, patient.camera.fps);
  return { ...trace, source: 'trial', drawn: drawn.map((d) => (d === null ? null : [d.yawDeg, d.pitchDeg, d.rollDeg])) };
}

function unseenTrace(seed: number): PoseTrace {
  const patient = patientFor(seed);
  const first = buildPassScript(patient);
  const times = frameTimes(patient, first.durationMs).filter((t) => t < first.calibration.endMs);
  const drawn = times.map((t) => first.drawnAt(t));
  return {
    format: TRACE_FORMAT, version: TRACE_VERSION, source: 'trial', seed, fps: patient.camera.fps,
    rows: times.map((t) => rowFor(t, null, 0, 0.5)),
    drawn: drawn.map((d) => (d === null ? null : [d.yawDeg, d.pitchDeg, d.rollDeg])),
  };
}

describe('GT-7 the closed-loop camera pass', () => {
  it('GT-7: the reading and the drawn pose are inverses of each other for any tracker the fit can make', () => {
    const base = perfectError();
    const errorArb = fc.record({
      c: fc.tuple(fc.double({ min: -20, max: 20, noNaN: true }), fc.double({ min: -20, max: 20, noNaN: true }), fc.double({ min: -5, max: 5, noNaN: true })),
      off: fc.tuple(fc.double({ min: -0.25, max: 0.25, noNaN: true }), fc.double({ min: -0.25, max: 0.25, noNaN: true }), fc.double({ min: -0.25, max: 0.25, noNaN: true })),
    });
    fc.assert(fc.property(errorArb, fc.double({ min: -30, max: 30, noNaN: true }), fc.double({ min: -30, max: 30, noNaN: true }), (e, yaw, pitch) => {
      const error: TrackerError = { ...base, c: e.c, B: [[1, e.off[0], e.off[1]], [e.off[2], 0.9, 0], [0, e.off[0], 1]] };
      const back = drawnFor(error, readingFor(error, { yawDeg: yaw, pitchDeg: pitch, rollDeg: 0 }));
      expect(back.yawDeg).toBeCloseTo(yaw, 6);
      expect(back.pitchDeg).toBeCloseTo(pitch, 6);
    }), { numRuns: 100 });
  });

  it('GT-7e: a patient the tracker never found gets no aid, and the script is the open-loop one', () => {
    const trace = unseenTrace(5);
    const first = buildPassScript(patientFor(5));
    expect(closedLoopAid(sweepOf(trace, first.calibration.endMs), first.calibration.endMs)).toBeUndefined();
    expect(scriptForTrace(trace).marks).toEqual(first.marks);
  });

  it('GT-8: the sweep of a pass is the same with and without the aid, so the camera pass can render it first', () => {
    for (const seed of [2, 9, 14]) {
      const trace = seenTrace(seed, perfectError());
      const open = buildPassScript(patientFor(seed));
      const closed = scriptForTrace(trace);
      expect(closed.calibration.endMs).toBe(open.calibration.endMs);
      for (let t = 0; t < open.calibration.endMs; t += 250) expect(closed.drawnAt(t)).toEqual(open.drawnAt(t));
    }
  });

  it('GT-5: the script rebuilt from a saved trace is the same every time', () => {
    const trace = seenTrace(9, perfectError());
    const a = scriptForTrace(trace); const b = scriptForTrace(trace);
    expect(a.marks).toEqual(b.marks);
    for (const t of [30_000, 45_000, 60_000]) expect(a.drawnAt(t)).toEqual(b.drawnAt(t));
  });
});
