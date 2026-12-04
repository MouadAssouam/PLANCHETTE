import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  CHIME_PATTERN,
  DEFAULT_CHIME_CONFIG,
  gainAt,
  nextChimeTimes,
  testSoundNotes,
  type ChimeNote,
  type ChimeNoteSpec,
} from './chime.ts';

const cfg = DEFAULT_CHIME_CONFIG;
const [FIRST, SECOND] = CHIME_PATTERN as [ChimeNoteSpec, ChimeNoteSpec];
const time = fc.integer({ min: 0, max: 10_000_000 });

/** Collects every note scheduled while the caller steps `now` forward, without duplicates. */
function collectNotes(startedAtMs: number, untilMs: number, stepMs: number): ChimeNote[] {
  const seen = new Map<string, ChimeNote>();
  for (let now = startedAtMs; now <= untilMs; now += stepMs) {
    for (const note of nextChimeTimes(startedAtMs, now, cfg)) {
      seen.set(`${note.atMs}:${note.freqHz}`, note);
    }
  }
  return [...seen.values()].sort((a, b) => a.atMs - b.atMs);
}

describe('chime pattern (ALR-1, ALR-4)', () => {
  it('ALR-1 is two notes that fall, each at least 250 ms with an attack of at least 50 ms', () => {
    expect(CHIME_PATTERN).toHaveLength(2);
    expect(SECOND.freqHz).toBeLessThan(FIRST.freqHz);
    for (const note of CHIME_PATTERN) {
      expect(note.durationMs).toBeGreaterThanOrEqual(250);
      expect(note.attackMs).toBeGreaterThanOrEqual(50);
    }
    // 150 ms between the end of note 1 and the start of note 2.
    expect(SECOND.offsetMs - (FIRST.offsetMs + FIRST.durationMs)).toBe(150);
  });

  it('ALR-1 the first note of an alert is due within 1 s of its start (11.3)', () => {
    fc.assert(
      fc.property(time, (startedAtMs) => {
        const notes = nextChimeTimes(startedAtMs, startedAtMs, cfg);
        const first = notes.find((note) => note.freqHz === FIRST.freqHz);
        expect(first).toBeDefined();
        expect((first as ChimeNote).atMs - startedAtMs).toBeLessThanOrEqual(1000);
      }),
    );
  });

  it('ALR-1 the pattern repeats every 6 s while the alert is active (11.4)', () => {
    const startedAtMs = 1_000;
    const notes = collectNotes(startedAtMs, startedAtMs + 95_000, 100);
    const starts = notes.filter((note) => note.freqHz === FIRST.freqHz).map((note) => note.atMs);
    expect(starts).toEqual(Array.from({ length: 16 }, (_, k) => startedAtMs + k * 6000));
  });

  it('ALR-1 each pattern start is returned exactly once, however often the caller asks', () => {
    fc.assert(
      fc.property(time, fc.integer({ min: 1, max: 500 }), (startedAtMs, stepMs) => {
        const notes = collectNotes(startedAtMs, startedAtMs + 20_000, stepMs);
        const keys = notes.map((note) => `${note.atMs}:${note.freqHz}`);
        expect(new Set(keys).size).toBe(keys.length);
        expect(notes.length).toBe(2 * 4); // patterns at 0, 6, 12, 18 s
      }),
    );
  });

  it('ALR-1 every returned note lies in the window [now, now + lookahead)', () => {
    fc.assert(
      fc.property(time, time, (startedAtMs, now) => {
        for (const note of nextChimeTimes(startedAtMs, now, cfg)) {
          expect(note.atMs).toBeGreaterThanOrEqual(now);
          expect(note.atMs).toBeLessThan(now + cfg.lookaheadMs);
        }
      }),
    );
  });

  it('ALR-1 the gain rises one step at 30 s and at 60 s, and never passes the ceiling', () => {
    expect(gainAt(0, cfg)).toBe(cfg.startGain);
    expect(gainAt(29_999, cfg)).toBe(cfg.startGain);
    expect(gainAt(30_000, cfg)).toBeCloseTo(cfg.startGain + cfg.gainStep, 10);
    expect(gainAt(60_000, cfg)).toBe(cfg.ceilingGain);
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 600_000 }), fc.integer({ min: 0, max: 600_000 }), (a, b) => {
        const [early, late] = a <= b ? [a, b] : [b, a];
        expect(gainAt(late, cfg)).toBeGreaterThanOrEqual(gainAt(early, cfg));
        expect(gainAt(early, cfg)).toBeLessThanOrEqual(cfg.ceilingGain);
      }),
    );
  });

  it('ALR-1 a repeat never fires with a gap under 100 ms between pulse trains', () => {
    const patternLength = SECOND.offsetMs + SECOND.durationMs;
    expect(cfg.repeatMs - patternLength).toBeGreaterThanOrEqual(100);
  });

  it('ALR-4 test sound is one pattern at the starting level, starting at zero', () => {
    const notes = testSoundNotes(cfg);
    expect(notes).toHaveLength(CHIME_PATTERN.length);
    expect(notes.every((note) => note.gain === cfg.startGain)).toBe(true);
    expect(notes.map((note) => note.atMs)).toEqual([0, SECOND.offsetMs]);
    expect(notes.map((note) => note.freqHz)).toEqual(CHIME_PATTERN.map((spec) => spec.freqHz));
  });

  it('ALR-4 rejects a repeat of zero or less, so the scheduler cannot loop forever', () => {
    expect(() => nextChimeTimes(0, 0, { ...cfg, repeatMs: 0 })).toThrow(RangeError);
  });
});
