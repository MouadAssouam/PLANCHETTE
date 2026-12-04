// The camera pass (spec ghost-trial, task 4; GT-6, GT-7): renders each patient's own motion as frames, reads every frame with
// the real landmarker and the real tracker (trial/pass.dom.ts), and saves the tracker's output per frame as a pose trace.
// No image is kept: only angles, flags and the face's place.
//
// The pass is in two phases, because a patient who watches the pointer learns from the sweep how the tracker reads their head:
// the sweep is rendered first, the sweep's trace gives the aid (src/board/trial-runs.ts scriptForTrace), and the rest of the pass
// is rendered closed loop on it. The analysis rebuilds the same script from the saved trace.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { frameTimes, patientFor } from '../src/sim/face3d/patient.ts';
import { PASS_CONFIG, buildPassScript } from '../src/board/trial-script.ts';
import { scriptForTrace } from '../src/board/trial-runs.ts';
import { rowFor, TRACE_FORMAT, TRACE_VERSION } from '../src/sim/trace.ts';

export function tracePath(dir, seed) {
  return join(dir, `${seed}.trace.json.gz`);
}

const CHUNK = 500;
const round2 = (v) => Math.round(v * 100) / 100;
const roundedDrawn = (d) => (d === null ? null : [round2(d.yawDeg), round2(d.pitchDeg), round2(d.rollDeg)]);

/** Renders and reads the frames at `times` (drawn poses in `drawn`) on a page, in order, and returns the trace rows. */
async function readFrames(page, times, drawn) {
  const rows = [];
  for (let i = 0; i < times.length; i += CHUNK) {
    const list = [];
    for (let k = i; k < Math.min(times.length, i + CHUNK); k++) {
      const d = drawn[k];
      list.push(d === null ? [null, null, null, times[k]] : [d.yawDeg, d.pitchDeg, d.rollDeg, times[k]]);
    }
    const out = await page.evaluate((l) => window.__trial.frames(l), list);
    for (let k = 0; k < out.length; k++) {
      const o = out[k];
      const pose = o[0] === null ? null : { yawDeg: o[0], pitchDeg: o[1], rollDeg: o[2] };
      rows.push(rowFor(times[i + k], pose, o[3], o[4]));
    }
  }
  return rows;
}

/** Renders and reads one patient's pass on a page, and returns the trace and the time it took. */
export async function runPatientPass(page, seed, passConfig = PASS_CONFIG) {
  const patient = patientFor(seed);
  const t0 = Date.now();
  const delegate = await page.evaluate((p) => window.__trial.begin(p), patient);

  // Phase 1: the calibration sweep, the same for every aid.
  const first = buildPassScript(patient, passConfig);
  const sweepEnd = first.calibration.endMs;
  const allFirst = frameTimes(patient, first.durationMs);
  const sweepTimes = allFirst.filter((t) => t < sweepEnd);
  const sweepDrawn = sweepTimes.map((t) => first.drawnAt(t));
  const sweepRows = await readFrames(page, sweepTimes, sweepDrawn);
  const partial = {
    format: TRACE_FORMAT, version: TRACE_VERSION, source: 'trial', seed, fps: patient.camera.fps,
    rows: sweepRows, drawn: sweepDrawn.map(roundedDrawn),
  };

  // Phase 2: the rest, on the script the sweep's aid gives.
  const script = scriptForTrace(partial, passConfig);
  if (script.calibration.endMs !== sweepEnd) throw new Error(`seed ${seed}: the sweep ends at ${script.calibration.endMs}, was ${sweepEnd}`);
  const times = frameTimes(patient, script.durationMs);
  const restTimes = times.filter((t) => t >= sweepEnd);
  const restDrawn = restTimes.map((t) => script.drawnAt(t));
  const restRows = await readFrames(page, restTimes, restDrawn);
  await page.evaluate(() => window.__trial.end());

  const trace = {
    format: TRACE_FORMAT,
    version: TRACE_VERSION,
    source: 'trial',
    seed,
    fps: patient.camera.fps,
    note: `Simulated patient ${seed}. Tracker output only; no image.`,
    rows: [...sweepRows, ...restRows],
    drawn: [...sweepDrawn, ...restDrawn].map(roundedDrawn),
    marks: script.marks,
  };
  return { trace, frames: times.length, ms: Date.now() - t0, delegate };
}

export function saveTrace(dir, trace) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(tracePath(dir, trace.seed), gzipSync(Buffer.from(JSON.stringify(trace))));
}

export function hasTrace(dir, seed) {
  return existsSync(tracePath(dir, seed));
}
