// Feature: first-slice, Property 27: NEV-2a — the patient's spelled text is carried unchanged
// **Validates: Requirements 13.12, 13.13, 14.6**
//
// NEV-2 (safety.md): the Session_Log holds spelled text exactly as the Spelling_Line held it when SPEAK was selected
// (Requirement 14.4 and 14.6). This is the log part. Keys go through the real selection engine
// (src/selection/spelling-typing.ts); its events go through the log (src/log/log.ts) with the Demo_Session on or off.
// With the flag on, every entry carries the Demo mark, and no entry has "Demo." in front of the text (13.13).
// fast-check runs 200 times and prints the seed on failure.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DEMO_SPOKEN_WORD } from '../copy/index.ts';
import { keysForText, typeKeys, type SpellingKey } from '../selection/spelling-typing.ts';
import { emptyLog, entriesOfKind, recordEngineEvent, setInputSource, type SessionLog } from './log.ts';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

const typedArb: fc.Arbitrary<string> = fc
  .array(fc.constantFrom(...(LETTERS + ' ').split('')), { minLength: 1, maxLength: 16 })
  .map((chars) => chars.join(''))
  .filter((text) => /[A-Z]/.test(text));

const binaryArb: fc.Arbitrary<string> = fc
  .tuple(
    fc.string({ unit: 'binary', maxLength: 8 }),
    fc.constantFrom(...LETTERS.split('')),
    fc.string({ unit: 'binary', maxLength: 8 }),
  )
  .map(([before, letter, after]) => before + letter + after);

// Runs the keys through the engine and records every event in a fresh log with the Demo_Session flag set as asked.
function logFor(keys: readonly SpellingKey[], startText: string, demo: boolean): SessionLog {
  const { events } = typeKeys(keys, startText);
  let log = emptyLog();
  if (demo) log = setInputSource(log, 'demo', 0);
  for (const event of events) log = recordEngineEvent(log, event);
  return log;
}

function expectSpelledEntry(log: SessionLog, text: string, demo: boolean): void {
  const spelled = entriesOfKind(log, 'spelled');
  expect(spelled.map((e) => e.about)).toEqual([text]);
  expect(log.entries.some((e) => e.about === DEMO_SPOKEN_WORD)).toBe(false);
  if (demo) {
    expect(spelled[0]!.demo).toBe(true);
  } else {
    expect(spelled[0]!.demo).toBe(false);
  }
}

describe('NEV-2a the Session_Log holds spelled text unchanged', () => {
  it('NEV-2a regression (seed 1054041381, shrunk to the text "A" with the Demo_Session off): SPEAK logs "A"', () => {
    expectSpelledEntry(logFor([{ kind: 'letter', letter: 'A' }, { kind: 'speak' }], '', false), 'A', false);
  });

  it('NEV-2a regression (seed 378122012, shrunk to the text "A" with the Demo_Session off, full Unicode path): logs "A"', () => {
    expectSpelledEntry(logFor([{ kind: 'speak' }], 'A', false), 'A', false);
  });

  it('NEV-2 property: typed text is logged exactly, with the Demo mark on or off and no "Demo." in front', () => {
    fc.assert(
      fc.property(typedArb, fc.boolean(), (text, demo) => {
        expectSpelledEntry(logFor([...keysForText(text), { kind: 'speak' }], '', demo), text, demo);
      }),
      { numRuns: 200 },
    );
  });

  it('NEV-2 property: full Unicode text in the Spelling_Line is logged exactly, with the Demo mark on or off', () => {
    fc.assert(
      fc.property(binaryArb, fc.boolean(), (text, demo) => {
        expectSpelledEntry(logFor([{ kind: 'speak' }], text, demo), text, demo);
      }),
      { numRuns: 200 },
    );
  });

  it('NEV-2 non-vacuity: every sampled run logs one spelled entry, and some runs are Demo_Sessions', () => {
    const samples = fc.sample(fc.tuple(typedArb, fc.boolean()), { numRuns: 200, seed: 20261127 });
    let logged = 0;
    let demoRuns = 0;
    for (const [text, demo] of samples) {
      const log = logFor([...keysForText(text), { kind: 'speak' }], '', demo);
      if (entriesOfKind(log, 'spelled').length === 1) logged += 1;
      if (demo) demoRuns += 1;
    }
    expect(logged).toBe(200);
    expect(demoRuns).toBeGreaterThan(60);
  });
});
