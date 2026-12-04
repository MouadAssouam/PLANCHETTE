/**
 * The alert chime as data (Requirements 11.3, 11.4, 11.5, 11.14, 12.2).
 *
 * Pure code: no DOM, no clock. Callers pass `now` and `startedAtMs` in ms.
 * chime.dom.ts turns these notes into Web Audio nodes on the AudioContext clock.
 */

/** One note of the pattern, relative to the start of the pattern. */
export interface ChimeNoteSpec {
  readonly freqHz: number;
  readonly offsetMs: number;
  readonly durationMs: number;
  readonly attackMs: number;
  readonly releaseMs: number;
}

/** A note that is due, with its absolute time and the gain it plays at. */
export interface ChimeNote {
  readonly atMs: number;
  readonly freqHz: number;
  readonly gain: number;
  readonly durationMs: number;
  readonly attackMs: number;
  readonly releaseMs: number;
}

/** Timing and loudness of the alert chime. Values marked TUNE are starting values. */
export interface ChimeConfig {
  /** Time from one pattern start to the next. 6000 ms (TUNE). */
  readonly repeatMs: number;
  /** Elapsed times since the alert started at which the gain rises one step. 30 s and 60 s (TUNE). */
  readonly riseAtMs: readonly number[];
  /** Gain of the first pattern. (TUNE) */
  readonly startGain: number;
  /** Gain added at each rise. (TUNE) */
  readonly gainStep: number;
  /** The gain never goes above this. Kept well below monitor and ventilator loudness. (TUNE) */
  readonly ceilingGain: number;
  /** How far ahead of `now` notes are returned, for scheduling. (TUNE) */
  readonly lookaheadMs: number;
}

/**
 * Two slow notes falling from about 587 Hz (D5) to 440 Hz (A4): 300 ms each,
 * 50 ms raised-cosine attack, 120 ms release, 150 ms between them (TUNE).
 * Deliberately unlike the pulse bursts of monitor and ventilator alarms (11.5).
 */
export const CHIME_PATTERN: readonly ChimeNoteSpec[] = [
  { freqHz: 587.33, offsetMs: 0, durationMs: 300, attackMs: 50, releaseMs: 120 },
  { freqHz: 440, offsetMs: 450, durationMs: 300, attackMs: 50, releaseMs: 120 },
];

export const DEFAULT_CHIME_CONFIG: ChimeConfig = {
  repeatMs: 6000,
  riseAtMs: [30_000, 60_000],
  startGain: 0.15,
  gainStep: 0.05,
  ceilingGain: 0.25,
  lookaheadMs: 1000,
};

/** The gain of a pattern that starts `elapsedMs` after the alert started. */
export function gainAt(elapsedMs: number, config: ChimeConfig): number {
  const steps = config.riseAtMs.filter((riseMs) => elapsedMs >= riseMs).length;
  return Math.min(config.ceilingGain, config.startGain + steps * config.gainStep);
}

/**
 * Returns the notes that start in the window [now, now + lookaheadMs), for an
 * alert that started at `startedAtMs`. The first pattern starts at the alert start,
 * so the first note is due within 1 s (11.3). Patterns repeat every `repeatMs` (11.4).
 *
 * The caller must keep track of the notes it has already scheduled, because a
 * note inside the window is returned again on the next call.
 */
export function nextChimeTimes(startedAtMs: number, now: number, config: ChimeConfig): ChimeNote[] {
  if (!(config.repeatMs > 0)) {
    throw new RangeError('chime repeatMs must be greater than 0');
  }
  const windowEnd = now + config.lookaheadMs;
  const notes: ChimeNote[] = [];
  // Start from the pattern that began most recently at or before `now`. Its later notes may still lie ahead (a note
  // 450 ms into a pattern is due after the pattern has started), so ceil would drop them. Every note of an earlier
  // pattern ends before the next pattern starts, so no earlier pattern can have a note at or after `now`.
  const firstIndex = Math.max(0, Math.floor((now - startedAtMs) / config.repeatMs));

  for (let index = firstIndex; ; index += 1) {
    const elapsedMs = index * config.repeatMs;
    const patternStartMs = startedAtMs + elapsedMs;
    if (patternStartMs >= windowEnd) break;
    const gain = gainAt(elapsedMs, config);
    for (const spec of CHIME_PATTERN) {
      const atMs = patternStartMs + spec.offsetMs;
      if (atMs >= now && atMs < windowEnd) {
        notes.push({
          atMs,
          freqHz: spec.freqHz,
          gain,
          durationMs: spec.durationMs,
          attackMs: spec.attackMs,
          releaseMs: spec.releaseMs,
        });
      }
    }
  }
  return notes;
}

/** Test sound: one pattern at the starting level, starting now (12.2). */
export function testSoundNotes(config: ChimeConfig = DEFAULT_CHIME_CONFIG): ChimeNote[] {
  return CHIME_PATTERN.map((spec) => ({
    atMs: spec.offsetMs,
    freqHz: spec.freqHz,
    gain: config.startGain,
    durationMs: spec.durationMs,
    attackMs: spec.attackMs,
    releaseMs: spec.releaseMs,
  }));
}
