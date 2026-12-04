// Analyses one patient: the board on the camera-pass trace, the fast-path check and the long runs (spec ghost-trial, tasks 4 and 5).
// Plain Node on the repo's own TypeScript. Used by the worker threads of scripts/trial.mjs.
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { patientFor } from '../src/sim/face3d/patient.ts';
import { validateTrace } from '../src/sim/trace.ts';
import { analyzeCameraPass, fastPathCalls, longRuns, scriptForTrace } from '../src/board/trial-runs.ts';
import { calibrateOnTrace, prepareTrace } from '../src/board/trial-board.ts';

export function resultPath(dir, seed) {
  return join(dir, `${seed}.result.json.gz`);
}

export function readTrace(dir, seed) {
  const raw = JSON.parse(gunzipSync(readFileSync(join(dir, `${seed}.trace.json.gz`))).toString('utf8'));
  const v = validateTrace(raw);
  if (!v.ok) throw new Error(`trace ${seed}: ${v.problems.slice(0, 3).join('; ')}`);
  return v.trace;
}

/** The factors of a patient, flat, for the tables and the CSV. */
export function factorsOf(seed) {
  const p = patientFor(seed);
  const pr = p.profile;
  return {
    seed,
    skinTone: p.face.skinTone, hair: p.face.hair, glasses: p.face.glasses, item: p.face.item, age: p.face.age,
    light: p.light.kind, distanceCm: p.camera.distanceCm, cameraAngleDeg: p.camera.angleDeg, fps: p.camera.fps,
    noise: p.camera.noise, blurPx: p.camera.blurPx,
    rangeLeft: pr.rangeDeg.left, rangeRight: pr.rangeDeg.right, rangeUp: pr.rangeDeg.up, rangeDown: pr.rangeDeg.down,
    tremorDeg: pr.tremor.amplitudeDeg, tremorHz: pr.tremor.frequencyHz, driftPerMin: pr.driftDegPerMin, fatiguePctPerMin: pr.fatigue.rangeLossPctPerMin,
    dozeKind: pr.dozing === null ? 'none' : pr.dozing.direction === 'down' ? 'drop' : 'roll',
    dozeEveryMin: pr.dozing === null ? 0 : pr.dozing.everyMin, dozeDeg: pr.dozing === null ? 0 : pr.dozing.dropDeg,
    faceOutEveryMin: pr.faceLost === null ? 0 : pr.faceLost.everyMin, faceOutS: pr.faceLost === null ? 0 : pr.faceLost.durationS,
  };
}

export function analyzePatient(dir, seed, options = {}) {
  const t0 = Date.now();
  const trace = readTrace(dir, seed);
  const pass = analyzeCameraPass(trace);
  const t1 = Date.now();
  const patient = patientFor(seed);
  const script = scriptForTrace(trace);
  const calibration = { range: pass.calibration.range, neutral: pass.calibration.neutral, neutralKnown: pass.calibration.neutralKnown, rollPerYawDeg: pass.calibration.rollPerYawDeg };
  const fast = fastPathCalls(patient, pass.error, calibration, script, options.replicates ?? 16);
  const t2 = Date.now();
  const long = longRuns(patient, pass.error, calibration, options.long ?? {});
  const t3 = Date.now();
  return { seed, factors: factorsOf(seed), pass, fast, long, ms: { pass: t1 - t0, fast: t2 - t1, long: t3 - t2 } };
}

export function saveResult(dir, result) {
  writeFileSync(resultPath(dir, result.seed), gzipSync(Buffer.from(JSON.stringify(result))));
}

export { calibrateOnTrace, prepareTrace };
