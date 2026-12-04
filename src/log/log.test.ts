// Session_Log tests (task 9.1; Requirements 8.10, 10.9, 11.10, 11.12, 15.1 to 15.5). Names carry SAF-8, SAF-10 or ALR-3.
// fast-check runs 200 times per property and prints the seed on failure (tech.md). Pure: no DOM, no clock.
// Imports only selection/ types and the log itself, so the test stays inside the one-way chain.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { EngineEvent, PauseReason, UrgentId } from '../selection/types.ts';
import {
  emptyLog,
  entriesOfKind,
  inputForEngineEvent,
  record,
  recordEngineEvent,
  setInputSource,
  type InputSource,
  type LogInput,
  type SessionLog,
} from './log.ts';

const RUNS = { numRuns: 200 };

const PAUSE_REASONS: PauseReason[] = [
  'paused-for-care', 'no-input', 'face-out-of-view', 'head-below-range',
  'screen-hidden', 'screen-too-narrow', 'head-held-rolled',
];
const URGENT: UrgentId[] = ['call', 'cant-breathe'];

const timeArb = fc.integer({ min: 0, max: 86_400_000 });
const reasonArb = fc.constantFrom(...PAUSE_REASONS);
const urgentArb = fc.constantFrom(...URGENT);
const sourceArb = fc.constantFrom<InputSource | null>('mouse', 'demo', null);

describe('Session_Log, pauses (SAF-8)', () => {
  it('SAF-8a every pause start and end is logged with its reason and time, screen hidden included', () => {
    fc.assert(
      fc.property(reasonArb, timeArb, timeArb, (reason, startMs, endMs) => {
        let log: SessionLog = emptyLog();
        log = recordEngineEvent(log, { kind: 'pause-start', reason, tMs: startMs });
        log = recordEngineEvent(log, { kind: 'pause-end', reason, tMs: endMs });
        expect(log.entries).toEqual([
          { tMs: startMs, kind: 'pause-start', about: reason, demo: false },
          { tMs: endMs, kind: 'pause-end', about: reason, demo: false },
        ]);
      }),
      RUNS,
    );
  });

  it('SAF-8b an entry holds exactly tMs, kind, about and demo, and extra fields on an event are dropped', () => {
    const noisy = { tMs: 5, kind: 'selection', about: 'yes', pose: { yawDeg: 1, pitchDeg: 2, rollDeg: 3 }, score: 7 };
    const log = record(emptyLog(), noisy as LogInput);
    expect(Object.keys(log.entries[0]!).sort()).toEqual(['about', 'demo', 'kind', 'tMs']);
    expect(log.entries[0]).toEqual({ tMs: 5, kind: 'selection', about: 'yes', demo: false });
  });

  it('SAF-8c recording returns a new log and leaves the log it was given unchanged', () => {
    const before = record(emptyLog(), { tMs: 1, kind: 'level', about: '2' });
    const after = record(before, { tMs: 2, kind: 'level', about: '3' });
    expect(before.entries).toHaveLength(1);
    expect(after.entries).toHaveLength(2);
  });
});

describe('Session_Log, demo mark (SAF-10)', () => {
  it('SAF-10a while a source is on, every new entry is marked Demo, and entries made with no source are not', () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ source: sourceArb, tMs: timeArb }), { maxLength: 20 }),
        fc.array(fc.record({ tMs: timeArb, urgent: urgentArb }), { maxLength: 20 }),
        (switches, events) => {
          let log = emptyLog();
          for (const s of switches) log = setInputSource(log, s.source, s.tMs);
          for (const e of events) {
            const before = log.entries.length;
            log = record(log, { tMs: e.tMs, kind: 'alert-start', about: e.urgent });
            const added = log.entries[before]!;
            expect(added.demo).toBe(log.source !== null);
          }
        },
      ),
      RUNS,
    );
  });

  it('SAF-10b turning a source on and off is logged, and the off entry is still marked Demo', () => {
    let log = setInputSource(emptyLog(), 'mouse', 10);
    log = setInputSource(log, null, 20);
    expect(log.entries).toEqual([
      { tMs: 10, kind: 'input-source', about: 'mouse-on', demo: true },
      { tMs: 20, kind: 'input-source', about: 'mouse-off', demo: true },
    ]);
  });

  it('SAF-10c setting the source it already has records nothing', () => {
    const log = setInputSource(emptyLog(), 'demo', 1);
    expect(setInputSource(log, 'demo', 2)).toBe(log);
  });
});

describe('Session_Log, alerts and urgent selections (ALR-3)', () => {
  it('ALR-3a an alert start, each repeat and each acknowledgement is logged with its urgent target and time', () => {
    fc.assert(
      fc.property(urgentArb, timeArb, timeArb, timeArb, (urgent, startMs, repeatMs, ackMs) => {
        const events: EngineEvent[] = [
          { kind: 'alert-start', urgent, tMs: startMs },
          { kind: 'alert-repeat', urgent, tMs: repeatMs },
          { kind: 'alert-ack', urgent, startedMs: startMs, tMs: ackMs },
        ];
        const log = events.reduce(recordEngineEvent, emptyLog());
        expect(log.entries.map((e) => [e.kind, e.about, e.tMs])).toEqual([
          ['alert-start', urgent, startMs],
          ['alert-repeat', urgent, repeatMs],
          ['alert-ack', urgent, ackMs],
        ]);
      }),
      RUNS,
    );
  });

  it('ALR-3b a confirm that closes without its confirm is logged as not confirmed, and a confirmed close adds no entry', () => {
    const notConfirmed = recordEngineEvent(emptyLog(), {
      kind: 'confirm-close', urgent: 'call', confirmed: false, tMs: 100,
    });
    expect(entriesOfKind(notConfirmed, 'not-confirmed')).toEqual([
      { tMs: 100, kind: 'not-confirmed', about: 'call', demo: false },
    ]);
    const confirmed = recordEngineEvent(emptyLog(), {
      kind: 'confirm-close', urgent: 'cant-breathe', confirmed: true, tMs: 100,
    });
    expect(confirmed.entries).toEqual([]);
  });

  it('ALR-3c an urgent selection is logged as urgent, and an ordinary selection as a selection', () => {
    expect(inputForEngineEvent({ kind: 'selection', id: 'cant-breathe', tMs: 3 })).toEqual({
      tMs: 3, kind: 'urgent', about: 'cant-breathe',
    });
    expect(inputForEngineEvent({ kind: 'selection', id: 'pain', tMs: 3 })).toEqual({
      tMs: 3, kind: 'selection', about: 'pain',
    });
  });

  it('ALR-3d events that the log does not record add no entry', () => {
    const log = emptyLog();
    const unlogged: EngineEvent[] = [
      { kind: 'confirm-open', urgent: 'call', tMs: 1 },
      { kind: 'unconfirmed', urgent: 'call', selectedMs: 1 },
      { kind: 'speak', textKey: 'yes', tMs: 1 },
      { kind: 'spelling', text: 'A', tMs: 1 },
    ];
    expect(unlogged.reduce(recordEngineEvent, log).entries).toEqual([]);
  });
});
