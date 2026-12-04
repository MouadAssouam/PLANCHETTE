// GT-8, GT-9, SAF-2, SAF-4, SAF-5: the real board on a pose trace. With a tracker that makes no error, a patient with a steady
// head and a normal range calibrates, reaches, calls on every Level, and says and alerts nothing at rest, in a doze or with the face out.
import { describe, expect, it } from 'vitest';
import { applyErrorModel, perfectError } from '../sim/error-model.ts';
import { frameTimes, patientFor } from '../sim/face3d/patient.ts';
import type { Patient } from '../sim/face3d/patient.ts';
import { analyzeCameraPass } from './trial-runs.ts';
import { buildPassScript } from './trial-script.ts';
import { calibrateOnTrace, prepareTrace, runSlice, scoreCall, scoreQuiet } from './trial-board.ts';
import type { PoseTrace } from '../sim/trace.ts';

function steadyPatient(wantDoze: boolean): Patient {
  for (let seed = 1; seed < 2000; seed++) {
    const p = patientFor(seed);
    const r = p.profile.rangeDeg;
    const ok = p.profile.tremor.amplitudeDeg === 0 && Math.min(r.left, r.right) >= 14 && Math.min(r.up, r.down) >= 9
      && p.profile.driftDegPerMin < 0.5 && (p.profile.dozing !== null) === wantDoze && p.profile.faceLost !== null;
    if (ok) return p;
  }
  throw new Error('no steady patient found');
}

function perfectTrace(p: Patient): { trace: PoseTrace; script: ReturnType<typeof buildPassScript> } {
  const script = buildPassScript(p);
  const times = frameTimes(p, script.durationMs);
  const trace = applyErrorModel(perfectError(), times, times.map((t) => script.drawnAt(t)), p.seed, p.camera.fps);
  return { trace, script };
}

describe('GT-8 the board on a perfect trace of a steady patient', () => {
  const p = steadyPatient(true);
  const { trace, script } = perfectTrace(p);
  const run = prepareTrace(trace);

  it('GT-8: the calibration sweep finishes and measures the patient\'s own range', () => {
    const cal = calibrateOnTrace(run, 0, script.calibration.endMs);
    expect(cal.phase).toBe('done');
    const r = cal.result;
    expect(r).not.toBeNull();
    expect(r?.measured.rightDeg ?? 0).toBeGreaterThan(p.profile.rangeDeg.right * 0.8);
    expect(r?.measured.leftDeg ?? 0).toBeGreaterThan(p.profile.rangeDeg.left * 0.8);
  });

  it('GT-8: a call attempt on every Level gives an alert after its confirm', () => {
    const cal = calibrateOnTrace(run, 0, script.calibration.endMs);
    for (const plan of script.calls) {
      const sim = runSlice(run, cal.calibration, plan.level, plan.startMs, plan.endMs);
      const result = scoreCall(sim.events, plan.aimStartMs);
      expect(result.success, `Level ${plan.level}`).toBe(true);
      expect(result.unconfirmedAlerts, `SAF-2, Level ${plan.level}`).toBe(0);
      expect(result.wrongUrgentAlerts).toBe(0);
    }
  });

  it('SAF-4: nothing is selected, spoken or alerted at rest, in a doze or with the face out of view', () => {
    const outcome = analyzeCameraPass(trace);
    expect(outcome.rest).toEqual({ selections: 0, speakEvents: 0, alertStarts: 0, unconfirmedAlerts: 0 });
    expect(outcome.doze?.alertStarts ?? 0).toBe(0);
    expect(outcome.doze?.speakEvents ?? 0).toBe(0);
    expect(outcome.gap?.alertStarts ?? 0).toBe(0);
    expect(outcome.gap?.speakEvents ?? 0).toBe(0);
    expect(outcome.falseAlarms).toBe(0);
    expect(outcome.unconfirmedAlerts).toBe(0);
  });

  it('GT-8: the aims reach most Targets the patient\'s range allows', () => {
    const outcome = analyzeCameraPass(trace);
    expect(outcome.aims.reached).toBeGreaterThanOrEqual(Math.floor(outcome.aims.aimed * 0.6));
  });

  it('SAF-5: with every frame lost the board selects nothing', () => {
    const lost = { ...trace, rows: trace.rows.map((r) => [r[0], null, null, null, 0, -1] as typeof r) };
    const lostRun = prepareTrace(lost);
    const sim = runSlice(lostRun, { range: { leftDeg: 10, rightDeg: 10, upDeg: 8, downDeg: 8 }, neutral: { yawDeg: 0, pitchDeg: 0, rollDeg: 0 }, neutralKnown: true }, 3, 0, 60_000);
    expect(scoreQuiet(sim)).toEqual({ selections: 0, speakEvents: 0, alertStarts: 0, unconfirmedAlerts: 0 });
  });
});
