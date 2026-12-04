// Property and unit tests for Pain_Flow (Spec 3, Requirements 1 and 2; PAIN-1, PAIN-2, PAIN-3).
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { BODY_REGION_IDS, PAIN_KIND_IDS, PAIN_PROMPTS, type BodyRegionId, type PainKindId } from '../copy/index.ts';
import {
  painPromptFor,
  startPain,
  stepPainSelection,
  type PainSource,
} from './pain.ts';

const scoreArb = fc.integer({ min: 1, max: 10 });
const regionArb = fc.constantFrom<BodyRegionId>(...BODY_REGION_IDS);
const kindArb = fc.constantFrom<PainKindId>(...PAIN_KIND_IDS);
const sourceArb = fc.constantFrom<PainSource>('patient', 'recheck');

describe('PAIN-2: amount -> location -> optional kind, spoken after location, skippable, CHANGE NUMBER clears amount', () => {
  it('PAIN-2 canonical path: PAIN 7, CHEST takes 2 in-flow selections (3 total) and speaks the exact clinical sentence', () => {
    const s0 = startPain('patient');
    const r1 = stepPainSelection(s0, 'pain-7');
    expect(r1.effect.kind).toBe('none');
    expect(r1.state?.step).toBe('location');
    expect(r1.state?.amount).toBe(7);

    const r2 = stepPainSelection(r1.state!, 'pain-loc-chest');
    expect(r2.state?.step).toBe('kind');
    expect(r2.effect).toEqual({
      kind: 'speak-and-log',
      spokenText: "My pain is 7 out of 10. It's in my chest.",
      stripText: "My pain is 7 out of 10. It's in my chest.",
      logKind: 'pain',
      logAbout: '7/10, chest',
    });

    // Optional step 3: speaks ONLY the kind sentence, displays combined sentence in strip (blocker 8).
    const r3 = stepPainSelection(r2.state!, 'pain-kind-pressure');
    expect(r3.state).toBeNull();
    expect(r3.effect).toEqual({
      kind: 'speak-and-log',
      spokenText: 'It feels like pressure.',
      stripText: "My pain is 7 out of 10. It's in my chest. It feels like pressure.",
      logKind: 'pain-kind',
      logAbout: 'pressure',
    });
  });

  it('PAIN-2 property: CHANGE NUMBER on step 2 returns to amount clearing score before anything is spoken or logged', () => {
    fc.assert(
      fc.property(sourceArb, scoreArb, (source, score) => {
        const s1 = stepPainSelection(startPain(source), `pain-${score}`);
        expect(s1.effect.kind).toBe('none');
        expect(s1.state?.amount).toBe(score);

        const back = stepPainSelection(s1.state!, 'pain-change-number');
        expect(back.effect.kind).toBe('none');
        expect(back.state?.step).toBe('amount');
        expect(back.state?.amount).toBeNull();
      }),
      { numRuns: 200 },
    );
  });

  it('PAIN-2 property: selecting 0 completes immediately with "My pain is 0 out of 10." without asking location or kind', () => {
    fc.assert(
      fc.property(sourceArb, (source) => {
        const res = stepPainSelection(startPain(source), 'pain-0');
        expect(res.state).toBeNull();
        expect(res.effect.kind).toBe('speak-and-log');
        if (res.effect.kind === 'speak-and-log') {
          expect(res.effect.spokenText).toBe('My pain is 0 out of 10.');
          expect(res.effect.logAbout).toBe('0/10');
          expect(res.effect.logKind).toBe(source === 'recheck' ? 'pain-recheck' : 'pain');
        }
      }),
      { numRuns: 50 },
    );
  });

  it('PAIN-2 property: every score 1..10 + region speaks right after location and DONE exits step 3 silently', () => {
    fc.assert(
      fc.property(sourceArb, scoreArb, regionArb, kindArb, (source, score, region, kind) => {
        const r1 = stepPainSelection(startPain(source), `pain-${score}`);
        expect(r1.effect.kind).toBe('none');
        const r2 = stepPainSelection(r1.state!, `pain-loc-${region}`);
        expect(r2.state?.step).toBe('kind');
        expect(r2.effect.kind).toBe('speak-and-log');
        if (r2.effect.kind === 'speak-and-log') {
          expect(r2.effect.spokenText).toContain(`My pain is ${score} out of 10.`);
          expect(r2.effect.logAbout).toBe(`${score}/10, ${region}`);
        }
        // DONE exits silently.
        const done = stepPainSelection(r2.state!, 'pain-done');
        expect(done.state).toBeNull();
        expect(done.effect.kind).toBe('none');
        // Picking a kind combines with base sentence in strip, speaks kind only.
        const withKind = stepPainSelection(r2.state!, `pain-kind-${kind}`);
        expect(withKind.state).toBeNull();
        expect(withKind.effect.kind).toBe('speak-and-log');
        if (withKind.effect.kind === 'speak-and-log' && r2.effect.kind === 'speak-and-log') {
          expect(withKind.effect.stripText).toBe(`${r2.effect.spokenText} ${withKind.effect.spokenText}`);
        }
      }),
      { numRuns: 200 },
    );
  });
});

describe('PAIN-1 and PAIN-3: no inferred pain score; gentle re-check wording; re-check double-skip stays silent', () => {
  it('PAIN-1 property: skipping amount never invents a numeric score in speech or log', () => {
    fc.assert(
      fc.property(sourceArb, fc.option(regionArb, { nil: null }), (source, region) => {
        const s1 = stepPainSelection(startPain(source), 'pain-skip-amount');
        expect(s1.effect.kind).toBe('none');
        expect(s1.state?.amount).toBeNull();

        const target = region === null ? 'pain-skip-location' : `pain-loc-${region}`;
        const s2 = stepPainSelection(s1.state!, target);
        if (s2.effect.kind === 'speak-and-log') {
          expect(s2.effect.spokenText).not.toMatch(/out of 10/);
          expect(s2.effect.logAbout).not.toMatch(/\/10/);
        }
      }),
      { numRuns: 200 },
    );
  });

  it('PAIN-3: nurse pain re-check uses the approved gentle prompt, and double-skip or NOT NOW speaks nothing and logs "not answered"', () => {
    const start = startPain('recheck');
    expect(painPromptFor(start)).toBe(PAIN_PROMPTS.amountRecheck);

    // Double-skip on re-check never speaks "I'm in pain." (blocker 2).
    const r1 = stepPainSelection(start, 'pain-skip-amount');
    const r2 = stepPainSelection(r1.state!, 'pain-skip-location');
    expect(r2.state).toBeNull();
    expect(r2.effect).toEqual({ kind: 'log-unanswered', logKind: 'pain-recheck', logAbout: 'not answered' });

    // NOT NOW on step 1 or step 2 logs "not answered" silently.
    const nn1 = stepPainSelection(start, 'pain-not-now');
    expect(nn1.state).toBeNull();
    expect(nn1.effect).toEqual({ kind: 'log-unanswered', logKind: 'pain-recheck', logAbout: 'not answered' });

    // Patient-initiated double-skip DOES speak "I'm in pain." because the patient explicitly selected PAIN.
    const p1 = stepPainSelection(startPain('patient'), 'pain-skip-amount');
    const p2 = stepPainSelection(p1.state!, 'pain-skip-location');
    expect(p2.effect.kind).toBe('speak-and-log');
    if (p2.effect.kind === 'speak-and-log') {
      expect(p2.effect.spokenText).toBe("I'm in pain.");
      expect(p2.effect.logAbout).toBe('unspecified');
    }
  });
});
