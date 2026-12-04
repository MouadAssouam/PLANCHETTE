// Feature: first-slice, Property 17: ATT-4a — the day and time are on every screen
//
// ATT-4 (requirements.md, Requirement 4.1 and 4.2): every screen shows the weekday, the day of the month, the
// month as a word and HH:MM, on a Narrow_Screen too. Task 10.8 in .kiro/specs/1-first-slice/tasks.md.
//
// The oracle here is independent of clock.ts: it has its own English tables and reads the fields from the time
// itself, then the test checks the text with a regular expression. The model states come from the real
// buildScreen(), the real layout and the real skins. No mocks, no clock reads: every time is an input.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { initialEngineState } from '../selection/engine.ts';
import type { EngineEnv, Level, PauseReason } from '../selection/types.ts';
import { startSkins } from '../skins/skin.ts';
import { clockText } from './clock.ts';
import { clockLineRect, type Level2Page } from './layout.ts';
import { buildScreen, EMPTY_STRIP, NO_NURSE_INPUT, NO_PAUSE_MESSAGE, type ScreenInput } from './model.ts';

const RUNS = 200;

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const CLOCK_SHAPE = new RegExp(
  `^(${WEEKDAYS.join('|')}) ([1-9]|[12][0-9]|3[01]) (${MONTHS.join('|')}) ([01][0-9]|2[0-3]):([0-5][0-9])$`,
);

const MS_PER_MINUTE = 60_000;

/** The text a correct Clock_Line shows for a time, worked out from the calendar fields of the shifted time. */
function expectedFields(tMs: number, utcOffsetMin: number): string {
  const wall = new Date(tMs + utcOffsetMin * MS_PER_MINUTE);
  const pad = (n: number): string => (n < 10 ? `0${n}` : `${n}`);
  return `${WEEKDAYS[wall.getUTCDay()]} ${wall.getUTCDate()} ${MONTHS[wall.getUTCMonth()]} `
    + `${pad(wall.getUTCHours())}:${pad(wall.getUTCMinutes())}`;
}

function matchesOracle(text: string, tMs: number, utcOffsetMin: number): boolean {
  return CLOCK_SHAPE.test(text) && text === expectedFields(tMs, utcOffsetMin);
}

// Times: a wide integer range of milliseconds (1900 to 2200, every millisecond, so no Invalid Date can appear), and
// fixed edge cases: midnight, the last millisecond of a day, a leap day, and a year end.
const EDGE_TIMES = [
  Date.UTC(1970, 0, 1, 0, 0, 0, 0),
  Date.UTC(2026, 10, 27, 23, 59, 59, 999),
  Date.UTC(2028, 1, 29, 12, 0, 0, 0),
  Date.UTC(2099, 11, 31, 23, 59, 0, 0),
  Date.UTC(2026, 11, 31, 23, 30, 0, 0),
];
const instantArb = fc.oneof(
  fc.integer({ min: Date.UTC(1900, 0, 1), max: Date.UTC(2200, 0, 1) }),
  fc.constantFrom(...EDGE_TIMES),
);

// Real UTC offsets run from -12:00 to +14:00, so the offsets are in that range.
const offsetArb = fc.oneof(fc.integer({ min: -720, max: 840 }), fc.constantFrom(-720, -570, 0, 330, 345, 840));

const PAUSE_REASONS: readonly PauseReason[] = [
  'paused-for-care', 'no-input', 'face-out-of-view', 'head-below-range', 'screen-hidden',
  'screen-too-narrow', 'head-held-rolled',
];

/** Care pauses resume by themselves after 10 minutes (Requirement 18, TUNE). */
const CARE_MS = 10 * MS_PER_MINUTE;

const ENV: EngineEnv = {
  tabHidden: false, narrowScreen: false, pausedForCare: false, careEndsAtMs: null, hasInput: true, soundUnlocked: true,
};

// Model states: every Level and page, widths on both sides of the Narrow_Screen limit (160 Board_Units), both
// skins, every Pause_Reason combination, the nurse drawer open or shut, and any time and offset.
const modelStateArb = fc.record({
  level: fc.constantFrom<Level>(1, 2, 3),
  page: fc.constantFrom<Level2Page>(1, 2),
  widthUnits: fc.oneof(
    fc.double({ min: 40, max: 159.9, noNaN: true }),
    fc.double({ min: 160, max: 400, noNaN: true }),
  ),
  candlelight: fc.boolean(),
  pauses: fc.subarray([...PAUSE_REASONS]),
  drawerOpen: fc.boolean(),
  speechAvailable: fc.boolean(),
  tMs: instantArb,
  utcOffsetMin: offsetArb,
});

type ModelState = typeof modelStateArb extends fc.Arbitrary<infer S> ? S : never;

function screenFor(state: ModelState): ReturnType<typeof buildScreen> {
  const skin = state.candlelight
    ? startSkins({ demoSession: true, addressCandlelight: true })
    : startSkins({ demoSession: false, addressCandlelight: false });
  // The environment must agree with the pause set: a care pause needs its resume time (model.ts, messageFor).
  const careOn = state.pauses.includes('paused-for-care');
  const env: EngineEnv = {
    ...ENV,
    tabHidden: state.pauses.includes('screen-hidden'),
    narrowScreen: state.widthUnits < 160,
    pausedForCare: careOn,
    careEndsAtMs: careOn ? state.tMs + CARE_MS : null,
    hasInput: !state.pauses.includes('no-input'),
  };
  const input: ScreenInput = {
    engine: { ...initialEngineState(), pauses: new Set(state.pauses) },
    env,
    level: state.level,
    page: state.page,
    widthUnits: state.widthUnits,
    skin,
    tMs: state.tMs,
    utcOffsetMin: state.utcOffsetMin,
    speechAvailable: state.speechAvailable,
    strip: EMPTY_STRIP,
    pauseMessage: NO_PAUSE_MESSAGE,
    selectionCue: null,
    nurse: { ...NO_NURSE_INPUT, drawerOpen: state.drawerOpen },
  };
  return buildScreen(input);
}

describe('ATT-4a (Property 17): the day and time are on every screen', () => {
  it('ATT-4a: over any time and offset, clockText gives the weekday, the day, the month as a word and HH:MM', () => {
    fc.assert(
      fc.property(instantArb, offsetArb, (tMs, utcOffsetMin) => {
        const text = clockText(tMs, utcOffsetMin);
        expect(CLOCK_SHAPE.test(text)).toBe(true);
        expect(text).toBe(expectedFields(tMs, utcOffsetMin));
      }),
      { numRuns: RUNS },
    );
  });

  it('ATT-4a: over any model state, the Clock_Line is present, non-empty and shows the same text on every screen', () => {
    fc.assert(
      fc.property(modelStateArb, (state) => {
        const screen = screenFor(state);
        expect(screen.clock.text.trim()).not.toBe('');
        expect(matchesOracle(screen.clock.text, state.tMs, state.utcOffsetMin)).toBe(true);
        expect(screen.texts.filter((t) => t.role === 'clock')).toEqual([{ role: 'clock', text: screen.clock.text }]);
        expect(screen.clock.rect).toEqual(clockLineRect(state.widthUnits));
      }),
      { numRuns: RUNS },
    );
  });

  it('ATT-4a: the checker rejects a text that is off by one field (negative control, so the property can fail)', () => {
    fc.assert(
      fc.property(instantArb, offsetArb, (tMs, utcOffsetMin) => {
        const good = clockText(tMs, utcOffsetMin);
        const [weekday, day, month, hhmm] = good.split(' ') as [string, string, string, string];
        const wrongDay = `${weekday} ${Number(day) === 28 ? 1 : Number(day) + 1} ${month} ${hhmm}`;
        expect(matchesOracle(wrongDay, tMs, utcOffsetMin)).toBe(false);
        expect(matchesOracle(good.replace(/ \d\d:\d\d$/, ' 99:99'), tMs, utcOffsetMin)).toBe(false);
      }),
      { numRuns: RUNS },
    );
  });

  it('ATT-4a non-vacuity: the generators reach every weekday, every month, a leap day, and a local date that differs from the UTC date', () => {
    const samples = fc.sample(fc.tuple(instantArb, offsetArb), { numRuns: 2000, seed: 17 });
    const weekdays = new Set<number>();
    const months = new Set<number>();
    let leapDay = false;
    let dateShifted = false;
    for (const [tMs, off] of samples) {
      const local = new Date(tMs + off * MS_PER_MINUTE);
      const utc = new Date(tMs);
      weekdays.add(local.getUTCDay());
      months.add(local.getUTCMonth());
      if (local.getUTCMonth() === 1 && local.getUTCDate() === 29) leapDay = true;
      if (local.getUTCDate() !== utc.getUTCDate() || local.getUTCMonth() !== utc.getUTCMonth()) dateShifted = true;
    }
    expect(weekdays.size).toBe(7);
    expect(months.size).toBe(12);
    expect(leapDay).toBe(true);
    expect(dateShifted).toBe(true);
  });
});
