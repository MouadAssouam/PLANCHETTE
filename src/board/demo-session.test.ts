// The simulated patient's session (src/board/demo-session.ts; spec candlelight-costume, CND-62).
//
// The session is pure: time and a world are its inputs. These tests pin what the judge's link relies on — the head
// follows the calibration's prompts, the plan of each Level after them, the rests between — on a world they hold.

import { describe, expect, it } from 'vitest';
import { GHOST_PROFILES } from '../sim/profiles.ts';
import type { GhostProfile } from '../sim/pose-types.ts';
import { DEFAULT_RANGE_FIXTURE, relativePose } from '../sim/fixtures.ts';
import type { CalibrationFixture } from '../sim/fixtures.ts';
import { mapPoseToBoard } from '../pointer/mapper.ts';
import { DEFAULT_DWELL_MS, TUNED_ENGINE, YAW_JUMP_DEG, initialEngineState, step as engineStep } from '../selection/engine.ts';
import { restZone, shownTargetIds, targetRect } from './layout.ts';
import { LANGUAGE_CODES } from '../copy/index.ts';
import type { CalibrationStepId } from '../copy/index.ts';
import {
  calibrationGoal,
  createDemoSession,
  DEMO_AIM_EASE_MS,
  DEMO_ARRIVE_MS,
  DEMO_CARD_LOOK_MS,
  DEMO_GIVE_UP_GRACE_MS,
  DEMO_NURSE_PLAN,
  DEMO_PAIN_PHRASE,
  DEMO_PLANS,
  DEMO_NURSE_ASKS_AFTER_MS,
  DEMO_QUESTION_READ_MS,
  DEMO_WORDS,
  demoPlanFor,
  NURSE_PAIN_CHECK,
  nurseCueOf,
  DEMO_PHRASE_REST_MS,
  DEMO_REACH_EASE_MS,
  DEMO_SETBACK_MS,
  DEMO_SIGHT_MAX_DEG,
  DEMO_SIGHT_MS,
  DEMO_STEP_GAP_MS,
  DEMO_WAIT_FOR_TARGET_MS,
  preludeFor,
} from './demo-session.ts';
import type { DemoSession, DemoSessionFrame, DemoTarget, DemoWorld } from './demo-session.ts';

function profileNamed(name: string): GhostProfile {
  const profile = GHOST_PROFILES.find((p) => p.name === name);
  if (profile === undefined) throw new Error(`no ghost profile named ${name}`);
  return profile;
}
const FATIGUE = profileNamed('fatigue');   // no tremor, no drift: its pose is the goal it is given

const WIDTH = 160;
const DT = 50;
/** A rest: the way home and the phrase's rest after it. */
const REST = DEMO_AIM_EASE_MS + DEMO_PHRASE_REST_MS;

/** The Level 1 Targets as the layout places them, in Board_Units (YES left of the Rest_Zone, NO right of it). */
const YES: DemoTarget = { id: 'yes', rect: { x: 39, y: 37, w: 25, h: 26 }, chargeable: true };
const NO: DemoTarget = { id: 'no', rect: { x: 96, y: 37, w: 25, h: 26 }, chargeable: true };
const target = (id: string): DemoTarget => ({ id, rect: { x: 0, y: 0, w: 1, h: 1 }, chargeable: true });

/** A world the test holds: every member is a field it can change between frames. */
function makeWorld(targets: DemoTarget[]) {
  const state = {
    step: null as CalibrationStepId | null,
    /** The calibration session is held at "Continue calibration?". */
    held: false,
    /** The board would charge nothing (a pause, the guard, Re_Arm). */
    boardHeld: false,
    thanks: false,
    level: 1 as 1 | 2 | 3,
    targets,
    fixture: DEFAULT_RANGE_FIXTURE as CalibrationFixture,
    cardLiftsAlone: false,
    /** The nurse drawer is open. */
    nurseAtBoard: false,
    /** The Spelling_Line's text. */
    spelled: '',
  };
  const world: DemoWorld = {
    calibrationStep: () => state.step,
    calibrationHeld: () => state.held,
    calibrationThanks: () => state.thanks,
    level: () => state.level,
    targets: () => state.targets,
    cardLiftsAlone: () => state.cardLiftsAlone,
    held: () => state.boardHeld,
    nurseAtBoard: () => state.nurseAtBoard,
    spelling: () => state.spelled,
    belowRangePitchDeg: () => 11,   // the board's line: 8° under the neutral, and 3° more (spec 2, 9.3)
    fixture: () => state.fixture,
  };
  return { state, world };
}

/** Steps the session by DT and returns the frame. Time lives in the session's caller, as in main.ts. */
function stepper(session: DemoSession, startMs = 0): () => DemoSessionFrame {
  let t = startMs;
  return () => {
    t += DT;
    return session.frame(t);
  };
}

const last = <T>(xs: readonly T[]): T => xs[xs.length - 1] as T;
const yawOf = (f: DemoSessionFrame): number => f.absolutePose?.yawDeg ?? Number.NaN;

/** Steps until the session aims at `id` (null: until it rests), and returns every frame; fails when it never does within `capMs`. */
function untilAiming(session: DemoSession, step: () => DemoSessionFrame, id: string | null, capMs: number): DemoSessionFrame[] {
  const frames: DemoSessionFrame[] = [];
  for (let t = 0; t < capMs; t += DT) {
    const f = step();
    frames.push(f);
    if (session.aimingAt() === id) return frames;
  }
  throw new Error(`the session never ${id === null ? 'rested' : `aimed at ${id}`} within ${capMs} ms`);
}
/** Whether the session aimed at anything over these frames, each read right after it was taken. */
const aimsNothing = (session: DemoSession, step: () => DemoSessionFrame, count: number): DemoSessionFrame[] => {
  const frames: DemoSessionFrame[] = [];
  for (let i = 0; i < count; i += 1) {
    frames.push(step());
    expect(session.aimingAt(), `frame ${i}`).toBeNull();
  }
  return frames;
};

describe('CND-62: the simulated patient follows the calibration', () => {
  it("the head rests on STILL, eases to each step's full reach without a snap, holds, and rests through the thank-you", () => {
    const { state, world } = makeWorld([]);
    const session = createDemoSession(FATIGUE, FATIGUE.seed, WIDTH, DEFAULT_DWELL_MS, world);
    const step = stepper(session);
    state.step = 'neutral';
    const still = Array.from({ length: 30 }, step);   // 1.5 s
    for (const f of still) {
      expect(f.targetId).toBeNull();
      expect(f.absolutePose).toEqual({ yawDeg: 0, pitchDeg: 0, rollDeg: 0 });
    }
    expect(session.aimingAt()).toBeNull();

    for (const stepId of ['right', 'left', 'up', 'down'] as const) {
      state.step = stepId;
      const frames = Array.from({ length: Math.ceil((DEMO_REACH_EASE_MS + 300) / DT) }, step);
      const goal = calibrationGoal(FATIGUE, stepId);
      const pose = last(frames).absolutePose;
      expect(pose?.yawDeg, stepId).toBeCloseTo(goal.yawDeg, 1);   // the profile's fatigue takes a hundredth of a degree
      expect(pose?.pitchDeg, stepId).toBeCloseTo(goal.pitchDeg, 1);
      expect(pose?.rollDeg, stepId).toBe(0);
      // No snap: the turn is spread over the whole ease. The longest is RIGHT's way to LEFT, 50° in 2000 ms, whose
      // steepest 50 ms (the middle of the ease) is 1.9°.
      for (let i = 1; i < frames.length; i += 1) {
        const before = frames[i - 1]!.absolutePose;
        const now = frames[i]!.absolutePose;
        if (before === null || now === null) throw new Error(`${stepId}, frame ${i}: no pose`);
        const moved = Math.max(Math.abs(now.yawDeg - before.yawDeg), Math.abs(now.pitchDeg - before.pitchDeg));
        expect(moved, `${stepId}, frame ${i}`).toBeLessThan(4);
      }
      for (const f of frames) expect(f.targetId).toBeNull();
      expect(session.aimingAt()).toBeNull();
    }

    // The thank-you: back to rest.
    state.thanks = true;
    const thanks = Array.from({ length: Math.ceil((DEMO_REACH_EASE_MS + 300) / DT) }, step);
    expect(last(thanks).absolutePose?.yawDeg).toBeCloseTo(0, 5);
    expect(last(thanks).absolutePose?.pitchDeg).toBeCloseTo(0, 5);
  });

  it('a session held at "Continue calibration?" waits at rest, as a patient would', () => {
    const { state, world } = makeWorld([]);
    const session = createDemoSession(FATIGUE, FATIGUE.seed, WIDTH, DEFAULT_DWELL_MS, world);
    const step = stepper(session);
    state.step = 'right';
    const right = Array.from({ length: Math.ceil((DEMO_REACH_EASE_MS + 300) / DT) }, step);
    expect(last(right).absolutePose?.yawDeg).toBeCloseTo(FATIGUE.rangeDeg.right, 1);
    state.held = true;
    const held = Array.from({ length: Math.ceil((DEMO_REACH_EASE_MS + 300) / DT) }, step);
    expect(last(held).absolutePose?.yawDeg).toBeCloseTo(0, 5);
  });
});

describe('CND-62: after the sweep, the plan of the Level', () => {
  it('Level 1: a rest, then YES; the board says it was selected: the head rests, then turns to NO; then the plan starts again', () => {
    const { world } = makeWorld([YES, NO]);
    const session = createDemoSession(FATIGUE, FATIGUE.seed, WIDTH, DEFAULT_DWELL_MS, world);
    const step = stepper(session);
    // Nothing is aimed at through the rest after the sweep (the way home and the phrase's rest), then YES: the yaw goes
    // left, toward YES's centre, through the Default_Range.
    const frames = untilAiming(session, step, 'yes', REST + DT + 100);
    expect(frames.length).toBeGreaterThanOrEqual(REST / DT);
    expect(session.aimingAt()).toBe('yes');
    const arrived = Array.from({ length: Math.ceil((DEMO_AIM_EASE_MS + 200) / DT) }, step);
    expect(last(arrived).targetId).toBe('yes');
    expect(yawOf(last(arrived))).toBeLessThan(-2);

    // Selected: the head goes home and pauses a step's gap, then NO.
    session.note('yes');
    const toNo = untilAiming(session, step, 'no', REST + 2 * DT);
    expect(toNo.length).toBeGreaterThanOrEqual(REST / DT);   // YES was a phrase on its own: a phrase's rest
    Array.from({ length: Math.ceil((DEMO_AIM_EASE_MS + 200) / DT) }, step);
    expect(yawOf(session.frame(last(toNo).sample.tMs + DEMO_AIM_EASE_MS + 200))).toBeGreaterThan(2);

    // NO ended the plan's last phrase: a phrase's rest, then the plan is back at its first.
    session.note('no');
    const again = untilAiming(session, step, 'yes', REST + 3 * DT);
    expect(again.length).toBeGreaterThanOrEqual(REST / DT - 1);
  });

  it('a selection that is not the one aimed at changes nothing', () => {
    const { world } = makeWorld([YES, NO]);
    const session = createDemoSession(FATIGUE, FATIGUE.seed, WIDTH, DEFAULT_DWELL_MS, world);
    const step = stepper(session);
    untilAiming(session, step, 'yes', REST + 200);
    session.note('call');
    const after = Array.from({ length: 40 }, step);   // two seconds
    for (const f of after) expect(f.targetId).toBe('yes');
  });

  it('while the board holds — a pause, the head-drop guard, Re_Arm — the head waits at rest, and leaves only when it is over', () => {
    const { state, world } = makeWorld([YES, NO]);
    state.boardHeld = true;
    const session = createDemoSession(FATIGUE, FATIGUE.seed, WIDTH, DEFAULT_DWELL_MS, world);
    const step = stepper(session);
    const waiting = Array.from({ length: 100 }, step);   // five seconds
    for (const f of waiting) expect(f.targetId).toBeNull();
    expect(last(waiting).absolutePose?.yawDeg).toBeCloseTo(0, 5);
    // The rest was over long before: the head leaves the moment the board is free.
    state.boardHeld = false;
    const after = untilAiming(session, step, 'yes', DEMO_PHRASE_REST_MS + 2 * DT);
    expect(after.length).toBeLessThanOrEqual(2);
  });

  it("the pace is a sick person's: a turn, a rest between two thoughts and a pause between two letters, none of them quick", () => {
    // The owner: "the simulation looks soooo fast for someone who is actually sick". Before: 900 ms turns and a
    // one-second rest, an answer every 3.2 s. The dwell itself is the board's rule, and is not the session's to change.
    expect(DEMO_AIM_EASE_MS).toBeGreaterThanOrEqual(1200);
    expect(DEMO_PHRASE_REST_MS).toBeGreaterThanOrEqual(2500);
    expect(DEMO_STEP_GAP_MS).toBeGreaterThanOrEqual(800);
    expect(DEMO_STEP_GAP_MS).toBeLessThan(DEMO_PHRASE_REST_MS);
    // One answer, from the rest before its turn to the rest after it: the turn, the dwell, the way home and the rest.
    const oneAnswer = DEMO_AIM_EASE_MS + DEFAULT_DWELL_MS + DEMO_AIM_EASE_MS + DEMO_PHRASE_REST_MS;
    expect(oneAnswer).toBeGreaterThanOrEqual(7000);
    expect(oneAnswer).toBeLessThanOrEqual(11000);
  });

  it('the nurse drawer open: the head waits at rest, nothing is aimed at, and the plan goes on where it was when it closes', () => {
    const { state, world } = makeWorld([YES, NO]);
    const session = createDemoSession(FATIGUE, FATIGUE.seed, WIDTH, DEFAULT_DWELL_MS, world);
    const step = stepper(session);
    untilAiming(session, step, 'yes', REST + 2 * DT);
    // The nurse opens the drawer mid-aim: home, and there for as long as it is open.
    state.nurseAtBoard = true;
    untilAiming(session, step, null, DEMO_AIM_EASE_MS + 2 * DT);
    aimsNothing(session, step, 200);   // ten seconds
    // It closes: the plan is still on YES — its first phrase, not spent and not skipped.
    state.nurseAtBoard = false;
    // Its rest ran out while the drawer was open: the head leaves on the frame after it closes.
    const again = untilAiming(session, step, 'yes', REST + 2 * DT);
    expect(again.length).toBeLessThanOrEqual(2);
    session.note('yes');
    untilAiming(session, step, 'no', REST + 3 * DT);
  });

  it('a board asleep at night is let sleep: with WAKE alone on screen, nothing is aimed at', () => {
    const { world } = makeWorld([target('wake')]);
    const session = createDemoSession(FATIGUE, FATIGUE.seed, WIDTH, DEFAULT_DWELL_MS, world);
    const step = stepper(session);
    aimsNothing(session, step, 160);   // eight seconds
  });

  it('the start card lifts by itself: its OK is not answered, and the plan spends none of its phrases while it is up', () => {
    const { state, world } = makeWorld([target('orientation-ok')]);
    state.cardLiftsAlone = true;
    const session = createDemoSession(FATIGUE, FATIGUE.seed, WIDTH, DEFAULT_DWELL_MS, world);
    const step = stepper(session);
    aimsNothing(session, step, 120);   // six seconds
    // The card lifts: the plan starts at its first phrase.
    state.cardLiftsAlone = false;
    state.targets = [YES, NO];
    // Its rest was over while the card was up: the plan starts the frame the Board is there.
    const after = untilAiming(session, step, 'yes', REST + 2 * DT);
    expect(after.length).toBeLessThanOrEqual(2);
  });

  it("Level 3: a word is read from the line — a wrong letter is deleted, a word given up is cleared, and two words never run together", () => {
    const H = target('letter-h');
    const O = target('letter-o');
    const M = target('letter-m');
    const L = target('letter-l');
    const E = target('letter-e');
    const T = target('letter-t');
    const DEL = target('delete');
    const SPEAK = target('speak');
    // No A on this screen, as under a swollen strip: the word THANKS cannot be finished here.
    const { state, world } = makeWorld([H, E, L, O, M, T, DEL, SPEAK]);
    state.level = 3;
    const session = createDemoSession(FATIGUE, FATIGUE.seed, WIDTH, DEFAULT_DWELL_MS, world);
    const step = stepper(session);
    const gap = DEMO_AIM_EASE_MS + DEMO_STEP_GAP_MS;   // the way home and the pause after a letter
    /** The board took the Target, and the line shows it. */
    const took = (id: string, line: string): void => { session.note(id); state.spelled = line; };

    // HELLO, letter by letter: each one read back from the line.
    untilAiming(session, step, 'letter-h', REST + 2 * DT);
    took('letter-h', 'H');
    untilAiming(session, step, 'letter-e', gap + 2 * DT);
    took('letter-e', 'HE');
    // A tremor's wrong letter while the head is on its way to L: the board took R. Home at once — by rest, never a snap to
    // DELETE — then DELETE, then on from where the line is.
    untilAiming(session, step, 'letter-l', gap + 2 * DT);
    session.note('letter-r');
    state.spelled = 'HER';
    const home = untilAiming(session, step, null, 2 * DT);
    expect(home.length).toBe(1);
    untilAiming(session, step, 'delete', gap + 2 * DT);
    took('delete', 'HE');
    untilAiming(session, step, 'letter-l', gap + 2 * DT);
    took('letter-l', 'HEL');
    untilAiming(session, step, 'letter-l', gap + 2 * DT);
    took('letter-l', 'HELL');
    untilAiming(session, step, 'letter-o', gap + 2 * DT);
    took('letter-o', 'HELLO');
    untilAiming(session, step, 'speak', gap + 2 * DT);
    took('speak', '');

    // THANKS: T, H, and then A, which is not here to be had. The word is given up — and its TH stays on the line, as it would
    // for a patient. Before this change HOME's letters then ran on after them ("THHOME"); now the line is cleared first.
    untilAiming(session, step, 'letter-t', REST + 2 * DT);
    took('letter-t', 'T');
    untilAiming(session, step, 'letter-h', gap + 2 * DT);
    took('letter-h', 'TH');
    const waited = DEMO_WAIT_FOR_TARGET_MS + DEMO_ARRIVE_MS + REST;   // A is waited for before the word is let go
    const letting = untilAiming(session, step, 'delete', gap + waited + 2 * DT);
    expect(letting.length).toBeGreaterThan((gap + waited - 200) / DT);
    took('delete', 'T');
    untilAiming(session, step, 'delete', gap + 2 * DT);
    took('delete', '');
    // HOME, on a clear line.
    untilAiming(session, step, 'letter-h', gap + 2 * DT);
    took('letter-h', 'H');
    untilAiming(session, step, 'letter-o', gap + 2 * DT);
    took('letter-o', 'HO');
    untilAiming(session, step, 'letter-m', gap + 2 * DT);
    took('letter-m', 'HOM');
    untilAiming(session, step, 'letter-e', gap + 2 * DT);
    took('letter-e', 'HOME');
    untilAiming(session, step, 'speak', gap + 2 * DT);
  });

  it('a card that waits for OK — after WHERE AM I — gets a look first, then its answer', () => {
    const { world } = makeWorld([target('orientation-ok')]);
    const session = createDemoSession(FATIGUE, FATIGUE.seed, WIDTH, DEFAULT_DWELL_MS, world);
    const step = stepper(session);
    // The card gets its look — DEMO_CARD_LOOK_MS at least — before the head answers it.
    aimsNothing(session, step, DEMO_CARD_LOOK_MS / DT - 1);
    untilAiming(session, step, 'orientation-ok', REST + 2 * DT);
  });

  it('an aim that selects nothing is given up after its time: the head rests and goes on to the next phrase', () => {
    const { world } = makeWorld([YES, NO]);
    const session = createDemoSession(FATIGUE, FATIGUE.seed, WIDTH, DEFAULT_DWELL_MS, world);
    const step = stepper(session);
    const frames = untilAiming(session, step, 'yes', REST + 200);
    const aimedAt = last(frames).sample.tMs;
    // Just short of its time — the turn, the correction by sight, the dwell and the grace — the head is still on YES.
    const patience = DEMO_AIM_EASE_MS + DEMO_SIGHT_MS + DEFAULT_DWELL_MS + DEMO_GIVE_UP_GRACE_MS;
    let f: DemoSessionFrame = last(frames);
    while (f.sample.tMs < aimedAt + patience - 150) f = step();
    expect(f.targetId).toBe('yes');
    // Past it: home at once, and NO is next, after a phrase's rest (the first miss adds nothing: CND-67).
    untilAiming(session, step, null, 400);
    const toNo = untilAiming(session, step, 'no', patience + REST + 3 * DT);
    expect(toNo.length).toBeGreaterThanOrEqual(REST / DT);
  });

  it('a step of a flow the screen has not shown yet is waited for, not given up: PAIN, then its number a second later', () => {
    const pain: DemoTarget = { id: 'pain', rect: { x: 56, y: 9, w: 19, h: 16 }, chargeable: true };
    const seven: DemoTarget = { id: 'pain-7', rect: { x: 120, y: 40, w: 15, h: 14 }, chargeable: true };
    const { state, world } = makeWorld([pain]);
    state.level = 2;
    const session = createDemoSession(FATIGUE, FATIGUE.seed, WIDTH, DEFAULT_DWELL_MS, world);
    const step = stepper(session);
    // The Level's first phrase has nothing on screen: it is let go, and the pain phrase follows.
    const toPain = untilAiming(session, step, 'pain', 30_000);
    expect(toPain.length).toBeGreaterThan(REST / DT);
    session.note('pain');
    // The flow turns to its numbers: for a second the screen shows nothing of the plan.
    state.targets = [];
    aimsNothing(session, step, 20);   // a second
    state.targets = [seven];
    untilAiming(session, step, 'pain-7', 3000);
  });

  it('Level 1 answers; Level 2 names a need, the round of pain, and two more needs; Level 3 spells words and presses SPEAK; none calls', () => {
    expect(DEMO_PLANS[1]).toEqual([['yes'], ['no']]);
    expect(DEMO_PLANS[2]).toEqual([['mouth-dry'], DEMO_PAIN_PHRASE, ['suction'], ['move-me']]);
    expect(DEMO_PLANS[3][0]).toEqual(['letter-h', 'letter-e', 'letter-l', 'letter-l', 'letter-o', 'speak']);
    for (const level of [1, 2, 3] as const) {
      for (const phrase of DEMO_PLANS[level]) {
        for (const id of phrase) {
          expect(id === 'call' || id === 'cant-breathe' || id.startsWith('confirm-'), `${id} is never a call`).toBe(false);
        }
      }
    }
  });
});

describe('CND-62: what the plan does not know', () => {
  it('a card that waits for OK is answered; the start card, which lifts by itself, is not', () => {
    expect(preludeFor([target('orientation-ok')], ['yes'], 0, false)).toBe('orientation-ok');
    expect(preludeFor([target('orientation-ok')], ['yes'], 0, true)).toBeNull();
  });

  it('a pain round left open is closed with NOT NOW, unless the phrase is the one that opened it', () => {
    const open = [target('pain-not-now'), target('pain-7')];
    expect(preludeFor(open, ['suction'], 0, true)).toBe('pain-not-now');
    expect(preludeFor(open, DEMO_PAIN_PHRASE, 1, true)).toBeNull();
  });

  it('a word whose line is not its beginning is deleted until it is: a stray letter, a longer line, the last word left on it', () => {
    const letters = ['letter-h', 'letter-e', 'letter-l', 'letter-l', 'letter-o', 'speak'].map(target);
    expect(preludeFor(letters, ['letter-h', 'letter-e', 'letter-l', 'letter-l', 'letter-o', 'speak'], 3, true, 'HEL')).toBeNull();
    expect(preludeFor(letters, ['letter-h', 'letter-e', 'letter-l', 'letter-l', 'letter-o', 'speak'], 3, true, 'HER')).toBe('delete');
    expect(preludeFor(letters, ['letter-h', 'letter-e', 'letter-l', 'letter-l', 'letter-o', 'speak'], 0, true, 'TH')).toBe('delete');
    expect(preludeFor(letters, ['letter-h', 'letter-e', 'letter-l', 'letter-l', 'letter-o', 'speak'], 5, true, 'HELLO!')).toBe('delete');
    // The wake-up card still comes first.
    expect(preludeFor([...letters, target('orientation-ok')], ['letter-h', 'speak'], 0, false, 'X')).toBe('orientation-ok');
    // Not a word: no line is read.
    expect(preludeFor(letters, ['yes'], 0, true, 'anything')).toBeNull();
  });

  it('a page with nothing of the phrase on it is turned with BACK; a question with YES on it and nothing of the plan is answered', () => {
    expect(preludeFor([target('back'), target('more'), target('noise')], ['mouth-dry'], 0, true)).toBe('back');
    expect(preludeFor([target('back'), target('more'), target('mouth-dry')], ['mouth-dry'], 0, true)).toBeNull();
    expect(preludeFor([target('yes'), target('no')], ['mouth-dry'], 0, true)).toBe('yes');
    expect(preludeFor([target('yes'), target('mouth-dry')], ['mouth-dry'], 0, true)).toBeNull();
  });
});

describe('CND-62: the head turns at a pace the board does not take for a changed view', () => {
  it('through a sweep-measured reach of 25°, no half-second of the turn or of the way home moves the yaw YAW_JUMP_DEG (camera-calibration 16.1)', () => {
    const farRight: DemoTarget = { id: 'move-me', rect: { x: 129, y: 36, w: 31, h: 16 }, chargeable: true };
    const { state, world } = makeWorld([farRight]);
    state.level = 2;
    const reach = FATIGUE.rangeDeg;   // what the sweep measured, in the mapper's names
    state.fixture = { ...DEFAULT_RANGE_FIXTURE, range: { leftDeg: reach.left, rightDeg: reach.right, upDeg: reach.up, downDeg: reach.down } };
    const session = createDemoSession(FATIGUE, FATIGUE.seed, WIDTH, DEFAULT_DWELL_MS, world);
    const step = stepper(session);
    // The plan's first phrases have nothing on screen and are let go; MOVE ME is reached in well under a minute.
    const frames = untilAiming(session, step, 'move-me', 60_000);
    const reached = Array.from({ length: Math.ceil((DEMO_AIM_EASE_MS + 200) / DT) }, step);
    frames.push(...reached);
    expect(yawOf(last(reached))).toBeGreaterThan(20);   // the reach was used
    session.note('move-me');
    frames.push(...Array.from({ length: Math.ceil((DEMO_AIM_EASE_MS + 600) / DT) }, step));   // the way home
    const window = Math.round(500 / DT);
    for (let i = window; i < frames.length; i += 1) {
      const jump = Math.abs(yawOf(frames[i]!) - yawOf(frames[i - window]!));
      expect(jump, `between frames ${i - window} and ${i}`).toBeLessThan(YAW_JUMP_DEG);
    }
  });
});

describe('CND-67: a patient who keeps missing rests longer each time', () => {
  it('each miss in a row adds to the rest before the next try, up to three times, and one selection rests the rest', () => {
    // Found in QA, with a tremor the board could not hold: the patient was sent back to the same Target every five
    // seconds for as long as it was watched. A patient who keeps missing waits longer each time — and no longer, once
    // something is selected.
    const { world } = makeWorld([YES, NO]);
    const session = createDemoSession(FATIGUE, FATIGUE.seed, WIDTH, DEFAULT_DWELL_MS, world);
    const step = stepper(session);
    const patience = DEMO_AIM_EASE_MS + DEMO_SIGHT_MS + DEFAULT_DWELL_MS + DEMO_GIVE_UP_GRACE_MS;
    const starts: number[] = [];
    /** An aim that runs its whole time and is given up: the board never says the Target was taken. */
    const miss = (id: string): void => {
      const frames = untilAiming(session, step, id, patience + REST + 4 * DEMO_SETBACK_MS);
      starts.push(last(frames).sample.tMs);
      while (session.aimingAt() !== null) step();
      step();
      step();
    };
    miss('yes');
    miss('no');
    miss('yes');
    miss('no');
    // The fifth aim is answered at once: its rest is a phrase's, and the count starts again.
    starts.push(last(untilAiming(session, step, 'yes', patience + REST + 4 * DEMO_SETBACK_MS)).sample.tMs);
    session.note('yes');
    step();
    step();
    miss('no');
    miss('yes');
    /** The rest before each aim after the first: what was left of the gap once the miss's own time is taken off. */
    const rests = starts.slice(1).map((at, i) => at - starts[i]! - patience);
    // Four misses in a row: the first rests a phrase's rest, each after it a setback more, the fourth no more than the third.
    const slack = 6 * DT;
    expect(Math.abs(rests[0]! - REST)).toBeLessThan(slack);
    expect(rests[1]).toBeCloseTo(REST + DEMO_SETBACK_MS, -3);
    expect(rests[2]).toBeCloseTo(REST + 2 * DEMO_SETBACK_MS, -3);
    expect(rests[3]).toBeCloseTo(REST + 3 * DEMO_SETBACK_MS, -3);
    // After the selection, the next miss rests a phrase's rest again (the fifth gap is the answered aim's own rest).
    expect(Math.abs(rests[5]! - REST)).toBeLessThan(slack);
  });
});

describe('CND-68: the patient does not aim where the board would stop it', () => {
  it('a Target whose centre lies under the below-range line, less the tremor, is let go without a try; a head without the tremor aims at it', () => {
    // The T of Level 3 sits in the bottom-right corner: its centre is ten degrees down through a 12° reach. A tremor of 2°
    // dips that under the board's 11° line (spec 2, 9.3), and "Head below range." answered every try (in QA: eighteen
    // times in two minutes on the tremor patient).
    const T: DemoTarget = { id: 'letter-t', rect: { x: 144, y: 87, w: 10, h: 10 }, chargeable: true };
    // What a sweep measures on either patient: 25° of turn, 12° up and down (the Default_Range the session starts with has 8°).
    const swept: CalibrationFixture = { ...DEFAULT_RANGE_FIXTURE, range: { leftDeg: 25, rightDeg: 25, upDeg: 12, downDeg: 12 } };
    const shaking = makeWorld([T]);
    shaking.state.level = 3;
    shaking.state.fixture = swept;
    const shaky = createDemoSession(profileNamed('tremor'), 7, WIDTH, DEFAULT_DWELL_MS, shaking.world);
    // HELLO has nothing here and is let go; THANKS begins with T, which is not gone for; HOME has nothing here either.
    aimsNothing(shaky, stepper(shaky), 480);   // twenty-four seconds
    // The same corner for a head without the tremor: T is ten degrees down, and the line is eleven — it is aimed at.
    const steady = makeWorld([T]);
    steady.state.level = 3;
    steady.state.fixture = swept;
    const steadySession = createDemoSession(FATIGUE, FATIGUE.seed, WIDTH, DEFAULT_DWELL_MS, steady.world);
    untilAiming(steadySession, stepper(steadySession), 'letter-t', 30_000);
  });
});

describe('CND-66: the patient corrects by sight', () => {
  it('a head that drifts off its mark is steered back onto the Target: the planchette settles on its centre, not beside it', () => {
    // Found in QA on the slow-drift patient, on Level 3: the simulator adds the drift to the yaw for as long as the
    // session runs, and an open-loop head — sent to the pose the calibration gives a Target and never looking at the
    // planchette — hit the letter beside the one it meant. Here a drift fifteen times the profile's: half a degree a
    // second, so that in ten seconds the mark is sixteen Board_Units off without a correction.
    const drifter: GhostProfile = { ...FATIGUE, name: 'drifter', driftDegPerMin: 30 };
    const { world } = makeWorld([YES, NO]);
    const session = createDemoSession(drifter, FATIGUE.seed, WIDTH, DEFAULT_DWELL_MS, world);
    const step = stepper(session);
    const centre = { x: YES.rect.x + YES.rect.w / 2, y: YES.rect.y + YES.rect.h / 2 };
    // The first aim leaves at the end of its rest; the drift has had those seconds to build.
    untilAiming(session, step, 'yes', REST + 2 * DT);
    // The turn and the settle, then the correction: the planchette is on YES's centre. What is left is the lag a moving
    // mark leaves — the drift goes on while the correction closes — about a second and a half of it at this rate, so under
    // five units where the open-loop head was sixteen off; at the profile's own rate it is a quarter of a unit.
    const settled = Array.from({ length: Math.ceil((DEMO_AIM_EASE_MS + DEMO_SIGHT_MS + 600) / DT) }, step);
    const at = last(settled).sample.position;
    if (at === null) throw new Error('no pointer');
    expect(Math.abs(at.x - centre.x), `x ${at.x.toFixed(1)} against ${centre.x}`).toBeLessThan(5);
    expect(Math.abs(at.y - centre.y)).toBeLessThan(3);
    // And the lean stays within what a head can be asked to hold.
    expect(DEMO_SIGHT_MAX_DEG).toBeLessThanOrEqual(8);
  });

  it('with nothing to correct, the aim is the calibrated one: the planchette is on the centre', () => {
    const { world } = makeWorld([YES, NO]);
    const session = createDemoSession(FATIGUE, FATIGUE.seed, WIDTH, DEFAULT_DWELL_MS, world);
    const step = stepper(session);
    untilAiming(session, step, 'yes', REST + 2 * DT);
    const frames = Array.from({ length: Math.ceil((DEMO_AIM_EASE_MS + DEMO_SIGHT_MS + 600) / DT) }, step);
    const at = last(frames).sample.position;
    if (at === null) throw new Error('no pointer');
    const centre = { x: YES.rect.x + YES.rect.w / 2, y: YES.rect.y + YES.rect.h / 2 };
    expect(Math.abs(at.x - centre.x)).toBeLessThan(1.5);
    expect(Math.abs(at.y - centre.y)).toBeLessThan(1.5);
  });
});

describe('CND-62: the pointer is read through the calibration in force', () => {
  it("a new fixture rebuilds the stream on it: the head rests at the fixture's neutral, and the sample is relative to it", () => {
    const { state, world } = makeWorld([]);
    const session = createDemoSession(FATIGUE, FATIGUE.seed, WIDTH, DEFAULT_DWELL_MS, world);
    const step = stepper(session);
    Array.from({ length: 2 }, step);
    state.step = 'neutral';
    state.fixture = { ...DEFAULT_RANGE_FIXTURE, neutral: { yawDeg: 3, pitchDeg: -1, rollDeg: 1.5 } };
    const frames = Array.from({ length: 27 }, step);   // past the ease to rest
    const f = last(frames);
    // The simulated tracker reports the head from the neutral it rests in; the board reads it from that same neutral.
    expect(f.absolutePose).toEqual({ yawDeg: 3, pitchDeg: -1, rollDeg: 1.5 });
    expect(f.sample.pose).toEqual({ yawDeg: 0, pitchDeg: 0, rollDeg: 0 });
    expect(f.sample.position?.x).toBeCloseTo(WIDTH / 2, 1);
    // And the face is that head, at rest: nothing of it is behind.
    expect(f.facePose?.yawDeg).toBeCloseTo(3, 9);
    expect(f.facePose?.pitchDeg).toBeCloseTo(-1, 9);
    expect(f.facePose?.rollDeg).toBe(1.5);
  });
});

describe("CND-76: the head the planchette is steering by — what the face's window draws", () => {
  it("inside the board, every frame, the face's pose is the one that maps to where the planchette lies; at an edge it goes on where the planchette stops", () => {
    const { state, world } = makeWorld([YES, NO]);
    const session = createDemoSession(FATIGUE, FATIGUE.seed, WIDTH, DEFAULT_DWELL_MS, world);
    const step = stepper(session);
    const frames: DemoSessionFrame[] = [];
    for (const stepId of ['neutral', 'right', 'left', 'up', 'down'] as const) {   // the sweep: still, and four turns
      state.step = stepId;
      for (let i = 0; i < 50; i++) frames.push(step());
    }
    state.step = null;
    for (let i = 0; i < 500; i++) frames.push(step());   // 25 s of the Level's plan: turns, holds and rests
    const range = DEFAULT_RANGE_FIXTURE.range;
    let faces = 0;
    let inside = 0;
    let beyond = 0;
    let widest = 0;
    let insideFor = 0;
    for (const [i, f] of frames.entries()) {
      const where = `frame ${i}`;
      // A face exactly when the board has a pointer.
      expect(f.facePose === null, where).toBe(f.sample.position === null);
      const at = f.sample.position;
      if (f.facePose === null || at === null) continue;
      faces += 1;
      expect(f.facePose.rollDeg, where).toBe(f.absolutePose?.rollDeg);
      // As a tracker would report it.
      const relative = relativePose(DEFAULT_RANGE_FIXTURE, f.facePose);
      const back = mapPoseToBoard(relative, WIDTH, range);
      const head = f.sample.pose === null ? null : mapPoseToBoard(f.sample.pose, WIDTH, range);
      const edge = 1e-9;
      const headInside = head !== null && head.x > edge && head.x < WIDTH - edge && head.y > edge && head.y < 100 - edge;
      if (headInside) {
        // The head inside the board: read back through the fixture's neutral and range, the face is the planchette's own
        // place. A hair apart, no more: the stream takes its slow neutral estimate off the head before it maps, and as the
        // head leaves a rest that estimate follows it a little before it stops — measured with this patient at a fiftieth
        // of a second's step, on the finished build: 0.51 units at most, 4 px at 768 — and that is the one
        // thing the face does not copy.
        inside += 1;
        insideFor += 1;
        const apart = Math.hypot(back.x - at.x, back.y - at.y);
        // For a second after the head comes back past an edge the two filters are still settling from the different places
        // they were given (measured: 1.3 units at most), so the hair is judged from then on.
        if (insideFor > 1000 / DT) {
          widest = Math.max(widest, apart);
          expect(apart, `${where}: ${apart} units apart`).toBeLessThan(0.6);
        }
      } else if (head !== null && (head.x >= WIDTH - edge || head.x <= edge || head.y <= edge || head.y >= 100 - edge)) {
        // The head past an edge (the mapper holds it there): the planchette's filter is given the edge, the face's the head —
        // so the face lies between the two, never behind the planchette and never ahead of the head; and when the head is
        // still there the face is the head and the planchette is the edge.
        beyond += 1;
        const lo = Math.min(at.x, head.x) - 0.5;
        const hi = Math.max(at.x, head.x) + 0.5;
        expect(back.x, `${where}: face x ${back.x}, planchette ${at.x}, head ${head.x}`).toBeGreaterThanOrEqual(lo);
        expect(back.x, `${where}: face x ${back.x}, planchette ${at.x}, head ${head.x}`).toBeLessThanOrEqual(hi);
        const loY = Math.min(at.y, head.y) - 0.5;
        const hiY = Math.max(at.y, head.y) + 0.5;
        expect(back.y, `${where}: face y ${back.y}, planchette ${at.y}, head ${head.y}`).toBeGreaterThanOrEqual(loY);
        expect(back.y, `${where}: face y ${back.y}, planchette ${at.y}, head ${head.y}`).toBeLessThanOrEqual(hiY);
      }
      if (!headInside) insideFor = 0;
    }
    expect(faces).toBe(frames.length);
    expect(inside).toBeGreaterThan(500);
    expect(beyond).toBeGreaterThan(100);   // the sweep's reaches are past the Default_Range: the planchette is held at an edge
  });

  it('while the head turns the face is never ahead of it and is a moment behind — the smoothing is not taken out — and once the head is still the face is the head, to its whole reach', () => {
    const { state, world } = makeWorld([]);
    const session = createDemoSession(FATIGUE, FATIGUE.seed, WIDTH, DEFAULT_DWELL_MS, world);
    const step = stepper(session);
    state.step = 'neutral';
    const still = Array.from({ length: 30 }, step);   // 1.5 s still
    state.step = 'right';
    const turn = Array.from({ length: 60 }, step);   // the 2 s ease, and a second still
    const yaw = (f: DemoSessionFrame): number => f.sample.pose?.yawDeg ?? Number.NaN;
    const face = (f: DemoSessionFrame): number => relativePose(DEFAULT_RANGE_FIXTURE, f.facePose ?? { yawDeg: 0, pitchDeg: 0, rollDeg: 0 }).yawDeg;
    // At rest, before the turn, the two are the same head. (The camera steps between frames now, so the turn
    // has begun by the first frame after the board's step changed: the last still frame is the one at rest.)
    expect(Math.abs(yaw(last(still)) - face(last(still)))).toBeLessThan(1e-9);
    let behindAtHalf: number | null = null;
    for (let i = 1; i < Math.ceil(DEMO_REACH_EASE_MS / DT); i++) {
      const raw = yaw(turn[i]!);
      const shown = face(turn[i]!);
      expect(raw).toBeGreaterThanOrEqual(yaw(turn[i - 1]!) - 1e-9);         // the head turns one way
      expect(shown).toBeLessThanOrEqual(raw + 1e-9);                        // and the face never leads it
      expect(shown).toBeGreaterThanOrEqual(face(turn[i - 1]!) - 1e-9);
      if (behindAtHalf === null && raw >= 5) behindAtHalf = raw - shown;
    }
    // In the middle of the turn the planchette — and so the face — is measurably behind the head: that is the smoothing,
    // and it is shown as what it is rather than hidden. At the end of the turn the two are the head again.
    expect(behindAtHalf).toBeGreaterThan(0.2);
    const end = last(turn);
    expect(Math.abs(yaw(end) - face(end))).toBeLessThan(0.02);
    // The sweep's reach is past the Default_Range: the planchette is held at the board's edge while the face turns to the reach.
    const goal = calibrationGoal(FATIGUE, 'right');
    expect(goal.yawDeg).toBeGreaterThan(DEFAULT_RANGE_FIXTURE.range.rightDeg);
    expect(end.sample.position?.x).toBeCloseTo(WIDTH, 4);
    expect(face(end)).toBeCloseTo(goal.yawDeg, 1);
  });
});

describe("the simulated nurse and the board's language", () => {
  const ASK_CHOICES: DemoTarget[] = [0, 1, 2, 3].map((i) => ({ id: `ask-choice-${i}`, rect: { x: 20 + 30 * i, y: 40, w: 25, h: 20 }, chargeable: true }));

  it('Level 1 with a simulated nurse: the question is asked once, after a rest, and the answer waits for the screen it brings', () => {
    const { state, world } = makeWorld([YES, NO]);
    const nurseWorld: DemoWorld = { ...world, simulatedNurse: () => true };
    const session = createDemoSession(FATIGUE, FATIGUE.seed, WIDTH, DEFAULT_DWELL_MS, nurseWorld);
    const step = stepper(session);
    const cues: string[] = [];
    let askedMs: number | null = null;
    // The head comes home after the sweep and the nurse asks soon after, once: "Are you comfortable?". Nothing is aimed at
    // meanwhile: the board's own YES is not the answer.
    let t = 0;
    for (; t < DEMO_AIM_EASE_MS + DEMO_NURSE_ASKS_AFTER_MS + 1000; t += DT) {
      step();
      const cue = session.takeNurseCue();
      if (cue !== null) {
        cues.push(cue.kind === 'ask' ? cue.preset : cue.kind);
        askedMs ??= t;
      }
      expect(session.aimingAt(), "the board's own YES is not the answer").toBeNull();
    }
    expect(cues).toEqual(['comfortable']);
    expect(askedMs).toBeGreaterThanOrEqual(DEMO_AIM_EASE_MS + DEMO_NURSE_ASKS_AFTER_MS - 2 * DT);
    // The Ask comes up (main.ts asks it): the patient reads it, then answers NO, its second choice.
    state.targets = ASK_CHOICES;
    const read = untilAiming(session, step, 'ask-choice-1', DEMO_QUESTION_READ_MS + DEMO_AIM_EASE_MS + 1000);
    expect(t + read.length * DT - (askedMs ?? 0)).toBeGreaterThanOrEqual(DEMO_QUESTION_READ_MS);
    session.note('ask-choice-1');
    // Back on the board: the next question is asked, after a rest, and only once.
    state.targets = [YES, NO];
    const next: string[] = [];
    for (let t = 0; t < REST + 2000; t += DT) {
      step();
      const cue = session.takeNurseCue();
      if (cue !== null) next.push(cue.kind === 'ask' ? cue.preset : cue.kind);
    }
    expect(next).toEqual(['bothering']);
  });

  it('the pain re-check phrase is a pain round: its open steps are answered, not closed with NOT NOW', () => {
    expect(preludeFor([{ id: 'pain-not-now', rect: { x: 0, y: 0, w: 1, h: 1 }, chargeable: true }, { id: 'pain-6', rect: { x: 0, y: 0, w: 1, h: 1 }, chargeable: true }],
      [NURSE_PAIN_CHECK, 'pain-6', 'pain-loc-chest', 'pain-kind-pressure'], 1, false)).toBeNull();
    expect(nurseCueOf(NURSE_PAIN_CHECK)).toEqual({ kind: 'pain-check' });
    expect(nurseCueOf('ask-choice-0')).toBeNull();
  });

  it('without a simulated nurse Level 1 is YES and NO, as before; with one, every phrase opens with a question', () => {
    expect(demoPlanFor(1)).toBe(DEMO_PLANS[1]);
    expect(demoPlanFor(1, 'en', true)).toBe(DEMO_NURSE_PLAN);
    for (const phrase of DEMO_NURSE_PLAN) expect(nurseCueOf(phrase[0] ?? '')).not.toBeNull();
  });

  it("Level 3 spells the board's language: HOLA in Spanish, BONJOUR in French, HELLO in English; no plan in any language calls", () => {
    expect(demoPlanFor(3, 'es')[0]).toEqual(['letter-h', 'letter-o', 'letter-l', 'letter-a', 'speak']);
    expect(demoPlanFor(3, 'fr')[0]?.slice(0, 3)).toEqual(['letter-b', 'letter-o', 'letter-n']);
    expect(demoPlanFor(3, 'en')).toBe(DEMO_PLANS[3]);
    for (const language of LANGUAGE_CODES) {
      for (const word of DEMO_WORDS[language]) expect(word).toMatch(/^[A-Z]+$/);
      for (const level of [1, 2, 3] as const) {
        for (const nurse of [false, true]) {
          for (const phrase of demoPlanFor(level, language, nurse)) {
            for (const id of phrase) expect(id === 'call' || id === 'cant-breathe' || id.startsWith('confirm-'), id).toBe(false);
          }
        }
      }
    }
  });

  it("a language chosen mid-session: the next word is that language's, and what is on the line that is not its beginning is deleted", () => {
    const { state, world } = makeWorld([]);
    let language: 'en' | 'es' = 'en';
    const session = createDemoSession(FATIGUE, FATIGUE.seed, WIDTH, DEFAULT_DWELL_MS, { ...world, language: () => language });
    state.level = 3;
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((c, i): DemoTarget => ({ id: `letter-${c.toLowerCase()}`, rect: { x: 10 + (i % 13) * 10, y: 20 + Math.floor(i / 13) * 20, w: 8, h: 8 }, chargeable: true }));
    state.targets = [...letters, { id: 'delete', rect: { x: 140, y: 70, w: 10, h: 8 }, chargeable: true }, { id: 'speak', rect: { x: 140, y: 85, w: 10, h: 8 }, chargeable: true }];
    const step = stepper(session);
    untilAiming(session, step, 'letter-h', REST + 2 * DT);
    language = 'es';
    state.spelled = 'HE';   // HELLO had begun: HE is not HOLA's beginning
    untilAiming(session, step, 'delete', REST + DEMO_AIM_EASE_MS + 4 * DT);
  });
});

describe('the simulated camera keeps its own rate', () => {
  it('on a slow, uneven page (about eight frames a second) the tremor patient still spells HELLO and presses SPEAK on the real engine', () => {
    // Before: the session was sampled once a page frame, a 6 Hz tremor came through the smoothing as a swing larger than a
    // letter, and in a minute the tremor patient selected one H. Now the camera steps at 60 Hz between frames.
    const W = 177.78;
    const tremor = profileNamed('tremor');
    // The range the board measured on the tremor patient's own sweep.
    const fixture: CalibrationFixture = { ...DEFAULT_RANGE_FIXTURE, range: { leftDeg: 23.2, rightDeg: 24.4, upDeg: 10.1, downDeg: 10.6 } };
    const targets: DemoTarget[] = shownTargetIds(3).map((id) => ({ id, rect: targetRect(id, W), chargeable: true }));
    let engine = initialEngineState();
    const env: Parameters<typeof engineStep>[4] = {
      tabHidden: false, narrowScreen: false, pausedForCare: false, careEndsAtMs: null, hasInput: true, soundUnlocked: true,
    };
    const world: DemoWorld = {
      calibrationStep: () => null, calibrationHeld: () => false, calibrationThanks: () => false, level: () => 3,
      targets: () => targets, cardLiftsAlone: () => false,
      held: () => engine.pauses.size > 0 || engine.reArming || engine.guardBlocked,
      nurseAtBoard: () => false, spelling: () => engine.spelling, belowRangePitchDeg: () => 11, fixture: () => fixture,
    };
    const session = createDemoSession(tremor, tremor.seed, W, DEFAULT_DWELL_MS, world);
    let r = 7;
    const uneven = (): number => {
      r = (r * 1103515245 + 12345) % 2147483648;
      return Math.round(125 * (0.5 + r / 2147483648));
    };
    const spoken: string[] = [];
    for (let t = 0; t < 45_000; t += uneven()) {
      const f = session.frame(t);
      const line = engine.spelling;   // SPEAK speaks the line and clears it
      const out = engineStep(engine, f.sample, targets, { dwellMs: DEFAULT_DWELL_MS, restZone: restZone(W), ...TUNED_ENGINE }, env);
      engine = out.state;
      for (const e of out.events) {
        if (e.kind !== 'selection') continue;
        session.note(e.id);
        if (e.id === 'speak') spoken.push(line);
      }
    }
    expect(spoken[0]).toBe('HELLO');
  });
});

describe('the simulated nurse gives way to the real one', () => {
  it('a question the nurse at the drawer asked is answered YES, not asked over; and the simulated nurse asks only over the plain board', () => {
    const ask = (i: number): DemoTarget => ({ id: `ask-choice-${i}`, rect: { x: 20 + 30 * i, y: 40, w: 25, h: 20 }, chargeable: true });
    const choices = [ask(0), ask(1), ask(2), ask(3)];
    const firstPhrase = DEMO_NURSE_PLAN[0] ?? [];
    // Someone else's question on screen, the plan about to ask its own: YES answers it.
    expect(preludeFor(choices, firstPhrase, 0, false)).toBe('ask-choice-0');
    // The plan's own question, already asked (aim 1): its own answer, not YES.
    expect(preludeFor(choices, firstPhrase, 1, false)).toBeNull();
    // A screen without the plain board's YES (the start card, lifting by itself): no question is asked over it.
    const { state, world } = makeWorld([target('orientation-ok')]);
    state.cardLiftsAlone = true;
    const session = createDemoSession(FATIGUE, FATIGUE.seed, WIDTH, DEFAULT_DWELL_MS, { ...world, simulatedNurse: () => true });
    const step = stepper(session);
    for (let i = 0; i < 200; i++) {
      step();
      expect(session.takeNurseCue()).toBeNull();
    }
  });
});
