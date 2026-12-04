// Feature: first-slice, Property 27: NEV-2a — the patient's spelled text is carried unchanged
// **Validates: Requirements 13.12, 13.13, 14.6**
//
// NEV-2 (safety.md): the speech queue speaks spelled text exactly as the Spelling_Line holds it. This is the Speech_Output
// part. Keys go through the real selection engine (src/selection/spelling-typing.ts); the SPEAK event then goes through
// the speech queue (src/speech/speech.ts) with the Demo_Session flag on or off. With the flag on, a separate "Demo."
// item comes first and the text item is still the input. fast-check runs 200 times and prints the seed on failure.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DEMO_SPOKEN_WORD } from '../copy/index.ts';
import { keysForText, typeKeys, type SpellingKey } from '../selection/spelling-typing.ts';
import { enqueueSpeech, speechItemsForEvent, takeSpeech, type SpeechItem } from './speech.ts';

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

// Speaks every item the queue holds, in order, as the adapter would: the queue is empty when each event's items arrive.
function spokenItems(keys: readonly SpellingKey[], startText: string, demo: boolean): SpeechItem[] {
  const { events } = typeKeys(keys, startText);
  const spoken: SpeechItem[] = [];
  for (const event of events) {
    let queue = enqueueSpeech([], speechItemsForEvent(event, demo));
    for (;;) {
      const taken = takeSpeech(queue);
      if (taken.item === null) break;
      spoken.push(taken.item);
      queue = taken.rest;
    }
  }
  return spoken;
}

function expectTextItem(items: readonly SpeechItem[], text: string, demo: boolean): void {
  if (demo) {
    expect(items.map((i) => i.text)).toEqual([DEMO_SPOKEN_WORD, text]);
    expect(items[0]!.kind).toBe('demo-word');
  } else {
    expect(items.map((i) => i.text)).toEqual([text]);
  }
  expect(items[items.length - 1]!.kind).toBe('sentence');
  expect(items[items.length - 1]!.text).toBe(text);
}

describe('NEV-2a the speech queue speaks spelled text unchanged', () => {
  it('NEV-2 property: typed text is spoken exactly, with the Demo_Session flag on or off', () => {
    fc.assert(
      fc.property(typedArb, fc.boolean(), (text, demo) => {
        expectTextItem(spokenItems([...keysForText(text), { kind: 'speak' }], '', demo), text, demo);
      }),
      { numRuns: 200 },
    );
  });

  it('NEV-2 property: full Unicode text in the Spelling_Line is spoken exactly, with the flag on or off', () => {
    fc.assert(
      fc.property(binaryArb, fc.boolean(), (text, demo) => {
        expectTextItem(spokenItems([{ kind: 'speak' }], text, demo), text, demo);
      }),
      { numRuns: 200 },
    );
  });

  it('NEV-2 non-vacuity: 200 sampled runs each speak one text item, and some runs are Demo_Sessions', () => {
    const samples = fc.sample(fc.tuple(typedArb, fc.boolean()), { numRuns: 200, seed: 20261127 });
    let speakingRuns = 0;
    let demoRuns = 0;
    for (const [text, demo] of samples) {
      const items = spokenItems([...keysForText(text), { kind: 'speak' }], '', demo);
      if (items.some((i) => i.kind === 'sentence' && i.text === text)) speakingRuns += 1;
      if (demo) demoRuns += 1;
    }
    expect(speakingRuns).toBe(200);
    expect(demoRuns).toBeGreaterThan(60);
  });
});
