// Test harness for NEV-2a (Property 27, task 10.14). Not a test file: it types spelled text through the real selection
// engine (src/selection/engine.ts) and returns the engine's events, so the board, speech and log parts of the property
// each read the same events. Pure: no DOM, no clock. Each key is a pointer hold on its Target, with a rest before it.
// The Target rectangles are a fixture (every id in three columns, all left of the Rest_Zone), so the harness does not
// depend on the layout; the layout itself is tested in src/board/.

import { DEFAULT_DWELL_MS, initialEngineState, step } from './engine.ts';
import type { PointerSample } from '../pointer/sample.ts';
import { TARGET_IDS } from '../copy/index.ts';
import type { ActiveTarget, EngineConfig, EngineEnv, EngineEvent, EngineState, Rect } from './types.ts';

export type SpellingKey =
  | { kind: 'letter'; letter: string }   // one upper-case letter, A to Z
  | { kind: 'space' }
  | { kind: 'delete' }
  | { kind: 'speak' };

const RECTS: Record<string, Rect> = Object.fromEntries(
  TARGET_IDS.map((id, i): [string, Rect] => [id, { x: (i % 3) * 20, y: Math.floor(i / 3) * 5, w: 16, h: 5 }]),
);
const ACTIVE: ActiveTarget[] = TARGET_IDS.map((id) => ({ id, rect: RECTS[id]!, chargeable: true }));
const REST_POINT = { x: 80, y: 50 };
const SAMPLE_MS = 100;
const REST_MS = 600;

const CONFIG: EngineConfig = {
  dwellMs: DEFAULT_DWELL_MS,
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

const ENV: EngineEnv = {
  tabHidden: false,
  narrowScreen: false,
  pausedForCare: false,
  careEndsAtMs: null,
  hasInput: true,
  soundUnlocked: true,
};

/** The Target id a spelling key selects (letter-h, space, delete or speak). */
export function targetIdFor(key: SpellingKey): string {
  switch (key.kind) {
    case 'letter': return `letter-${key.letter.toLowerCase()}`;
    case 'space': return 'space';
    case 'delete': return 'delete';
    case 'speak': return 'speak';
  }
}

function centre(id: string): { x: number; y: number } {
  const r = RECTS[id]!;
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

/**
 * Runs the keys through the engine in order, starting from a Spelling_Line that already holds startText (empty for
 * typed input). Returns every event the engine emitted and the Spelling_Line at the end.
 */
export function typeKeys(keys: readonly SpellingKey[], startText = ''): { events: EngineEvent[]; spelling: string } {
  let state: EngineState = { ...initialEngineState(), spelling: startText };
  const events: EngineEvent[] = [];
  let t = 0;
  const feed = (position: { x: number; y: number }, durationMs: number): void => {
    const samples = durationMs / SAMPLE_MS + 1;
    for (let k = 0; k < samples; k += 1) {
      const sample: PointerSample = { tMs: t, position, pose: null, source: 'mouse' };
      const result = step(state, sample, ACTIVE, CONFIG, ENV);
      state = result.state;
      events.push(...result.events);
      t += SAMPLE_MS;
    }
  };
  for (const key of keys) {
    feed(REST_POINT, REST_MS);
    feed(centre(targetIdFor(key)), DEFAULT_DWELL_MS + 2 * SAMPLE_MS);
  }
  feed(REST_POINT, REST_MS);
  return { events, spelling: state.spelling };
}

/** Types a string as letter and SPACE keys, one per character. Every character must be A to Z or a space. */
export function keysForText(text: string): SpellingKey[] {
  return [...text].map((ch): SpellingKey => (ch === ' ' ? { kind: 'space' } : { kind: 'letter', letter: ch }));
}
