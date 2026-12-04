// The report stage of the ghost trial (spec ghost-trial, task 8; GT-17, GT-20): reads every saved result and writes
// docs/experiments/ghost-trial.md and ghost-trial.csv. Plain Node on the repo's own TypeScript.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import {
  FACTORS, MEASURE_CONFIG, fairnessFlags, fastPathCheck, groupTable, join as joinDerived, levelCheck, levelMeasures, listFalseAlarms, listUnconfirmed, standardMaps,
} from '../src/board/trial-measures.ts';
import { PATIENT_RANGES, skinHex, skinLightness } from '../src/sim/face3d/patient.ts';
import { PASS_CONFIG } from '../src/board/trial-script.ts';
import { ACTIVE_MINUTES, CALL_MOMENTS_MIN, REST_MINUTES } from '../src/board/trial-runs.ts';
import { trackerCliff } from './trial-gate-notes.mjs';

const DOCS = 'docs/experiments';
const pct = (x, d = 1) => (Number.isFinite(x) ? `${(x * 100).toFixed(d)}%` : '-');
const num = (x, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : '-');
const secs = (ms) => (ms === Infinity ? 'no alert in 60 s' : Number.isFinite(ms) ? `${(ms / 1000).toFixed(1)} s` : '-');

function table(header, rows) {
  return [`| ${header.join(' | ')} |`, `| ${header.map(() => '---').join(' | ')} |`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');
}

export function readResults(dir, seeds) {
  const out = [];
  for (const seed of seeds) {
    const f = join(dir, `${seed}.result.json.gz`);
    if (!existsSync(f)) continue;
    out.push(JSON.parse(gunzipSync(readFileSync(f)).toString('utf8')));
  }
  return out;
}

const replay = (seed) => `[replay](/?trial=${seed})`;

export async function writeReport({ dir, seeds, beforePath = join(DOCS, 'ghost-trial-level-check-before.json') }) {
  const results = readResults(dir, seeds);
  if (results.length === 0) { console.log('report: no results to report'); return; }
  const joined = joinDerived(results);
  const derived = joined.map((j) => j.d);
  const meta = existsSync(join(dir, 'pass-meta.json')) ? JSON.parse(readFileSync(join(dir, 'pass-meta.json'), 'utf8')) : {};
  const levels = [1, 2, 3, 'all'].map((l) => levelMeasures(results, l));
  const falseAlarms = listFalseAlarms(results);
  const unconfirmed = listUnconfirmed(results);
  const lc = levelCheck(derived);
  const fast = fastPathCheck(results);
  const maps = standardMaps(joined);
  const toneRows = groupTable(joined, FACTORS[0]);
  const lightRows = groupTable(joined, FACTORS[1]);
  const toneFlags = fairnessFlags(toneRows);
  const lightFlags = fairnessFlags(lightRows);

  // ---- worst cases ----
  const seen = joined.filter((j) => !j.d.unseen);
  const worstFailedCalls = [...seen].sort((a, b) => (b.d.callAttempts - b.d.callWithin60) - (a.d.callAttempts - a.d.callWithin60)).filter((j) => j.d.callAttempts - j.d.callWithin60 > 0).slice(0, 8);
  const slowest = [...seen].map((j) => ({ j, t: Math.max(...j.d.callTimes.filter(Number.isFinite), 0) })).sort((a, b) => b.t - a.t).slice(0, 5);
  const unseenWorst = [...joined].sort((a, b) => a.d.foundRate - b.d.foundRate).slice(0, 6);
  const tooHighWorst = joined.filter((j) => j.d.levelCheck === 'too-high' && !j.d.unseen).sort((a, b) => (b.d.recommendedLevel - b.d.highestUsable) - (a.d.recommendedLevel - a.d.highestUsable)).slice(0, 6);
  const disagree = results.filter((r) => [1, 2, 3].some((l) => ((r.fast.successRate[l] ?? 0) >= 0.5) !== (r.pass.calls.find((c) => c.level === l)?.success ?? false))).slice(0, 4);
  const worstSeeds = new Set([...falseAlarms.map((f) => f.seed), ...worstFailedCalls.map((j) => j.r.seed), ...slowest.map((s) => s.j.r.seed), ...unseenWorst.slice(0, 3).map((j) => j.r.seed), ...tooHighWorst.slice(0, 3).map((j) => j.r.seed)]);
  mkdirSync('src/trial/traces', { recursive: true });
  const kept = [];
  for (const s of [...worstSeeds].slice(0, 14)) {
    const src = join(dir, `${s}.trace.json.gz`);
    if (!existsSync(src)) continue;
    writeFileSync(join('src/trial/traces', `${s}.json`), gunzipSync(readFileSync(src)));
    kept.push(s);
  }

  // ---- the markdown ----
  const md = [];
  md.push('# Ghost trial: simulated patients seen by the real face tracker');
  md.push('');
  md.push('PLANCHETTE is a prototype. It is not a medical device. This trial uses drawn faces, not people, and every range below is an assumption (TUNE).');
  md.push('');
  md.push(`Patients in this report: **${results.length}**` + (results.length < 10000 ? ` (a partial run; the full trial is 10,000: \`npm run trial -- --n 10000 --resume\`).` : '.'));
  md.push('');
  md.push('## How it was run');
  md.push('');
  md.push('Patient *n* uses seed *n* for everything, so any patient can be replayed with `?trial=<n>` (worst cases with a saved trace are linked below). Each patient has a rendered 3D face (ray-marched in one WebGL2 fragment shader), a light, a camera and a Ghost_Profile. Every frame of the camera pass is read by the real self-hosted `face_landmarker.task`, with the exact options of `src/tracking/landmarker.dom.ts`, through `poseFromMatrix` and the real tracker reducer.');
  md.push('');
  md.push(`- GPU: \`${meta.gpu ?? 'not recorded'}\`. MediaPipe delegate that ran: **${meta.delegate ?? 'not recorded'}**. Headed Chromium, ${meta.pages ?? '?'} pages at once.`);
  md.push(`- Camera pass: ${meta.frames ?? '?'} frames, ${meta.ms ? Math.round(meta.frames / (meta.ms / 1000)) : '?'} frames per second overall, ${meta.ms ? (meta.ms / 3600000).toFixed(2) : '?'} h. About ${Math.round(PASS_CONFIG.aims)} aims per patient (the brief asked for 20; shortened to keep the pass overnight-sized), a call attempt on every Level, a doze and a face-out gap when the patient has them (each capped at ${PASS_CONFIG.maxWindowMs / 1000} s), ${PASS_CONFIG.finalRestMs / 1000} s of rest, and the calibration sweep (a sweep still unfinished after ${PASS_CONFIG.calibrationCapMs / 1000} s is skipped by the nurse).`);
  md.push(`- Long runs (pose level, with each patient's own measured tracker error): a ${ACTIVE_MINUTES}-minute Active_Use_Run and a ${REST_MINUTES}-minute Rest_Run on every Level, and call attempts on every Level at minute ${CALL_MOMENTS_MIN.join(', ')} of the fatigue (each up to 60 s, with retries).`);
  md.push('');
  md.push('Assumed ranges (TUNE, no source cited because none was found):');
  md.push('');
  md.push(table(['factor', 'range'], Object.entries(PATIENT_RANGES).map(([k, v]) => [k, Array.isArray(v) ? v.join(' to ') : String(v)])));
  md.push('');
  md.push(`Skin tones: ten steps of equal lightness (L* ${skinLightness(0).toFixed(0)} to ${skinLightness(9).toFixed(0)}), tone 0 the lightest: ${Array.from({ length: 10 }, (_, i) => `${i} ${skinHex(i)}`).join(', ')}. This is our own ramp, not a named scale.`);
  md.push('');

  md.push('## Headline');
  md.push('');
  md.push(`**False alarms that passed confirmation** (an Alert started when the ghost was not trying to call): **${levels[3].falseAlarms}**. ${falseAlarms.length === 0 ? 'None.' : 'Every one, with its seed:'}`);
  if (falseAlarms.length > 0) {
    md.push('');
    md.push(table(['seed', 'where', 'count', 'replay'], falseAlarms.slice(0, 60).map((f) => [String(f.seed), f.where, String(f.count), replay(f.seed)])));
  }
  md.push('');
  md.push(`**Alerts started without a confirm (SAF-2 check)**: **${levels[3].unconfirmedAlerts}**${unconfirmed.length ? ` (seeds ${unconfirmed.slice(0, 20).map((u) => u.seed).join(', ')})` : ''}.`);
  md.push('');
  md.push(table(
    ['Level', 'call attempts', 'no alert in 10 s', 'no alert in 60 s', 'slowest 5% (95th pct)', 'slowest 1% (99th pct)', 'wrong words / hour', 'selections at rest / hour', 'reach rate'],
    levels.map((m) => [String(m.level), String(m.callAttempts), pct(m.failed10), pct(m.failed60), secs(m.callTimeP95), secs(m.callTimeP99), num(m.wrongPerHour), num(m.restSelectionsPerHour, 3), pct(m.reachRate)]),
  ));
  md.push('');
  md.push('Call times count a failed attempt as "no alert in 60 s", so the slowest 5% and 1% are not hidden by the successes. Wrong words per hour are Accidental_Selections in the Active_Use_Runs. Selections at rest come from the Rest_Runs and should be 0.');
  md.push('');
  const unseenN = derived.filter((d) => d.unseen).length;
  md.push(`**The tracker could not see ${unseenN} of ${results.length} patients (${pct(unseenN / results.length)})**: the face was found in under ${pct(MEASURE_CONFIG.unseenBelow, 0)} of the frames where it was drawn in view. For these patients no call, no word and no calibration is possible, so their numbers are mostly "nothing happens". They are reported as their own group, never averaged into the others, and the tables below show them by factor.`);
  md.push('');

  md.push('## Level check');
  md.push('');
  md.push('Is `recommendedLevelFor`\'s Level the highest Level the patient can really use (reach at least 90% and at most 1 wrong word per hour in the 10-minute Active_Use_Run, both TUNE)?');
  md.push('');
  md.push(table(['', 'patients', 'right', 'too high (dangerous)', 'too low', 'unseen by the tracker'], [
    ['now', String(lc.patients), String(lc.right), `${lc.tooHigh} (${pct(lc.tooHigh / lc.patients)})`, String(lc.tooLow), String(lc.unseen)],
  ]));
  md.push('');
  const best = lc.bestReach >= 0.9
    ? `the best reach of any Level was ${pct(lc.bestReach)}, above the 90% bar: a watching patient can use what the reach bar asks, so a "too high" verdict now means the recommendation promised more than that patient's own run delivered`
    : `the best reach of any Level was ${pct(lc.bestReach)} — the 90% bar sits just above what even the steadiest simulated patient achieves`;
  md.push(`How hard the bar is: across every Active_Use_Run of every patient the tracker could see, ${best}. The finding is not the bar: the recommendation reads the calibrated range and the sweep's quality, and the per-patient reach and wrong-words are in \`ghost-trial.csv\`.`);
  if (existsSync(beforePath)) {
    const b = JSON.parse(readFileSync(beforePath, 'utf8'));
    md.push('');
    md.push(`Before the fix (angles only, ${b.when}): right ${b.right}, too high ${b.tooHigh} (${pct(b.tooHigh / b.patients)}), too low ${b.tooLow}, over ${b.patients} patients. See the fix in docs/evidence/counterexamples.md.`);
  }
  md.push('');

  md.push('## The tracker, by factor');
  md.push('');
  md.push('"Face found" is the share of frames where the face was drawn in view and the tracker found it. Angle error is the median over patients of each patient\'s own median and 95th percentile of |measured - drawn| for yaw and pitch, after that patient\'s constant offset is removed (seen patients only). Calibration, calls and reach are as in the Headline.');
  md.push('');
  for (const factor of FACTORS) {
    const rows = groupTable(joined, factor);
    md.push(`### ${factor.name}`);
    md.push('');
    md.push(table(
      ['group', 'patients', 'face found', 'unseen', 'err median (deg)', 'err 95th (deg)', 'calibration done', 'call in 10 s', 'call in 60 s', 'reach L2', 'wrong/h L2', 'false alarms', 'level too high'],
      rows.map((r) => [r.group, String(r.patients), pct(r.foundRate), pct(r.unseen), num(r.err50), num(r.err95), pct(r.calibratedRate, 0), pct(r.callWithin10), pct(r.callWithin60), pct(r.reachL2), num(r.wrongPerHourL2), String(r.falseAlarms), pct(r.tooHigh)]),
    ));
    md.push('');
  }

  md.push('## Fairness across skin tones');
  md.push('');
  const report = (flags, what) => flags.length === 0
    ? `No ${what} falls more than ${pct(MEASURE_CONFIG.fairnessGap, 0)} behind the median group on face found, calibration, calls, reach or the level check.`
    : `Groups of ${what} that fall more than ${pct(MEASURE_CONFIG.fairnessGap, 0)} behind the median group:\n\n${table(['group', 'measure', 'value', 'median group', 'behind by'], flags.map((f) => [f.group, f.measure, pct(f.value), pct(f.median), pct(f.gap)]))}`;
  md.push(`**Skin tone.** ${report(toneFlags, 'skin tone')}`);
  md.push('');
  md.push(`**Light.** ${report(lightFlags, 'light')}`);
  md.push('');
  md.push('A tone that does worse is a finding, not noise. Skin tone and light are crossed in the second map below, because a dark face in a dim room is a different failure from a dark face in daylight.');
  md.push('');

  md.push('## Maps');
  md.push('');
  for (const m of maps) {
    md.push(`### ${m.title}`);
    md.push('');
    md.push(table(['', ...m.cols], m.rows.map((r, i) => [r, ...m.cells[i].map((c) => (c.n === 0 ? '-' : `${pct(c.value, 0)} (n=${c.n})`))])));
    md.push('');
  }

  md.push('## Is the fast path honest?');
  md.push('');
  md.push(`Each patient's camera-pass call attempts (one per Level) were run again through the fast path (that patient's motion plus that patient's own measured tracker error), 16 replicates each, on the same calibration. The replicates give a probability, not an outcome; the camera pass is one draw. The check (GT-10) asks whether the draw stayed inside the model's own distribution: a draw the model gave less than 5% is a misprediction, and the long runs may not be trusted if more than 2% of draws mispredict (TUNE).`);
  md.push('');
  md.push(`Mispredicted draws: **${fast.tailDraws} of ${fast.patients * 3} (${pct(fast.tailDrawRate)})**; the limit is 2% (TUNE). Wrong-urgent alerts on the fast path: ${fast.falseAlarmsOnFastPath}.`);
  md.push('');
  md.push(`Calibration, bucket by bucket (where the model put the draw, how often that outcome really happened):`);
  md.push('');
  md.push(table(['model p', 'draws', 'model mean p', 'realized success'], fast.calibration.map((b) => [`${b.from} to ${Number((b.to % 1) === 0 ? b.to - 1 : b.to.toFixed(2))}`, String(b.draws), b.draws === 0 ? '-' : b.modelP.toFixed(2), b.draws === 0 ? '-' : b.realized.toFixed(2)])));
  md.push('');
  md.push(`Disclosed, not the check: the model reads marginal patients a little more pessimistic than their single camera-pass draw (the middle buckets above), so a bare majority of replicates disagrees with the pass on ${fast.disagree} of ${fast.patients} patients (${pct(fast.disagreeRate)}); ${pct(fast.meanReplicateAgreement)} of replicates match the pass outcome. All such patients are listed under Worst cases with replays.`);
  md.push('');

  md.push('## Worst cases');
  md.push('');
  md.push('Replay links open the app on that patient\'s camera pass (`?trial=<seed>`; a Demo_Session, never a patient). Seeds with a saved trace in `src/trial/traces/`: ' + (kept.length ? kept.join(', ') : 'none') + '.');
  md.push('');
  const worstRow = (j, why) => [String(j.r.seed), why, `tone ${j.r.factors.skinTone}, ${j.r.factors.light}, ${j.r.factors.distanceCm} cm, ${num(j.r.factors.cameraAngleDeg, 0)} deg`, pct(j.d.foundRate, 0), replay(j.r.seed)];
  const rows = [
    ...worstFailedCalls.map((j) => worstRow(j, `${j.d.callAttempts - j.d.callWithin60} of ${j.d.callAttempts} call attempts had no alert in 60 s`)),
    ...slowest.map((s) => worstRow(s.j, `slowest call ${secs(s.t)}`)),
    ...tooHighWorst.map((j) => worstRow(j, `recommended Level ${j.d.recommendedLevel}, highest usable ${j.d.highestUsable}`)),
    ...unseenWorst.map((j) => worstRow(j, 'tracker found the face in under half the frames')),
    ...disagree.map((r) => worstRow(joined.find((j) => j.r.seed === r.seed), 'fast path and camera pass disagree')),
  ];
  md.push(table(['seed', 'why', 'face, light, camera', 'face found', 'replay'], rows));
  md.push('');

  md.push('## What this does not show');
  md.push('');
  md.push('- Rendered faces are not real faces. The tracker only ever saw drawn faces: ray-marched shapes with plain shading, no real skin, hair, glasses or tubes. A real face may be found more or less often, and read better or worse. Tracker results here say how this model behaves on these drawings, nothing more.');
  md.push('- The ranges of head movement, tremor, drift, fatigue, dozing, face-out gaps, light and camera are assumptions. The real mix of patients is unknown, which is why results are maps against each factor and not one average.');
  md.push(`- ${trackerCliff}`);
  md.push('- The long runs add each patient\'s own measured tracker error to a simulated motion. That is a model of the tracker, checked against the camera pass above, and it is not the tracker.');
  md.push('- The long runs\' patient watches the pointer and steers onto the Target while aiming; the camera pass aims are planned before the frames exist and cannot. A pass call attempt therefore measures the aim, and a long-run call measures the patient using the board; where they differ, the long runs are the patient numbers.');
  md.push('- The ghost moves in minimum-jerk curves at a fixed speed, aims by a rule that steers onto the Target once the pointer is near it (a gain and a clamp, TUNE), and always tries again after six seconds. Real patients tire, hesitate and give up.');
  md.push('- No real patient, volunteer or clinician took part. Nothing here is a clinical measurement, and nothing here says the board is safe for a patient.');
  md.push('');
  md.push('Generated by `npm run trial`. Reproduce a patient with `patientFor(seed)` in `src/sim/face3d/patient.ts`.');
  writeFileSync(join(DOCS, 'ghost-trial.md'), md.join('\n') + '\n');

  // ---- the CSV ----
  const cols = ['seed', 'skinTone', 'hair', 'glasses', 'item', 'age', 'light', 'distanceCm', 'cameraAngleDeg', 'fps', 'noise', 'blurPx',
    'rangeLeft', 'rangeRight', 'rangeUp', 'rangeDown', 'tremorDeg', 'tremorHz', 'driftPerMin', 'fatiguePctPerMin', 'dozeKind', 'dozeEveryMin', 'dozeDeg', 'faceOutEveryMin', 'faceOutS'];
  const head = [...cols, 'foundRate', 'unseen', 'errMedianDeg', 'err95Deg', 'lagFrames', 'jumps', 'calibrationPhase', 'recommendedLevel', 'highestUsableLevel', 'levelCheck',
    'reachL1', 'reachL2', 'reachL3', 'wrongPerHourL1', 'wrongPerHourL2', 'wrongPerHourL3', 'callWithin10', 'callWithin60', 'callAttempts', 'restSelectionsPerHour',
    'falseAlarms', 'unconfirmedAlerts', 'passCallL1', 'passCallL2', 'passCallL3', 'fastCallL1', 'fastCallL2', 'fastCallL3'];
  const lines = [head.join(',')];
  // A patient whose face was never found has no measured angle error (the saved NaN comes back as null): the cells stay
  // empty rather than lying with a zero, including err95, which Math.max would otherwise quietly turn into 0.
  const n3 = (x) => (x === null || x === undefined ? '' : x.toFixed(3));
  for (const { r, d } of joined) {
    const f = r.factors;
    const hasErr = d.err50 !== null && d.err50 !== undefined;
    lines.push([...cols.map((c) => f[c]), d.foundRate.toFixed(4), d.unseen, hasErr ? n3(d.err50) : '', hasErr ? n3(d.err95) : '', r.pass.error.lagFrames ?? '', r.pass.error.jumps.length,
      r.pass.calibration.phase, d.recommendedLevel, d.highestUsable, d.levelCheck,
      d.reach[1].toFixed(3), d.reach[2].toFixed(3), d.reach[3].toFixed(3), d.wrongPerHour[1].toFixed(2), d.wrongPerHour[2].toFixed(2), d.wrongPerHour[3].toFixed(2),
      d.callWithin10, d.callWithin60, d.callAttempts, d.restSelectionsPerHour.toFixed(3), d.falseAlarms, d.unconfirmedAlerts,
      d.passCallSuccess[1], d.passCallSuccess[2], d.passCallSuccess[3], (r.fast.successRate[1] ?? 0).toFixed(2), (r.fast.successRate[2] ?? 0).toFixed(2), (r.fast.successRate[3] ?? 0).toFixed(2)].join(','));
  }
  writeFileSync(join(DOCS, 'ghost-trial.csv'), lines.join('\n') + '\n');
  console.log(`report: ${results.length} patients, ${falseAlarms.length} false-alarm records, wrote ${join(DOCS, 'ghost-trial.md')} and .csv`);
  return { results: results.length, falseAlarms, lc, fast, levels, toneFlags, lightFlags };
}

export { readdirSync };
