// Feature: first-slice, Property 21: ALR-1a the chime is a soft two-note pattern, and an alert names itself
//
// ALR-1 (safety.md) and Requirements 11.3, 11.4, 11.5: the first note of an Alert is due within 1 s of its start,
// the pattern is two notes that fall, each at least 250 ms long with an attack of at least 50 ms, and no pulse in
// the train is shorter than 100 ms. The naming half of ALR-1a (over which Urgent_Targets start, the Alert_Panel names
// each one) lives in src/board/alert.alr-1.test.ts, because it reads the screen model.
//
// fast-check runs 200 times (tech.md). On failure it prints the seed and the shrunk input; keep a failing seed as a
// named regression test here and a row in docs/evidence/counterexamples.md.
//
// Pure: no DOM, no clock. Time is an input to nextChimeTimes.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  CHIME_PATTERN,
  DEFAULT_CHIME_CONFIG,
  nextChimeTimes,
  testSoundNotes,
  type ChimeNote,
} from './chime.ts';

const RUNS = { numRuns: 200 };
const cfg = DEFAULT_CHIME_CONFIG;
const [FIRST, SECOND] = CHIME_PATTERN as [(typeof CHIME_PATTERN)[number], (typeof CHIME_PATTERN)[number]];

const startArb = fc.integer({ min: 0, max: 10_000_000 });
// The caller must poll at least once per lookahead window (1 s), or it misses notes. That is the contract of nextChimeTimes.
const stepArb = fc.integer({ min: 1, max: cfg.lookaheadMs });

/** Every distinct note an alert schedules over [startedAtMs, untilMs], found by stepping `now` forward. */
function scheduledNotes(startedAtMs: number, untilMs: number, stepMs: number): ChimeNote[] {
  const seen = new Map<string, ChimeNote>();
  for (let now = startedAtMs; now <= untilMs; now += stepMs) {
    for (const note of nextChimeTimes(startedAtMs, now, cfg)) {
      seen.set(`${note.atMs}:${note.freqHz}`, note);
    }
  }
  return [...seen.values()].sort((a, b) => a.atMs - b.atMs);
}

describe('ALR-1a chime shape (Property 21)', () => {
  it('ALR-1 the pattern is two notes, and the second is lower than the first', () => {
    expect(CHIME_PATTERN).toHaveLength(2);
    expect(SECOND.freqHz).toBeLessThan(FIRST.freqHz);
  });

  it('ALR-1 every note of the pattern lasts at least 250 ms and has an attack of at least 50 ms', () => {
    fc.assert(
      fc.property(startArb, (startedAtMs) => {
        for (const note of nextChimeTimes(startedAtMs, startedAtMs, cfg)) {
          expect(note.durationMs).toBeGreaterThanOrEqual(250);
          expect(note.attackMs).toBeGreaterThanOrEqual(50);
        }
      }),
      RUNS,
    );
    for (const spec of CHIME_PATTERN) {
      expect(spec.durationMs).toBeGreaterThanOrEqual(250);
      expect(spec.attackMs).toBeGreaterThanOrEqual(50);
    }
  });

  it('ALR-1 the first note of an alert is due within 1 s of its start (11.3)', () => {
    fc.assert(
      fc.property(startArb, (startedAtMs) => {
        const first = nextChimeTimes(startedAtMs, startedAtMs, cfg).find((n) => n.freqHz === FIRST.freqHz);
        expect(first).toBeDefined();
        expect((first as ChimeNote).atMs - startedAtMs).toBeGreaterThanOrEqual(0);
        expect((first as ChimeNote).atMs - startedAtMs).toBeLessThanOrEqual(1000);
      }),
      RUNS,
    );
  });

  it('ALR-1 no pulse in the train is shorter than 100 ms, and the gap between patterns is at least 100 ms (11.5)', () => {
    fc.assert(
      fc.property(startArb, stepArb, (startedAtMs, stepMs) => {
        const notes = scheduledNotes(startedAtMs, startedAtMs + 30_000, stepMs);
        for (const note of notes) expect(note.durationMs).toBeGreaterThanOrEqual(100);
        // Where one pattern ends and the next begins.
        const patternLength = SECOND.offsetMs + SECOND.durationMs;
        expect(cfg.repeatMs - patternLength).toBeGreaterThanOrEqual(100);
      }),
      RUNS,
    );
  });

  it('ALR-1 the scheduled train is non-vacuous: every alert over 30 s schedules both notes of each pattern', () => {
    let patterns = 0;
    fc.assert(
      fc.property(startArb, stepArb, (startedAtMs, stepMs) => {
        // Polling stops at 23 s, so the pattern at 24 s is never in reach and is not counted.
        const notes = scheduledNotes(startedAtMs, startedAtMs + 23_000, stepMs);
        const starts = notes.filter((n) => n.freqHz === FIRST.freqHz).length;
        const seconds = notes.filter((n) => n.freqHz === SECOND.freqHz).length;
        expect(starts).toBe(seconds);
        expect(starts).toBe(4); // patterns at 0, 6, 12 and 18 s
        patterns += starts;
      }),
      RUNS,
    );
    expect(patterns).toBe(4 * RUNS.numRuns);
  });

  it('ALR-1 regression (seed 1538221589, shrunk to start 0 and poll step 693 ms): the 450 ms note of the 18 s pattern is returned when polled at 18018 ms', () => {
    // The first red run dropped the note at 18450 ms: the poll at 18018 ms began at the 24 s pattern (ceil), not 18 s.
    const notes = nextChimeTimes(0, 18_018, cfg);
    expect(notes.map((n) => n.atMs)).toContain(18_450);
    expect(scheduledNotes(0, 23_000, 693).map((n) => n.atMs)).toContain(18_450);
  });

  it('ALR-1 test sound (ALR-4) uses the same two notes, falling, at the starting level', () => {
    const notes = testSoundNotes(cfg);
    expect(notes.map((n) => n.freqHz)).toEqual([FIRST.freqHz, SECOND.freqHz]);
    expect(notes[0]!.freqHz).toBeGreaterThan(notes[1]!.freqHz);
  });
});
