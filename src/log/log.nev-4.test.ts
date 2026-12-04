// Feature: first-slice, Property 29: NEV-4a — the log stores no frame, pose, landmark or pain score
//
// Requirements 15.1 and 15.5 (NEV-4, log part). fast-check runs 200 times and prints the seed on failure (tech.md).
// Pure: no DOM, no clock. The source scan reads src/ as raw text with import.meta.glob (Vite, typed by "vite/client").
// Test files are left out of the scan, because log.test.ts passes a pose on purpose to show that it is dropped.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { EngineEvent, PauseReason, UrgentId } from '../selection/types.ts';
import {
  emptyLog,
  record,
  recordEngineEvent,
  setInputSource,
  type InputSource,
  type LogInput,
  type SessionLog,
} from './log.ts';

const RUNS = { numRuns: 200 };
const ALLOWED_KEYS = ['about', 'demo', 'kind', 'tMs'];

const PAUSE_REASONS: PauseReason[] = [
  'paused-for-care', 'no-input', 'face-out-of-view', 'head-below-range',
  'screen-hidden', 'screen-too-narrow', 'head-held-rolled',
];
const URGENT: UrgentId[] = ['call', 'cant-breathe'];

const timeArb = fc.integer({ min: 0, max: 86_400_000 });
const urgentArb = fc.constantFrom(...URGENT);
const reasonArb = fc.constantFrom(...PAUSE_REASONS);
const sourceArb = fc.constantFrom<InputSource | null>('mouse', 'demo', null);

// Extra fields a camera or pain source might attach to an event. Some names are the forbidden kinds; others are
// arbitrary keys, and fc.anything() supplies values of every shape, including objects, arrays and typed buffers.
const forbiddenKeyArb = fc.constantFrom(
  'pose', 'landmarks', 'landmark', 'frame', 'frameData', 'pixels', 'image', 'score', 'painScore',
  'yawDeg', 'pitchDeg', 'rollDeg', 'matrix', 'facialTransformationMatrix',
);
const extrasArb = fc.oneof(
  fc.dictionary(forbiddenKeyArb, fc.anything(), { maxKeys: 5 }),
  fc.dictionary(fc.string(), fc.anything(), { maxKeys: 5 }),
);

const baseEventArb: fc.Arbitrary<EngineEvent> = fc.oneof(
  fc.record({ kind: fc.constant('selection' as const), id: fc.constantFrom('yes', 'no', 'pain', 'call', 'cant-breathe'), tMs: timeArb }),
  fc.record({ kind: fc.constant('confirm-open' as const), urgent: urgentArb, tMs: timeArb }),
  fc.record({ kind: fc.constant('confirm-close' as const), urgent: urgentArb, confirmed: fc.boolean(), tMs: timeArb }),
  fc.record({ kind: fc.constant('unconfirmed' as const), urgent: urgentArb, selectedMs: timeArb }),
  fc.record({ kind: fc.constant('notice-cleared' as const), urgent: urgentArb, selectedMs: timeArb, tMs: timeArb }),
  fc.record({ kind: fc.constant('alert-start' as const), urgent: urgentArb, tMs: timeArb }),
  fc.record({ kind: fc.constant('alert-repeat' as const), urgent: urgentArb, tMs: timeArb }),
  fc.record({ kind: fc.constant('alert-ack' as const), urgent: urgentArb, startedMs: timeArb, tMs: timeArb }),
  fc.record({ kind: fc.constant('speak' as const), textKey: fc.string({ maxLength: 12 }), tMs: timeArb }),
  fc.record({ kind: fc.constant('spelling' as const), text: fc.string({ maxLength: 12 }), tMs: timeArb }),
  fc.record({ kind: fc.constant('pause-start' as const), reason: reasonArb, tMs: timeArb }),
  fc.record({ kind: fc.constant('pause-end' as const), reason: reasonArb, tMs: timeArb }),
) as fc.Arbitrary<EngineEvent>;

/** Adds the extra fields to an event. The event's own fields win on a name clash, as they would in a real event. */
const noisyEventArb: fc.Arbitrary<EngineEvent> = fc
  .tuple(baseEventArb, extrasArb)
  .map(([event, extras]) => ({ ...extras, ...event }) as EngineEvent);

function expectOnlyAllowedKeys(log: SessionLog, from: number): void {
  for (const entry of log.entries.slice(from)) {
    expect(Object.keys(entry).sort()).toEqual(ALLOWED_KEYS);
    expect(typeof entry.tMs).toBe('number');
    expect(typeof entry.kind).toBe('string');
    expect(typeof entry.about).toBe('string');
    expect(typeof entry.demo).toBe('boolean');
  }
}

describe('Session_Log stores no frame, pose, landmark or score (NEV-4)', () => {
  it('NEV-4a every entry made from a log input with extra pose, landmark, frame or score fields has exactly tMs, kind, about and demo', () => {
    fc.assert(
      fc.property(sourceArb, timeArb, extrasArb, fc.constantFrom('selection', 'alert-start', 'pause-start'), (source, tMs, extras, kind) => {
        const start = setInputSource(emptyLog(), source, 0);
        const noisy = { ...extras, tMs, kind, about: 'yes' } as LogInput;
        const log = record(start, noisy);
        expectOnlyAllowedKeys(log, start.entries.length);
        expect(log.entries[log.entries.length - 1]).toEqual({
          tMs,
          kind,
          about: 'yes',
          demo: source !== null,
        });
      }),
      RUNS,
    );
  });

  it('NEV-4b every entry made from an engine event with extra pose, landmark, frame or score fields has exactly tMs, kind, about and demo', () => {
    fc.assert(
      fc.property(sourceArb, fc.array(noisyEventArb, { maxLength: 30 }), (source, events) => {
        const start = setInputSource(emptyLog(), source, 0);
        const log = events.reduce(recordEngineEvent, start);
        expectOnlyAllowedKeys(log, start.entries.length);
      }),
      RUNS,
    );
  });

  it('NEV-4c the Demo mark and input-source entries carry no extra field either', () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(sourceArb, timeArb), { maxLength: 20 }), (switches) => {
        const log = switches.reduce((acc, [source, tMs]) => setInputSource(acc, source, tMs), emptyLog());
        expectOnlyAllowedKeys(log, 0);
      }),
      RUNS,
    );
  });
});

// Source scan (NEV-4a). A log call is a call to one of the log's exported functions in a non-test file that imports the
// log. The scan takes the whole argument list of each call, by balancing parentheses, and flags any call whose
// arguments name a pose, landmark, frame or score.
const LOG_CALL = /\b(record|recordEngineEvent|setInputSource|inputForEngineEvent)\s*\(/g;
const IMPORTS_LOG = /from\s+['"][^'"]*\/log\/log(\.ts)?['"]|from\s+['"]\.\/log(\.ts)?['"]/;
const FORBIDDEN_ARG = /pose|landmark|frame|score/i;

/** Returns the text of every call to a log function in `source` whose arguments name a forbidden kind. */
function forbiddenLogCalls(source: string): string[] {
  if (!IMPORTS_LOG.test(source)) return [];
  const flagged: string[] = [];
  for (const match of source.matchAll(LOG_CALL)) {
    const argsStart = (match.index ?? 0) + match[0].length;
    let depth = 1;
    let i = argsStart;
    while (i < source.length && depth > 0) {
      const ch = source[i];
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      i++;
    }
    const args = source.slice(argsStart, i - 1);
    if (FORBIDDEN_ARG.test(args)) flagged.push(`${match[1]}(${args})`);
  }
  return flagged;
}

const sourceFiles: Record<string, string> = import.meta.glob('../**/*.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
});

describe('NEV-4a source scan: no log call passes a pose, landmark, frame or score', () => {
  it('NEV-4a the scanner flags a log call that passes a pose, including a nested one, and passes a clean call', () => {
    expect(forbiddenLogCalls("import { record } from './log.ts';\nrecord(log, { tMs: 1, pose });")).toHaveLength(1);
    expect(forbiddenLogCalls("import { record } from './log.ts';\nrecord(log, make(frame));")).toHaveLength(1);
    expect(forbiddenLogCalls("import { record } from './log.ts';\nrecord(log, { tMs: 1, kind: 'level', about: '2' });")).toEqual([]);
    expect(forbiddenLogCalls("record(log, { pose });")).toEqual([]);   // no import of the log, so not a log call
  });

  it('NEV-4a no non-test file in src/ outside the log passes a pose, landmark, frame or score to a log call', () => {
    const scanned = Object.entries(sourceFiles).filter(
      ([path]) => !path.endsWith('.test.ts') && path !== '../log/log.ts',
    );
    expect(scanned.length).toBeGreaterThan(0);
    const flagged = scanned.flatMap(([path, text]) => forbiddenLogCalls(text).map((call) => `${path}: ${call}`));
    expect(flagged).toEqual([]);
  });
});
