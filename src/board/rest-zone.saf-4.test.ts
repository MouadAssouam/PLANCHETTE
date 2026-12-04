// Feature: first-slice, Property 6: SAF-4a the rest zone charges nothing
//
// SAF-4a (task 11.7; Requirements 7.6, 7.11, 7.12, 23.8; design.md "Property 6").
//
// Two properties, both with 200 runs and a fixed seed (fast-check prints the seed it used when a run fails):
//   A. Pointer streams whose every position is inside the Rest_Zone, with extra weight on the word "REST" at its
//      centre, are fed to the selection engine one sample at a time, with the active Targets that the screen model
//      builds for the same Level, page, Skin and Board width. At every tick the charge is 0, no Target is charging, no
//      `selection` event is emitted, and `activeTargets` never lists a non-Target id such as "rest".
//   B. The slow-drift and tremor Ghost_Profiles run in rest mode through the simulation runner (pose, mapper,
//      smoothing, engine, screen model). At every tick the charge is 0 and no `selection` event is emitted.
//
// Layout facts used here: the Rest_Zone is centred, x in [Wc-14, Wc+14], y in [37, 63]. The layout table has no
// rectangle for the word "REST", only its anchor (Wc, 50). The test gives it a box of 12 x 6 units around that
// anchor (x in [Wc-6, Wc+6], y in [47, 53]). That box is a test-only approximation, and it lies inside the Rest_Zone.
//
// Pure: no DOM, no clock. Time is a sample's tMs, which the test sets.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { poseForPosition } from '../pointer/mapper.ts';
import type { BoardPosition, PointerSample } from '../pointer/sample.ts';
import { DEFAULT_DWELL_MS, initialEngineState, step as engineStep } from '../selection/engine.ts';
import { pointInRect } from '../selection/geometry.ts';
import type { EngineEnv, EngineEvent, EngineState, Level, Rect } from '../selection/types.ts';
import { getGhostProfile } from '../sim/profiles.ts';
import { startSkins } from '../skins/skin.ts';
import type { Level2Page } from './layout.ts';
import { boardWidthUnits, isNarrowScreen, restWordAnchor, restZone, targetRect } from './layout.ts';
import { buildScreen, EMPTY_STRIP, NO_PAUSE_MESSAGE } from './model.ts';
import type { PauseMessageState } from './model.ts';
import { engineConfigFor, goalPoseFor, segmentSource, simulate } from './sim-runner.ts';
import type { Segment, SimTick } from './sim-runner.ts';

const SEED = 20261127;
const RUNS = { numRuns: 200, seed: SEED };
const SAMPLE_MS = 1000 / 30;
const REST_SECONDS = 60;
const REST_WORD_HALF = { w: 6, h: 3 };
const VIEWPORTS = [
  { name: '1280x800', widthUnits: boardWidthUnits(1280, 800) },
  { name: '1366x768', widthUnits: boardWidthUnits(1366, 768) },
  { name: '1920x1080', widthUnits: boardWidthUnits(1920, 1080) },
];
const LEVELS: readonly Level[] = [1, 2, 3];
const PAGES: readonly Level2Page[] = [1, 2];

/** The test-only box of the word "REST", centred on its anchor. */
function restWordBox(widthUnits: number): Rect {
  const a = restWordAnchor(widthUnits);
  return { x: a.x - REST_WORD_HALF.w, y: a.y - REST_WORD_HALF.h, w: REST_WORD_HALF.w * 2, h: REST_WORD_HALF.h * 2 };
}

/** A position uniformly drawn inside a rectangle, its edges included. */
function insideRect(rect: Rect): fc.Arbitrary<BoardPosition> {
  return fc.record({
    x: fc.double({ min: rect.x, max: rect.x + rect.w, noNaN: true, noDefaultInfinity: true }),
    y: fc.double({ min: rect.y, max: rect.y + rect.h, noNaN: true, noDefaultInfinity: true }),
  });
}

type Stream = {
  widthUnits: number;
  level: Level;
  page: Level2Page;
  candlelight: boolean;
  demo: boolean;
  startMs: number;
  positions: BoardPosition[];
};

// Each position is the Rest_Zone (weight 1) or the REST word's box (weight 3), so the word gets extra weight.
const streamArb: fc.Arbitrary<Stream> = fc.constantFrom(...VIEWPORTS.map((v) => v.widthUnits)).chain((widthUnits) => {
  const position = fc.oneof(
    { weight: 1, arbitrary: insideRect(restZone(widthUnits)) },
    { weight: 3, arbitrary: insideRect(restWordBox(widthUnits)) },
  );
  return fc.record({
    widthUnits: fc.constant(widthUnits),
    level: fc.constantFrom<Level>(...LEVELS),
    page: fc.constantFrom<Level2Page>(...PAGES),
    candlelight: fc.boolean(),
    demo: fc.boolean(),
    startMs: fc.integer({ min: 0, max: 3_600_000 }),
    positions: fc.array(position, { minLength: 60, maxLength: 600 }),
  });
});

type ReplayTrace = {
  ticks: number;
  wordTicks: number;
  maxCharge: number;
  selections: EngineEvent[];
  restListed: number;
};

/**
 * Feeds a stream to the engine the way the app does: the screen model gives the active Targets, the engine steps, and
 * the screen's pause message is carried into the next tick. Every tick is checked here, so a failure names the tick.
 */
function replayRestStream(s: Stream): ReplayTrace {
  const skin = startSkins({ demoSession: true, addressCandlelight: s.candlelight });
  const config = engineConfigFor(s.widthUnits, DEFAULT_DWELL_MS);
  const env: EngineEnv = {
    tabHidden: false,
    narrowScreen: isNarrowScreen(s.widthUnits),
    pausedForCare: false,
    careEndsAtMs: null,
    hasInput: true,
    soundUnlocked: true,
  };
  const word = restWordBox(s.widthUnits);
  const trace: ReplayTrace = { ticks: 0, wordTicks: 0, maxCharge: 0, selections: [], restListed: 0 };
  let state: EngineState = initialEngineState();
  let pauseMessage: PauseMessageState = NO_PAUSE_MESSAGE;

  s.positions.forEach((position, i) => {
    const tMs = s.startMs + Math.round(i * SAMPLE_MS);
    const sample: PointerSample = {
      tMs,
      position,
      pose: s.demo ? poseForPosition(position, s.widthUnits) : null,
      source: s.demo ? 'demo' : 'mouse',
    };
    const screen = buildScreen({
      engine: state,
      env,
      level: s.level,
      page: s.page,
      widthUnits: s.widthUnits,
      skin,
      tMs,
      utcOffsetMin: 0,
      speechAvailable: true,
      strip: EMPTY_STRIP,
      pauseMessage,
      selectionCue: null,
    });
    pauseMessage = screen.pauseMessage;
    const result = engineStep(state, sample, screen.activeTargets, config, env);
    state = result.state;

    trace.ticks += 1;
    if (pointInRect(position.x, position.y, word)) trace.wordTicks += 1;
    trace.maxCharge = Math.max(trace.maxCharge, state.charge);
    trace.selections.push(...result.events.filter((e) => e.kind === 'selection'));
    trace.restListed += screen.activeTargets.filter((t) => t.id === 'rest').length;
  });
  return trace;
}

/** Feeds the same engine a fixed position for a while. Used by the non-vacuity controls only. */
function holdPosition(position: BoardPosition, widthUnits: number, level: Level, ms: number): {
  selections: EngineEvent[];
  maxCharge: number;
} {
  const config = engineConfigFor(widthUnits, DEFAULT_DWELL_MS);
  const env: EngineEnv = {
    tabHidden: false,
    narrowScreen: false,
    pausedForCare: false,
    careEndsAtMs: null,
    hasInput: true,
    soundUnlocked: true,
  };
  const skin = startSkins({ demoSession: true, addressCandlelight: false });
  let state = initialEngineState();
  let pauseMessage: PauseMessageState = NO_PAUSE_MESSAGE;
  const selections: EngineEvent[] = [];
  let maxCharge = 0;
  for (let i = 0; i * SAMPLE_MS <= ms; i++) {
    const tMs = Math.round(i * SAMPLE_MS);
    const sample: PointerSample = { tMs, position, pose: poseForPosition(position, widthUnits), source: 'demo' };
    const screen = buildScreen({
      engine: state,
      env,
      level,
      page: 1,
      widthUnits,
      skin,
      tMs,
      utcOffsetMin: 0,
      speechAvailable: true,
      strip: EMPTY_STRIP,
      pauseMessage,
      selectionCue: null,
    });
    pauseMessage = screen.pauseMessage;
    const result = engineStep(state, sample, screen.activeTargets, config, env);
    state = result.state;
    maxCharge = Math.max(maxCharge, state.charge);
    selections.push(...result.events.filter((e) => e.kind === 'selection'));
  }
  return { selections, maxCharge };
}

describe('SAF-4a: the rest zone charges nothing', () => {
  it('SAF-4a: over pointer streams inside the Rest_Zone (REST weighted), the charge is 0 at every tick, no selection is emitted, and REST is never an active target', () => {
    fc.assert(
      fc.property(streamArb, (s) => {
        const trace = replayRestStream(s);
        expect(trace.maxCharge).toBe(0);
        expect(trace.selections).toEqual([]);
        expect(trace.restListed).toBe(0);
      }),
      RUNS,
    );
  });

  it('SAF-4a: the drift and tremor profiles in rest mode keep the charge at 0 and select nothing, at every tick', () => {
    const profileArb = fc.record({
      name: fc.constantFrom('slow-drift', 'tremor'),
      seed: fc.integer({ min: 0, max: 2 ** 31 - 1 }),
      level: fc.constantFrom<Level>(...LEVELS),
    });
    const widthUnits = boardWidthUnits(1280, 800);
    fc.assert(
      fc.property(profileArb, (c) => {
        const profile = getGhostProfile(c.name);
        if (profile === undefined) throw new Error(`SAF-4a: no ghost profile named ${c.name}`);
        const durationMs = REST_SECONDS * 1000;
        const segments: Segment[] = [{ startMs: 0, endMs: durationMs, mode: 'rest', goal: null, targetId: null }];
        // The first tick that breaks the rule, or null. Checked in plain code, then asserted once per run.
        let violation: string | null = null;
        simulate({
          level: c.level,
          widthUnits,
          dwellMs: DEFAULT_DWELL_MS,
          durationMs,
          source: segmentSource(profile, c.seed, segments),
          onTick: (tick: SimTick) => {
            if (violation !== null) return;
            if (tick.state.charge !== 0) violation = `charge ${tick.state.charge} at ${tick.tMs} ms`;
            else if (tick.events.some((e) => e.kind === 'selection')) violation = `selection at ${tick.tMs} ms`;
            else if (tick.activeTargets.some((t) => t.id === 'rest')) violation = `REST listed at ${tick.tMs} ms`;
          },
        });
        expect(violation).toBeNull();
      }),
      RUNS,
    );
  }, 120_000);

  it('SAF-4a non-vacuity: the sampled streams are large, reach the REST word at most levels and skins, and include both mouse and demo samples', () => {
    const samples = fc.sample(streamArb, { numRuns: 200, seed: SEED });
    const traces = samples.map(replayRestStream);
    const ticks = traces.reduce((sum, t) => sum + t.ticks, 0);
    const wordStreams = traces.filter((t) => t.wordTicks > 0).length;
    // The generator guarantees at least 60 positions per stream, so 200 streams hold at least 12 000 ticks.
    expect(ticks).toBeGreaterThanOrEqual(200 * 60);
    expect(ticks / samples.length).toBeGreaterThan(60);
    expect(wordStreams).toBeGreaterThanOrEqual(180);
    expect(new Set(samples.map((s) => s.level)).size).toBe(3);
    expect(new Set(samples.map((s) => s.candlelight)).size).toBe(2);
    expect(new Set(samples.map((s) => s.demo)).size).toBe(2);
    expect(new Set(samples.map((s) => s.widthUnits)).size).toBe(3);
  });

  it('SAF-4a non-vacuity: holding the pointer on YES outside the Rest_Zone does charge and select, so a zero charge inside the zone is a real result', () => {
    for (const level of LEVELS) {
      for (const { widthUnits } of VIEWPORTS) {
        const yes = targetRect('yes', widthUnits);
        const centre = { x: yes.x + yes.w / 2, y: yes.y + yes.h / 2 };
        const held = holdPosition(centre, widthUnits, level, 3000);
        expect(held.maxCharge).toBeGreaterThan(0);
        expect(held.selections.map((e) => (e.kind === 'selection' ? e.id : ''))).toContain('yes');
      }
    }
  });

  it('SAF-4a non-vacuity: the rest-mode profiles really rest in the zone (most ticks inside it), and an aim at YES does select in the same harness', () => {
    const widthUnits = boardWidthUnits(1280, 800);
    const zone = restZone(widthUnits);
    for (const name of ['slow-drift', 'tremor']) {
      const profile = getGhostProfile(name);
      if (profile === undefined) throw new Error(`SAF-4a: no ghost profile named ${name}`);
      let inZone = 0;
      let ticks = 0;
      simulate({
        level: 1,
        widthUnits,
        dwellMs: DEFAULT_DWELL_MS,
        durationMs: REST_SECONDS * 1000,
        source: segmentSource(profile, profile.seed, [
          { startMs: 0, endMs: REST_SECONDS * 1000, mode: 'rest', goal: null, targetId: null },
        ]),
        onTick: (tick) => {
          ticks += 1;
          if (tick.sample.position !== null && pointInRect(tick.sample.position.x, tick.sample.position.y, zone)) {
            inZone += 1;
          }
        },
      });
      expect(inZone / ticks, name).toBeGreaterThan(0.9);
    }

    const profile = getGhostProfile('small-range');
    if (profile === undefined) throw new Error('SAF-4a: no ghost profile named small-range');
    const aimSegments: Segment[] = [
      { startMs: 0, endMs: 5000, mode: 'rest', goal: null, targetId: null },
      { startMs: 5000, endMs: 12000, mode: 'aim', goal: goalPoseFor('yes', widthUnits), targetId: 'yes' },
    ];
    const trace = simulate({
      level: 1,
      widthUnits,
      dwellMs: DEFAULT_DWELL_MS,
      durationMs: 12000,
      source: segmentSource(profile, profile.seed, aimSegments),
      onTick: () => undefined,
    });
    expect(trace.events.some((e) => e.kind === 'selection' && e.id === 'yes')).toBe(true);
  });
});

