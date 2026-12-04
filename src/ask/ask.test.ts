// Property and unit tests for Ask_Mode (Spec 3, Requirement 3; ATT-1, ATT-3, NEV-2).
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { ASK_OR_WARNING, ASK_PRESET_IDS, ASK_STANDARD_LABELS } from '../copy/index.ts';
import {
  ASK_CHOICE_MAX_CHARS,
  ASK_QUESTION_MAX_CHARS,
  answerAskSession,
  askQuestionWarning,
  createAskSession,
  createPresetAskSession,
} from './ask.ts';

describe('ATT-1 and ATT-3: Ask_Session always includes NOT SURE or SOMETHING ELSE, plus NOT NOW, and stays immutable', () => {
  it('ATT-3 property: for arbitrary questions and custom choices, every valid session offers NOT SURE/SOMETHING ELSE and NOT NOW, within length caps', () => {
    const nonEmptyText = fc.string({ unit: 'binary', minLength: 1, maxLength: 100 }).filter((s) => /\S/.test(s));
    const choiceList = fc.array(fc.string({ unit: 'binary', maxLength: 40 }), { maxLength: 6 });

    fc.assert(
      fc.property(nonEmptyText, choiceList, fc.integer({ min: 0, max: 1_000_000 }), (q, choices, tMs) => {
        const session = createAskSession(1, q, choices, tMs);
        expect(session).not.toBeNull();
        if (session === null) return;

        // Length caps protect >= 6vmin readability (nurse review item 14).
        expect(session.question.length).toBeGreaterThan(0);
        expect(session.question.length).toBeLessThanOrEqual(ASK_QUESTION_MAX_CHARS);
        expect(session.choices.length).toBeGreaterThanOrEqual(3);
        expect(session.choices.length).toBeLessThanOrEqual(5);

        const labels = session.choices.map((c) => c.label);
        for (const l of labels) expect(l.length).toBeLessThanOrEqual(ASK_CHOICE_MAX_CHARS);

        // ATT-3 mandatory fallbacks.
        expect(labels.includes(ASK_STANDARD_LABELS.notSure) || labels.includes(ASK_STANDARD_LABELS.somethingElse)).toBe(true);
        expect(labels).toContain(ASK_STANDARD_LABELS.notNow);

        // Frozen once shown (product.md item 8).
        expect(Object.isFrozen(session)).toBe(true);
        expect(Object.isFrozen(session.choices)).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  it('ATT-1 / ATT-3: every built-in bedside preset produces a valid session with YES, NO, NOT SURE, NOT NOW and no "or" warning', () => {
    for (const presetId of ASK_PRESET_IDS) {
      const session = createPresetAskSession(1, presetId, 5000);
      expect(session.choices.map((c) => c.label)).toEqual(['YES', 'NO', 'NOT SURE', 'NOT NOW']);
      expect(askQuestionWarning(session.question, [])).toBeNull();
    }
  });

  it('Requirement 3.5 / nurse item 14: answering speaks the answer and shows "<question> — <answer>" in the strip', () => {
    const session = createPresetAskSession(1, 'sit-up', 1000);
    const yes = answerAskSession(session, 'ask-choice-0');
    expect(yes).toEqual({
      spokenText: 'Yes.',
      stripText: 'Are you ready to sit up? Yes.',
      choiceLabel: 'YES',
    });
    const notSure = answerAskSession(session, 'ask-choice-2');
    expect(notSure).toEqual({
      spokenText: "I'm not sure.",
      stripText: "Are you ready to sit up? I'm not sure.",
      choiceLabel: 'NOT SURE',
    });
  });

  it('tone.md / nurse item 14: warns when a yes/no question contains "or", and stays silent for multi-choice or clean yes/no', () => {
    expect(askQuestionWarning('Are you hot or cold?', [])).toBe(ASK_OR_WARNING);
    expect(askQuestionWarning('Are you comfortable?', [])).toBeNull();
    expect(askQuestionWarning('Do you want water or ice?', ['ICE', 'SWAB'])).toBeNull();
    // Blank question returns null session.
    expect(createAskSession(1, '   ', [], 0)).toBeNull();
  });
});

// Regression for the ATT-3 property's counterexample (fast-check seed -1725009247, found while building spec
// candlelight-costume, task 3): a choice label was capped at 18 and then uppercased, and uppercasing can lengthen a
// string, so the label came back 19 code units long. The cap now comes after the case change and never splits a character.
describe('ATT-3 regression: a label never exceeds the cap after uppercasing, and no character is split', () => {
  it('ATT-3 regression (seed -1725009247): the iota-subscript letter that expands on uppercasing stays within 18', () => {
    const session = createAskSession(1, '\u0000', ['\u0000𐀀ῲ𐀀𐀀𐀀𐀀𐀀𐀀𐀀'], 0);
    expect(session).not.toBeNull();
    for (const c of session!.choices) expect(c.label.length).toBeLessThanOrEqual(18);
  });

  it('ATT-3: eighteen iota-subscript letters, which uppercase to thirty-six characters, are capped to eighteen', () => {
    const session = createAskSession(1, 'q', ['ῲ'.repeat(18)], 0);
    expect(session!.choices[0]!.label.length).toBeLessThanOrEqual(18);
  });

  it('ATT-3: a character outside the Basic Multilingual Plane is never cut in half at the cap', () => {
    // Each of these is two code units; the cap falls between a pair, so the whole character goes.
    const session = createAskSession(1, 'q', ['a'.repeat(17) + '𐀀'], 0);
    const label = session!.choices[0]!.label;
    expect(label.length).toBeLessThanOrEqual(18);
    // No unpaired surrogate: every high surrogate is followed by a low one, and no low one stands alone.
    expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(label)).toBe(false);
    expect(label).toBe('A'.repeat(17));   // seventeen A's: the whole two-unit character went, nothing was split
  });

  it('ATT-3: the question keeps the case the nurse wrote it in', () => {
    const session = createAskSession(1, 'Are you comfortable?', [], 0);
    expect(session!.question).toBe('Are you comfortable?');
  });
});
