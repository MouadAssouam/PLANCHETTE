// Feature: first-slice, Property 27: NEV-2a — the patient's spelled text is carried unchanged
// **Validates: Requirements 13.12, 13.13, 14.6**
//
// NEV-2 (safety.md): the system never filters, corrects or completes what the patient spells. This is the Message_Strip
// part: the strip's text, as the model holds and shows it, equals the typed string. The keys go through the real
// selection engine (src/selection/spelling-typing.ts), and the SPEAK event's text feeds the strip reducer.
// fast-check runs 200 times and prints the seed on failure.
//
// Two inputs. Typed text (A to Z and SPACE, with DELETE used on junk typed first) goes through the whole model, so
// stripView lays it out. Full Unicode (fc.string with unit 'binary') starts from a Spelling_Line that already holds it:
// stripView refuses characters it has never measured (text-fit.ts, by design), and the engine can never put them
// there, so for that input the check stops at the strip's stored text.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { keysForText, typeKeys, type SpellingKey } from '../selection/spelling-typing.ts';
import { EMPTY_STRIP, showSentence, stripView } from './model.ts';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

const letterArb = fc.constantFrom(...LETTERS.split(''));
// A to Z and SPACE, with at least one letter: a SPEAK with no letter speaks nothing (14.5), so that case is not here.
const typedArb: fc.Arbitrary<string> = fc
  .array(fc.constantFrom(...(LETTERS + ' ').split('')), { minLength: 1, maxLength: 16 })
  .map((chars) => chars.join(''))
  .filter((text) => /[A-Z]/.test(text));

// Junk typed and then removed with DELETE, so DELETE is exercised before the text is spelled.
const junkArb = fc.array(letterArb, { maxLength: 3 });

const binaryArb: fc.Arbitrary<string> = fc
  .tuple(fc.string({ unit: 'binary', maxLength: 8 }), letterArb, fc.string({ unit: 'binary', maxLength: 8 }))
  .map(([before, letter, after]) => before + letter + after);

function typedKeys(text: string, junk: readonly string[]): SpellingKey[] {
  return [
    ...junk.map((letter): SpellingKey => ({ kind: 'letter', letter })),
    ...junk.map((): SpellingKey => ({ kind: 'delete' })),
    ...keysForText(text),
    { kind: 'speak' },
  ];
}

// The text of the one SPEAK event the engine emitted, and the time it came at.
function spokenText(events: ReturnType<typeof typeKeys>['events']): { textKey: string; tMs: number } | null {
  const speak = events.filter((e) => e.kind === 'speak');
  if (speak.length !== 1) return null;
  const only = speak[0]!;
  return { textKey: only.textKey, tMs: only.tMs };
}

describe('NEV-2a the Message_Strip carries spelled text unchanged', () => {
  it('NEV-2 property: typed text reaches the strip, laid out by the model, byte for byte', () => {
    fc.assert(
      fc.property(typedArb, junkArb, (text, junk) => {
        const { events } = typeKeys(typedKeys(text, junk));
        const spoken = spokenText(events);
        expect(spoken).not.toBeNull();
        const strip = showSentence(spoken!.textKey, spoken!.tMs);
        expect(stripView(strip, spoken!.tMs, true, 160).text).toBe(text);
      }),
      { numRuns: 200 },
    );
  });

  it('NEV-2 property: full Unicode text in the Spelling_Line reaches the stored strip text unchanged', () => {
    fc.assert(
      fc.property(binaryArb, (text) => {
        const { events } = typeKeys([{ kind: 'speak' }], text);
        const spoken = spokenText(events);
        expect(spoken).not.toBeNull();
        expect(showSentence(spoken!.textKey, spoken!.tMs).text).toBe(text);
      }),
      { numRuns: 200 },
    );
  });

  it('NEV-2 non-vacuity: most runs speak a typed text, and a text with a DELETE and a space gets through', () => {
    const samples = fc.sample(fc.tuple(typedArb, junkArb), { numRuns: 200, seed: 20261127 });
    let spokenRuns = 0;
    let withSpaceAndDelete = 0;
    for (const [text, junk] of samples) {
      const spoken = spokenText(typeKeys(typedKeys(text, junk)).events);
      if (spoken !== null && spoken.textKey === text) spokenRuns += 1;
      if (junk.length > 0 && text.includes(' ')) withSpaceAndDelete += 1;
    }
    expect(spokenRuns).toBe(200);
    expect(withSpaceAndDelete).toBeGreaterThan(20);
  });

});

describe('NEV-2a the strip starts empty and only a SPEAK changes it', () => {
  it('NEV-2 example: typing without SPEAK leaves the strip empty', () => {
    const { events } = typeKeys(keysForText('HI'));
    expect(spokenText(events)).toBeNull();
    expect(stripView(EMPTY_STRIP, 0, true, 160).text).toBe('');
  });
});
