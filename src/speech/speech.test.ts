// Unit and property tests for the speech queue (task 9.4). Requirements 13.1 to 13.4, 13.7, 13.12, 13.13.
// Pure code: no DOM, no speech API, no clock. Test names start with SAF-6 or SAF-10 (tasks.md).

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DEMO_SPOKEN_WORD, sentence, SPOKEN_TARGET_IDS, TARGET_IDS, URGENT_TARGET_IDS } from '../copy/index.ts';
import type { EngineEvent } from '../selection/types.ts';
import {
  enqueueSpeech,
  speechItemsForEvent,
  takeSpeech,
  type SpeechItem,
} from './speech.ts';

const NON_URGENT_SPOKEN = SPOKEN_TARGET_IDS.filter((id) => !(URGENT_TARGET_IDS as readonly string[]).includes(id));

const spelledArb = fc
  .array(fc.constantFrom(...'ABCDEFGHIJKLMNOPQRSTUVWXYZ '.split('')), { minLength: 1, maxLength: 24 })
  .map((chars) => chars.join(''));

const nonUrgentSpokenArb = fc.constantFrom(...NON_URGENT_SPOKEN);
const urgentArb = fc.constantFrom(...URGENT_TARGET_IDS);

/** Drains a queue in order, the way the adapter does: every item that is taken is spoken. */
function drain(queue: readonly SpeechItem[]): SpeechItem[] {
  const spoken: SpeechItem[] = [];
  let rest = [...queue];
  for (;;) {
    const taken = takeSpeech(rest);
    if (taken.item === null) return spoken;
    spoken.push(taken.item);
    rest = taken.rest;
  }
}

/** Applies a sequence of events to a queue with nothing spoken in between: the worst case for interrupts. */
function queueFor(events: readonly EngineEvent[], demoSession: boolean): SpeechItem[] {
  let queue: SpeechItem[] = [];
  for (const event of events) queue = enqueueSpeech(queue, speechItemsForEvent(event, demoSession));
  return queue;
}

describe('SAF-6 speech queue: only the selected sentences are spoken', () => {
  it('SAF-6 a non-urgent selection speaks its copy sentence, exactly', () => {
    const items = speechItemsForEvent({ kind: 'selection', id: 'mouth-dry', tMs: 0 }, false);
    expect(items).toEqual([{ kind: 'sentence', text: 'My mouth is dry.', urgent: false, interrupt: false }]);
    expect(items[0]!.text).toBe(sentence('mouth-dry'));
  });

  it('SAF-6 selecting CALL or CAN\'T BREATHE speaks nothing; only the confirmed speak event does', () => {
    fc.assert(
      fc.property(urgentArb, fc.nat(), (urgent, tMs) => {
        expect(speechItemsForEvent({ kind: 'selection', id: urgent, tMs }, false)).toEqual([]);
        expect(speechItemsForEvent({ kind: 'selection', id: urgent, tMs }, true)).toEqual([]);
      }),
      { numRuns: 200 },
    );
  });

  it('SAF-6 a confirmed urgent speak event speaks its sentence and interrupts', () => {
    fc.assert(
      fc.property(urgentArb, fc.nat(), (urgent, tMs) => {
        const items = speechItemsForEvent({ kind: 'speak', textKey: urgent, tMs }, false);
        expect(items).toEqual([{ kind: 'sentence', text: sentence(urgent), urgent: true, interrupt: true }]);
      }),
      { numRuns: 200 },
    );
  });

  it('SAF-6 spelled text is spoken exactly as spelled, and an empty SPEAK speaks nothing', () => {
    fc.assert(
      fc.property(spelledArb, fc.nat(), (text, tMs) => {
        const items = speechItemsForEvent({ kind: 'speak', textKey: text, tMs }, false);
        expect(items).toEqual([{ kind: 'sentence', text, urgent: false, interrupt: false }]);
      }),
      { numRuns: 200 },
    );
    expect(speechItemsForEvent({ kind: 'speak', textKey: '', tMs: 0 }, false)).toEqual([]);
  });

  it('SAF-6 events other than selection and speak speak nothing (pauses, spelling, alerts, notices)', () => {
    const others: EngineEvent[] = [
      { kind: 'spelling', text: 'HI', tMs: 0 },
      { kind: 'pause-start', reason: 'paused-for-care', tMs: 0 },
      { kind: 'pause-end', reason: 'no-input', tMs: 0 },
      { kind: 'alert-start', urgent: 'call', tMs: 0 },
      { kind: 'alert-repeat', urgent: 'call', tMs: 0 },
      { kind: 'alert-ack', urgent: 'call', startedMs: 0, tMs: 0 },
      { kind: 'confirm-open', urgent: 'call', tMs: 0 },
      { kind: 'confirm-close', urgent: 'call', confirmed: false, tMs: 0 },
      { kind: 'unconfirmed', urgent: 'call', selectedMs: 0 },
      { kind: 'notice-cleared', urgent: 'call', selectedMs: 0, tMs: 0 },
    ];
    for (const event of others) expect(speechItemsForEvent(event, true)).toEqual([]);
  });

  it('SAF-6 every Target that is not spoken produces no item, whatever the event', () => {
    const silent = TARGET_IDS.filter((id) => !(SPOKEN_TARGET_IDS as readonly string[]).includes(id));
    fc.assert(
      fc.property(fc.constantFrom(...silent), fc.boolean(), (id, demo) => {
        expect(speechItemsForEvent({ kind: 'selection', id, tMs: 0 }, demo)).toEqual([]);
      }),
      { numRuns: 200 },
    );
  });

  it('SAF-6 the queue speaks non-urgent sentences and spelled text in the order selected', () => {
    const eventArb = fc.oneof(
      nonUrgentSpokenArb.map((id): EngineEvent => ({ kind: 'selection', id, tMs: 0 })),
      spelledArb.map((text): EngineEvent => ({ kind: 'speak', textKey: text, tMs: 0 })),
    );
    fc.assert(
      fc.property(fc.array(eventArb, { maxLength: 20 }), (events) => {
        const expected = events.map((event) =>
          event.kind === 'selection' ? sentence(event.id as (typeof SPOKEN_TARGET_IDS)[number])
            : event.kind === 'speak' ? event.textKey : '');
        const spoken = drain(queueFor(events, false)).map((item) => item.text);
        expect(spoken).toEqual(expected);
      }),
      { numRuns: 200 },
    );
  });

  it('SAF-6 an urgent sentence stops the queue: queued sentences are dropped and it goes first', () => {
    const queue = queueFor([
      { kind: 'selection', id: 'pain', tMs: 0 },
      { kind: 'selection', id: 'suction', tMs: 0 },
    ], false);
    const after = enqueueSpeech(queue, speechItemsForEvent({ kind: 'speak', textKey: 'cant-breathe', tMs: 0 }, false));
    expect(after).toEqual([{ kind: 'sentence', text: sentence('cant-breathe'), urgent: true, interrupt: true }]);
  });

  it('SAF-6 an urgent sentence is first in every queue, whatever was queued before it', () => {
    fc.assert(
      fc.property(
        fc.array(nonUrgentSpokenArb, { maxLength: 10 }),
        urgentArb,
        fc.array(nonUrgentSpokenArb, { maxLength: 10 }),
        (before, urgent, after) => {
          const events: EngineEvent[] = [
            ...before.map((id): EngineEvent => ({ kind: 'selection', id, tMs: 0 })),
            { kind: 'speak', textKey: urgent, tMs: 0 },
            ...after.map((id): EngineEvent => ({ kind: 'selection', id, tMs: 0 })),
          ];
          const spoken = drain(queueFor(events, false));
          expect(spoken[0]!.text).toBe(sentence(urgent));
          expect(spoken.slice(1).map((item) => item.text)).toEqual(after.map((id) => sentence(id)));
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe('SAF-10 demo speech: "Demo." before each sentence, and never in the Message_Strip or the log', () => {
  it('SAF-10 outside a Demo_Session no item says "Demo."', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.oneof(
            nonUrgentSpokenArb.map((id): EngineEvent => ({ kind: 'selection', id, tMs: 0 })),
            urgentArb.map((urgent): EngineEvent => ({ kind: 'speak', textKey: urgent, tMs: 0 })),
            spelledArb.map((text): EngineEvent => ({ kind: 'speak', textKey: text, tMs: 0 })),
          ),
          { maxLength: 20 },
        ),
        (events) => {
          const spoken = drain(queueFor(events, false));
          expect(spoken.some((item) => item.text === DEMO_SPOKEN_WORD)).toBe(false);
        },
      ),
      { numRuns: 200 },
    );
  });

  it('SAF-10 in a Demo_Session each sentence is preceded by its own "Demo." item, and the sentence is unchanged', () => {
    fc.assert(
      fc.property(nonUrgentSpokenArb, (id) => {
        const items = speechItemsForEvent({ kind: 'selection', id, tMs: 0 }, true);
        expect(items).toEqual([
          { kind: 'demo-word', text: DEMO_SPOKEN_WORD, urgent: false, interrupt: false },
          { kind: 'sentence', text: sentence(id), urgent: false, interrupt: false },
        ]);
      }),
      { numRuns: 200 },
    );
  });

  it('SAF-10 demo spelled text and urgent sentences also get "Demo." first, and only the Demo. item interrupts', () => {
    fc.assert(
      fc.property(spelledArb, urgentArb, (text, urgent) => {
        const spelled = speechItemsForEvent({ kind: 'speak', textKey: text, tMs: 0 }, true);
        expect(spelled).toEqual([
          { kind: 'demo-word', text: DEMO_SPOKEN_WORD, urgent: false, interrupt: false },
          { kind: 'sentence', text, urgent: false, interrupt: false },
        ]);
        const confirmed = speechItemsForEvent({ kind: 'speak', textKey: urgent, tMs: 0 }, true);
        expect(confirmed).toEqual([
          { kind: 'demo-word', text: DEMO_SPOKEN_WORD, urgent: true, interrupt: true },
          { kind: 'sentence', text: sentence(urgent), urgent: true, interrupt: false },
        ]);
      }),
      { numRuns: 200 },
    );
  });

  it('SAF-10 in a Demo_Session the drained queue reads "Demo.", sentence, "Demo.", sentence, in order', () => {
    fc.assert(
      fc.property(fc.array(nonUrgentSpokenArb, { minLength: 1, maxLength: 10 }), (ids) => {
        const events: EngineEvent[] = ids.map((id) => ({ kind: 'selection', id, tMs: 0 }));
        const spoken = drain(queueFor(events, true)).map((item) => item.text);
        expect(spoken).toEqual(ids.flatMap((id) => [DEMO_SPOKEN_WORD, sentence(id)]));
      }),
      { numRuns: 200 },
    );
  });
});
