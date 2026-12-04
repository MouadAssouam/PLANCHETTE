// Feature: first-slice, Property 25: PAIN-1a — PAIN records no score
// Requirements 13.6 and 15.5 (covers PAIN-1). For all streams that select PAIN among other Targets, the PAIN entry is
// { tMs, kind: 'selection', about: 'pain', demo } and no entry holds a pain score.
// fast-check runs 200 times and prints the seed on failure (tech.md). Pure: no DOM, no clock.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { EngineEvent, PauseReason } from '../selection/types.ts';
import {
  emptyLog,
  recordEngineEvent,
  setInputSource,
  type InputSource,
  type LogEntry,
  type SessionLog,
} from './log.ts';

const RUNS = { numRuns: 200 };
const LOG_KEYS = ['about', 'demo', 'kind', 'tMs'];

const OTHER_TARGETS = ['yes', 'no', 'mouth-dry', 'suction', 'call', 'cant-breathe', 'space', 'letter-a', '0', '7', '10'];
const PAUSE_REASONS: PauseReason[] = ['paused-for-care', 'no-input', 'face-out-of-view', 'screen-hidden'];

const timeArb = fc.integer({ min: 0, max: 86_400_000 });
const otherIdArb = fc.constantFrom(...OTHER_TARGETS);

type Step =
  | { kind: 'select'; id: string; tMs: number }
  | { kind: 'source'; source: InputSource | null; tMs: number }
  | { kind: 'pause'; reason: PauseReason; tMs: number };

const otherSelectArb: fc.Arbitrary<Step> = fc.record({ id: otherIdArb, tMs: timeArb }).map((s) => ({ kind: 'select', ...s }));
const sourceStepArb: fc.Arbitrary<Step> = fc
  .record({ source: fc.constantFrom<InputSource | null>('mouse', 'demo', null), tMs: timeArb })
  .map((s) => ({ kind: 'source', ...s }));
const pauseStepArb: fc.Arbitrary<Step> = fc
  .record({ reason: fc.constantFrom(...PAUSE_REASONS), tMs: timeArb })
  .map((s) => ({ kind: 'pause', ...s }));
const stepArb = fc.oneof(otherSelectArb, sourceStepArb, pauseStepArb);
const painStepArb: fc.Arbitrary<Step> = timeArb.map((tMs) => ({ kind: 'select', id: 'pain', tMs }));

// A stream always contains at least one PAIN selection, placed at a random position among other steps.
const streamArb = fc.tuple(
  fc.array(stepArb, { maxLength: 25 }),
  fc.array(painStepArb, { minLength: 1, maxLength: 3 }),
  fc.array(stepArb, { maxLength: 25 }),
).map(([before, pains, after]) => ({ before, pains, after }));

function applyStep(log: SessionLog, step: Step): SessionLog {
  switch (step.kind) {
    case 'select':
      return recordEngineEvent(log, { kind: 'selection', id: step.id, tMs: step.tMs } as EngineEvent);
    case 'source':
      return setInputSource(log, step.source, step.tMs);
    case 'pause':
      return recordEngineEvent(log, { kind: 'pause-start', reason: step.reason, tMs: step.tMs });
  }
}

function isPainEntry(entry: LogEntry): boolean {
  return entry.kind === 'selection' && entry.about === 'pain';
}

describe('PAIN-1a: PAIN records no score (Property 25)', () => {
  it('PAIN-1a every PAIN selection is logged as exactly { tMs, kind: selection, about: pain, demo }, demo marked as the source says', () => {
    fc.assert(
      fc.property(streamArb, ({ before, pains, after }) => {
        let log: SessionLog = emptyLog();
        const steps: Step[] = [...before, ...pains, ...after];
        const painSteps = new Set<Step>(pains);
        for (const step of steps) {
          const sourceBefore = log.source;
          log = applyStep(log, step);
          if (step.kind === 'select' && painSteps.has(step)) {
            const last = log.entries[log.entries.length - 1];
            expect(last).toEqual({
              tMs: step.tMs,
              kind: 'selection',
              about: 'pain',
              demo: sourceBefore !== null,
            });
          }
        }
      }),
      RUNS,
    );
  });

  it('PAIN-1a no entry in any stream holds a pain score: every entry has only the four keys and no numeric field besides tMs', () => {
    fc.assert(
      fc.property(streamArb, ({ before, pains, after }) => {
        let log: SessionLog = emptyLog();
        for (const step of [...before, ...pains, ...after]) log = applyStep(log, step);
        for (const entry of log.entries) {
          expect(Object.keys(entry).sort()).toEqual(LOG_KEYS);
          const numericFields = Object.entries(entry).filter(([key, value]) => key !== 'tMs' && typeof value === 'number');
          expect(numericFields).toEqual([]);
        }
        // Every PAIN entry is an ordinary selection. No pain-score kind exists in the log.
        for (const entry of log.entries.filter(isPainEntry)) {
          expect(entry.kind).toBe('selection');
        }
      }),
      RUNS,
    );
  });

  it('PAIN-1a regression: a PAIN selection with a pain-like score in the input stores no score field', () => {
    // Shrunk-style fixed case: an event that carries a 0-10 score next to PAIN. The score must not reach the log.
    const event = { kind: 'selection', id: 'pain', tMs: 4200, score: 7 } as EngineEvent;
    const log = recordEngineEvent(emptyLog(), event);
    expect(log.entries).toEqual([{ tMs: 4200, kind: 'selection', about: 'pain', demo: false }]);
    expect(Object.keys(log.entries[0]!)).not.toContain('score');
  });
});
