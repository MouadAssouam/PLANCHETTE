// GT-7b, GT-7c, GT-7d, GT-15 (counterexamples.md): what the ghost trial found in the calibration session, and its fixes.
//   GT-7b  a resting head with a tracker's jitter or a tremor never counted as still, so the neutral step never ended;
//   GT-7c  the recommended Level looked at the range only, so a shaky pointer or a camera that lost the face was sent to Level 3;
//   GT-7d  Skip and the minute with no progress threw away the neutral the sweep had already taken;
//   GT-15  a camera that lost the face in most frames gave the nurse no words about what to change.
import { describe, expect, it } from 'vitest';
import type { HeadPose } from '../tracking/pose.ts';
import { CALIBRATION_SEEN_RARELY_LINE, CALIBRATION_SKIP_LINE, calibrationLevelCappedLine } from '../copy/index.ts';
import { calibrationOutcomeLine } from './model.ts';
import {
  CALIBRATION_CONFIG, faceSeenRarely, initialCalibrationState, qualityOf, recommendedLevelFor, stepCalibration,
} from './calibration.ts';
import type { CalibrationState } from './calibration.ts';

const REST: HeadPose = { yawDeg: 4, pitchDeg: -15, rollDeg: 1 };
const WIDE = { leftDeg: 14, rightDeg: 14, upDeg: 10, downDeg: 10 };

/** A small deterministic noise in -1..1. */
function noiser(seed: number): () => number {
  let s = seed;
  return () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return (s / 0x7fffffff - 0.5) * 2; };
}

function drive(state: CalibrationState, pose: (tMs: number) => HeadPose | null, fromMs: number, toMs: number): CalibrationState {
  let s = state;
  for (let t = fromMs; t < toMs; t += 33) s = stepCalibration(s, { kind: 'pose', nowMs: t, pose: pose(t) });
  return s;
}

const resting = (jitterDeg: number, tremorDeg: number, tremorHz: number, seed = 7) => {
  const n = noiser(seed);
  return (t: number): HeadPose => ({
    yawDeg: REST.yawDeg + jitterDeg * n() + tremorDeg * Math.sin(2 * Math.PI * tremorHz * t / 1000),
    pitchDeg: REST.pitchDeg + jitterDeg * n() + tremorDeg * Math.sin(2 * Math.PI * tremorHz * t / 1000 + Math.PI / 2),
    rollDeg: REST.rollDeg + 0.4 * jitterDeg * n(),
  });
};

describe('GT-7b the neutral step ends for a resting head that the tracker reads with jitter or a tremor', () => {
  const start = stepCalibration(initialCalibrationState(), { kind: 'start', nowMs: 0 });

  it('GT-7b: a tracker jitter of 1 degree does not keep the neutral step open (seed 6 of the trial: sd 0.7, 1.0)', () => {
    const s = drive(start, resting(1.1, 0, 0), 0, 4000);
    expect(s.step).toBe('right');
    expect(s.neutral?.yawDeg).toBeCloseTo(REST.yawDeg, 0);
    expect(s.neutral?.pitchDeg).toBeCloseTo(REST.pitchDeg, 0);
  });

  it('GT-7b: a tremor of 3 degrees at 5 Hz does not keep the neutral step open either (seed 31: tremor 2.8)', () => {
    const s = drive(start, resting(0.5, 3, 5), 0, 4000);
    expect(s.step).toBe('right');
    expect(s.neutral?.yawDeg).toBeCloseTo(REST.yawDeg, 0);
  });

  it('GT-7b: a head that is really moving is still not still: 6 degrees a second never ends the neutral step', () => {
    const moving = (t: number): HeadPose => ({ ...REST, yawDeg: REST.yawDeg + 6 * (t / 1000) });
    const s = drive(start, moving, 0, 3000);
    expect(s.step).toBe('neutral');
    expect(s.neutral).toBeNull();
  });

  it('GT-7b: a head that leans slowly and steadily (1.5 degrees in a second) is also not taken as the neutral', () => {
    const leaning = (t: number): HeadPose => ({ ...REST, yawDeg: REST.yawDeg + 2.4 * (t / 1000) });
    const s = drive(start, leaning, 0, 2500);
    expect(s.step).toBe('neutral');
  });
});

describe('GT-7c the recommended Level also uses what the sweep saw', () => {
  it('GT-7c: with no quality given, the Level is the range\'s, as before', () => {
    expect(recommendedLevelFor(WIDE)).toBe(3);
    expect(recommendedLevelFor({ leftDeg: 6, rightDeg: 6, upDeg: 5, downDeg: 5 })).toBe(2);
    expect(recommendedLevelFor({ leftDeg: 4, rightDeg: 4, upDeg: 3, downDeg: 3 })).toBe(1);
  });

  it('GT-7c: a wide range with a shaky resting pose is sent to a lower Level, and a calm one is not', () => {
    expect(recommendedLevelFor(WIDE, { wobbleDeg: 0.4, lostFraction: 0 })).toBe(3);
    expect(recommendedLevelFor(WIDE, { wobbleDeg: 1.2, lostFraction: 0 })).toBe(2);
    expect(recommendedLevelFor(WIDE, { wobbleDeg: 2.5, lostFraction: 0 })).toBe(1);
  });

  it('GT-7c: a camera that loses the face often is sent to a lower Level', () => {
    expect(recommendedLevelFor(WIDE, { wobbleDeg: 0.2, lostFraction: 0.06 })).toBe(2);
    expect(recommendedLevelFor(WIDE, { wobbleDeg: 0.2, lostFraction: 0.3 })).toBe(1);
  });

  it('GT-7c: the quality never raises a Level above what the range allows', () => {
    expect(recommendedLevelFor({ leftDeg: 4, rightDeg: 4, upDeg: 3, downDeg: 3 }, { wobbleDeg: 0, lostFraction: 0 })).toBe(1);
  });

  it('GT-7c: a finished sweep reports the scatter and the lost frames, and recommends by them', () => {
    const calm = finishSweep(resting(0.15, 0, 0));
    const shaky = finishSweep(resting(0.3, 2.2, 5));
    expect(calm.result?.quality.wobbleDeg).toBeLessThan(CALIBRATION_CONFIG.wobbleForLevel3Deg);
    expect(shaky.result?.quality.wobbleDeg).toBeGreaterThan(CALIBRATION_CONFIG.wobbleForLevel3Deg);
    expect(calm.result?.recommendedLevel).toBe(3);
    expect(shaky.result?.recommendedLevel).toBeLessThanOrEqual(2);
  });
});

/** A full sweep of a patient with a wide range: the neutral, then right, left, up and down, each held until the step ends. */
function finishSweep(rest: (t: number) => HeadPose | null, lostEvery = 0): CalibrationState {
  let s = stepCalibration(initialCalibrationState(), { kind: 'start', nowMs: 0 });
  let t = 0;
  const base = rest(0) ?? REST;
  const move = (step: string): HeadPose => {
    const r = rest(t) ?? REST;
    switch (step) {
      case 'right': return { ...r, yawDeg: r.yawDeg + 14 };
      case 'left': return { ...r, yawDeg: r.yawDeg - 14 };
      case 'up': return { ...r, pitchDeg: r.pitchDeg + 10 };
      case 'down': return { ...r, pitchDeg: r.pitchDeg - 10 };
      default: return r;
    }
  };
  let guard = 0;
  while (s.phase !== 'done' && t < 90_000 && guard++ < 10_000) {
    const lost = lostEvery > 0 && Math.round(t / 33) % lostEvery === 0;
    const pose = lost ? null : s.step === 'neutral' ? rest(t) : move(s.step);
    s = stepCalibration(s, { kind: 'pose', nowMs: t, pose });
    if (s.phase === 'too-small') s = stepCalibration(s, { kind: 'go-on', nowMs: t });
    t += 33;
  }
  expect(base).toBeDefined();
  return s;
}

describe('GT-7d the neutral the sweep took survives Skip and the minute with no progress', () => {
  const start = stepCalibration(initialCalibrationState(), { kind: 'start', nowMs: 0 });

  it('GT-7d: Skip after the neutral keeps the neutral and drops the range', () => {
    const s = drive(start, resting(0.3, 0, 0), 0, 3000);
    expect(s.neutral).not.toBeNull();
    const stopped = stepCalibration(s, { kind: 'stop', nowMs: 3000 });
    expect(stopped.phase).toBe('stopped');
    expect(stopped.neutral?.pitchDeg).toBeCloseTo(REST.pitchDeg, 0);
    expect(stopped.result).toBeNull();
  });

  it('GT-7d: Skip before any neutral has none to keep, and the pointer must learn it', () => {
    const stopped = stepCalibration(start, { kind: 'stop', nowMs: 500 });
    expect(stopped.phase).toBe('stopped');
    expect(stopped.neutral).toBeNull();
  });

  it('GT-7d: a minute with no progress after the neutral keeps it', () => {
    const s = drive(start, resting(0.3, 0, 0), 0, 3000);
    const later = stepCalibration(s, { kind: 'pose', nowMs: 3000 + CALIBRATION_CONFIG.noProgressMs + 100, pose: REST });
    expect(later.phase).toBe('timed-out');
    expect(later.neutral).not.toBeNull();
  });
});

describe('GT-15 setup says what to change when the camera loses the face', () => {
  it('GT-15: under a second of frames says nothing; half the frames lost does', () => {
    expect(faceSeenRarely({ poseFrames: 20, lostFrames: 20 })).toBe(false);
    expect(faceSeenRarely({ poseFrames: 100, lostFrames: 10 })).toBe(false);
    expect(faceSeenRarely({ poseFrames: 100, lostFrames: 50 })).toBe(true);
    expect(faceSeenRarely({ poseFrames: 100, lostFrames: 24 })).toBe(false);
    expect(faceSeenRarely({ poseFrames: 100, lostFrames: 26 })).toBe(true);
  });

  it('GT-15: a sweep in which every second frame has no face counts them, and the outcome line tells the nurse what to change', () => {
    const s = finishSweep(resting(0.2, 0, 0), 2);
    expect(qualityOf(s).lostFraction).toBeGreaterThan(0.4);
    expect(s.result?.recommendedLevel).toBe(1);
    // The outcome names the suggested Level first (the one button is never taken blind, GT-7c), then what to change (GT-15).
    const line = calibrationOutcomeLine({ showOutcome: true, session: s } as never);
    expect(line).toBe(`${calibrationLevelCappedLine(1)} ${CALIBRATION_SEEN_RARELY_LINE}`);
    expect(line).toMatch(/light/);
    expect(line).toMatch(/closer/);
    expect(line).toMatch(/choose a Level/);   // the nurse's way out when the camera cannot be fixed at the bedside
  });

  it('GT-15: frames that are lost while the sweep is stopped before it finishes are still counted', () => {
    let s = stepCalibration(initialCalibrationState(), { kind: 'start', nowMs: 0 });
    for (let t = 0; t < 3000; t += 33) s = stepCalibration(s, { kind: 'pose', nowMs: t, pose: null });
    const stopped = stepCalibration(s, { kind: 'stop', nowMs: 3000 });
    expect(faceSeenRarely(stopped)).toBe(true);
    // A stopped sweep says what the board is set to first, then the camera tip.
    expect(calibrationOutcomeLine({ showOutcome: true, session: stopped } as never)).toBe(`${CALIBRATION_SKIP_LINE} ${CALIBRATION_SEEN_RARELY_LINE}`);
  });

  it('GT-15: a sweep with a good view shows the old outcome lines and not this one', () => {
    const s = finishSweep(resting(0.2, 0, 0));
    expect(calibrationOutcomeLine({ showOutcome: true, session: s } as never)).not.toBe(CALIBRATION_SEEN_RARELY_LINE);
  });
});
