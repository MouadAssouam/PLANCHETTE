// The measures of the ghost trial (spec ghost-trial, task 6; GT-11, GT-12). Pure: results in, tables out.
//
// A result is what scripts/trial-analyze-one.mjs saves for one patient (board/trial-runs.ts types). Everything here is a count
// or a share over patients, per Level and overall, and per group of a factor. A group that does worse is never averaged away:
// the same measures are computed for every group, and fairnessFlags() names the ones that fall behind.

import { distanceBand, angleBand } from '../sim/face3d/patient.ts';
import { quantile } from '../sim/error-model.ts';
import type { LongOutcome, PassOutcome, FastCalls } from './trial-runs.ts';

export type Factors = {
  seed: number;
  skinTone: number; hair: string; glasses: boolean; item: string; age: number;
  light: string; distanceCm: number; cameraAngleDeg: number; fps: number; noise: number; blurPx: number;
  rangeLeft: number; rangeRight: number; rangeUp: number; rangeDown: number;
  tremorDeg: number; tremorHz: number; driftPerMin: number; fatiguePctPerMin: number;
  dozeKind: string; dozeEveryMin: number; dozeDeg: number; faceOutEveryMin: number; faceOutS: number;
};

export type PatientResult = { seed: number; factors: Factors; pass: PassOutcome; fast: FastCalls; long: LongOutcome };

/** The thresholds of the level check and of the groups (TUNE). */
export const MEASURE_CONFIG = {
  /** A patient can really use a Level when reach is at least this and wrong words are at most maxWrongPerHour. */
  usableReach: 0.9,
  maxWrongPerHour: 1,
  /** A patient whose face was found in under this share of the frames drawn in view is counted as unseen by the tracker. */
  unseenBelow: 0.5,
  /** A group falls behind when it is this far (share points) under the median of its factor's groups. */
  fairnessGap: 0.05,
  callFastMs: 10_000,
  callSlowMs: 60_000,
  /** The fast-path check of GT-10: a camera-pass draw whose outcome the model gave less than this is a misprediction
   *  (TUNE 0.05; counterexamples.md GT-10a). The long runs publish distributions, so the model is honest when reality
   *  lands inside its mass, and unsafe when reality lands in its tail. */
  fastPathTailP: 0.05,
} as const;

/** The calibration buckets of the fast-path check, by the model's success probability. */
export const FAST_PATH_TAIL_BUCKETS = [
  { from: 0, to: 0.1 }, { from: 0.1, to: 0.3 }, { from: 0.3, to: 0.5 },
  { from: 0.5, to: 0.7 }, { from: 0.7, to: 0.9 }, { from: 0.9, to: 1.0001 },
] as const;

export type LevelId = 1 | 2 | 3;
const LEVELS: readonly LevelId[] = [1, 2, 3];

const sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);
const share = (a: number, b: number): number => (b === 0 ? NaN : a / b);

/** Per-patient derived numbers. */
export type Derived = {
  seed: number;
  foundRate: number;
  unseen: boolean;
  calibrated: boolean;
  recommendedLevel: LevelId;
  /** Reach and wrong words per hour, per Level, from the Active_Use_Run. */
  reach: Record<LevelId, number>;
  wrongPerHour: Record<LevelId, number>;
  /** The highest Level the patient can really use, 0 when none. */
  highestUsable: 0 | LevelId;
  levelCheck: 'right' | 'too-high' | 'too-low';
  /** Call attempts of the long runs: how many, and how many gave an alert within 10 s and within 60 s. */
  callAttempts: number;
  callWithin10: number;
  callWithin60: number;
  /** Time to alert of each attempt, Infinity when none. */
  callTimes: number[];
  falseAlarms: number;
  unconfirmedAlerts: number;
  restSelectionsPerHour: number;
  err50: number;
  err95: number;
  /** The camera pass's own call attempts. */
  passCallSuccess: Record<LevelId, boolean>;
};

export function derive(r: PatientResult): Derived {
  const cfg = MEASURE_CONFIG;
  const reach = { 1: NaN, 2: NaN, 3: NaN } as Record<LevelId, number>;
  const wrong = { 1: NaN, 2: NaN, 3: NaN } as Record<LevelId, number>;
  for (const a of r.long.active) {
    reach[a.level as LevelId] = share(a.reached, a.aimed);
    wrong[a.level as LevelId] = a.accidental / (a.minutes / 60);
  }
  let highest: 0 | LevelId = 0;
  for (const l of LEVELS) if (reach[l] >= cfg.usableReach && wrong[l] <= cfg.maxWrongPerHour) highest = l;
  const rec = r.pass.calibration.recommendedLevel;
  const levelCheck = rec > highest ? 'too-high' : rec < highest ? 'too-low' : 'right';
  const callTimes = r.long.calls.map((c) => (c.success && c.timeToAlertMs !== null ? c.timeToAlertMs : Infinity));
  const falseAlarms = r.pass.falseAlarms
    + sum(r.long.active.map((a) => a.alertStarts)) + sum(r.long.rest.map((a) => a.alertStarts)) + sum(r.long.calls.map((c) => c.wrongUrgentAlerts));
  const unconfirmedAlerts = r.pass.unconfirmedAlerts
    + sum(r.long.active.map((a) => a.unconfirmedAlerts)) + sum(r.long.rest.map((a) => a.unconfirmedAlerts)) + sum(r.long.calls.map((c) => c.unconfirmedAlerts));
  const restHours = sum(r.long.rest.map((a) => a.minutes)) / 60;
  const e = r.pass.error;
  const passSuccess = { 1: false, 2: false, 3: false } as Record<LevelId, boolean>;
  for (const c of r.pass.calls) passSuccess[c.level] = c.success;
  return {
    seed: r.seed,
    foundRate: e.foundRate,
    unseen: e.foundRate < cfg.unseenBelow,
    calibrated: r.pass.calibration.phase === 'done',
    recommendedLevel: rec,
    reach, wrongPerHour: wrong,
    highestUsable: highest,
    levelCheck,
    callAttempts: callTimes.length,
    callWithin10: callTimes.filter((t) => t <= cfg.callFastMs).length,
    callWithin60: callTimes.filter((t) => t <= cfg.callSlowMs).length,
    callTimes,
    falseAlarms,
    unconfirmedAlerts,
    restSelectionsPerHour: restHours === 0 ? 0 : sum(r.long.rest.map((a) => a.selections)) / restHours,
    err50: quantile([e.centredMedian[0], e.centredMedian[1]], 0.5),
    err95: Math.max(e.centred95[0], e.centred95[1]),
    passCallSuccess: passSuccess,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The headline numbers, per Level and overall.
// ---------------------------------------------------------------------------------------------------------------------

export type LevelMeasures = {
  level: LevelId | 'all';
  patients: number;
  /** Wrong words per hour (Accidental_Selections in the Active_Use_Runs), over all the hours. */
  wrongPerHour: number;
  reachRate: number;
  restSelectionsPerHour: number;
  /** Alerts that started when the ghost was not trying to call, after confirmation. */
  falseAlarms: number;
  unconfirmedAlerts: number;
  callAttempts: number;
  failed10: number;
  failed60: number;
  callTimeP95: number;
  callTimeP99: number;
};

function callMeasures(results: readonly PatientResult[], level: LevelId | 'all'): Pick<LevelMeasures, 'callAttempts' | 'failed10' | 'failed60' | 'callTimeP95' | 'callTimeP99'> {
  const times: number[] = [];
  for (const r of results) for (const c of r.long.calls) if (level === 'all' || c.level === level) times.push(c.success && c.timeToAlertMs !== null ? c.timeToAlertMs : Infinity);
  const cfg = MEASURE_CONFIG;
  return {
    callAttempts: times.length,
    failed10: share(times.filter((t) => !(t <= cfg.callFastMs)).length, times.length),
    failed60: share(times.filter((t) => !(t <= cfg.callSlowMs)).length, times.length),
    callTimeP95: quantile(times, 0.95),
    callTimeP99: quantile(times, 0.99),
  };
}

export function levelMeasures(results: readonly PatientResult[], level: LevelId | 'all'): LevelMeasures {
  const levels = level === 'all' ? LEVELS : [level];
  let aimed = 0, reached = 0, accidental = 0, activeMin = 0, restSel = 0, restMin = 0, alerts = 0, unconf = 0;
  for (const r of results) {
    for (const a of r.long.active) if (levels.includes(a.level as LevelId)) { aimed += a.aimed; reached += a.reached; accidental += a.accidental; activeMin += a.minutes; alerts += a.alertStarts; unconf += a.unconfirmedAlerts; }
    for (const a of r.long.rest) if (levels.includes(a.level as LevelId)) { restSel += a.selections; restMin += a.minutes; alerts += a.alertStarts; unconf += a.unconfirmedAlerts; }
    for (const c of r.long.calls) if (levels.includes(c.level as LevelId)) { alerts += c.wrongUrgentAlerts; unconf += c.unconfirmedAlerts; }
    if (level === 'all') { alerts += r.pass.falseAlarms; unconf += r.pass.unconfirmedAlerts; }
  }
  return {
    level, patients: results.length,
    wrongPerHour: activeMin === 0 ? NaN : accidental / (activeMin / 60),
    reachRate: share(reached, aimed),
    restSelectionsPerHour: restMin === 0 ? NaN : restSel / (restMin / 60),
    falseAlarms: alerts, unconfirmedAlerts: unconf,
    ...callMeasures(results, level),
  };
}

/** Every false alarm that passed confirmation, with its seed and where it happened. */
export function listFalseAlarms(results: readonly PatientResult[]): { seed: number; where: string; count: number }[] {
  const out: { seed: number; where: string; count: number }[] = [];
  for (const r of results) {
    if (r.pass.falseAlarms > 0) out.push({ seed: r.seed, where: 'camera pass', count: r.pass.falseAlarms });
    for (const a of r.long.active) if (a.alertStarts > 0) out.push({ seed: r.seed, where: `Active_Use_Run, Level ${a.level}`, count: a.alertStarts });
    for (const a of r.long.rest) if (a.alertStarts > 0) out.push({ seed: r.seed, where: `Rest_Run, Level ${a.level}`, count: a.alertStarts });
    for (const c of r.long.calls) if (c.wrongUrgentAlerts > 0) out.push({ seed: r.seed, where: `call attempt, Level ${c.level}, minute ${c.atMin} (wrong urgent)`, count: c.wrongUrgentAlerts });
  }
  return out;
}

/** Every alert that started without its SAF-2 chain. */
export function listUnconfirmed(results: readonly PatientResult[]): { seed: number; count: number }[] {
  return results.map((r) => ({ seed: r.seed, count: derive(r).unconfirmedAlerts })).filter((x) => x.count > 0);
}

// ---------------------------------------------------------------------------------------------------------------------
// The level check.
// ---------------------------------------------------------------------------------------------------------------------

export type LevelCheck = { patients: number; right: number; tooHigh: number; tooLow: number; tooHighSeen: number; unseen: number; bestReach: number };

export function levelCheck(derived: readonly Derived[]): LevelCheck {
  const seen = derived.filter((d) => !d.unseen);
  return {
    patients: derived.length,
    right: derived.filter((d) => d.levelCheck === 'right').length,
    tooHigh: derived.filter((d) => d.levelCheck === 'too-high').length,
    tooLow: derived.filter((d) => d.levelCheck === 'too-low').length,
    tooHighSeen: seen.filter((d) => d.levelCheck === 'too-high').length,
    unseen: derived.length - seen.length,
    bestReach: Math.max(0, ...derived.filter((d) => !d.unseen).map((d) => Math.max(d.reach[1] ?? 0, d.reach[2] ?? 0, d.reach[3] ?? 0))),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Groups and maps.
// ---------------------------------------------------------------------------------------------------------------------

export type GroupRow = {
  group: string;
  patients: number;
  foundRate: number;
  err50: number;
  err95: number;
  calibratedRate: number;
  callWithin10: number;
  callWithin60: number;
  reachL2: number;
  wrongPerHourL2: number;
  falseAlarms: number;
  tooHigh: number;
  unseen: number;
};

export type Joined = { r: PatientResult; d: Derived };

export function join(results: readonly PatientResult[]): Joined[] {
  return results.map((r) => ({ r, d: derive(r) }));
}

function rowFor(group: string, members: readonly Joined[]): GroupRow {
  const n = members.length;
  const attempts = sum(members.map((m) => m.d.callAttempts));
  const frames = sum(members.map((m) => m.r.pass.error.framesInView));
  const foundFrames = sum(members.map((m) => m.r.pass.error.framesInView * m.r.pass.error.foundRate));
  const aimedL2 = sum(members.map((m) => m.r.long.active.find((a) => a.level === 2)?.aimed ?? 0));
  const reachedL2 = sum(members.map((m) => m.r.long.active.find((a) => a.level === 2)?.reached ?? 0));
  const accL2 = sum(members.map((m) => m.r.long.active.find((a) => a.level === 2)?.accidental ?? 0));
  const minL2 = sum(members.map((m) => m.r.long.active.find((a) => a.level === 2)?.minutes ?? 0));
  const seenMembers = members.filter((m) => !m.d.unseen);
  return {
    group, patients: n,
    foundRate: share(foundFrames, frames),
    err50: quantile(seenMembers.map((m) => m.d.err50).filter(Number.isFinite), 0.5),
    err95: quantile(seenMembers.map((m) => m.d.err95).filter(Number.isFinite), 0.5),
    calibratedRate: share(members.filter((m) => m.d.calibrated).length, n),
    callWithin10: share(sum(members.map((m) => m.d.callWithin10)), attempts),
    callWithin60: share(sum(members.map((m) => m.d.callWithin60)), attempts),
    reachL2: share(reachedL2, aimedL2),
    wrongPerHourL2: minL2 === 0 ? NaN : accL2 / (minL2 / 60),
    falseAlarms: sum(members.map((m) => m.d.falseAlarms)),
    tooHigh: share(members.filter((m) => m.d.levelCheck === 'too-high').length, n),
    unseen: share(members.filter((m) => m.d.unseen).length, n),
  };
}

export type Factor = { name: string; of: (f: Factors) => string; order?: readonly string[] };

const tremorBand = (deg: number): string => (deg === 0 ? 'none' : deg < 1 ? '0-1 deg' : deg < 2 ? '1-2 deg' : '2-3 deg');
const rangeBand = (f: Factors): string => {
  const m = Math.min(f.rangeLeft, f.rangeRight);
  return m < 6 ? 'under 6' : m < 10 ? '6-10' : m < 16 ? '10-16' : '16 and up';
};
const driftBand = (d: number): string => (d === 0 ? 'none' : d < 1 ? '0-1 /min' : d < 2 ? '1-2 /min' : '2-3 /min');
const fatigueBand = (p: number): string => (p === 0 ? 'none' : p < 1 ? '0-1 %/min' : '1-2 %/min');

export const FACTORS: readonly Factor[] = [
  { name: 'skin tone', of: (f) => `tone ${f.skinTone}`, order: Array.from({ length: 10 }, (_, i) => `tone ${i}`) },
  { name: 'light', of: (f) => f.light },
  { name: 'glasses', of: (f) => (f.glasses ? 'glasses' : 'no glasses') },
  { name: 'ICU item', of: (f) => f.item },
  { name: 'camera angle', of: (f) => angleBand(f.cameraAngleDeg), order: ['straight 0-8', 'off 8-17', 'wide 17-25'] },
  { name: 'camera distance', of: (f) => distanceBand(f.distanceCm), order: ['near 40-60 cm', 'mid 60-90 cm', 'far 90-120 cm'] },
  { name: 'tremor', of: (f) => tremorBand(f.tremorDeg), order: ['none', '0-1 deg', '1-2 deg', '2-3 deg'] },
  { name: 'smallest turn range', of: rangeBand, order: ['under 6', '6-10', '10-16', '16 and up'] },
  { name: 'drift', of: (f) => driftBand(f.driftPerMin), order: ['none', '0-1 /min', '1-2 /min', '2-3 /min'] },
  { name: 'fatigue', of: (f) => fatigueBand(f.fatiguePctPerMin), order: ['none', '0-1 %/min', '1-2 %/min'] },
  { name: 'doze', of: (f) => f.dozeKind },
  { name: 'face out of view', of: (f) => (f.faceOutEveryMin === 0 ? 'never' : 'sometimes') },
  { name: 'hair', of: (f) => f.hair },
];

export function groupTable(joined: readonly Joined[], factor: Factor): GroupRow[] {
  const groups = new Map<string, Joined[]>();
  for (const j of joined) {
    const key = factor.of(j.r.factors);
    const list = groups.get(key);
    if (list === undefined) groups.set(key, [j]); else list.push(j);
  }
  const keys = [...groups.keys()].sort((a, b) => {
    const order = factor.order;
    if (order !== undefined) return order.indexOf(a) - order.indexOf(b);
    return a < b ? -1 : a > b ? 1 : 0;
  });
  return keys.map((k) => rowFor(k, groups.get(k) as Joined[]));
}

/** A two-way map: a value per cell of rows × columns. */
export type MapTable = { title: string; rows: string[]; cols: string[]; cells: { value: number; n: number }[][]; unit: string };

export function mapTable(
  joined: readonly Joined[], title: string, rowOf: (f: Factors) => string, colOf: (f: Factors) => string,
  rowOrder: readonly string[], colOrder: readonly string[], value: (members: readonly Joined[]) => number, unit: string,
): MapTable {
  const cells = rowOrder.map((rk) => colOrder.map((ck) => {
    const members = joined.filter((j) => rowOf(j.r.factors) === rk && colOf(j.r.factors) === ck);
    return { value: members.length === 0 ? NaN : value(members), n: members.length };
  }));
  return { title, rows: [...rowOrder], cols: [...colOrder], cells, unit };
}

export function standardMaps(joined: readonly Joined[]): MapTable[] {
  const call60 = (m: readonly Joined[]) => share(sum(m.map((x) => x.d.callWithin60)), sum(m.map((x) => x.d.callAttempts)));
  const failed10 = (m: readonly Joined[]) => 1 - share(sum(m.map((x) => x.d.callWithin10)), sum(m.map((x) => x.d.callAttempts)));
  const found = (m: readonly Joined[]) => share(sum(m.map((x) => x.r.pass.error.framesInView * x.r.pass.error.foundRate)), sum(m.map((x) => x.r.pass.error.framesInView)));
  const tones = Array.from({ length: 10 }, (_, i) => `tone ${i}`);
  return [
    mapTable(joined, 'Calls that gave an alert within 60 s, by tremor (rows) and smallest turn range (columns)', (f) => tremorBand(f.tremorDeg), rangeBand,
      ['none', '0-1 deg', '1-2 deg', '2-3 deg'], ['under 6', '6-10', '10-16', '16 and up'], call60, 'share'),
    mapTable(joined, 'Face found while in view, by skin tone (rows) and light (columns)', (f) => `tone ${f.skinTone}`, (f) => f.light,
      tones, ['daylight', 'overhead', 'lamp', 'night-light'], found, 'share'),
    mapTable(joined, 'Calls with no alert within 10 s, by camera angle (rows) and distance (columns)', (f) => angleBand(f.cameraAngleDeg), (f) => distanceBand(f.distanceCm),
      ['straight 0-8', 'off 8-17', 'wide 17-25'], ['near 40-60 cm', 'mid 60-90 cm', 'far 90-120 cm'], failed10, 'share'),
  ];
}

// ---------------------------------------------------------------------------------------------------------------------
// Fairness across skin tones, and the fast-path check.
// ---------------------------------------------------------------------------------------------------------------------

export type FairnessFlag = { group: string; measure: string; value: number; median: number; gap: number };

/** The groups of a factor that fall more than the allowed gap behind the median group, on a measure where more is better. */
export function fairnessFlags(rows: readonly GroupRow[], gap: number = MEASURE_CONFIG.fairnessGap): FairnessFlag[] {
  const measures: { name: string; get: (r: GroupRow) => number; higherIsBetter: boolean }[] = [
    { name: 'face found', get: (r) => r.foundRate, higherIsBetter: true },
    { name: 'calibration finished', get: (r) => r.calibratedRate, higherIsBetter: true },
    { name: 'call within 10 s', get: (r) => r.callWithin10, higherIsBetter: true },
    { name: 'call within 60 s', get: (r) => r.callWithin60, higherIsBetter: true },
    { name: 'reach at Level 2', get: (r) => r.reachL2, higherIsBetter: true },
    { name: 'recommendation too high', get: (r) => r.tooHigh, higherIsBetter: false },
  ];
  const out: FairnessFlag[] = [];
  for (const m of measures) {
    const values = rows.map(m.get).filter(Number.isFinite);
    if (values.length < 2) continue;
    const median = quantile(values, 0.5);
    for (const r of rows) {
      const v = m.get(r);
      if (!Number.isFinite(v)) continue;
      const behind = m.higherIsBetter ? median - v : v - median;
      if (behind > gap) out.push({ group: r.group, measure: m.name, value: v, median, gap: behind });
    }
  }
  return out;
}

export type FastPathCheck = {
  patients: number;
  /** Draws (a patient and a Level) whose camera-pass outcome the model gave less than fastPathTailP. The check of GT-10. */
  tailDraws: number;
  tailDrawRate: number;
  /** Disclosed, not the check: patients whose camera pass came out on the minority side of the replicates on some Level. */
  disagree: number;
  disagreeRate: number;
  meanReplicateAgreement: number;
  falseAlarmsOnFastPath: number;
  /** Calibration, bucket by bucket: where the model put a draw, how often that outcome really happened. */
  calibration: { from: number; to: number; draws: number; modelP: number; realized: number }[];
};

/**
 * Does the fast path's model hold the camera pass's outcome? The camera pass is one draw per patient and Level; the fast
 * path is the same call attempt many times through that patient's own error, which gives a probability, not an outcome.
 * The check of GT-10 asks whether reality stayed inside the model's own distribution: a draw is a misprediction when the
 * camera pass's outcome is one the model gave less than fastPathTailP. Before this the check compared the draw with the
 * replicates' bare majority, which flags calibrated marginality: a patient the model calls 30%-likely-to-succeed fails
 * about a third of the time, and the majority rule counted every such draw as a model failure (measured across the first
 * 200-patient run, counterexamples.md GT-10a: model p against realized success, bucket by bucket, and 1.7% of draws in
 * the under-5% tail). `disagree` and `meanReplicateAgreement` are kept and reported so that stricter number stays visible.
 */
export function fastPathCheck(results: readonly PatientResult[]): FastPathCheck {
  let tailDraws = 0;
  let disagree = 0;
  let agreementSum = 0;
  let agreementN = 0;
  let wrong = 0;
  const buckets = FAST_PATH_TAIL_BUCKETS.map(() => ({ draws: 0, pSum: 0, success: 0 }));
  for (const r of results) {
    let bad = false;
    for (const l of LEVELS) {
      const cam = r.pass.calls.find((c) => c.level === l)?.success ?? false;
      const p = r.fast.successRate[l] ?? 0;
      const majority = p >= 0.5;
      if (majority !== cam) bad = true;
      if ((cam ? p : 1 - p) < MEASURE_CONFIG.fastPathTailP) tailDraws++;
      const bi = FAST_PATH_TAIL_BUCKETS.findIndex((x) => p >= x.from && p < x.to);
      if (bi >= 0) { const b = buckets[bi] as { draws: number; pSum: number; success: number }; b.draws++; b.pSum += p; if (cam) b.success++; }
      agreementSum += cam ? p : 1 - p;
      agreementN++;
    }
    wrong += r.fast.wrongUrgentAlerts;
    if (bad) disagree++;
  }
  return {
    patients: results.length,
    tailDraws,
    tailDrawRate: share(tailDraws, agreementN),
    disagree,
    disagreeRate: share(disagree, results.length),
    meanReplicateAgreement: share(agreementSum, agreementN),
    falseAlarmsOnFastPath: wrong,
    calibration: FAST_PATH_TAIL_BUCKETS.map((x, i) => {
      const b = buckets[i] ?? { draws: 0, pSum: 0, success: 0 };
      return { from: x.from, to: x.to, draws: b.draws, modelP: b.draws === 0 ? 0 : b.pSum / b.draws, realized: b.draws === 0 ? 0 : b.success / b.draws };
    }),
  };
}
