// Feature: first-slice, Property 8: SAF-6a — speech is exactly the selected sentences, in order
// **Validates: Requirements 13.1, 13.2, 13.3, 13.4, 13.7, 13.11, 13.12, 14.4, 23.7**
//
// SAF-6 (safety.md): the system speaks only what the patient selected. This property drives the real selection engine
// (src/selection/engine.ts) with generated pointer streams, feeds its events through the speech queue
// (src/speech/speech.ts), and compares the spoken list with an oracle written from the planned selections, not from
// the engine's events. Pure: no DOM, no clock. fast-check runs 200 times and prints the seed on failure.
//
// Model of the speech adapter: each engine event's speech items are spoken before the next event. An interrupt
// (13.7) therefore has nothing to cut in this model; the interrupt rules are covered by speech.test.ts.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  CONFIRM_TARGET_FOR, DEMO_SPOKEN_WORD, LETTER_TARGET_IDS, SPOKEN_TARGET_IDS, TARGET_IDS, URGENT_TARGET_IDS, sentence,
} from '../copy/index.ts';
import type { PointerSample } from '../pointer/sample.ts';
import { DEFAULT_DWELL_MS, initialEngineState, step } from '../selection/engine.ts';
import type { ActiveTarget, EngineConfig, EngineEnv, Rect, UrgentId } from '../selection/types.ts';
import { enqueueSpeech, speechItemsForEvent, takeSpeech, type SpeechItem } from './speech.ts';

// ---- Layout and config -----------------------------------------------------------------------------------------

// Every Target in three columns, all to the left of the Rest_Zone (x 66..94, y 37..63), so a Target centre is never
// inside it. The layout is a test fixture; the real one is src/board/layout.ts.
const RECTS: Record<string, Rect> = Object.fromEntries(
  TARGET_IDS.map((id, i): [string, Rect] => [id, { x: (i % 3) * 20, y: Math.floor(i / 3) * 5, w: 16, h: 5 }]),
);
const ACTIVE: ActiveTarget[] = TARGET_IDS.map((id) => ({ id, rect: RECTS[id]!, chargeable: true }));
const REST_POINT = { x: 80, y: 50 };

const BASE_CONFIG: Omit<EngineConfig, 'dwellMs'> = {
  restZone: { x: 66, y: 37, w: 28, h: 26 },
  headDropDeg: 8, headDropWindowMs: 500,
  rollDeg: 10, rollWindowMs: 500,
  stillDeg: 2, stillWindowMs: 1000,
  faceGapMs: 500,
  belowRangeDeg: 3,
  heldRollDeg: 10, heldRollMs: 2000,
  reArmMs: 400,
  selectPulseMs: 1000,
};

const SAMPLE_MS = 100;
const REST_MS = 600;           // rest between two selections: long enough to leave any Target
const POST_PAUSE_REST_MS = 2500; // longer than the 2.3 s pause-message window, so no Confirm_Offer is held back
const PAUSE_MS = 2000;

// ---- Scenarios -------------------------------------------------------------------------------------------------

type Action =
  | { kind: 'need'; id: string }                                  // a non-urgent spoken Target: YES, NO or a need
  | { kind: 'urgent'; urgent: UrgentId; confirm: boolean }        // select CALL or CAN'T BREATHE, then optionally its confirm
  | { kind: 'letter'; id: string }                                // Level 3 letter
  | { kind: 'space' } | { kind: 'delete' } | { kind: 'speak' }    // spelling controls
  | { kind: 'pause' };                                            // pause for care, then rest

type Scenario = { dwellMs: number; demo: boolean; actions: Action[] };

const NON_URGENT_SPOKEN = SPOKEN_TARGET_IDS.filter((id) => !(URGENT_TARGET_IDS as readonly string[]).includes(id));

const actionArb: fc.Arbitrary<Action> = fc.oneof(
  { weight: 4, arbitrary: fc.constantFrom(...NON_URGENT_SPOKEN).map((id): Action => ({ kind: 'need', id })) },
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant('urgent' as const),
      urgent: fc.constantFrom<UrgentId>(...URGENT_TARGET_IDS),
      confirm: fc.boolean(),
    }),
  },
  { weight: 4, arbitrary: fc.constantFrom(...LETTER_TARGET_IDS).map((id): Action => ({ kind: 'letter', id })) },
  { weight: 1, arbitrary: fc.constant<Action>({ kind: 'space' }) },
  { weight: 1, arbitrary: fc.constant<Action>({ kind: 'delete' }) },
  { weight: 2, arbitrary: fc.constant<Action>({ kind: 'speak' }) },
  { weight: 1, arbitrary: fc.constant<Action>({ kind: 'pause' }) },
);

const scenarioArb: fc.Arbitrary<Scenario> = fc.record({
  dwellMs: fc.constantFrom(600, 1200, DEFAULT_DWELL_MS, 2000),
  demo: fc.boolean(),
  actions: fc.array(actionArb, { minLength: 1, maxLength: 14 }),
});

// ---- Pointer stream --------------------------------------------------------------------------------------------

type Frame = { sample: PointerSample; env: EngineEnv };

function centre(id: string): { x: number; y: number } {
  const r = RECTS[id]!;
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

// Samples the pointer at one position for durationMs. Samples are SAMPLE_MS apart; the cursor moves on by the count.
function hold(frames: Frame[], cursor: { t: number }, position: { x: number; y: number }, durationMs: number, paused = false) {
  const count = durationMs / SAMPLE_MS + 1;
  for (let k = 0; k < count; k += 1) {
    frames.push({
      sample: { tMs: cursor.t, position, pose: null, source: 'mouse' },
      env: {
        tabHidden: false,
        narrowScreen: false,
        pausedForCare: paused,
        careEndsAtMs: paused ? cursor.t + durationMs : null,
        hasInput: true,
        soundUnlocked: true,
      },
    });
    cursor.t += SAMPLE_MS;
  }
}

function framesFor(scenario: Scenario): Frame[] {
  const frames: Frame[] = [];
  const cursor = { t: 0 };
  const dwell = scenario.dwellMs + 2 * SAMPLE_MS;   // enough samples for one full charge
  hold(frames, cursor, REST_POINT, REST_MS);
  for (const action of scenario.actions) {
    switch (action.kind) {
      case 'need':
        hold(frames, cursor, REST_POINT, REST_MS);
        hold(frames, cursor, centre(action.id), dwell);
        break;
      case 'urgent':
        hold(frames, cursor, REST_POINT, REST_MS);
        hold(frames, cursor, centre(action.urgent), dwell);
        if (action.confirm) {
          // Straight on to the Confirm_Target, the way a patient who means to call moves. A head that came back to
          // the Rest_Zone between the two has let the question go, and the engine closes the offer (GT-7g).
          hold(frames, cursor, centre(CONFIRM_TARGET_FOR[action.urgent]), dwell);
        } else {
          hold(frames, cursor, REST_POINT, REST_MS);   // not confirmed: the head goes back to rest, and the offer closes
        }
        break;
      case 'letter':
        hold(frames, cursor, REST_POINT, REST_MS);
        hold(frames, cursor, centre(action.id), dwell);
        break;
      case 'space':
        hold(frames, cursor, REST_POINT, REST_MS);
        hold(frames, cursor, centre('space'), dwell);
        break;
      case 'delete':
        hold(frames, cursor, REST_POINT, REST_MS);
        hold(frames, cursor, centre('delete'), dwell);
        break;
      case 'speak':
        hold(frames, cursor, REST_POINT, REST_MS);
        hold(frames, cursor, centre('speak'), dwell);
        break;
      case 'pause':
        hold(frames, cursor, REST_POINT, REST_MS);
        hold(frames, cursor, REST_POINT, PAUSE_MS, true);
        hold(frames, cursor, REST_POINT, POST_PAUSE_REST_MS);
        break;
    }
  }
  return frames;
}

// ---- The system under test: engine events through the speech queue --------------------------------------------

// Runs the engine over the frames and returns the spoken texts, in the order the adapter would speak them.
function spokenBySystem(scenario: Scenario): string[] {
  const config: EngineConfig = { ...BASE_CONFIG, dwellMs: scenario.dwellMs };
  let state = initialEngineState();
  const spoken: SpeechItem[] = [];
  for (const frame of framesFor(scenario)) {
    const result = step(state, frame.sample, ACTIVE, config, frame.env);
    state = result.state;
    for (const event of result.events) {
      // Each event's items are spoken before the next event: the queue is empty when they arrive.
      let queue = enqueueSpeech([], speechItemsForEvent(event, scenario.demo));
      for (;;) {
        const taken = takeSpeech(queue);
        if (taken.item === null) break;
        spoken.push(taken.item);
        queue = taken.rest;
      }
    }
  }
  return spoken.map((item) => item.text);
}

// ---- The oracle: what the planned selections say -------------------------------------------------------------

// Written from the actions, not from the engine. A sentence is spoken for a non-urgent selection, for an urgent
// selection followed by its confirm, and for SPEAK when the Spelling_Line holds a letter. Nothing else is spoken.
function spokenByPlan(scenario: Scenario): string[] {
  const out: string[] = [];
  const say = (text: string): void => {
    if (scenario.demo) out.push(DEMO_SPOKEN_WORD);
    out.push(text);
  };
  let spelling = '';
  for (const action of scenario.actions) {
    switch (action.kind) {
      case 'need':
        say(sentence(action.id as Parameters<typeof sentence>[0]));
        break;
      case 'urgent':
        // An urgent selection without its confirm, or one that a later selection closes, speaks nothing (13.2).
        if (action.confirm) say(sentence(action.urgent));
        break;
      case 'letter':
        spelling += action.id.slice('letter-'.length).toUpperCase();
        break;
      case 'space':
        spelling += ' ';
        break;
      case 'delete':
        spelling = spelling.slice(0, -1);
        break;
      case 'speak':
        if (/[A-Z]/.test(spelling)) {
          say(spelling);
          spelling = '';
        }
        break;
      case 'pause':
        break;
    }
  }
  return out;
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((text, i) => text === b[i]);
}

// ---- Tests -----------------------------------------------------------------------------------------------------

describe('SAF-6a speech is exactly the selected sentences', () => {
  it('SAF-6 property: spoken list equals the planned sentences, in order, with "Demo." before each only in a Demo_Session', () => {
    fc.assert(
      fc.property(scenarioArb, (scenario) => {
        const spoken = spokenBySystem(scenario);
        const expected = spokenByPlan(scenario);
        if (!sameList(spoken, expected)) return false;
        // Outside a Demo_Session "Demo." never appears; inside one it appears once per sentence.
        if (!scenario.demo && spoken.includes(DEMO_SPOKEN_WORD)) return false;
        return true;
      }),
      { numRuns: 200 },
    );
  });

  it('SAF-6 a fixed run speaks a need, a confirmed urgent sentence and SPEAK, and nothing for the rest', () => {
    const scenario: Scenario = {
      dwellMs: DEFAULT_DWELL_MS,
      demo: false,
      actions: [
        { kind: 'need', id: 'pain' },
        { kind: 'urgent', urgent: 'call', confirm: false },   // not confirmed: speaks nothing
        { kind: 'urgent', urgent: 'cant-breathe', confirm: true },
        { kind: 'letter', id: 'letter-h' },
        { kind: 'letter', id: 'letter-i' },
        { kind: 'space' },
        { kind: 'letter', id: 'letter-x' },
        { kind: 'delete' },
        { kind: 'speak' },
        { kind: 'speak' },                                     // empty line now: nothing
      ],
    };
    expect(spokenBySystem(scenario)).toEqual([
      sentence('pain'),
      sentence('cant-breathe'),
      'HI ',
    ]);
    expect(spokenBySystem(scenario)).toEqual(spokenByPlan(scenario));
  });

  it('SAF-6 the generator produces spoken items: most runs speak, and every kind of speech is covered', () => {
    const scenarios = fc.sample(scenarioArb, { numRuns: 200, seed: 20261127 });
    let withSpeech = 0;
    let withConfirmedUrgent = 0;
    let withSpeak = 0;
    let demoRuns = 0;
    for (const scenario of scenarios) {
      const spoken = spokenBySystem(scenario);
      if (spoken.length > 0) withSpeech += 1;
      if (scenario.actions.some((a) => a.kind === 'urgent' && a.confirm)) withConfirmedUrgent += 1;
      if (scenario.actions.some((a) => a.kind === 'speak')) withSpeak += 1;
      if (scenario.demo && spoken.length > 0) demoRuns += 1;
    }
    expect(withSpeech).toBeGreaterThan(150);
    expect(withConfirmedUrgent).toBeGreaterThan(20);
    expect(withSpeak).toBeGreaterThan(20);
    expect(demoRuns).toBeGreaterThan(40);
  });
});
