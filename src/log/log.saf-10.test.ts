// Feature: first-slice, Property 12: SAF-10a — the demo banner shows and demo entries are marked (log part, task 10.6).
// Over random streams of input-source switches, engine events and raw entries, every entry appended while mouse
// mode or the demo pointer is on has demo === true. fast-check runs 200 times and prints the seed on failure.
// Requirements 15.4, 25.3. Names start with SAF-10. Pure: no DOM, no clock.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { TARGET_IDS } from '../copy/index.ts';
import type { EngineEvent, PauseReason, UrgentId } from '../selection/types.ts';
import {
  emptyLog, record, recordEngineEvent, setInputSource, type InputSource, type LogInput, type LogKind, type SessionLog,
} from './log.ts';

const RUNS = { numRuns: 200 };

const PAUSE_REASONS: readonly PauseReason[] = [
  'paused-for-care', 'no-input', 'face-out-of-view', 'head-below-range',
  'screen-hidden', 'screen-too-narrow', 'head-held-rolled',
];
const URGENT: readonly UrgentId[] = ['call', 'cant-breathe'];
const LOG_KINDS: readonly LogKind[] = [
  'selection', 'urgent', 'not-confirmed', 'alert-start', 'alert-repeat', 'alert-ack', 'pause-start', 'pause-end',
  'care-on', 'care-off', 'level', 'skin', 'input-source', 'test-sound', 'wake-lock-refused', 'notice-cleared',
];

const tArb = fc.integer({ min: 0, max: 86_400_000 });
const urgentArb = fc.constantFrom(...URGENT);
const reasonArb = fc.constantFrom(...PAUSE_REASONS);

const eventArb: fc.Arbitrary<EngineEvent> = fc.oneof(
  fc.record({ kind: fc.constant('selection' as const), id: fc.constantFrom(...TARGET_IDS), tMs: tArb }),
  fc.record({ kind: fc.constant('confirm-open' as const), urgent: urgentArb, tMs: tArb }),
  fc.record({ kind: fc.constant('confirm-close' as const), urgent: urgentArb, confirmed: fc.boolean(), tMs: tArb }),
  fc.record({ kind: fc.constant('unconfirmed' as const), urgent: urgentArb, selectedMs: tArb }),
  fc.record({ kind: fc.constant('notice-cleared' as const), urgent: urgentArb, selectedMs: tArb, tMs: tArb }),
  fc.record({ kind: fc.constant('alert-start' as const), urgent: urgentArb, tMs: tArb }),
  fc.record({ kind: fc.constant('alert-repeat' as const), urgent: urgentArb, tMs: tArb }),
  fc.record({ kind: fc.constant('alert-ack' as const), urgent: urgentArb, startedMs: tArb, tMs: tArb }),
  fc.record({ kind: fc.constant('speak' as const), textKey: fc.string({ maxLength: 12 }), tMs: tArb }),
  fc.record({ kind: fc.constant('spelling' as const), text: fc.string({ maxLength: 20 }), tMs: tArb }),
  fc.record({ kind: fc.constant('pause-start' as const), reason: reasonArb, tMs: tArb }),
  fc.record({ kind: fc.constant('pause-end' as const), reason: reasonArb, tMs: tArb }),
) as fc.Arbitrary<EngineEvent>;

const rawInputArb: fc.Arbitrary<LogInput> = fc.record({
  tMs: tArb,
  kind: fc.constantFrom(...LOG_KINDS),
  about: fc.string({ maxLength: 12 }),
});

type Step =
  | { readonly op: 'source'; readonly source: InputSource | null; readonly tMs: number }
  | { readonly op: 'event'; readonly event: EngineEvent }
  | { readonly op: 'raw'; readonly input: LogInput };

const sourceArb = fc.constantFrom<InputSource | null>('mouse', 'demo', null);

const sourceStepArb: fc.Arbitrary<Step> = fc.record({ op: fc.constant('source' as const), source: sourceArb, tMs: tArb });
const eventStepArb: fc.Arbitrary<Step> = fc.record({ op: fc.constant('event' as const), event: eventArb });
const rawStepArb: fc.Arbitrary<Step> = fc.record({ op: fc.constant('raw' as const), input: rawInputArb });

/** Input switches are common enough that most streams spend real time with input on. */
const stepArb: fc.Arbitrary<Step> = fc.oneof(
  { weight: 1, arbitrary: sourceStepArb },
  { weight: 4, arbitrary: eventStepArb },
  { weight: 2, arbitrary: rawStepArb },
);

/** A stream that never switches an input source, so no entry should be marked Demo. */
const noInputStepArb: fc.Arbitrary<Step> = fc.oneof(
  { weight: 4, arbitrary: eventStepArb },
  { weight: 2, arbitrary: rawStepArb },
);

function apply(log: SessionLog, step: Step): SessionLog {
  switch (step.op) {
    case 'source': return setInputSource(log, step.source, step.tMs);
    case 'event': return recordEngineEvent(log, step.event);
    case 'raw': return record(log, step.input);
  }
}

describe('SAF-10a demo entries are marked while an input source is on (Requirements 15.4, 25.3)', () => {
  it('SAF-10a over streams with mouse or demo input on, every new entry has demo === true', () => {
    let checked = 0;
    let streamsWithInput = 0;
    fc.assert(
      fc.property(fc.array(stepArb, { maxLength: 60 }), sourceArb.filter((s): s is InputSource => s !== null), (steps, source) => {
        // Every stream turns mouse mode or the demo pointer on first, then runs the random steps (which may switch it off).
        let log = apply(emptyLog(), { op: 'source', source, tMs: 0 });
        let sawInput = true;
        for (const step of steps) {
          const before = log;
          const after = apply(before, step);
          const fresh = after.entries.slice(before.entries.length);
          // "Input on" covers the switch itself: turning a source off is logged while its mark is still on.
          const inputOn = before.source !== null || after.source !== null;
          if (inputOn) sawInput = true;
          for (const entry of fresh) {
            if (!inputOn) continue;
            checked += 1;
            expect(entry.demo).toBe(true);
          }
          log = after;
        }
        if (sawInput) streamsWithInput += 1;
        return true;
      }),
      RUNS,
    );
    // Not vacuous: many entries were checked, and most streams had input on at some point.
    expect(checked).toBeGreaterThan(400);
    expect(streamsWithInput).toBe(RUNS.numRuns);
  });

  it('SAF-10a control: with no input source ever on, no entry is marked Demo', () => {
    let checked = 0;
    fc.assert(
      fc.property(fc.array(noInputStepArb, { maxLength: 60 }), (steps) => {
        const log = steps.reduce(apply, emptyLog());
        for (const entry of log.entries) {
          checked += 1;
          expect(entry.demo).toBe(false);
        }
        return true;
      }),
      RUNS,
    );
    expect(checked).toBeGreaterThan(500);
  });
});
