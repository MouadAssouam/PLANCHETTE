// The simulation runner (task 11.4, Requirements 5.4, 5.7, 6.6, 23.1 to 23.3; design.md, "Module and file list").
//
// It turns Target ids into goal poses through the Layout_Table and the mapper's inverse. It drives the ghost simulator
// through the pointer mapper and the smoothing into the selection engine at 30 Hz. On every sample it asks the screen
// model (board/model.ts) which Targets may charge and what the pause message is, so the simulation uses the same
// overlay, confirm and pause rules as the app. It collects the engine's events and scores them: Accidental_Selections,
// the median time to select, and what would be spoken or alerted.
//
// Pure: time is an input (every sample carries its tMs), and nothing reads a clock, the DOM or storage. The one piece
// of hidden state is the smoothing filter inside createPointerStream, which is a closure over plain values.
// It imports sim/, pointer/, selection/, board/, and copy/ and skins/ (outside the chain, so any stage may import them).
// It never imports speech/, log/ or alert/. It uses no Vite-only syntax (no import.meta.glob, no ?raw, no CSS), so
// scripts/dwell-sweep.mjs can run it in plain Node. The ghost profiles arrive as arguments, because sim/profiles.ts
// loads them with import.meta.glob.
//
// Calibration (spec camera-calibration, 9.6): a run maps through a Calibration_fixture (sim/fixtures.ts) the way the
// app maps through a session's result. The ghost simulator works in poses relative to the fixture's neutral, as it
// always did; the runner adds the neutral to make the pose the tracker would see, and the pointer takes it off again
// before mapping through the fixture's range. With the default fixture nothing changes: first-slice's runs are its runs.

import { isSpokenTargetId, sentence } from '../copy/index.ts';
import type { TargetId } from '../copy/index.ts';
import { DEFAULT_RANGE, mapPoseToBoard, poseForPosition } from '../pointer/mapper.ts';
import type { RangeDeg } from '../pointer/mapper.ts';
import type { PointerSample } from '../pointer/sample.ts';
import { initialSmoothingState, recentre, smoothingConfigFor, smoothingStep } from '../pointer/smoothing.ts';
import type { SmoothingConfig, SmoothingState } from '../pointer/smoothing.ts';
import { DEFAULT_DWELL_MS, initialEngineState, step as engineStep, TUNED_ENGINE } from '../selection/engine.ts';
import type { ActiveTarget, EngineConfig, EngineEnv, EngineEvent, EngineState, Level } from '../selection/types.ts';
import { startSkins } from '../skins/skin.ts';
import type { HeadPose } from '../tracking/pose.ts';
import { demoFrame, DEMO_REST_MS, aimDurationMs } from '../sim/demo.ts';
import { pose as ghostPose } from '../sim/ghost.ts';
import type { GhostMode } from '../sim/ghost.ts';
import type { GhostProfile } from '../sim/pose-types.ts';
import { DEFAULT_RANGE_FIXTURE, absolutePose, relativePose } from '../sim/fixtures.ts';
import type { CalibrationFixture } from '../sim/fixtures.ts';
import { demoScript } from './demo-script.ts';
import { layoutEntry, REFERENCE_WIDTH_UNITS, isNarrowScreen, restZone, shownTargetIds, targetRect } from './layout.ts';
import type { Level2Page } from './layout.ts';
import { buildScreen, EMPTY_STRIP, NO_PAUSE_MESSAGE, showSentence } from './model.ts';
import type { PauseMessageState, StripState } from './model.ts';

// ---------------------------------------------------------------------------------------------------------------
// Constants (TUNE where marked).
// ---------------------------------------------------------------------------------------------------------------

/** Pointer samples per simulated second (TUNE). */
export const SAMPLE_HZ = 30;
/** Simulated length of a Rest_Run (Requirement 23.1). */
export const REST_RUN_MINUTES = 60;
/** Simulated length of an Active_Use_Run (Requirement 23.2). */
export const ACTIVE_USE_MINUTES = 10;
/** Simulated time of fatigue before the Fatigue_Reach_Run aims (Requirement 23.3, TUNE). */
export const FATIGUE_WARMUP_MINUTES = 30;
/** Time allowed to select CALL or YES, CALL after aiming at it (Requirement 23.3, TUNE). */
export const REACH_WINDOW_MS = 10_000;

// The engine's other TUNE values (the guard, the held-roll pause and the roll gate, Re_Arm) live with the engine, in
// TUNED_ENGINE, so the app, this runner and the sweep share one set.

// ---------------------------------------------------------------------------------------------------------------------
// Goals and engine configuration.
// ---------------------------------------------------------------------------------------------------------------------

/** The engine configuration for a Board width and a Dwell_Time, with the Rest_Zone from the Layout_Table. */
export function engineConfigFor(widthUnits: number, dwellMs: number): EngineConfig {
  return { dwellMs, restZone: restZone(widthUnits), ...TUNED_ENGINE };
}

/**
 * The head pose that puts the pointer at the centre of a Target or Confirm_Target (Requirement 5.4), relative to the
 * neutral and through a calibrated range.
 */
export function goalPoseFor(id: TargetId, widthUnits: number, range: RangeDeg = DEFAULT_RANGE): HeadPose {
  const r = targetRect(id, widthUnits);
  return poseForPosition({ x: r.x + r.w / 2, y: r.y + r.h / 2 }, widthUnits, range);
}

// ---------------------------------------------------------------------------------------------------------------------
// Pose sources and segments.
// ---------------------------------------------------------------------------------------------------------------------

/** What the simulated head does at one moment: its raw pose (null while the face is out) and the Target it aims at. */
export type PoseFrame = { pose: HeadPose | null; targetId: TargetId | null };
/** A function from time to a PoseFrame. Time only moves forward when the caller uses it that way. */
export type PoseSource = (tMs: number) => PoseFrame;

/** One stretch of a run: rest, or an aim at one Target. Segments are in time order and cover the whole run. */
export type Segment = {
  startMs: number;
  endMs: number;
  mode: GhostMode;
  goal: HeadPose | null;
  targetId: TargetId | null;
};

/** The index of the segment that holds tMs, or -1 before the first segment. Binary search over start times. */
function segmentIndexAt(segments: readonly Segment[], tMs: number): number {
  let lo = 0;
  let hi = segments.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const seg = segments[mid];
    if (seg === undefined) break;
    if (seg.startMs <= tMs) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

/**
 * A pose source that follows a fixed list of segments with the ghost simulator. The goals are relative to the
 * fixture's neutral; the pose handed on is the absolute one, the neutral added, as the tracker would report it.
 */
export function segmentSource(
  profile: GhostProfile,
  seed: number,
  segments: readonly Segment[],
  calibration: CalibrationFixture = DEFAULT_RANGE_FIXTURE,
): PoseSource {
  return (tMs) => {
    const seg = segments[Math.max(0, segmentIndexAt(segments, tMs))];
    if (seg === undefined) throw new Error('sim-runner: no segment covers this time');
    const relative = ghostPose(profile, seed, seg.mode, seg.goal, tMs);
    return { pose: relative === null ? null : absolutePose(calibration, relative), targetId: seg.targetId };
  };
}

/** A pose source that follows the demo schedule (sim/demo.ts) over the Level's demo script (board/demo-script.ts). */
export function demoSource(
  profile: GhostProfile,
  seed: number,
  level: Level,
  widthUnits: number,
  dwellMs: number,
): PoseSource {
  const ids = demoScript(level);
  const goals = ids.map((id) => goalPoseFor(id, widthUnits));
  return (tMs) => {
    const frame = demoFrame(profile, seed, goals, dwellMs, tMs);
    const targetId = frame.goalIndex === null ? null : (ids[frame.goalIndex] ?? null);
    return { pose: frame.pose, targetId };
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The pointer: head pose to Pointer_Sample, through the mapper and the smoothing.
// ---------------------------------------------------------------------------------------------------------------------

/** One tick of the pointer: the Pointer_Sample the engine reads, and the Target the simulated head aims at. */
export type PointerFrame = { sample: PointerSample; targetId: TargetId | null };

/**
 * A pointer stream over a pose source. Each call takes the next time (in order) and returns the sample. Per sample:
 * the fixture's neutral is taken off the pose (9.1, 9.4), the soft neutral estimate comes off what is left, the pose
 * is mapped to the Board through the fixture's range, and the smoothing filters the position. The engine reads the
 * pose relative to the fixture's neutral, so the roll gate and the below-range pause measure from it. The smoothing
 * state lives in the closure, and nothing else is kept.
 */
export function createPointerStream(
  widthUnits: number,
  source: PoseSource,
  smoothing: SmoothingConfig | undefined = undefined,
  calibration: CalibrationFixture = DEFAULT_RANGE_FIXTURE,
): (tMs: number) => PointerFrame {
  // The neutral estimate's time constant follows the range, so a drift's lag stays put in Board units.
  const config = smoothing ?? smoothingConfigFor(calibration.range);
  let state: SmoothingState = initialSmoothingState();
  return (tMs) => {
    const frame = source(tMs);
    const pose = frame.pose === null ? null : relativePose(calibration, frame.pose);
    const mapped = pose === null ? null : mapPoseToBoard(recentre(pose, state), widthUnits, calibration.range);
    const zone = restZone(widthUnits);
    const inRestZone = mapped !== null && mapped.x >= zone.x && mapped.x <= zone.x + zone.w && mapped.y >= zone.y && mapped.y <= zone.y + zone.h;
    const next = smoothingStep(state, { tMs, position: mapped, pose, inRestZone }, config);
    state = next.state;
    return {
      sample: { tMs, position: next.position, pose, source: 'demo' },
      targetId: frame.targetId,
    };
  };
}

/**
 * The runtime demo pointer for src/main.ts (task 14.10): a pointer stream that follows the demo schedule for one
 * profile and Level. The caller passes the time on each frame and gets the Pointer_Sample back. Demo speech and the
 * Demo_Session flag are main's business, not this module's.
 */
export function createDemoPointer(options: {
  profile: GhostProfile;
  seed: number;
  level: Level;
  widthUnits?: number;
  dwellMs?: number;
}): (tMs: number) => PointerFrame {
  const widthUnits = options.widthUnits ?? REFERENCE_WIDTH_UNITS;
  const dwellMs = options.dwellMs ?? DEFAULT_DWELL_MS;
  return createPointerStream(
    widthUnits,
    demoSource(options.profile, options.seed, options.level, widthUnits, dwellMs),
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The simulation loop.
// ---------------------------------------------------------------------------------------------------------------------

/** What one tick of a simulation looked at: the sample, the engine state after the tick and the events it emitted. */
export type SimTick = {
  tMs: number;
  sample: PointerSample;
  activeTargets: readonly ActiveTarget[];
  state: EngineState;
  events: readonly EngineEvent[];
};

export type SimOptions = {
  level: Level;
  page?: Level2Page;
  widthUnits: number;
  dwellMs: number;
  durationMs: number;
  source: PoseSource;
  /** Optional observer, called after every tick. Used by the safety properties that check the charge at every tick. */
  onTick?: (tick: SimTick) => void;
  /** The time of the first sample (0 by default). A run that continues an earlier piece starts where it stopped. */
  startMs?: number;
  /** The state an earlier piece handed on, so this piece continues the same session. */
  resume?: SimResume;
  /** Stop after the tick that selects this Target, so a run can react to a Selection the way a patient would. */
  stopWhenSelected?: TargetId;
  /** The calibration the Board maps through. The Default_Range when none is given. */
  calibration?: CalibrationFixture;
};

/** What a simulation piece hands to the next one: the engine and screen state, and the pointer stream with its filter. */
export type SimResume = {
  engine: EngineState;
  strip: StripState;
  pauseMessage: PauseMessageState;
  pointer: (tMs: number) => PointerFrame;
};

/** What a simulation produced: every engine event in order, and the sentences the patient would hear, in order. */
export type SimTrace = {
  events: EngineEvent[];
  sentences: string[];
  /** For continuing the session in a later piece. */
  resume?: SimResume;
  /** The time of the last tick that ran; null when no tick did. */
  lastTickMs?: number | null;
};

/** The time between two samples, in ms. */
const SAMPLE_MS = 1000 / SAMPLE_HZ;

/** The sentence an engine event makes spoken, or null. Selections of spoken Targets and confirmed alerts speak. */
function sentenceOf(event: EngineEvent): string | null {
  if (event.kind === 'selection') return isSpokenTargetId(event.id) ? sentence(event.id) : null;
  if (event.kind === 'speak') return isSpokenTargetId(event.textKey) ? sentence(event.textKey) : event.textKey;
  return null;
}

/**
 * Runs the simulation at SAMPLE_HZ for durationMs. Each tick: the pointer makes a sample; the screen model gives the
 * Targets that may charge and the pause message (the values from the tick before, as the app does); the engine steps.
 * The Message_Strip follows the sentences the engine's events make, so an overlay can cover a Target as it does
 * in the app. A simulation always runs with the Ward skin and a Demo_Session, because the runner is not the patient.
 */
export function simulate(options: SimOptions): SimTrace {
  const W = options.widthUnits;
  const config = engineConfigFor(W, options.dwellMs);
  const env: EngineEnv = {
    tabHidden: false,
    narrowScreen: isNarrowScreen(W),
    pausedForCare: false,
    careEndsAtMs: null,
    hasInput: true,
    soundUnlocked: true,
  };
  const skin = startSkins({ demoSession: true, addressCandlelight: false });
  const pointer = options.resume?.pointer ?? createPointerStream(W, options.source, undefined, options.calibration);
  const page: Level2Page = options.page ?? 1;
  const startMs = options.startMs ?? 0;

  let engine = options.resume?.engine ?? initialEngineState();
  let strip: StripState = options.resume?.strip ?? EMPTY_STRIP;
  let pauseMessage: PauseMessageState = options.resume?.pauseMessage ?? NO_PAUSE_MESSAGE;
  const events: EngineEvent[] = [];
  const sentences: string[] = [];
  let lastTickMs: number | null = null;

  for (let k = 0; ; k++) {
    const tMs = startMs + Math.round((k * 1000) / SAMPLE_HZ);
    if (tMs >= options.durationMs) break;
    lastTickMs = tMs;
    const frame = pointer(tMs);
    const screen = buildScreen({
      engine,
      env,
      level: options.level,
      page,
      widthUnits: W,
      skin,
      tMs,
      utcOffsetMin: 0,
      speechAvailable: true,
      strip,
      pauseMessage,
      selectionCue: null,
    });
    pauseMessage = screen.pauseMessage;
    const result = engineStep(engine, frame.sample, screen.activeTargets, config, env);
    engine = result.state;
    options.onTick?.({
      tMs,
      sample: frame.sample,
      activeTargets: screen.activeTargets,
      state: result.state,
      events: result.events,
    });
    for (const event of result.events) {
      events.push(event);
      const said = sentenceOf(event);
      if (said !== null) {
        sentences.push(said);
        strip = showSentence(said, tMs);
      }
    }
    if (
      options.stopWhenSelected !== undefined
      && result.events.some((event) => event.kind === 'selection' && event.id === options.stopWhenSelected)
    ) {
      break;
    }
  }
  return { events, sentences, resume: { engine, strip, pauseMessage, pointer }, lastTickMs };
}

// ---------------------------------------------------------------------------------------------------------------------
// Scoring.
// ---------------------------------------------------------------------------------------------------------------------

/** One aim: the Target, when it started, and how long after that the first Selection of it came (null if none). */
export type AimResult = { targetId: TargetId; startMs: number; selectedAfterMs: number | null };

export type RunReport = {
  /** Every Selection in the run. */
  selections: number;
  /**
   * Accidental_Selections (glossary): any Selection during an aim other than the first Selection of the aimed Target.
   * A Selection of another Target counts, a second Selection of the aimed Target counts, and every Selection during
   * rest counts.
   */
  accidentalSelections: number;
  /** The engine's `speak` events: confirmed urgent Targets and SPEAK (Requirements 13 and 23.1). */
  speakEvents: number;
  /** The engine's `alert-start` events. */
  alertStarts: number;
  /** The sentences the patient would hear, selections of spoken Targets included, in order. */
  sentences: string[];
  /** One entry per aim, in time order. */
  aims: AimResult[];
  /** The median of selectedAfterMs over the aims that selected, or null when none did. */
  medianTimeToSelectMs: number | null;
};

/** The median of a list of numbers, or null for an empty list. */
function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const hi = sorted[mid];
  if (hi === undefined) return null;
  if (sorted.length % 2 === 1) return hi;
  const lo = sorted[mid - 1];
  return lo === undefined ? null : (lo + hi) / 2;
}

/**
 * Scores a trace against the segments that produced it. A Selection counts as accidental unless it is the first
 * Selection of the aimed Target inside its own aim window.
 */
export function scoreRun(trace: Pick<SimTrace, 'events' | 'sentences'>, segments: readonly Segment[]): RunReport {
  const aims: AimResult[] = [];
  const aimBySegment = new Map<number, AimResult>();
  segments.forEach((seg, i) => {
    if (seg.mode === 'aim' && seg.targetId !== null) {
      const aim: AimResult = { targetId: seg.targetId, startMs: seg.startMs, selectedAfterMs: null };
      aims.push(aim);
      aimBySegment.set(i, aim);
    }
  });

  let selections = 0;
  let accidentalSelections = 0;
  let speakEvents = 0;
  let alertStarts = 0;
  const firstSelectionSeen = new Set<number>();
  for (const event of trace.events) {
    if (event.kind === 'speak') speakEvents += 1;
    if (event.kind === 'alert-start') alertStarts += 1;
    if (event.kind !== 'selection') continue;
    selections += 1;
    const i = segmentIndexAt(segments, event.tMs);
    const seg = segments[i];
    const aim = aimBySegment.get(i);
    const isFirstOfAimed =
      seg !== undefined && aim !== undefined && seg.targetId === event.id && !firstSelectionSeen.has(i);
    if (!isFirstOfAimed || aim === undefined) {
      accidentalSelections += 1;
      continue;
    }
    firstSelectionSeen.add(i);
    aim.selectedAfterMs = event.tMs - aim.startMs;
  }

  const times = aims.flatMap((a) => (a.selectedAfterMs === null ? [] : [a.selectedAfterMs]));
  return {
    selections,
    accidentalSelections,
    speakEvents,
    alertStarts,
    sentences: trace.sentences,
    aims,
    medianTimeToSelectMs: median(times),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The three simulation checks (Requirement 23.1 to 23.3).
// ---------------------------------------------------------------------------------------------------------------------

export type RunOptions = {
  level: Level;
  page?: Level2Page;
  widthUnits?: number;
  dwellMs?: number;
  /** The calibration the Board maps through (Requirement 9.6). The Default_Range when none is given. */
  calibration?: CalibrationFixture;
};

/** A seeded, small generator (mulberry32). Used only to choose the aim order, so the same seed gives the same order. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Consecutive rest and aim stretches, one aim per id in order, from startMs until endMs. */
function aimSegments(o: {
  startMs: number;
  endMs: number;
  ids: readonly TargetId[];
  aimMs: number;
  restMs: number;
  widthUnits: number;
  range: RangeDeg;
}): Segment[] {
  const out: Segment[] = [];
  let t = o.startMs;
  let i = 0;
  while (t < o.endMs) {
    const restEnd = Math.min(t + o.restMs, o.endMs);
    out.push({ startMs: t, endMs: restEnd, mode: 'rest', goal: null, targetId: null });
    t = restEnd;
    if (t >= o.endMs) break;
    const id = o.ids[i];
    if (id === undefined) throw new Error('sim-runner: ran out of aim targets');
    const aimEnd = Math.min(t + o.aimMs, o.endMs);
    out.push({ startMs: t, endMs: aimEnd, mode: 'aim', goal: goalPoseFor(id, o.widthUnits, o.range), targetId: id });
    t = aimEnd;
    i += 1;
  }
  return out;
}

/** The Targets an Active_Use_Run aims at: every shown non-urgent Target. Paging switches are left out (the runner keeps one page). */
function nonUrgentIds(level: Level, page: Level2Page): TargetId[] {
  return shownTargetIds(level, page).filter((id) => {
    const entry = layoutEntry(id);
    return entry !== undefined && entry.kind !== 'urgent' && entry.kind !== 'switch';
  });
}

/** `count` ids in seeded order, made of shuffled copies of `ids` one after another. */
function shuffledCycles(ids: readonly TargetId[], count: number, rng: () => number): TargetId[] {
  if (ids.length === 0) throw new Error('sim-runner: no Targets to aim at');
  const out: TargetId[] = [];
  while (out.length < count) {
    const cycle = [...ids];
    for (let i = cycle.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      const a = cycle[i];
      const b = cycle[j];
      if (a === undefined || b === undefined) throw new Error('sim-runner: shuffle index out of range');
      cycle[i] = b;
      cycle[j] = a;
    }
    out.push(...cycle);
  }
  return out.slice(0, count);
}

function resolve(options: RunOptions): Required<Omit<RunOptions, 'page'>> & { page: Level2Page } {
  return {
    level: options.level,
    page: options.page ?? 1,
    widthUnits: options.widthUnits ?? REFERENCE_WIDTH_UNITS,
    dwellMs: options.dwellMs ?? DEFAULT_DWELL_MS,
    calibration: options.calibration ?? DEFAULT_RANGE_FIXTURE,
  };
}

/**
 * Rest_Run (Requirement 23.1): the head rests in the middle for `minutes` of simulated time. Every Selection is
 * accidental, and the speech and alert counts show what would have been said or raised.
 */
export function restRun(
  profile: GhostProfile,
  seed: number,
  options: RunOptions & { minutes?: number },
): RunReport {
  const r = resolve(options);
  const durationMs = (options.minutes ?? REST_RUN_MINUTES) * 60_000;
  const segments: Segment[] = [{ startMs: 0, endMs: durationMs, mode: 'rest', goal: null, targetId: null }];
  const trace = simulate({
    level: r.level,
    page: r.page,
    widthUnits: r.widthUnits,
    dwellMs: r.dwellMs,
    durationMs,
    source: segmentSource(profile, seed, segments, r.calibration),
    calibration: r.calibration,
  });
  return scoreRun(trace, segments);
}

/**
 * Active_Use_Run (Requirement 23.2): the head rests, then aims at one non-urgent Target at a time, in seeded order,
 * for `minutes` of simulated time. Every rest and aim has the length the demo schedule uses, so a Selection has room
 * to happen inside its aim.
 */
export function activeUseTrace(
  profile: GhostProfile,
  seed: number,
  options: RunOptions & { minutes?: number },
): { report: RunReport; trace: SimTrace; segments: Segment[] } {
  const r = resolve(options);
  const durationMs = (options.minutes ?? ACTIVE_USE_MINUTES) * 60_000;
  const aimMs = aimDurationMs(r.dwellMs);
  const slotMs = DEMO_REST_MS + aimMs;
  const count = Math.ceil(durationMs / slotMs) + 1;
  const ids = shuffledCycles(nonUrgentIds(r.level, r.page), count, mulberry32(seed));
  const segments = aimSegments({
    startMs: 0,
    endMs: durationMs,
    ids,
    aimMs,
    restMs: DEMO_REST_MS,
    widthUnits: r.widthUnits,
    range: r.calibration.range,
  });
  const trace = simulate({
    level: r.level,
    page: r.page,
    widthUnits: r.widthUnits,
    dwellMs: r.dwellMs,
    durationMs,
    source: segmentSource(profile, seed, segments, r.calibration),
    calibration: r.calibration,
  });
  return { report: scoreRun(trace, segments), trace, segments };
}

/** An Active_Use_Run, scored (see activeUseTrace for the trace and segments). */
export function activeUseRun(
  profile: GhostProfile,
  seed: number,
  options: RunOptions & { minutes?: number },
): RunReport {
  return activeUseTrace(profile, seed, options).report;
}

const OWN_CONFIRM: Readonly<Record<string, string>> = { call: 'confirm-call', 'cant-breathe': 'confirm-cant-breathe' };

/**
 * How many alert-start events are not preceded by the SAF-2 chain: a selection of the Urgent_Target's own
 * Confirm_Target, then a confirmed confirm-close for that Urgent_Target at the same time, then the alert-start.
 * The engine emits these three events together, so the chain is checked by position.
 */
export function unconfirmedAlertStarts(events: readonly EngineEvent[]): number {
  let count = 0;
  events.forEach((event, i) => {
    if (event.kind !== 'alert-start') return;
    const close = i >= 1 ? events[i - 1] : undefined;
    const select = i >= 2 ? events[i - 2] : undefined;
    const confirmId = OWN_CONFIRM[event.urgent];
    const chained =
      close?.kind === 'confirm-close' &&
      close.confirmed &&
      close.urgent === event.urgent &&
      select?.kind === 'selection' &&
      select.id === confirmId;
    if (!chained) count += 1;
  });
  return count;
}

/**
 * Fatigue_Reach_Run (Requirement 23.3): after `warmupMinutes` of the profile's fatigue, the head aims at CALL, then at
 * YES, CALL, then at CAN'T BREATHE, then at YES, CAN'T BREATHE. Each aim lasts until the Target is selected, or
 * `windowMs` if it never is; then the head rests and goes on to the next, the way a patient who means to confirm
 * would. The aims[] result says, for each step, whether and when it selected. The check passes when every step
 * selected within the window.
 *
 * Why each aim ends at its Selection (spec camera-calibration, Requirement 17): a head parked outside the Rest_Zone
 * for 8 s without a Selection may charge no Urgent_Target, and an open Confirm_Offer closes as not confirmed. A
 * script that sat on CALL for the whole window after selecting it would lose the offer before it ever looked at the
 * confirm, which measures the park rule, not reach. Holding the head still was never what the run meant to test.
 */
export function fatigueReachRun(
  profile: GhostProfile,
  seed: number,
  options: RunOptions & { warmupMinutes?: number; windowMs?: number },
): RunReport {
  const r = resolve(options);
  const warmupMs = (options.warmupMinutes ?? FATIGUE_WARMUP_MINUTES) * 60_000;
  const windowMs = options.windowMs ?? REACH_WINDOW_MS;
  const ids: TargetId[] = ['call', 'confirm-call', 'cant-breathe', 'confirm-cant-breathe'];
  const segments: Segment[] = [{ startMs: 0, endMs: warmupMs, mode: 'rest', goal: null, targetId: null }];
  const piece = { level: r.level, page: r.page, widthUnits: r.widthUnits, dwellMs: r.dwellMs, calibration: r.calibration };
  const events: EngineEvent[] = [];
  const sentences: string[] = [];

  const runPiece = (fromMs: number, toMs: number, resume: SimResume | undefined, stopWhenSelected?: TargetId): SimTrace => {
    const trace = simulate({
      ...piece,
      startMs: fromMs,
      durationMs: toMs,
      source: segmentSource(profile, seed, segments, r.calibration),
      resume,
      stopWhenSelected,
    });
    events.push(...trace.events);
    sentences.push(...trace.sentences);
    return trace;
  };

  // The warmup, then rest and aim for each Target in turn. A Confirm_Target is reached straight from its Urgent_Target,
  // the way a patient who means to call moves (and the way the engine's rules read it, GT-7g): a head that came back to
  // the Rest_Zone between the two has let the question go, so the offer would already be closed as not confirmed.
  let resume: SimResume | undefined = runPiece(0, warmupMs, undefined).resume;
  let tMs = warmupMs;
  let previousId: TargetId | null = null;
  for (const id of ids) {
    const straightFromUrgent = id.startsWith('confirm-') && previousId !== null && OWN_CONFIRM[previousId] === id;
    if (!straightFromUrgent) {
      segments.push({ startMs: tMs, endMs: tMs + DEMO_REST_MS, mode: 'rest', goal: null, targetId: null });
      resume = runPiece(tMs, tMs + DEMO_REST_MS, resume).resume;
      tMs += DEMO_REST_MS;
    }
    previousId = id;

    const aimEndMs = tMs + windowMs;
    segments.push({ startMs: tMs, endMs: aimEndMs, mode: 'aim', goal: goalPoseFor(id, r.widthUnits, r.calibration.range), targetId: id });
    const trace = runPiece(tMs, aimEndMs, resume, id);
    resume = trace.resume;
    // The aim ended at its Selection, or at the window. One sample more, so the next rest starts on the next tick.
    const stoppedAtMs = trace.lastTickMs == null ? aimEndMs : trace.lastTickMs + Math.round(SAMPLE_MS);
    const aim = segments[segments.length - 1];
    if (aim !== undefined) aim.endMs = Math.min(stoppedAtMs, aimEndMs);
    tMs = aim?.endMs ?? aimEndMs;
  }
  return scoreRun({ events, sentences }, segments);
}
