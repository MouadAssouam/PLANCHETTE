// Property and unit tests for Bedside Log persistence, 24h expiry, and SAF-10 handover filtering (Spec 3, Req 5).
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  deserializeLog,
  emptyLog,
  formatHandover,
  handoverEntries,
  MAX_LOG_AGE_MS,
  pruneExpired,
  record,
  serializeLog,
  setInputSource,
  type LogKind,
  type SessionLog,
} from './log.ts';
import { BEDSIDE_LOG_STORAGE_KEY, createBedsideLogStore, type StorageLike } from './storage.dom.ts';

const ALL_KINDS: readonly LogKind[] = [
  'selection', 'spelled', 'pain', 'pain-recheck', 'pain-kind',
  'ask-question', 'ask-answer', 'orientation', 'alert-start', 'alert-ack',
  'not-confirmed', 'pause-start', 'pause-end', 'care-on', 'care-off',
];

function fakeStorage(): StorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
  };
}

describe('SAF-10: printed handover excludes every Demo entry, and 24-hour expiry drops stale entries', () => {
  it('SAF-10 property: across arbitrary mixed demo and patient logs, handoverEntries and formatHandover contain zero demo entries', () => {
    const stepArb = fc.record({
      demo: fc.boolean(),
      kind: fc.constantFrom<LogKind>(...ALL_KINDS),
      about: fc.string({ unit: 'binary', minLength: 1, maxLength: 30 }),
      tMs: fc.integer({ min: 0, max: 200_000_000 }),
    });

    fc.assert(
      fc.property(fc.array(stepArb, { maxLength: 40 }), (steps) => {
        let log: SessionLog = emptyLog();
        for (const s of steps) {
          log = setInputSource(log, s.demo ? 'mouse' : null, s.tMs);
          log = record(log, { tMs: s.tMs, kind: s.kind, about: s.about });
        }
        const real = handoverEntries(log);
        expect(real.every((e) => !e.demo)).toBe(true);
        const expectedRealCount = log.entries.filter((e) => !e.demo).length;
        expect(real).toHaveLength(expectedRealCount);

        const report = formatHandover(log, 0);
        // Every handover line comes from a non-demo entry; routine pause-starts are collapsed into briefPauseCount.
        const realPauseStarts = real.filter((e) => e.kind === 'pause-start').length;
        expect(report.briefPauseCount).toBe(realPauseStarts);
      }),
      { numRuns: 200 },
    );
  });

  it('24-hour expiry property: pruneExpired and deserializeLog keep only entries within MAX_LOG_AGE_MS and strip unknown fields', () => {
    const nowMs = 500_000_000;
    const ageArb = fc.integer({ min: 0, max: MAX_LOG_AGE_MS * 2 });

    fc.assert(
      fc.property(fc.array(ageArb, { maxLength: 30 }), (ages) => {
        let log = emptyLog();
        for (const age of ages) {
          log = record(log, { tMs: nowMs - age, kind: 'pain', about: '7/10, chest' });
        }
        const pruned = pruneExpired(log, nowMs);
        expect(pruned.entries.every((e) => nowMs - e.tMs <= MAX_LOG_AGE_MS)).toBe(true);
        expect(pruned.entries).toHaveLength(ages.filter((a) => a <= MAX_LOG_AGE_MS).length);

        const restored = deserializeLog(serializeLog(log), nowMs);
        expect(restored).toEqual(pruned.entries);
      }),
      { numRuns: 200 },
    );
  });

  it('Bedside_Log_Store persists to localStorage, flags prior patient entries on reload, purges expired, and clears cleanly', () => {
    const backing = fakeStorage();
    const store = createBedsideLogStore(backing);
    const now = 1_000_000_000;

    let log = emptyLog();
    log = record(log, { tMs: now - MAX_LOG_AGE_MS - 1000, kind: 'selection', about: 'yes' }); // expired
    log = record(log, { tMs: now - 5000, kind: 'pain', about: '7/10, chest' });               // fresh patient
    log = setInputSource(log, 'mouse', now - 2000);
    log = record(log, { tMs: now - 1000, kind: 'selection', about: 'no' });                   // demo
    store.save(log, now);

    expect(backing.map.has(BEDSIDE_LOG_STORAGE_KEY)).toBe(true);
    const loaded = store.load(now);
    // Expired entry was dropped; fresh patient + demo entries survive.
    expect(loaded.some((e) => e.about === 'yes')).toBe(false);
    expect(loaded.some((e) => e.kind === 'pain' && e.about === '7/10, chest' && !e.demo)).toBe(true);
    expect(store.hasPriorPatientEntries(loaded)).toBe(true);

    store.clear();
    expect(backing.map.has(BEDSIDE_LOG_STORAGE_KEY)).toBe(false);
    expect(store.load(now)).toEqual([]);
  });
});
