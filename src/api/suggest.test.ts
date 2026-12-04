// Tests for Name_Stripper and /api/suggest client (AI-1, AI-2, AI-3, AI-4, LNG-2, NEV-5, NEV-6, blocker 8).
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { stripNames } from './strip-names.ts';
import { formatBilingualFreeText, requestSuggestions, SUGGEST_ENDPOINT, type FetchLike } from './suggest.ts';

describe('AI-4, NEV-5, blocker 8: Name_Stripper strips en/fr/es names in ALL CAPS and mixed case while preserving clinical roles', () => {
  it('AI-4: strips DR/MR/MY NAME IS/CALL <name>/JE M APPELLE/ME LLAMO without stripping CALL NURSE or CALL DOCTOR', () => {
    expect(stripNames('CALL SARAH PLEASE')).toBe('CALL [name] PLEASE');
    expect(stripNames('DR PATEL SAID YES')).toBe('[name] SAID YES');
    expect(stripNames('MY NAME IS MARIE')).toBe('[name]');
    expect(stripNames('JE M APPELLE JEAN')).toBe('[name]');
    expect(stripNames('ME LLAMO CARLOS')).toBe('[name]');
    expect(stripNames('TELL ALICE I LOVE HER', ['Alice'])).toBe('TELL [name] I LOVE HER');
    // Clinical roles MUST survive intact (blocker 8).
    expect(stripNames('CALL NURSE PLEASE')).toBe('CALL NURSE PLEASE');
    expect(stripNames('CALL DOCTOR NOW')).toBe('CALL DOCTOR NOW');
  });

  it('AI-4 property: explicitly supplied patient/family names never appear in stripped output', () => {
    const nameArb = fc.constantFrom('Mouad', 'Sarah', 'Patel', 'Carlos', 'Amelie');
    fc.assert(
      fc.property(nameArb, fc.string({ unit: 'binary', maxLength: 30 }), (name, tail) => {
        const cleaned = stripNames(`hello ${name} ${tail}`, [name]);
        expect(cleaned.toLowerCase()).not.toContain(name.toLowerCase());
      }),
      { numRuns: 100 },
    );
  });
});

describe('AI-1, AI-2, AI-3, LNG-2, NEV-6: /api/suggest client enforces 2 s timeout, same-origin path, and local fallback', () => {
  it('AI-3: times out cleanly and drops a late response, returning local fallback immediately', async () => {
    const slowFetch: FetchLike = () =>
      new Promise((resolve) => {
        setTimeout(() => resolve({ ok: true, json: async () => ({ source: 'ai', options: ['LATE'] }) }), 300);
      });
    const res = await requestSuggestions(
      { kind: 'ask-options', text: 'Are you too hot or cold?', lang: 'en' },
      { fetchImpl: slowFetch, timeoutMs: 40 },
    );
    expect(res.source).toBe('local');
    expect(res.options).toEqual(['TOO HOT', 'TOO COLD', 'OK']);
  });

  it('AI-4, NEV-5: sends only stripped text to same-origin /api/suggest', async () => {
    let seenUrl = '';
    let seenBody = '';
    const mockFetch: FetchLike = async (url, init) => {
      seenUrl = url;
      seenBody = init?.body ?? '';
      return { ok: true, json: async () => ({ source: 'ai', options: ['ICE', 'SWAB'] }) };
    };
    const res = await requestSuggestions(
      { kind: 'ask-options', text: 'Call Sarah about ice?', lang: 'en', knownNames: ['Sarah'] },
      { fetchImpl: mockFetch },
    );
    expect(seenUrl).toBe(SUGGEST_ENDPOINT);
    expect(seenBody).not.toContain('Sarah');
    expect(res.source).toBe('ai');
    expect(res.options).toEqual(['ICE', 'SWAB']);
  });

  it('LNG-2: formatBilingualFreeText keeps verbatim patient text on line 1 and marked Translation on line 2', () => {
    expect(formatBilingualFreeText('J AI SOIF', 'I am thirsty.')).toBe('J AI SOIF\nTranslation: I am thirsty.');
    expect(formatBilingualFreeText('J AI SOIF', null)).toBe('J AI SOIF');
  });
});
