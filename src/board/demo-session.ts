// The simulated patient's session (the judge's link, `?ghost=<profile>`; spec 6, CND-62).
//
// Before this change the simulated patient ran one fixed loop — rest, YES, rest, NO, for ever — whatever the board was
// doing. A patient does something else. The nurse starts the camera, the board calibrates, and the patient follows its
// prompts — rest, then right, left, up and down, each held until the board has it — and after that chooses on the Level
// the nurse set: answers on Level 1, a need and a round of pain on Level 2, and on Level 3 spells a word and presses SPEAK.
//
// So this module follows the board instead of a clock. Every frame it asks the board what it is showing (through the
// `world` it is given: the calibration step, the Level, the Targets on screen and whether each may charge) and moves
// the head for that:
//   - A calibration running: the head goes where the step asks — rest for STILL, the full comfortable reach each way —
//     eases there over about two seconds, holds until the board's own rule ends the step, and rests through the thank-you.
//   - Otherwise a plan for the Level: phrases, each a list of Targets in order. The head turns to the phrase's next
//     Target, holds until the board says it was selected, and goes on. A Target the phrase expects but the screen has
//     not shown yet is waited for a moment (a step of the pain flow); an aim that selects nothing is given up: the
//     patient does not insist.
//   - What the plan does not know is answered first: a wake-up card that waits for OK, after a look; a page the plan
//     has no Target on, with BACK; a pain round left open, with NOT NOW; a question the nurse asked, with YES.
//   - A board asleep at night is let sleep, and so is one whose nurse is at the drawer: the face stays, the head rests.
//   - An aim is corrected by sight: once the turn is over, the head leans a little each frame by the gap between the
//     planchette and the Target, so a slow drift or a neutral the board has re-estimated is steered out. What the head
//     cannot do — a tremor's shake, a tired head's shrunken reach — is not corrected away: the simulator keeps it.
// The head itself is the ghost simulator's (src/sim/ghost.ts): the profile's range, tremor, drift, fatigue, dozing and
// face loss all still apply, so a tired patient falls short of a far Target and a tremor misses a letter, as they would.
//
// The pointer is the pipeline the simulations and the ghost trial run (createPointerStream): the pose relative to the
// calibration in force, mapped through its range, smoothed. When a calibration ends, main.ts hands the measured range
// and neutral back through `world`, and the stream is rebuilt on them, as the board's own pointer is.
//
// Pure: no DOM; time and the world are inputs. No plan names an Urgent_Target or a Confirm_Target: a simulated patient
// never calls.

import type { HeadPose } from '../tracking/pose.ts';
import { BOARD_CENTRE_Y, poseForPosition } from '../pointer/mapper.ts';
import type { RangeDeg } from '../pointer/mapper.ts';
import type { BoardPosition } from '../pointer/sample.ts';
import { smoothingConfigFor } from '../pointer/smoothing.ts';
import type { OneEuroConfig } from '../pointer/smoothing.ts';
import { absolutePose } from '../sim/fixtures.ts';
import type { CalibrationFixture } from '../sim/fixtures.ts';
import { demoClock } from '../sim/demo.ts';
import { pose as ghostPose } from '../sim/ghost.ts';
import type { GhostProfile } from '../sim/pose-types.ts';
import { isTargetId } from '../copy/index.ts';
import type { AskPresetId, CalibrationStepId, LanguageCode } from '../copy/index.ts';
import { spellingIds } from './demo-script.ts';
import { createPointerStream } from './sim-runner.ts';
import type { PoseFrame, PointerFrame } from './sim-runner.ts';

/** A rectangle in Board_Units. */
export type DemoRect = { readonly x: number; readonly y: number; readonly w: number; readonly h: number };

/** A Target on screen this frame. */
export type DemoTarget = { readonly id: string; readonly rect: DemoRect; readonly chargeable: boolean };

/**
 * What the board is doing, asked every frame. Every member is a getter, so the session reads the board as it is now.
 */
export type DemoWorld = {
  /** The calibration step the board is on, or null when no Calibration_Session is open. */
  readonly calibrationStep: () => CalibrationStepId | null;
  /** The session is held at "Continue calibration?": the head waits at rest, as a patient would. */
  readonly calibrationHeld: () => boolean;
  /** True while a step's thank-you line shows (7.3): the head rests through it. */
  readonly calibrationThanks: () => boolean;
  readonly level: () => 1 | 2 | 3;
  /** Every Target on screen, with whether it may charge. */
  readonly targets: () => readonly DemoTarget[];
  /** True while the wake-up card on screen lifts by itself (CND-37): its OK is not answered then. */
  readonly cardLiftsAlone: () => boolean;
  /** True while the board would charge nothing: a pause holds, the head-drop guard blocks, or Re_Arm waits for a rest. */
  readonly held: () => boolean;
  /** True while the nurse drawer is open: the nurse is at the board, and the patient waits at rest until they are done. */
  readonly nurseAtBoard: () => boolean;
  /** The Spelling_Line's text, as the board holds it (Level 3). */
  readonly spelling: () => string;
  /** The pitch under which the board holds selection as a head dropped below its range (spec 2, 9.3), in degrees. */
  readonly belowRangePitchDeg: () => number;
  /** The calibration in force, as the board's own pointer has it. A new object whenever it changes: the stream is
   * rebuilt then. Its range is what the head's goals are computed through. */
  readonly fixture: () => CalibrationFixture;
  /** The language the board speaks: a Level 3 patient spells that language's words (found in QA: in Spanish the patient
   * still spelled and spoke HELLO). English when not given. */
  readonly language?: () => LanguageCode;
  /** A simulated nurse is at the bedside too, and asks Level 1's questions (DEMO_NURSE_PLAN, takeNurseCue). When not given,
   * or false, Level 1 answers YES and NO on its own, for a nurse who asks out loud. */
  readonly simulatedNurse?: () => boolean;
};

/**
 * One frame of the session: the sample the engine reads, the head as a tracker would report it (CND-62), and the head the
 * planchette is steering by (CND-76).
 */
export type DemoSessionFrame = PointerFrame & {
  readonly absolutePose: HeadPose | null;
  /**
   * The head the planchette is steering by (CND-76): the planchette's own smoothing, run once more on the same
   * head, so that the face is where the planchette is. The face's window draws this one.
   *
   * Until that evening it drew the sample's own pose — the head as it is this instant — while the planchette is drawn where
   * the smoothing has brought it, a tenth to a quarter of a second behind on a slow turn. So the head moved first and the
   * planchette followed, and it read as a lag the board adds (the owner: "their head move then cursor move which is added
   * latency"). The smoothing is the patient's own safeguard, a tremor must not carry the planchette (SAF-4), and it is not
   * touched: what changes is that the head and the planchette are shown as the one signal they are. A real patient's
   * planchette is this far behind their head, and the tracker's own delay more.
   *
   * Inside the board the face maps, through the range in force, to the planchette's own place — a hair apart at most: a
   * test holds the two together, and fails if either filter is changed alone. Two things are not the same. Past the
   * board's edge the planchette stops and the face does not: in the sweep the head turns to its whole reach, and the judge
   * sees it turn. And the stream takes its slow neutral estimate off before it maps (pointer/smoothing.ts `recentre`);
   * this filter reads the head without it — a degree or two at most, and slow. Nothing of the head's own shake is taken out.
   */
  readonly facePose: HeadPose | null;
};

export type DemoSession = {
  readonly frame: (tMs: number) => DemoSessionFrame;
  /** The board selected this Target (main.ts forwards every selection): the head's aim is done. */
  readonly note: (targetId: string) => void;
  /** The Target the head is aiming at now, or null at rest and in a calibration. */
  readonly aimingAt: () => string | null;
  /** The simulated nurse's question that is due, once: main.ts asks it as the drawer would. Null when none is. */
  readonly takeNurseCue: () => DemoNurseCue | null;
};

// ---- TUNE ----

// The pace is a sick person's (the owner: "the simulation looks soooo fast for someone who is actually sick"). Until
// that day, the head turned in 0.9 s, came back in 0.9 s and rested a second between two thoughts, so Level 1 answered
// every 3.2 s — the pace of someone at a keyboard, not of a patient in a bed who has moved their head to be understood.
// Now a turn takes 1.5 s, a rest between two thoughts 3.2 s, a pause between two letters 1.1 s, and a sweep's reach 2 s:
// an answer about every 8 s, a word of five letters and SPEAK about half a minute. The Dwell_Time itself is the board's
// rule and is not touched, and no turn is fast enough to trip the changed-view jump (the test at the end of the suite).

/** After the simulated patient's start card lifts, the board waits this long before its sweep begins (main.ts). */
export const DEMO_SWEEP_DELAY_MS = 1600;
/** A simulated session has no nurse at its drawer: a step too small to steer is gone on from, and a sweep held at
 * "Continue calibration?" is continued, after this long — as a nurse would (main.ts). */
export const DEMO_HELD_ANSWER_MS = 2500;
/** The head eases to a calibration step's reach over this long: a deliberate turn, not a snap. */
export const DEMO_REACH_EASE_MS = 2000;
/** A head's turn, to a Target or back to rest. Slow enough that no half-second of it moves the yaw 20°: that is the
 * engine's changed-view jump (camera-calibration 16.1), and a reach of 25° turned faster held the board after every turn. */
export const DEMO_AIM_EASE_MS = 1500;
/** A rest between two phrases, as between two thoughts. Longer than Re_Arm (400 ms). */
export const DEMO_PHRASE_REST_MS = 3200;
/** Between two letters of one word, or two steps of one phrase: a pause, not a rest. */
export const DEMO_STEP_GAP_MS = 1100;
/** How long a phrase waits for a Target the screen has not shown yet (the pain flow turning to its next step). */
export const DEMO_WAIT_FOR_TARGET_MS = 2000;
/** How long an aim waits for its Target to charge again (a sentence's band passes, a hold lifts). */
export const DEMO_WAIT_FOR_CHARGE_MS = 6000;
/** How long the head looks at a wake-up card before it answers OK. */
export const DEMO_CARD_LOOK_MS = 2500;
/** Time for the head's turn and the pointer's arrival, before a wait for a missing Target is counted. */
export const DEMO_ARRIVE_MS = 2200;
/** Past the dwell, this much more before an aim that selected nothing is given up. */
export const DEMO_GIVE_UP_GRACE_MS = 1800;
/** What each attempt in a row that selected nothing adds to the rest before the next, up to three times. */
export const DEMO_SETBACK_MS = 4000;
/** After the turn, this long for the pointer's lag to be paid before the patient reads where it has landed. */
export const DEMO_SETTLE_MS = 400;
/** The patient corrects by sight: this is the time the correction takes to close most of the gap between the pointer and
 * its Target (found in QA on the slow-drift patient: an open-loop head aimed one letter to the right of its mark). */
export const DEMO_CORRECT_MS = 900;
/** The most a patient leans an aim off the calibrated mark by sight. Past it the head is where the calibration put it. */
export const DEMO_SIGHT_MAX_DEG = 6;
/** The whole of the by-sight part of an aim: the settle and three time constants, when the gap is all but closed. */
export const DEMO_SIGHT_MS = DEMO_SETTLE_MS + 3 * DEMO_CORRECT_MS;

/**
 * The simulated camera samples the head this often, whatever the page's frame rate: between two of the page's frames the
 * session steps its pointer stream (and the face's filter with it) on this clock, and hands the board the newest sample.
 * A real tracker runs at its camera's rate, not the screen's. Before this change the session was sampled once a page frame,
 * and on a slow page (eight uneven frames a second, as a headless browser gave and a busy laptop can) a 6 Hz tremor was
 * sampled below its own rate: it came through the smoothing as a slow swing of ±6 units, larger than a letter, and the
 * tremor patient could not spell one word on Level 3 (the owner: "cannot even type 1 word").
 */
export const DEMO_CAMERA_STEP_MS = 1000 / 60;
/** A gap longer than this between two page frames (a hidden tab, a stall) is not filled in: the stream takes it in one step. */
export const DEMO_CAMERA_GAP_MAX_MS = 1000;

/** The round of pain the Level 2 plan makes: the need, a number, a place, a kind. */
export const DEMO_PAIN_PHRASE: readonly string[] = ['pain', 'pain-7', 'pain-loc-chest', 'pain-kind-sharp'];

/** The words a Level 3 patient spells, in the board's language. Plain A to Z, no accents: the letter board has none. */
export const DEMO_WORDS: Readonly<Record<LanguageCode, readonly string[]>> = {
  en: ['HELLO', 'THANKS', 'HOME'],
  fr: ['BONJOUR', 'MERCI', 'MAISON'],
  es: ['HOLA', 'GRACIAS', 'CASA'],
};

const wordPlan = (language: LanguageCode): readonly (readonly string[])[] =>
  DEMO_WORDS[language].map((word) => [...spellingIds(word), 'speak']);
const WORD_PLANS: Readonly<Record<LanguageCode, readonly (readonly string[])[]>> = {
  en: wordPlan('en'), fr: wordPlan('fr'), es: wordPlan('es'),
};

/** The phrases of each Level, in order; the plan starts again after the last. */
export const DEMO_PLANS: Readonly<Record<1 | 2 | 3, readonly (readonly string[])[]>> = {
  1: [['yes'], ['no']],
  2: [['mouth-dry'], DEMO_PAIN_PHRASE, ['suction'], ['move-me']],
  3: WORD_PLANS.en,
};

// ---- The simulated nurse (Level 1) ----
//
// Level 1 is answers, and an answer means nothing without its question (the owner: "looks rigid ... it can choose
// yes or no with code already told them so"). With a simulated nurse at the bedside, the plan's phrases open with the nurse's
// question — a preset Ask, or the pain re-check — which main.ts asks exactly as the drawer would; the patient reads it, and
// answers on the screen it brings. The answers are the Ask's own Targets: ask-choice-0 is YES, ask-choice-1 is NO.

/** A question the simulated nurse asks: one of the drawer's preset Asks, or its pain re-check. */
export type DemoNurseCue = { readonly kind: 'ask'; readonly preset: AskPresetId } | { readonly kind: 'pain-check' };

const NURSE_ASK_PREFIX = 'nurse-ask:';
/** The phrase step on which the simulated nurse starts the pain re-check. */
export const NURSE_PAIN_CHECK = 'nurse-pain-check';
/** The phrase step on which the simulated nurse asks a preset question. */
export const nurseAsks = (preset: AskPresetId): string => `${NURSE_ASK_PREFIX}${preset}`;

/** The nurse's question a phrase step stands for, or null for a Target. */
export function nurseCueOf(id: string): DemoNurseCue | null {
  if (id === NURSE_PAIN_CHECK) return { kind: 'pain-check' };
  if (id.startsWith(NURSE_ASK_PREFIX)) return { kind: 'ask', preset: id.slice(NURSE_ASK_PREFIX.length) as AskPresetId };
  return null;
}

/** Level 1 with a simulated nurse: comfortable? NO; something bothering you? YES; the pain re-check, 6, the chest, a
 * pressure; your family called? YES. */
export const DEMO_NURSE_PLAN: readonly (readonly string[])[] = [
  [nurseAsks('comfortable'), 'ask-choice-1'],
  [nurseAsks('bothering'), 'ask-choice-0'],
  [NURSE_PAIN_CHECK, 'pain-6', 'pain-loc-chest', 'pain-kind-pressure'],
  [nurseAsks('call-family'), 'ask-choice-0'],
];

/** After the nurse asks, the patient reads the question this long before turning to the answer. */
export const DEMO_QUESTION_READ_MS = 2800;
/** The nurse asks once the head is home and has had this long: a nurse does not wait out a patient's rest between two
 * thoughts (the patient's own rest is the reading of the question). A refused camera gave the board back to a patient who
 * then sat still for eight seconds (e2e camera-denied). */
export const DEMO_NURSE_ASKS_AFTER_MS = 1200;

/** The plan a session follows: the Level's own, Level 3's words in the board's language, and Level 1's questions when a
 * simulated nurse asks them. */
export function demoPlanFor(level: 1 | 2 | 3, language: LanguageCode = 'en', simulatedNurse = false): readonly (readonly string[])[] {
  if (level === 1) return simulatedNurse ? DEMO_NURSE_PLAN : DEMO_PLANS[1];
  if (level === 3) return WORD_PLANS[language];
  return DEMO_PLANS[2];
}

const ZERO: HeadPose = { yawDeg: 0, pitchDeg: 0, rollDeg: 0 };

function smoothstep(u: number): number {
  const x = Math.min(1, Math.max(0, u));
  return x * x * (3 - 2 * x);
}

function lerpPose(from: HeadPose, to: HeadPose, u: number): HeadPose {
  return {
    yawDeg: from.yawDeg + (to.yawDeg - from.yawDeg) * u,
    pitchDeg: from.pitchDeg + (to.pitchDeg - from.pitchDeg) * u,
    rollDeg: from.rollDeg + (to.rollDeg - from.rollDeg) * u,
  };
}

/** Where a calibration step asks the head to go: rest, or the profile's full reach one way. */
export function calibrationGoal(profile: GhostProfile, step: CalibrationStepId): HeadPose {
  const r = profile.rangeDeg;
  switch (step) {
    case 'neutral': return ZERO;
    case 'right': return { yawDeg: r.right, pitchDeg: 0, rollDeg: 0 };
    case 'left': return { yawDeg: -r.left, pitchDeg: 0, rollDeg: 0 };
    case 'up': return { yawDeg: 0, pitchDeg: r.up, rollDeg: 0 };
    case 'down': return { yawDeg: 0, pitchDeg: -r.down, rollDeg: 0 };
  }
}

/** The Targets that mark a pain round left open, whichever step it stopped on. */
const PAIN_OPEN_IDS: readonly string[] = ['pain-not-now', 'pain-skip-amount', 'pain-kind-not-sure'];

/** The word a Level 3 phrase spells — its letters, in order, then SPEAK — or null for any other phrase. */
export function wordOf(phraseIds: readonly string[]): string | null {
  if (phraseIds.length < 2 || phraseIds[phraseIds.length - 1] !== 'speak') return null;
  const letters: string[] = [];
  for (const id of phraseIds.slice(0, -1)) {
    const letter = /^letter-([a-z])$/.exec(id);
    if (letter === null) return null;
    letters.push(letter[1]!.toUpperCase());
  }
  return letters.join('');
}

/**
 * What the plan does not know, and the Target that answers it: null when the phrase's own Target is the thing to aim at.
 *   - the wake-up card waits for OK;
 *   - a pain round is open and the phrase is not the one that opened it: NOT NOW ends the round;
 *   - the phrase has no Target on this page and BACK is here: BACK turns the page;
 *   - none of the phrase is on screen and a question is (YES is, and nothing of the plan): YES answers it;
 *   - the phrase spells a word and the line is not that word's beginning: DELETE, until it is.
 */
export function preludeFor(
  onScreen: readonly DemoTarget[],
  phraseIds: readonly string[],
  aim: number,
  cardLiftsAlone: boolean,
  spelled = '',
): string | null {
  const has = (id: string): boolean => onScreen.some((t) => t.id === id);
  // The start card of a simulated patient lifts by itself (spec candlelight-costume, CND-37): nobody answers its OK. A card
  // that came back — after WHERE AM I or WHAT DAY — waits for it, and the patient gives it.
  if (!cardLiftsAlone && has('orientation-ok')) return 'orientation-ok';
  const inPain = PAIN_OPEN_IDS.some(has);
  const isPainPhrase = phraseIds === DEMO_PAIN_PHRASE || phraseIds[0] === 'pain' || phraseIds[0] === NURSE_PAIN_CHECK;
  if (inPain && !isPainPhrase && has('pain-not-now')) return 'pain-not-now';
  if (!inPain && aim === 0 && !has(phraseIds[0] ?? '') && has('back') && has('more')) return 'back';
  // A phrase that opens with the simulated nurse's question waits for the screen the question brings: the YES of the board
  // under it is not the answer.
  const nursePhrase = nurseCueOf(phraseIds[0] ?? '') !== null;
  if (!inPain && !nursePhrase && !phraseIds.some(has) && has('yes')) return 'yes';
  // A question the simulated nurse did not ask — the one at the drawer asked it — is answered YES, and not asked over.
  if (nursePhrase && aim === 0 && has('ask-choice-0')) return 'ask-choice-0';
  // A word is read from the line (found in QA: with speech unavailable the strip stays swollen over A, B and C; THANKS
  // was given up at A, and HOME's letters ran on after its TH — the board would have said "THHOME"). When the line is not the
  // word's beginning — a wrong letter a tremor took, a word given up with letters on the line — DELETE is pressed until it is.
  const word = wordOf(phraseIds);
  if (word !== null && (spelled.length > word.length || !word.startsWith(spelled))) return 'delete';
  return null;
}

// ---- The head the planchette is steering by (CND-76) ----
//
// The planchette's filter is pointer/smoothing.ts's one-euro, run by the stream (sim-runner.ts createPointerStream) on the
// head's place on the board. The face runs the same filter a second time, on the same head, step for step — the three
// functions below are that module's `alphaFor`, `filterAxis` and `reach`, and the mapper's two directions, to the letter, so
// that inside the board the face maps to the planchette's own place, a hair apart at most: the test "inside the board, every
// frame" holds the two together, and fails if either is changed alone. The hair is the stream's slow neutral estimate, which
// it takes off the head before it maps and this filter does not copy. What is not the same is the space: the board with its
// edges taken off. The stream reads the head clamped to the board — past its edge every pose is the edge — and there the
// face would stop with the planchette; the sweep turns the head to its whole reach, and the judge is there to see that.

/** One axis of a one-euro filter, as pointer/smoothing.ts keeps it (its `AxisFilter`). */
type FaceAxis = { readonly value: number; readonly derivative: number };

/** The smoothing factor of a one-euro low-pass with the given cutoff for a step of dtS seconds. */
function faceAlpha(cutoffHz: number, dtS: number): number {
  const tau = 1 / (2 * Math.PI * cutoffHz);
  return 1 / (1 + tau / dtS);
}

/** One step of the one-euro filter on one axis. */
function faceAxisStep(prev: FaceAxis | null, raw: number, dtS: number, cfg: OneEuroConfig): FaceAxis {
  if (prev === null) return { value: raw, derivative: 0 };
  const rawDerivative = (raw - prev.value) / dtS;
  const aD = faceAlpha(cfg.dCutoffHz, dtS);
  const derivative = aD * rawDerivative + (1 - aD) * prev.derivative;
  const cutoff = cfg.minCutoffHz + cfg.beta * Math.abs(derivative);
  const a = faceAlpha(cutoff, dtS);
  return { value: a * raw + (1 - a) * prev.value, derivative };
}

/** The reach that applies to a relative angle: the right or left range by its sign, and never zero. */
function faceReach(angleDeg: number, positive: number, negative: number): number {
  const reachDeg = angleDeg >= 0 ? positive : negative;
  return reachDeg > 0 ? reachDeg : 1;
}

/** The head's place on the board with the board's edges taken off (pointer/mapper.ts `mapPoseToBoard`, never clamped). */
function openPlace(pose: HeadPose, widthUnits: number, range: RangeDeg): BoardPosition {
  const centreX = widthUnits / 2;
  return {
    x: centreX + (pose.yawDeg / faceReach(pose.yawDeg, range.rightDeg, range.leftDeg)) * centreX,
    y: BOARD_CENTRE_Y - (pose.pitchDeg / faceReach(pose.pitchDeg, range.upDeg, range.downDeg)) * BOARD_CENTRE_Y,
  };
}

/** The pose that maps to an open place (pointer/mapper.ts `poseForPosition`, never clamped). Roll is zero: the mapper never moves the pointer with roll. */
function facePoseAt(place: BoardPosition, widthUnits: number, range: RangeDeg): HeadPose {
  const centreX = widthUnits / 2;
  const yawFraction = (place.x - centreX) / centreX;
  const pitchFraction = (BOARD_CENTRE_Y - place.y) / BOARD_CENTRE_Y;
  return {
    yawDeg: yawFraction * (yawFraction >= 0 ? range.rightDeg : range.leftDeg),
    pitchDeg: pitchFraction * (pitchFraction >= 0 ? range.upDeg : range.downDeg),
    rollDeg: 0,
  };
}

/**
 * The session of one simulated patient on one Board width. `dwellMs` is the engine's Dwell_Time, which bounds how long
 * an aim may take before it is given up.
 */
export function createDemoSession(
  profile: GhostProfile,
  seed: number,
  widthUnits: number,
  dwellMs: number,
  world: DemoWorld,
): DemoSession {
  const clock = demoClock();
  let fixture = world.fixture();
  let lastAbsolute: HeadPose | null = null;
  /** The head of the last frame, relative to the fixture's neutral as the stream reads it: what the face's filter is given. */
  let lastRelative: HeadPose | null = null;
  // The face's filter (CND-76): the planchette's configuration, and one axis each.
  let faceConfig = smoothingConfigFor(fixture.range);
  let faceMs: number | null = null;
  let faceX: FaceAxis | null = null;
  let faceY: FaceAxis | null = null;
  let aimingAt: string | null = null;
  let selected: string | null = null;
  // Where the head is on its way to: every turn starts from here, so a change of mind never snaps.
  let head: HeadPose = ZERO;

  // ---- the calibration: follow the board's step ----
  let calibKey = '';
  let calibFrom: HeadPose = ZERO;
  let calibTo: HeadPose = ZERO;
  let calibSinceMs = 0;

  function calibrationFrame(step: CalibrationStepId, held: boolean, thanks: boolean, t: number): PoseFrame {
    const goal = held || thanks ? ZERO : calibrationGoal(profile, step);
    const key = `${step}:${held}:${thanks}`;
    if (key !== calibKey) {
      calibFrom = head;
      calibKey = key;
      calibTo = goal;
      calibSinceMs = t;
    }
    head = lerpPose(calibFrom, calibTo, smoothstep((t - calibSinceMs) / DEMO_REACH_EASE_MS));
    return { pose: ghostPose(profile, seed, 'aim', head, t), targetId: null };
  }

  // ---- the choice: follow the plan for the Level ----
  let planLevel: 1 | 2 | 3 | null = null;
  /** The simulated nurse's question that is due, until main.ts takes it. */
  let pendingCue: DemoNurseCue | null = null;
  const planFor = (level: 1 | 2 | 3): readonly (readonly string[])[] =>
    demoPlanFor(level, world.language?.() ?? 'en', world.simulatedNurse?.() ?? false);
  let phrase = 0;
  let aim = 0;
  let resting = true;
  let restMs = DEMO_PHRASE_REST_MS;
  let restFrom: HeadPose = ZERO;
  let restSinceMs = 0;
  let waiting = false;
  let waitSinceMs = 0;
  let prelude: string | null = null;
  let lookUntilMs = 0;
  let sinceMs = 0;
  let aimFrom: HeadPose = ZERO;
  // The Target the head left rest for. A change of aim without a rest between goes by rest, as after any letter.
  let aimedId: string | null = null;
  // The patient's correction by sight: how far the head leans off the calibrated mark to put the pointer where it should
  // be. It is read from where the pointer was last frame (`seen`), once the turn is done and its lag paid, and it holds
  // from one aim to the next, as a patient's habit of aim would. A new calibration starts it over.
  let correction: HeadPose = ZERO;
  let sightAtMs = 0;
  let seen: { readonly x: number; readonly y: number } | null = null;
  /**
   * A Target the head cannot hold: its centre asks for a pitch under the board's below-range line — a fixed doze-sized
   * drop from the neutral (spec 2, 9.3) — less the tremor, which dips beneath it. However well the patient aims there, the
   * board holds selection; so the patient, who has been stopped there before, does not go (found in QA on the tremor
   * patient, Level 3: the T of THANKS sits in the bottom-right corner, and "Head below range." answered it eighteen times
   * in two minutes).
   */
  const outOfReach = (rect: DemoRect): boolean => poseForPosition(
    { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 }, widthUnits, fixture.range,
  ).pitchDeg - profile.tremor.amplitudeDeg < -world.belowRangePitchDeg();

  /** The head on its way back to rest, and at rest: a turn like any other, from wherever it was. */
  const restPose = (t: number): PoseFrame => {
    aimingAt = null;
    const u = smoothstep((t - restSinceMs) / DEMO_AIM_EASE_MS);
    if (u < 1) {
      head = lerpPose(restFrom, ZERO, u);
      return { pose: ghostPose(profile, seed, 'aim', head, t), targetId: null };
    }
    head = ZERO;
    return { pose: ghostPose(profile, seed, 'rest', null, t), targetId: null };
  };

  /** Goes back to rest and, the head home, stays there for `ms`. */
  const toRest = (t: number, ms: number): PoseFrame => {
    resting = true;
    restMs = ms;
    restFrom = head;
    restSinceMs = t;
    return restPose(t);
  };

  /** Attempts in a row that selected nothing: each adds to the rest before the next. */
  let setbacks = 0;
  /** Lets the phrase or its step go, and rests before the next thing. A patient who has just missed rests the longer for
   * it: each attempt in a row that selected nothing adds DEMO_SETBACK_MS to the rest, up to three times (found in QA:
   * with a tremor the board could not hold, the patient was sent back to NOT NOW every five seconds for as long as it
   * was watched). */
  const giveUp = (t: number, wholePhrase: boolean): PoseFrame => {
    prelude = null;
    waiting = false;
    setbacks = Math.min(setbacks + 1, 4);
    if (wholePhrase) {
      phrase = (phrase + 1) % planFor(world.level()).length;
      aim = 0;
    }
    return toRest(t, (wholePhrase ? DEMO_PHRASE_REST_MS : DEMO_STEP_GAP_MS) + (setbacks - 1) * DEMO_SETBACK_MS);
  };

  function chooseFrame(t: number): PoseFrame {
    const level = world.level();
    if (level !== planLevel) {
      // A new Level, or the board back from its sweep: a new plan, from its first phrase; what was under way is let go,
      // and no wait carries over (one that did gave the first phrase up on the frame after the sweep).
      planLevel = level;
      phrase = 0;
      aim = 0;
      prelude = null;
      selected = null;
      waiting = false;
      aimedId = null;
      return toRest(t, DEMO_PHRASE_REST_MS);
    }
    const plan = planFor(level);
    const phraseIds = plan[phrase % plan.length] ?? ['yes'];
    let wanted = phraseIds[aim] ?? phraseIds[0] ?? 'yes';
    const shown = world.targets();
    const find = (id: string): DemoTarget | undefined => shown.find((x) => x.id === id);

    // A board asleep at night is let sleep: WAKE is all that could be chosen, and the patient does not. And while the
    // start card is up, it lifts by itself (CND-37): the plan waits for the Board, and spends none of its phrases there.
    if ((find('wake') !== undefined && find('yes') === undefined) || world.cardLiftsAlone()) {
      return resting ? restPose(t) : toRest(t, DEMO_PHRASE_REST_MS);
    }

    // The nurse is at the board, the drawer open: the face stays in view (CND-19 as amended) and rests, and nothing
    // is chosen over the nurse's shoulder. The plan is where it was when the drawer closes, and goes on after the rest.
    if (world.nurseAtBoard()) return resting ? restPose(t) : toRest(t, DEMO_PHRASE_REST_MS);

    // The board said the Target under the head was selected: on to the next. Any other selection is not the plan's.
    if (selected !== null) {
      const done = selected;
      selected = null;
      if (done === (prelude ?? wanted) || done === wanted) {
        const wasPrelude = prelude !== null;
        const wasDelete = prelude === 'delete';
        prelude = null;
        setbacks = 0;   // something was selected: the next miss rests no longer for this one
        let gapMs = DEMO_PHRASE_REST_MS;
        if (wasDelete) {
          gapMs = DEMO_STEP_GAP_MS;   // a correction is a step, not a thought
        } else if (!wasPrelude && aim + 1 < phraseIds.length) {
          aim += 1;
          gapMs = DEMO_STEP_GAP_MS;
        } else if (!wasPrelude) {
          phrase = (phrase + 1) % plan.length;
          aim = 0;
        }
        return toRest(t, gapMs);
      }
    }

    // A word (Level 3) is read from the line, not counted: where the word is, is the length of the line. While the line is the
    // word's beginning the next letter is the word's own at that length; when it is not, preludeFor() has DELETE pressed.
    const word = wordOf(phraseIds);
    if (word !== null) {
      const line = world.spelling();
      if (word.startsWith(line)) aim = Math.min(line.length, word.length);
      wanted = phraseIds[aim] ?? phraseIds[0] ?? 'yes';
    }

    const next = preludeFor(shown, phraseIds, aim, world.cardLiftsAlone(), word === null ? '' : world.spelling());
    if (next !== prelude) {
      prelude = next;
      // A wake-up card gets its look before the head answers it.
      lookUntilMs = next === 'orientation-ok' ? t + DEMO_CARD_LOOK_MS : 0;
    }

    // The simulated nurse's turn (Level 1): the question is asked once the patient has rested from the last thought, and the
    // patient reads it before the answer, the phrase's next step.
    const cue = prelude === null ? nurseCueOf(wanted) : null;
    if (cue !== null) {
      const homeMs = t - restSinceMs - DEMO_AIM_EASE_MS;
      if (resting && (homeMs < 0 || homeMs < Math.min(restMs, DEMO_NURSE_ASKS_AFTER_MS) || world.held())) return restPose(t);
      // The question is asked over the plain board only: never over another screen the nurse or the patient has opened.
      if (find('yes') === undefined) return resting ? restPose(t) : toRest(t, DEMO_PHRASE_REST_MS);
      pendingCue = cue;
      aim += 1;
      waiting = false;
      // The head is home already: the reading is the whole of the rest, not a way home and then the reading.
      return toRest(t, Math.max(0, DEMO_QUESTION_READ_MS - DEMO_AIM_EASE_MS));
    }

    const targetId = prelude ?? wanted;
    const target = find(targetId);
    const missing = target === undefined || !target.chargeable;
    if (missing && !resting) {
      // The thing aimed at went from under the head: home again, and the wait for it is counted from here.
      waiting = true;
      waitSinceMs = t;
      toRest(t, DEMO_STEP_GAP_MS);
    }

    if (resting) {
      // Home, and rested: the head takes DEMO_AIM_EASE_MS to come back, then stays restMs. And it stays while the board
      // holds — a pause, the head-drop guard, or the re-arm that follows either (Requirement 9.6): a head that left the
      // Rest_Zone before the board was ready found nothing that would charge (found in QA: after every quick turn
      // the view-jump pause held the board, and MOVE ME was never selected).
      const homeMs = t - restSinceMs - DEMO_AIM_EASE_MS;
      if (homeMs < 0 || homeMs < restMs || world.held()) return restPose(t);
      if (missing) {
        // Not on screen, or not chargeable now. The plan's own Target may be a step of a flow that is still turning, or a
        // sentence's band may pass over it: it is waited for. Anything else has had its moment.
        const own = targetId === wanted;
        const waitMs = !own ? 0 : target === undefined ? DEMO_WAIT_FOR_TARGET_MS : DEMO_WAIT_FOR_CHARGE_MS;
        if (!waiting) {
          waiting = true;
          waitSinceMs = t;
        }
        if (t - waitSinceMs > waitMs + DEMO_ARRIVE_MS) return giveUp(t, own);
        return restPose(t);
      }
      // Out of reach for this head: the phrase is let go without a try, as a patient would who has been stopped there.
      if (target !== undefined && outOfReach(target.rect)) return giveUp(t, true);
      waiting = false;
      resting = false;
      sinceMs = t;
      aimFrom = head;
      aimedId = targetId;
      sightAtMs = t;
    }
    if (t < lookUntilMs) return restPose(t);
    const rect = target?.chargeable ? target.rect : null;
    // Unreached while the plan is as above (what is missing is waited for at rest); it keeps the aim a chargeable Target.
    if (rect === null) return restPose(t);
    // A correction that appeared mid-turn — a stray letter to delete, a card that came up — is turned to by rest, as after any
    // letter. Before this change the new goal was taken at once, from wherever the ease already was: a snap, and the changed-view
    // pause with it.
    if (targetId !== aimedId) return toRest(t, DEMO_STEP_GAP_MS);

    aimingAt = targetId;
    // An aim that has had its time — the turn, the correction by sight, the dwell — and selected nothing is given up: the
    // patient does not insist.
    if (t - sinceMs > DEMO_AIM_EASE_MS + DEMO_SIGHT_MS + dwellMs + DEMO_GIVE_UP_GRACE_MS) return giveUp(t, true);
    const goal = poseForPosition({ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 }, widthUnits, fixture.range);
    // The patient corrects by sight. Before this change the head was sent to the pose the calibration gives a Target's centre
    // and never looked at where the pointer lay: the simulator's slow drift — two degrees a minute, on the yaw, for as
    // long as the session runs — carried it off its mark, and on Level 3 the slow-drift patient hit the letter beside the
    // one it meant (G for L, C for E) and corrected for as long as it was watched. A patient watches the planchette. So,
    // once the turn is over and the pointer has caught up, the gap between the pointer and the Target — whatever made it,
    // drift, a neutral the board has re-estimated — is read in the mapper's own units and leaned out of the aim, a little
    // each frame. The tremor averages out of it; a tired head's own limit still holds the head back (src/sim/ghost.ts).
    if (t - sinceMs >= DEMO_AIM_EASE_MS + DEMO_SETTLE_MS && seen !== null) {
      const shown = poseForPosition(seen, widthUnits, fixture.range);
      const dtMs = Math.min(100, Math.max(0, t - sightAtMs));
      sightAtMs = t;
      const lean = (from: number, gap: number): number => Math.max(-DEMO_SIGHT_MAX_DEG, Math.min(DEMO_SIGHT_MAX_DEG, from + gap * dtMs / DEMO_CORRECT_MS));
      correction = {
        yawDeg: lean(correction.yawDeg, goal.yawDeg - shown.yawDeg),
        pitchDeg: lean(correction.pitchDeg, goal.pitchDeg - shown.pitchDeg),
        rollDeg: 0,
      };
    }
    const u = smoothstep((t - sinceMs) / DEMO_AIM_EASE_MS);
    head = {
      yawDeg: aimFrom.yawDeg + (goal.yawDeg - aimFrom.yawDeg) * u + correction.yawDeg * u,
      pitchDeg: aimFrom.pitchDeg + (goal.pitchDeg - aimFrom.pitchDeg) * u + correction.pitchDeg * u,
      rollDeg: aimFrom.rollDeg + (goal.rollDeg - aimFrom.rollDeg) * u,
    };
    return { pose: ghostPose(profile, seed, 'aim', head, t), targetId: isTargetId(targetId) ? targetId : null };
  }

  const source = (tMs: number): PoseFrame => {
    const t = clock(tMs);
    const step = world.calibrationStep();
    let frame: PoseFrame;
    if (step !== null) {
      aimingAt = null;
      planLevel = null;   // the board was elsewhere: the plan starts afresh after the sweep
      frame = calibrationFrame(step, world.calibrationHeld(), world.calibrationThanks(), t);
    } else {
      frame = chooseFrame(t);
    }
    // The simulated tracker reports the head from the fixture's neutral, as a real one would (src/sim/fixtures.ts), and the
    // stream takes that neutral off again on its side (createPointerStream): what it is handed is the absolute pose.
    lastAbsolute = frame.pose === null ? null : absolutePose(fixture, frame.pose);
    lastRelative = frame.pose;
    return { ...frame, pose: lastAbsolute };
  };

  let stream = createPointerStream(widthUnits, source, undefined, fixture);
  /** The page time of the last frame: the camera's steps fill the time since it. */
  let frameMs: number | null = null;

  /** One step of the simulated camera at time `s`: the stream's, and the face's filter on the same head (CND-76). */
  const advance = (s: number): PointerFrame => {
    const pointer = stream(s);
    const relative = lastRelative;
    if (relative === null || pointer.sample.position === null || lastAbsolute === null) {
      faceMs = null;
      faceX = null;
      faceY = null;
    } else if (faceMs === null || s > faceMs) {
      const place = openPlace(relative, widthUnits, fixture.range);
      const dtS = faceMs === null ? 0 : (s - faceMs) / 1000;
      faceX = faceAxisStep(faceX, place.x, dtS, faceConfig.filter);
      faceY = faceAxisStep(faceY, place.y, dtS, faceConfig.filter);
      faceMs = s;
    }
    return pointer;
  };

  return {
    frame(tMs: number): DemoSessionFrame {
      const now = world.fixture();
      if (now !== fixture) {
        fixture = now;
        stream = createPointerStream(widthUnits, source, undefined, fixture);
        faceConfig = smoothingConfigFor(fixture.range);
        faceMs = null;
        faceX = null;
        faceY = null;
        // A new calibration is a new mark to aim by: the lean it had is not the lean it has.
        correction = ZERO;
        seen = null;
      }
      // The camera's own steps since the last page frame (DEMO_CAMERA_STEP_MS), then this frame's: the board reads the newest.
      if (frameMs !== null && tMs > frameMs && tMs - frameMs <= DEMO_CAMERA_GAP_MAX_MS) {
        for (let s = frameMs + DEMO_CAMERA_STEP_MS; s < tMs - 1e-6; s += DEMO_CAMERA_STEP_MS) advance(s);
      }
      frameMs = frameMs === null ? tMs : Math.max(frameMs, tMs);
      const pointer = advance(tMs);
      // What the patient sees of their last aim: where the planchette lies now.
      seen = pointer.sample.position;
      // The head the planchette is steering by (CND-76): the stream's own step, on the same head and at the same time — a
      // null position (the face out of view) starts both fresh, and a time that does not move forward steps neither.
      const absolute = lastAbsolute;
      let facePose: HeadPose | null = null;
      if (absolute !== null && pointer.sample.position !== null && faceX !== null && faceY !== null) {
        const steered = facePoseAt({ x: faceX.value, y: faceY.value }, widthUnits, fixture.range);
        facePose = { ...absolutePose(fixture, steered), rollDeg: absolute.rollDeg };
      }
      return { ...pointer, absolutePose: absolute, facePose };
    },
    note(targetId: string): void {
      selected = targetId;
    },
    aimingAt: () => aimingAt,
    takeNurseCue(): DemoNurseCue | null {
      const cue = pendingCue;
      pendingCue = null;
      return cue;
    },
  };
}
