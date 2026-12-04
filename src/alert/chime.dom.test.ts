// Feature: first-slice, Property 21: ALR-1a the chime is a soft two-note pattern, and an alert names itself
//
// The player half of ALR-1 (task 14.9; Requirements 11.3, 11.4, 11.9, 11.14, 11.15, 12.2, 21.1, 21.2): the notes of
// chime.ts are put on the AudioContext's own clock, so the 6 s repeat holds in a hidden tab (11.14), Acknowledge
// silences everything within 200 ms (11.9), Test sound plays one pattern at the starting level (12.2) and a missing
// context reports that sound cannot play (11.15). The pattern half is chime.alr-1.test.ts.
//
// No DOM: the player takes the context as an argument, so a fake records the schedule exactly.

import { describe, expect, it } from 'vitest';
import { CHIME_PATTERN, DEFAULT_CHIME_CONFIG, gainAt, type ChimeConfig } from './chime.ts';
import {
  CHIME_STOP_MS,
  createChimePlayer,
  type AudioContextLike,
  type AudioNodeLike,
  type AudioParamLike,
  type GainLike,
  type OscillatorLike,
} from './chime.dom.ts';

// ---- A fake AudioContext ---------------------------------------------------------------------------------------

type AutomationCall =
  | { kind: 'set'; value: number; time: number }
  | { kind: 'linear'; value: number; time: number }
  | { kind: 'curve'; values: Float32Array; time: number; duration: number }
  | { kind: 'cancel'; time: number };

type Param = { readonly param: AudioParamLike; readonly calls: AutomationCall[] };

type FakeOscillator = {
  type: string;
  readonly startCalls: number[];
  readonly stopCalls: number[];
  onended: (() => void) | null;
  readonly frequency: Param;
};

type FakeGain = { readonly gain: Param };

type Fake = {
  readonly context: AudioContextLike;
  /** One entry per oscillator, in creation order. */
  readonly oscillators: FakeOscillator[];
  /** One entry per gain node, in creation order: the player makes one gain per oscillator, in step. */
  readonly gains: FakeGain[];
  /** Each oscillator with the gain node the player made for it. */
  voices(): readonly { oscillator: FakeOscillator; gain: FakeGain }[];
  /** Advances the context's own clock, as the browser would while notes play. */
  advance(seconds: number): void;
};

function makeParam(initial: number, calls: AutomationCall[]): AudioParamLike {
  return {
    value: initial,
    setValueAtTime(value, time) {
      calls.push({ kind: 'set', value, time });
      return undefined;
    },
    linearRampToValueAtTime(value, time) {
      calls.push({ kind: 'linear', value, time });
      return undefined;
    },
    setValueCurveAtTime(values, time, duration) {
      calls.push({ kind: 'curve', values, time, duration });
      return undefined;
    },
    cancelScheduledValues(time) {
      calls.push({ kind: 'cancel', time });
      return undefined;
    },
  };
}

function makeFakeContext(startSeconds = 0): Fake {
  let currentTime = startSeconds;
  const oscillators: FakeOscillator[] = [];
  const gains: FakeGain[] = [];
  const destination: AudioNodeLike = { connect: () => undefined, disconnect: () => undefined };
  const context: AudioContextLike = {
    get currentTime() {
      return currentTime;
    },
    state: 'running',
    destination,
    resume: () => Promise.resolve(),
    createOscillator(): OscillatorLike {
      const frequencyCalls: AutomationCall[] = [];
      const record: FakeOscillator = {
        type: '',
        startCalls: [],
        stopCalls: [],
        onended: null,
        frequency: { param: makeParam(440, frequencyCalls), calls: frequencyCalls },
      };
      oscillators.push(record);
      return {
        get frequency() {
          return record.frequency.param;
        },
        get type() {
          return record.type;
        },
        set type(value: string) {
          record.type = value;
        },
        get onended() {
          return record.onended;
        },
        set onended(listener: (() => void) | null) {
          record.onended = listener;
        },
        connect: () => undefined,
        disconnect: () => undefined,
        start(time) {
          record.startCalls.push(time ?? 0);
        },
        stop(time) {
          record.stopCalls.push(time ?? 0);
        },
      };
    },
    createGain(): GainLike {
      const gainCalls: AutomationCall[] = [];
      const record: FakeGain = { gain: { param: makeParam(0, gainCalls), calls: gainCalls } };
      gains.push(record);
      return {
        gain: record.gain.param,
        connect: () => undefined,
        disconnect: () => undefined,
      };
    },
  };
  // The player always makes an oscillator and then its gain, so index i of one pairs with index i of the other.
  return {
    context,
    oscillators,
    gains,
    voices() {
      return oscillators.flatMap((oscillator, index) => {
        const gain = gains[index];
        return gain === undefined ? [] : [{ oscillator, gain }];
      });
    },
    advance(seconds) {
      currentTime += seconds;
    },
  };
}

// The context times a fake's notes start at, in schedule order.
function startTimes(fake: Fake): number[] {
  return fake.oscillators.flatMap((oscillator) => oscillator.startCalls.slice(0, 1));
}

/** The note's gain level: the last setValueAtTime before the release ramp. */
function noteGain(voice: { readonly gain: FakeGain }): number {
  const sets = voice.gain.gain.calls.filter((call) => call.kind === 'set');
  const last = sets.at(-1);
  return last !== undefined && last.kind === 'set' ? last.value : Number.NaN;
}

const cfg: ChimeConfig = DEFAULT_CHIME_CONFIG;
const [FIRST, SECOND] = CHIME_PATTERN as [(typeof CHIME_PATTERN)[number], (typeof CHIME_PATTERN)[number]];

// ---- Tests -----------------------------------------------------------------------------------------------------

describe('ALR-1 chime player', () => {
  it('ALR-1 the first note of an alert is scheduled at the context clock within 1 s of now (11.3)', () => {
    const fake = makeFakeContext(5);
    const player = createChimePlayer({ context: fake.context });
    player.startAlert(1000, 1000);
    expect(fake.voices()).toHaveLength(2);
    // At once, on the context clock: currentTime plus (atMs - nowMs) / 1000, which is 0 for the first note.
    expect(startTimes(fake)[0]).toBeCloseTo(5, 9);
    const delayMs = (startTimes(fake)[0]! - 5) * 1000;
    expect(delayMs).toBeGreaterThanOrEqual(0);
    expect(delayMs).toBeLessThanOrEqual(1000);
  });

  it('ALR-1 the first pattern has two notes, the second 450 ms after the first and lower in frequency (11.5)', () => {
    const fake = makeFakeContext(0);
    const player = createChimePlayer({ context: fake.context });
    player.startAlert(0, 0);
    const [firstAt, secondAt] = startTimes(fake);
    expect(fake.voices()).toHaveLength(2);
    expect((secondAt! - firstAt!) * 1000).toBeCloseTo(SECOND.offsetMs, 6);
    expect(SECOND.offsetMs).toBe(450);
    const [firstHz, secondHz] = fake.voices().map((voice) => {
      const [call] = voice.oscillator.frequency.calls;
      return call !== undefined && call.kind === 'set' ? call.value : Number.NaN;
    });
    expect(firstHz).toBeCloseTo(FIRST.freqHz, 6);
    expect(secondHz).toBeLessThan(firstHz as number);
  });

  it('ALR-1 scheduling twice for the same window does not schedule a note twice', () => {
    const fake = makeFakeContext(0);
    const player = createChimePlayer({ context: fake.context });
    player.startAlert(0, 0);
    expect(fake.oscillators).toHaveLength(2);
    // The same frame, called again: nothing new is due.
    player.schedule(0);
    player.schedule(0);
    expect(fake.oscillators).toHaveLength(2);
    // A frame 500 ms later: the second note was already scheduled and must not repeat, and the next pattern at
    // 6 s is not in the window yet.
    player.schedule(500);
    expect(fake.oscillators).toHaveLength(2);
  });

  it('ALR-1 notes 6 s apart are scheduled on the context clock as time advances (11.4, 11.14)', () => {
    const fake = makeFakeContext(0);
    const player = createChimePlayer({ context: fake.context });
    player.startAlert(0, 0);
    // Frames every 1 s, as main.ts would run them; the fake's clock advances with them. The 1 s lookahead means the
    // pattern at 12 s enters the window at the frame at 12 s.
    for (let nowMs = 1000; nowMs <= 13_000; nowMs += 1000) {
      fake.advance(1);
      player.schedule(nowMs);
    }
    const starts = startTimes(fake).sort((a, b) => a - b);
    // Patterns at 0 s, 6 s and 12 s: the first note of each, 6 s apart on the context clock.
    expect(starts).toContain(0);
    expect(starts).toContain(6);
    expect(starts).toContain(12);
    expect(starts.filter((time) => time === 0)).toHaveLength(1);
    expect(starts.filter((time) => time === 6)).toHaveLength(1);
    expect(starts.filter((time) => time === 12)).toHaveLength(1);
    expect(cfg.repeatMs).toBe(6000);
  });

  it('ALR-1 stop silences every scheduled note within 0.2 s of the context clock, and pendingCount drops (11.9)', () => {
    const fake = makeFakeContext(0);
    const player = createChimePlayer({ context: fake.context });
    player.startAlert(0, 0);
    expect(player.pendingCount).toBe(2);
    fake.advance(3);
    const held = [...fake.voices()];
    player.stop(3000);
    expect(player.pendingCount).toBe(0);
    for (const voice of held) {
      const stopAt = voice.oscillator.stopCalls.at(-1)!;
      expect(stopAt).toBeGreaterThanOrEqual(3);
      expect(stopAt - 3).toBeLessThanOrEqual(CHIME_STOP_MS / 1000);
      // The gain is ramped to zero by the time the oscillator stops.
      const ramps = voice.gain.gain.calls.filter((call) => call.kind === 'linear');
      const lastRamp = ramps.at(-1);
      expect(lastRamp?.kind).toBe('linear');
      expect(lastRamp !== undefined && lastRamp.kind === 'linear' ? lastRamp.value : null).toBe(0);
      expect(lastRamp !== undefined ? lastRamp.time : Number.POSITIVE_INFINITY).toBeLessThanOrEqual(stopAt);
    }
    // Nothing is scheduled after a stop.
    player.schedule(4000);
    expect(fake.oscillators).toHaveLength(held.length);
  });

  it('ALR-1 Test sound schedules exactly one pattern at the starting gain and nothing after it (12.2)', () => {
    const fake = makeFakeContext(2);
    const player = createChimePlayer({ context: fake.context });
    player.playTestSound(0);
    expect(fake.voices()).toHaveLength(2);
    const [firstAt, secondAt] = startTimes(fake);
    expect(firstAt).toBeCloseTo(2, 9);
    expect((secondAt! - firstAt!) * 1000).toBeCloseTo(SECOND.offsetMs, 6);
    // The sustained level is the starting gain: the same level chime.ts gives Test sound.
    for (const voice of fake.voices()) expect(noteGain(voice)).toBeCloseTo(cfg.startGain, 9);
    // No alert was started: later frames schedule nothing.
    player.schedule(5000);
    expect(fake.oscillators).toHaveLength(2);
  });

  it('ALR-1 canPlay is false with a null context and true with one (11.15, 21.1)', () => {
    const silent = createChimePlayer({ context: null });
    expect(silent.canPlay).toBe(false);
    // Every call is harmless without a context.
    expect(() => silent.startAlert(0, 0)).not.toThrow();
    expect(() => silent.schedule(1000)).not.toThrow();
    expect(() => silent.stop(1000)).not.toThrow();
    expect(() => silent.playTestSound(1000)).not.toThrow();
    expect(silent.pendingCount).toBe(0);

    expect(createChimePlayer({ context: makeFakeContext().context }).canPlay).toBe(true);
  });

  it('ALR-1 the gain rises at 30 s and 60 s and never goes above the ceiling (11.4)', () => {
    const fake = makeFakeContext(0);
    const player = createChimePlayer({ context: fake.context });
    player.startAlert(0, 0);
    for (let nowMs = 1000; nowMs <= 70_000; nowMs += 1000) {
      fake.advance(1);
      player.schedule(nowMs);
    }
    // Each note sustains at the level of the pattern it belongs to, so the levels step at 30 s and 60 s.
    const sustained = fake.voices().map(noteGain);
    const distinct = new Set(sustained.map((value) => value.toFixed(9)));
    expect(distinct).toEqual(new Set([
      gainAt(0, cfg).toFixed(9),
      gainAt(30_000, cfg).toFixed(9),
      gainAt(60_000, cfg).toFixed(9),
    ]));
    expect(gainAt(60_000, cfg)).toBeGreaterThan(gainAt(30_000, cfg));
    expect(gainAt(60_000, cfg)).toBe(cfg.ceilingGain);
    for (const value of sustained) expect(value).toBeLessThanOrEqual(cfg.ceilingGain);
    // Every automation value stays under the ceiling too, the attack curve included.
    for (const voice of fake.voices()) {
      for (const call of voice.gain.gain.calls) {
        if (call.kind === 'curve') {
          for (const value of call.values) expect(value).toBeLessThanOrEqual(cfg.ceilingGain);
        } else if (call.kind === 'set' || call.kind === 'linear') {
          expect(call.value).toBeLessThanOrEqual(cfg.ceilingGain);
        }
      }
    }
  });

  it('ALR-1 the same alert started again keeps its first start time and does not double up (11.12)', () => {
    const fake = makeFakeContext(0);
    const player = createChimePlayer({ context: fake.context });
    player.startAlert(0, 0);
    expect(fake.oscillators).toHaveLength(2);
    player.startAlert(0, 0);
    expect(fake.oscillators).toHaveLength(2);
  });
});
