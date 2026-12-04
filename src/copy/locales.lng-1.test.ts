// Property and coverage tests for Spec 4 multi-language fixed tables (LNG-1, SKN-3, blocker 4 & 5).
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { lineWidthPerCap } from '../board/text-fit.ts';
import {
  BODY_REGION_IDS,
  LANGUAGE_CODES,
  PAIN_KIND_IDS,
  SPOKEN_TARGET_IDS,
  TARGET_IDS,
  type LanguageCode,
} from './index.ts';
import {
  bilingualAlertName,
  bilingualFixedSentence,
  labelFor,
  labelLinesFor,
  localePack,
  localizedClockText,
  sentenceFor,
} from './locales.ts';

describe('LNG-1, SKN-3: static en/fr/es tables are complete, deterministic, skin-free, and text-fit measurable', () => {
  it('LNG-1: every Language_Code covers all TargetIds, SpokenTargetIds, Pain regions/kinds, Orientation, and Clock names', () => {
    for (const lang of LANGUAGE_CODES) {
      const pack = localePack(lang);
      expect(Object.keys(pack.labels).sort()).toEqual([...TARGET_IDS].sort());
      expect(Object.keys(pack.sentences).sort()).toEqual([...SPOKEN_TARGET_IDS].sort());
      expect(pack.weekdays).toHaveLength(7);
      expect(pack.months).toHaveLength(12);
      for (const id of TARGET_IDS) {
        const lines = labelLinesFor(id, lang);
        expect(lines.length).toBeGreaterThanOrEqual(1);
        for (const line of lines) expect(() => lineWidthPerCap(line), `${lang}:${id}:${line}`).not.toThrow();
      }
      for (const id of SPOKEN_TARGET_IDS) {
        const text = sentenceFor(id, lang);
        expect(() => lineWidthPerCap(text), `${lang}:sentence:${id}:${text}`).not.toThrow();
      }
      for (const region of BODY_REGION_IDS) {
        expect(() => lineWidthPerCap(pack.painSentence(7, region)), `${lang}:pain:${region}`).not.toThrow();
      }
      for (const kind of PAIN_KIND_IDS) {
        expect(() => lineWidthPerCap(pack.painKindSentences[kind]), `${lang}:kind:${kind}`).not.toThrow();
      }
      expect(() => lineWidthPerCap(pack.orientationTubeLine)).not.toThrow();
      expect(() => lineWidthPerCap(pack.orientationActionHint)).not.toThrow();
      expect(() => lineWidthPerCap(pack.visitorHint)).not.toThrow();
    }
  });

  it('LNG-1 property: labelFor and sentenceFor ignore any extra skin argument and return fixed strings', () => {
    const langArb = fc.constantFrom<LanguageCode>(...LANGUAGE_CODES);
    const idArb = fc.constantFrom(...TARGET_IDS);
    const spokenArb = fc.constantFrom(...SPOKEN_TARGET_IDS);
    const labelWide = labelFor as (...args: unknown[]) => string;
    const sentWide = sentenceFor as (...args: unknown[]) => string;

    fc.assert(
      fc.property(langArb, idArb, spokenArb, fc.constantFrom('ward', 'candlelight'), (lang, id, sid, skin) => {
        expect(labelWide(id, lang, skin)).toBe(labelFor(id, lang));
        expect(sentWide(sid, lang, skin)).toBe(sentenceFor(sid, lang));
      }),
      { numRuns: 200 },
    );
  });

  it('blocker 4: non-English alerts and sentences keep English staff text alongside patient text', () => {
    expect(bilingualAlertName('cant-breathe', 'en')).toBe("CAN'T BREATHE");
    expect(bilingualAlertName('cant-breathe', 'fr')).toContain("CAN'T BREATHE");
    expect(bilingualAlertName('cant-breathe', 'es')).toContain("CAN'T BREATHE");
    expect(bilingualFixedSentence("J'ai mal.", "I'm in pain.", 'fr')).toBe("J'ai mal. / I'm in pain.");
    expect(bilingualFixedSentence("I'm in pain.", "I'm in pain.", 'en')).toBe("I'm in pain.");
    expect(localizedClockText(Date.UTC(2026, 11, 1, 3, 22), 0, 'fr')).toContain('Décembre');
    expect(localizedClockText(Date.UTC(2026, 11, 1, 3, 22), 0, 'es')).toContain('Diciembre');
  });
});
