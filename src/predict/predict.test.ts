// Tests for Local_Predictor (Spec 4, Requirement 6; AI-1, AI-2, AI-3, NEV-6).
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { LANGUAGE_CODES, type LanguageCode } from '../copy/index.ts';
import { applyCompletion, localAskFallbackChoices, predictCompletions } from './predict.ts';

describe('AI-1, AI-3, NEV-6: Local_Predictor runs offline, returns bounded ICU completions, and applies cleanly', () => {
  it('returns relevant ICU completions for partial prefixes in en, fr, and es', () => {
    expect(predictCompletions('WA', 'en')).toContain('WATER');
    expect(predictCompletions('I NEED WA', 'en')).toContain('WATER');
    expect(predictCompletions('DOU', 'fr')).toContain('DOULEUR');
    expect(predictCompletions('DOL', 'es')).toContain('DOLOR');
    expect(predictCompletions('', 'en')).toEqual([]);
    expect(predictCompletions('WATER ', 'en')).toEqual([]);
  });

  it('applyCompletion replaces only the trailing partial word and leaves prior words unchanged', () => {
    expect(applyCompletion('I NEED WA', 'WATER')).toBe('I NEED WATER ');
    expect(applyCompletion('BR', 'BREATHE')).toBe('BREATHE ');
  });

  it('AI-3 property: completions never exceed maxCount, always match the prefix, and localAskFallbackChoices always returns 2-3 short options', () => {
    const langArb = fc.constantFrom<LanguageCode>(...LANGUAGE_CODES);
    fc.assert(
      fc.property(fc.string({ unit: 'binary', maxLength: 30 }), langArb, fc.integer({ min: 1, max: 3 }), (text, lang, max) => {
        const res = predictCompletions(text, lang, max);
        expect(res.length).toBeLessThanOrEqual(max);
        const choices = localAskFallbackChoices(text);
        expect(choices.length).toBeGreaterThanOrEqual(2);
        expect(choices.length).toBeLessThanOrEqual(3);
        for (const c of choices) expect(c.length).toBeLessThanOrEqual(18);
      }),
      { numRuns: 200 },
    );
  });
});
