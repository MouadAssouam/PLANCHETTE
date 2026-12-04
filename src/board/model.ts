// The board part of the screen model (task 10.2). Pure: no DOM, no clock. Time is an input (tMs), and every reducer
// takes the previous state as an input and returns the next one, so the caller keeps the state between ticks.
//
// What it decides: which Targets show and where (the Layout_Table, through layout.ts), which of them may charge
// (1.11: no Target charges under any overlay, 10.10: a Target under an open Confirm_Target is hidden), the Message_Strip
// size (13.14, 13.15), the one pause message by priority (8.5, 8.6, 8.9, 8.12), the Alert_Panel lines (11.1, 11.2),
// and the REST word (7.11, 7.12). The skin is never a question here: the Board is always shown in the Breathing Window.
//
// The Nurse_Handle and the Nurse_Drawer (task 10.3) are built here: their text, their controls and their rectangles,
// with the open state passed in. Pieces the model does not own: the Unconfirmed_Notices on the Board itself, and the
// sound and speech notices on the Board. Every overlay is one list, overlayRects(), and the drawer joins it while open.

import type { ActiveTarget, EngineEnv, EngineState, Level, PauseReason, Rect, UrgentId } from '../selection/types.ts';
import type { PointerSource } from '../pointer/sample.ts';
import { PAUSE_MESSAGE_FADE_MS, PAUSE_MESSAGE_HOLD_MS } from '../selection/engine.ts';
import { pointInRect } from '../selection/geometry.ts';
import {
  ARRIVAL_HOLD_HINT,
  RE_ARM_CARD_HINT,
  RE_ARM_HINT,
  ALERT_ACKNOWLEDGE_HINT, ALERT_NAMES, alertStartedAt, ASK_PRESET_IDS, ASK_PRESETS, CALIBRATION_BUDGET_LINE,
  CALIBRATION_CONTINUE, CALIBRATION_ENDED_LINE, CALIBRATION_FLOOR_LINE, CALIBRATION_SEEN_RARELY_LINE, calibrationLevelCappedLine, CALIBRATION_PROMPTS, CALIBRATION_SKIP_ANYTIME,
  CALIBRATION_SKIP_LINE, CALIBRATION_THANKS, CALIBRATION_TOO_SMALL, CALL_SYSTEM_DISCLAIMER, CAMERA_CONTROLS, CAMERA_EXPLANATION,
  CARE_CONTROL, CAMERA_SIGN, CAMERA_STATES_WITHOUT_CALL, CANNOT_CALL_LINE, cameraMessageFor,
  CLINICAL_CONTROLS, CONFIRM_TARGET_FOR, DEMO_BANNER, DRAWER_CONTROLS, DRAWER_TAB_IDS,
  DRAWER_TAB_LABELS, DRAWER_NOTICES, HANDLE_NOTICES, isTargetId, LANGUAGE_BUTTON_LABELS, LANGUAGE_CODES,
  LEVEL_LABELS, labelLines, LOG_DEMO_TAG, LOG_NOT_MEDICAL_RECORD, MORE_IN_NURSE_MENU, NIGHT_CONTROLS, NIGHT_MESSAGES,
  NURSE_MENU, ORIENTATION_PLACE_BUTTONS,
  ORIENTATION_PLACE_IDS, PAUSE_MESSAGES, pausedForCareMessage, PREVIEW_REASON, PREVIEW_DRAWER_REASON, PROTOTYPE_DISCLAIMER,
  REST_WORD, SELECTION_IS_OFF, resumesByItselfAt, TRY_IT, UNCONFIRMED_HANDLE_TEXT, unconfirmedDrawerLine, useLevelLabel, VISITOR_HINT, VISITOR_HINT_LETTERS,
} from '../copy/index.ts';
import type {
  AskPresetId, BodyRegionId, CalibrationStepId, CameraState, DrawerTabId, LanguageCode, NoticeId, OrientationPlaceId,
  PainKindId, PauseMessage, PauseMessageReason,
} from '../copy/index.ts';
import {
  bilingualAlertName, labelLinesFor, localePack, localizedClockText,
} from '../copy/locales.ts';
import {
  alertPanelRect, askModeTargets, calibrationViewRect, cameraSignRect, cannotCallRect,
  careControlRect, clockLineRect, confirmRect, demoBannerRect, isNarrowScreen, layoutEntry, level3CompletionTargets,
  messageStripBlockingRect, messageStripRect, tryItRect, modePromptRect, nurseDrawerRect, nurseHandleRect, orientationCardLayout, orientationTriggerTargets, faceWindowIn,
  painModeTargets, pauseMessageLowRect, pauseMessageRect, pauseReasonWithAlertRect, previewRect,
  restWordAnchor, restZone, shownTargetIds, spellingLineRect, targetRect, unconfirmedNoticesRect, visitorHintRect, wakeTargetRect,
} from './layout.ts';
import type { Level2Page, MessageStripState, ModeTargetLayout, TargetKind } from './layout.ts';
import { clockText, timeText } from './clock.ts';
import { BORDERLESS_PADDING, maxWrappedCapHeight } from './text-fit.ts';
import { calibrationIsRunning, faceSeenRarely, recommendedLevelFor } from './calibration.ts';
import { costumeView } from './costume.ts';
import type { CostumeCalibration, CostumeView, Inked } from './costume.ts';
import type { CalibrationState } from './calibration.ts';
import { shownSkin } from '../skins/skin.ts';
import type { Skin, SkinState } from '../skins/skin.ts';
import type { PainState } from '../pain/pain.ts';
import type { AskSession } from '../ask/ask.ts';
import { describeLogEntry, formatLogTime, type LogEntry } from '../log/log.ts';
import type { NightPhase } from '../night/night.ts';

// ---------------------------------------------------------------------------------------------------------------
// Timing and size constants (TUNE where marked).
// ---------------------------------------------------------------------------------------------------------------

/** The Message_Strip's swollen size, after a sentence and while speech is not available (13.14, 13.9). */
export const STRIP_SWELL_CAP_VMIN = 8;
/** The Message_Strip's steady size, and the smallest size long spelled text may shrink to (13.14, 13.15). */
export const STRIP_STEADY_CAP_VMIN = 5;
/** How long a new sentence keeps the strip swollen. A display time, not a countdown (ATT-2). TUNE. */
export const STRIP_SWELL_MS = 8000;
/** How long the selected Target's outline and text cue stay on. A display time, not a countdown. TUNE. */
export const SELECTED_CUE_MS = 1000;

// ---------------------------------------------------------------------------------------------------------------
// Overlap. Rectangles that only touch along an edge do not overlap.
// ---------------------------------------------------------------------------------------------------------------

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

// ---------------------------------------------------------------------------------------------------------------
// Target activity (1.11, 10.10, 8.11, 7.11). The engine charges only what this function marks chargeable, and the
// sim-runner calls it on every simulated sample, so it stays cheap and takes plain inputs.
// ---------------------------------------------------------------------------------------------------------------

export type ActiveTargetsInput = {
  readonly level: Level;
  readonly page: Level2Page;
  readonly widthUnits: number;
  /** The urgent Target whose Confirm_Offer is open, or null. */
  readonly confirm: UrgentId | null;
  /** Every overlay on the Board: strip, panels, offer, drawer and the top lines. A covered Target is not chargeable. */
  readonly overlays: readonly Rect[];
  /** True while any Pause_Reason holds (screen-hidden included). Nothing charges during a Pause (SAF-5). */
  readonly pauseHeld: boolean;
};

/**
 * The Targets the engine may test this tick, with their rectangles and whether each may charge. A Target under a shown
 * Confirm_Target is left out (10.10). The shown Confirm_Target is in the list, and REST never is (7.12). On a
 * Narrow_Screen the list is empty, because no Target is shown there (3.8).
 */
export function activeTargets(input: ActiveTargetsInput): ActiveTarget[] {
  const W = input.widthUnits;
  if (isNarrowScreen(W)) return [];
  const confirmBox = input.confirm === null ? null : confirmRect(input.confirm, W);
  const mayCharge = (rect: Rect): boolean =>
    !input.pauseHeld && !input.overlays.some((overlay) => overlaps(rect, overlay));
  const out: ActiveTarget[] = [];
  for (const id of shownTargetIds(input.level, input.page)) {
    const rect = targetRect(id, W);
    if (confirmBox !== null && overlaps(rect, confirmBox)) continue;
    out.push({ id, rect, chargeable: mayCharge(rect) });
  }
  if (input.confirm !== null && confirmBox !== null) {
    out.push({ id: CONFIRM_TARGET_FOR[input.confirm], rect: confirmBox, chargeable: mayCharge(confirmBox) });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// The Message_Strip reducer and its size (13.9, 13.14, 13.15). The model gives the strip only its text and its cap
// height. It never gives a remaining time.
// ---------------------------------------------------------------------------------------------------------------

/** The strip's text and the time that text appeared. shownAtMs is null before any sentence. */
export type StripState = { readonly text: string; readonly shownAtMs: number | null };

export const EMPTY_STRIP: StripState = { text: '', shownAtMs: null };

/** A new sentence (spoken or spelled text) replaces the strip and restarts the swollen 8 s (13.14). */
export function showSentence(text: string, tMs: number): StripState {
  return { text, shownAtMs: tMs };
}

export type StripView = {
  readonly text: string;
  /** The cap height in vmin: 8, 5, or the largest size that holds long spelled text on two lines (13.15). */
  readonly capVmin: number;
  /** The rectangle the strip covers at that size. */
  readonly rect: Rect;
};

/**
 * The strip at time tMs. It is 8vmin for STRIP_SWELL_MS after a new sentence, and 8vmin the whole time while speech is
 * not available (13.9). Otherwise it is 5vmin. Text too long for two lines at the asked size gets the largest size
 * that fits on two lines, never below 5vmin (13.15).
 */
export function stripView(strip: StripState, tMs: number, speechAvailable: boolean, widthUnits: number): StripView {
  const swollen = !speechAvailable || (strip.shownAtMs !== null && tMs - strip.shownAtMs < STRIP_SWELL_MS);
  const asked = swollen ? STRIP_SWELL_CAP_VMIN : STRIP_STEADY_CAP_VMIN;
  const state: MessageStripState = swollen ? 'swell' : 'steady';
  const rect = messageStripRect(widthUnits, state);
  let capVmin = asked;
  if (strip.text.length > 0) {
    const fit = maxWrappedCapHeight(rect, strip.text, 2, BORDERLESS_PADDING);
    if (fit.cap < asked) capVmin = Math.max(STRIP_STEADY_CAP_VMIN, fit.cap);
  }
  return { text: strip.text, capVmin, rect };
}

// ---------------------------------------------------------------------------------------------------------------
// The pause message reducer (8.5, 8.6, 8.9, 8.12). One message at a time, by priority. It holds at least 2 s and then
// fades over 300 ms. A care message keeps the resume time it had when care started.
// ---------------------------------------------------------------------------------------------------------------

/** Priority order, highest first (Amendment 7, 8.12 last). screen-hidden has no message (8.5). */
const PAUSE_PRIORITY: readonly PauseReason[] = [
  'screen-too-narrow', 'paused-for-care', 'no-input', 'face-out-of-view', 'head-below-range', 'head-held-rolled',
];

export type PauseMessageState = {
  readonly reason: PauseReason | null;
  readonly message: PauseMessage | null;
  /** When this message appeared. The 2 s hold counts from here. */
  readonly shownSinceMs: number;
  /** When its reason ended, or null while the reason still holds. */
  readonly endedMs: number | null;
};

export const NO_PAUSE_MESSAGE: PauseMessageState = { reason: null, message: null, shownSinceMs: 0, endedMs: null };

/** The highest-priority Pause_Reason that has a message, or null when none does. */
export function topPauseMessageReason(pauses: ReadonlySet<PauseReason>): PauseReason | null {
  return PAUSE_PRIORITY.find((reason) => pauses.has(reason)) ?? null;
}

/**
 * The message for a Pause_Reason. While the camera holds the session and no pointer does, the "no input" message is
 * the camera state's own message instead (camera-calibration 3.4): the fix is about the camera, never about a
 * missing pointer. A CameraMessage is a PauseMessage's shape exactly, so the substitution is one lookup.
 */
function messageFor(reason: PauseReason, careResumeText: string | null, camera: BoardCameraInput | null): PauseMessage {
  if (reason === 'paused-for-care') {
    if (careResumeText === null) throw new Error('model: paused for care with no resume time');
    return pausedForCareMessage(careResumeText);
  }
  if (reason === 'no-input' && camera !== null && camera.state !== null && camera.state !== 'on') {
    return cameraMessageFor(camera.state, camera.patientSession);
  }
  return PAUSE_MESSAGES[reason as PauseMessageReason];
}

/** True when two pause messages say the same thing, so an unchanged message keeps its hold (value, not identity). */
function sameMessage(a: PauseMessage | null, b: PauseMessage): boolean {
  return a !== null && a.reason === b.reason && a.detail === b.detail && a.text === b.text;
}

/**
 * Advances the pause message to tMs. careResumeText is the clock time of the automatic resume, from timeText() at the
 * moment care started; it is used only when a care pause first shows. A message whose CONTENT changes under a reason
 * that keeps its name is a new message: the camera state's message changes while the "no input" pause holds
 * continuously (camera-calibration 3.4), and the patient must see the state they are in, not the one they were in.
 */
export function stepPauseMessage(
  prev: PauseMessageState,
  pauses: ReadonlySet<PauseReason>,
  tMs: number,
  careResumeText: string | null,
  camera: BoardCameraInput | null = null,
): PauseMessageState {
  const top = topPauseMessageReason(pauses);
  if (top !== null) {
    const message = messageFor(top, careResumeText, camera);
    if (prev.reason === top && sameMessage(prev.message, message)) return { ...prev, endedMs: null };
    return { reason: top, message, shownSinceMs: tMs, endedMs: null };
  }
  if (prev.reason === null) return NO_PAUSE_MESSAGE;
  const endedMs = prev.endedMs ?? tMs;
  const gone = Math.max(prev.shownSinceMs + PAUSE_MESSAGE_HOLD_MS, endedMs) + PAUSE_MESSAGE_FADE_MS;
  if (tMs >= gone) return NO_PAUSE_MESSAGE;
  return { ...prev, endedMs };
}

export type PauseView = { readonly reason: PauseReason; readonly message: PauseMessage; readonly opacity: number };

/** The message on screen at tMs and its opacity, or null when nothing shows. */
export function pauseViewOf(state: PauseMessageState, tMs: number): PauseView | null {
  if (state.reason === null || state.message === null) return null;
  const holdEnd = state.endedMs === null
    ? Infinity
    : Math.max(state.shownSinceMs + PAUSE_MESSAGE_HOLD_MS, state.endedMs);
  if (tMs < holdEnd) return { reason: state.reason, message: state.message, opacity: 1 };
  const fade = (tMs - holdEnd) / PAUSE_MESSAGE_FADE_MS;
  if (fade >= 1) return null;
  return { reason: state.reason, message: state.message, opacity: 1 - fade };
}

// ---------------------------------------------------------------------------------------------------------------
// Overlays (1.11). Each panel or strip that covers part of the Board is listed here once.
// ---------------------------------------------------------------------------------------------------------------

type OverlayParts = {
  readonly widthUnits: number;
  readonly level: Level;
  /** The strip's rectangle while it shows a sentence, otherwise null. */
  readonly stripRect: Rect | null;
  /** Where the pause message sits: the bottom band, its lower slot under the camera sign, or beside an Alert_Panel. */
  readonly pausePlacement: 'bottom' | 'bottom-low' | 'top-centre' | null;
  readonly alertActive: boolean;
  readonly visitorShown: boolean;
  readonly demoSession: boolean;
  readonly drawerOpen: boolean;
  /** The Unconfirmed_Notices' rectangle while they show on the Board, otherwise null. */
  readonly noticeRect: Rect | null;
  /** The camera sign, the cannot-call line and the live preview while they show. */
  readonly cameraSign: boolean;
  readonly cannotCall: boolean;
  readonly previewShown: boolean;
  /** The calibration view's rectangle while it shows: the full band while a step measures, the lower slot otherwise. */
  readonly calibrationRect: Rect | null;
};

/** Every rectangle that covers part of the Board. The Nurse_Handle and the care control are always here. */
function overlayRects(p: OverlayParts): Rect[] {
  const W = p.widthUnits;
  const rects: Rect[] = [clockLineRect(W), nurseHandleRect(W), careControlRect(W)];
  if (p.drawerOpen) rects.push(nurseDrawerRect(W));
  if (p.visitorShown) rects.push(visitorHintRect(W));
  if (p.demoSession) rects.push(demoBannerRect(W));
  if (p.stripRect !== null) rects.push(p.stripRect);
  if (p.level === 3) rects.push(spellingLineRect(W));
  if (p.noticeRect !== null) rects.push(p.noticeRect);
  if (p.cameraSign) rects.push(cameraSignRect(W));
  if (p.cannotCall) rects.push(cannotCallRect(W));
  if (p.previewShown) rects.push(previewRect(W));
  if (p.calibrationRect !== null) rects.push(p.calibrationRect);
  if (p.pausePlacement === 'bottom') rects.push(pauseMessageRect(W));
  if (p.pausePlacement === 'bottom-low') rects.push(pauseMessageLowRect(W));
  if (p.pausePlacement === 'top-centre') rects.push(pauseReasonWithAlertRect(W));
  if (p.alertActive) rects.push(alertPanelRect(W));
  return rects;
}

// ---------------------------------------------------------------------------------------------------------------
// The screen model.
// ---------------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------
// The camera on the screen (spec camera-calibration; Requirements 3, 5, 6, 7, 8, 15). The doorway band's
// ownership and the pieces' rectangles are layout.ts's; this section derives what shows from the camera's state
// and the Calibration_Session, and never from a clock of its own.
// ---------------------------------------------------------------------------------------------------------------

/** The camera as the screen sees it. Null as a whole when this session has no camera module at all (2.3). */
export type BoardCameraInput = {
  /** The Tracking_State, or null when the camera is unavailable here and its controls are disabled (2.3). */
  readonly state: CameraState | null;
  /** True once the camera became the patient's input (3.5, 3.6): the cannot-call line's world. */
  readonly patientSession: boolean;
  /** The nurse is adjusting the camera or a Calibration_Session runs (6.1); the model still refuses it on an
   * Alert screen (6.2) and while a Pause for care holds (6.5). */
  readonly previewShown: boolean;
  /** The preview is asked for only because the nurse drawer is open with the camera on (6.1 as amended), not
   * for an adjustment or a running session: the reason line says so. Optional; false when omitted. */
  readonly drawerPreview?: boolean;
  /** The Calibration_Session's state while one ran or ran and ended; null when none has (7). */
  readonly session: CalibrationState | null;
  /** The session's outcome shows once, until the nurse acts on it (7.4, 7.6, 8.4); the caller clears it. */
  readonly showOutcome: boolean;
};

/** The arrow a calibration direction step shows next to its word (7.1). The neutral step shows none. */
export type CalibrationArrow = 'left' | 'right' | 'up' | 'down';

/**
 * One calibration prompt view (7.1 to 7.4, 7.9, 7.10). While a direction step measures it owns the doorway band:
 * the word and the arrow at the pause-message size (8vmin), the measured number growing beside them, the line for
 * the patient, and the sentence the nurse says aloud. The other states are one doorway line: the thank-you after a
 * step ends (7.3), "Continue calibration?" while the session holds (7.9), the too-small line with its repeat offer
 * (7.4), or the budget line on the neutral step's own view (14.1). Null when no view shows.
 */
export type CalibrationView = {
  readonly rect: Rect;
  readonly arrow: CalibrationArrow | null;
  readonly word: string | null;
  /** The measured number so far, "12.4°", while a direction step measures (7.2). */
  readonly number: string | null;
  /** The 8vmin doorway line of a held or too-small session (7.4, 7.9). */
  readonly bigLine: string | null;
  /** The line for the patient (7.1), at the detail size. */
  readonly patient: string | null;
  /** The sentence the nurse says aloud (7.1), smaller still. */
  readonly nurse: string | null;
  /** The thank-you or the budget line (7.3, 14.1), at the detail size. */
  readonly smallLine: string | null;
};

/** How far the locket reaches up the glass above the Rest_Zone, in Board_Units. */
const REST_FACE_RISE_UNITS = 1.5;
/** How far the locket stands in from each side of the Rest_Zone, in Board_Units (CND-75). */
const REST_FACE_SIDE_UNITS = 2;

/**
 * The demo mirror's rectangle in the Rest_Zone (spec candlelight-costume, CND-19 as amended): the zone itself,
 * grown a little up the glass so the face keeps the size it has in the band, and — now (CND-75) — two units in
 * from each of its sides, so the window is the face's picture and a little glass, not the whole zone. Levels 2 and 3 have no
 * other free rectangle above the bottom band: every plate stays where it is and nothing is drawn under the face. YES and NO
 * keep the zone's own two units on each side and the locket's two more, and SPACE — the nearest plate above, its bottom at
 * 33.41 on Level 3 — keeps two from the top.
 */
export function restMirrorRect(widthUnits: number): Rect {
  const zone = restZone(widthUnits);
  return {
    x: zone.x + REST_FACE_SIDE_UNITS,
    y: zone.y - REST_FACE_RISE_UNITS,
    w: zone.w - 2 * REST_FACE_SIDE_UNITS,
    h: zone.h + REST_FACE_RISE_UNITS,
  };
}

/**
 * The anchor of the word "REST" while the face stands in the Rest_Zone: a third of a unit below the locket's top, then half
 * of the word's own line (5 Board_Units at its size). The word sits over the dark top of the glass, clear of the face, which
 * the stylesheet keeps below it.
 */
function restWordInFace(widthUnits: number): { x: number; y: number } {
  return { x: widthUnits / 2, y: restMirrorRect(widthUnits).y + 0.3 + 2.5 };
}

/** The arrow of a direction step: the patient's own sides, as the prompts name them (7.1). */
function arrowFor(step: CalibrationStepId): CalibrationArrow | null {
  switch (step) {
    case 'right': return 'right';
    case 'left': return 'left';
    case 'up': return 'up';
    case 'down': return 'down';
    case 'neutral': return null;
  }
}

/**
 * The calibration prompt view at tMs, or null when nothing shows. `thanks` (7.3) replaces a step's own prompt from
 * the moment the step ends until the line's time passes or the patient moves; the neutral step shows the budget
 * line instead of a nurse sentence, because the patient only rests (14.1, 7.1).
 */
export function calibrationViewFor(
  session: CalibrationState | null,
  tMs: number,
  widthUnits: number,
): CalibrationView | null {
  if (session === null) return null;
  const thanks = session.thanksUntilMs !== null && tMs < session.thanksUntilMs;
  const lower = calibrationViewRect(widthUnits);
  // While the flow runs, selection is held (SAF-8, icu-nurse BLOCKER): the view says why, in plain words, on every state.
  const holdLine = SELECTION_IS_OFF;
  if (session.phase === 'interrupted') {
    // The resume is one click — in the Nurse drawer (7.9), and the view says so: a screen that asks a question
    // without naming where its answer lives held our own tester on it (icu-nurse second pass).
    return {
      rect: lower, arrow: null, word: null, number: null,
      bigLine: CALIBRATION_CONTINUE, patient: null, nurse: null,
      smallLine: `${holdLine} ${MORE_IN_NURSE_MENU}`,
    };
  }
  if (session.phase === 'too-small') {
    // The repeat and Go on are drawer controls too; the view names where they wait.
    return {
      rect: lower, arrow: null, word: null, number: null,
      bigLine: CALIBRATION_TOO_SMALL, patient: null, nurse: null,
      smallLine: `${holdLine} ${MORE_IN_NURSE_MENU}`,
    };
  }
  if (session.phase !== 'measuring') return null;
  const prompt = CALIBRATION_PROMPTS[session.step];
  if (thanks) {
    return {
      rect: lower, arrow: null, word: null, number: null,
      bigLine: null, patient: null, nurse: null, smallLine: `${CALIBRATION_THANKS} ${holdLine}`,
    };
  }
  // A measuring step takes the whole band at its pinned sizes: word, patient line, nurse line and number (or,
  // on the neutral step, the budget line) need about 26 of the band's 36 units, and the lower slot under the
  // camera sign holds only 22 — the a11y audit measured the budget line 24.4% cut off there (task 18's re-audit).
  // The camera sign yields for the measuring seconds; the one-line states (thank-you, too-small, interrupted)
  // stay in the lower slot beside it.
  const rect = pauseMessageRect(widthUnits);
  return {
    rect,
    arrow: arrowFor(session.step),
    word: prompt.word,
    number: session.step === 'neutral' ? null : `${session.currentDeg.toFixed(1)}°`,
    bigLine: null,
    patient: prompt.patient,
    nurse: prompt.nurse,
    smallLine: session.step === 'neutral' ? `${CALIBRATION_BUDGET_LINE} ${holdLine}` : holdLine,
  };
}

/**
 * The line a finished session leaves the nurse (7.4, 7.6, 7.10): the floor line when a direction took its
 * Usable_Floor, the skip line after Skip calibration or Stop calibration, the ended line after the minute with no
 * progress. Shows once per session, while the caller keeps showOutcome (8.4's rule).
 */
export function calibrationOutcomeLine(camera: BoardCameraInput | null): string | null {
  const session = camera?.session ?? null;
  if (camera === null || !camera.showOutcome || session === null) return null;
  // The line for the phase comes first, because it says what the board is now set to; the camera tip follows it (nurse review, item 4).
  let base: string | null = null;
  if (session.phase === 'done') {
    const floors = session.result?.floorApplied;
    base = floors !== undefined && Object.values(floors).some(Boolean) ? CALIBRATION_FLOOR_LINE : null;
    // The Level the sweep's quality lowered below what the range alone gives is said, so the one button is not taken blind (GT-7c).
    const result = session.result;
    if (result !== null && result !== undefined && result.recommendedLevel < recommendedLevelFor(result.range)) {
      base = base === null ? calibrationLevelCappedLine(result.recommendedLevel) : `${base} ${calibrationLevelCappedLine(result.recommendedLevel)}`;
    }
  } else if (session.phase === 'stopped') base = CALIBRATION_SKIP_LINE;
  else if (session.phase === 'timed-out') base = CALIBRATION_ENDED_LINE;
  else return null;
  // GT-15: the camera lost the face in too many frames of the sweep. Say what to change.
  if (faceSeenRarely(session)) return base === null ? CALIBRATION_SEEN_RARELY_LINE : `${base} ${CALIBRATION_SEEN_RARELY_LINE}`;
  return base;
}

/** The measured range of a finished session, each direction with its word (7.5). Empty until there is a result. */
export function calibrationResultLines(camera: BoardCameraInput | null): readonly string[] {
  const result = camera?.session?.result ?? null;
  if (result === null) return [];
  return [
    `${CALIBRATION_PROMPTS.right.word} ${result.range.rightDeg.toFixed(1)}°`,
    `${CALIBRATION_PROMPTS.left.word} ${result.range.leftDeg.toFixed(1)}°`,
    `${CALIBRATION_PROMPTS.up.word} ${result.range.upDeg.toFixed(1)}°`,
    `${CALIBRATION_PROMPTS.down.word} ${result.range.downDeg.toFixed(1)}°`,
  ];
}

/** The recommended Level control's level, while the outcome shows (8.2, 8.4); null when none is offered now. */
export function recommendedLevelOf(camera: BoardCameraInput | null): 1 | 2 | 3 | null {
  const session = camera?.session ?? null;
  return camera !== null && camera.showOutcome && session?.phase === 'done'
    ? session.result?.recommendedLevel ?? null
    : null;
}

// ---------------------------------------------------------------------------------------------------------------
// The Nurse_Handle and the Nurse_Drawer (task 10.3, Requirement 17). Nurse controls are never Targets: they carry no
// data-target, activeTargets() never lists them, and the drawer's rectangle is an overlay (17.6, 17.7, ALR-3, SAF-1).
// A click or key press that opens the drawer is DOM work; the open state arrives here as an input.
// ---------------------------------------------------------------------------------------------------------------

/** One profile in the Demo pointer list (6.7). The caller reads src/sim/profiles.ts and passes the names here. */
export type NurseProfile = { readonly name: string; readonly description: string };

/** What the nurse controls need that the engine does not hold. Plain data; no clock, no DOM. */
export type NurseInput = {
  /** True while the Nurse_Drawer is open (17.2). */
  readonly drawerOpen: boolean;
  /** The notices waiting now (5.9, 13.8, 19.3, 21.1), in the order they arose. */
  readonly notices: readonly NoticeId[];
  /** The pointer source while Mouse mode or the Demo pointer is on; null for the camera (17.3). */
  readonly pointerSource: PointerSource | null;
  /** The Ghost_Profiles for the Demo pointer list (6.7). */
  readonly profiles: readonly NurseProfile[];
  /** The video inputs of Choose camera, by label where the browser gives one (camera-calibration 4.1). */
  readonly devices: readonly { readonly deviceId: string; readonly label: string }[];
};

export const NO_NURSE_INPUT: NurseInput = {
  drawerOpen: false, notices: [], pointerSource: null, profiles: [], devices: [],
};

/** A control in the drawer or on the handle. The key is for the DOM and the tests; it is never a Target id (ALR-3). */
export type NurseControl = {
  readonly key: string;
  readonly label: string;
  /** False where the control is shown but unavailable (Acknowledge with no Alert, Test sound during an Alert). */
  readonly enabled: boolean;
  /** True for the Level or the pointer source that is on now. */
  readonly current: boolean;
};

export type NurseHandleView = {
  readonly rect: Rect;
  readonly label: string;
  /** The notice mark: shown while any notice or Unconfirmed_Notice waits (17.9, 17.11). */
  readonly noticeMark: boolean;
  /** One line per waiting item, CAN'T BREATHE first (17.11). Empty when nothing waits. */
  readonly noticeLines: readonly string[];
  /** The lines the handle writes beside its mark, three rows at most: handleWrittenLines(). */
  readonly written: readonly string[];
};

export type BoardMode = 'board' | 'pain' | 'ask' | 'orientation' | 'night';

export type BoardClinicalInput = {
  readonly pain: PainState | null;
  readonly ask: AskSession | null;
  readonly orientationOpen: boolean;
  readonly orientationPlace: OrientationPlaceId;
  readonly drawerTab: DrawerTabId;
  readonly clearLogArmed: boolean;
  readonly logEntries: readonly LogEntry[];
  // Spec 4 additions (optional so Spec 3 callers/tests stay compatible).
  readonly nightPhase?: NightPhase;
  readonly language?: LanguageCode;
  readonly completions?: readonly string[];
  readonly lastSpelledText?: string | null;
};

export type OrientationView = {
  readonly clockRect: Rect;
  readonly bodyRect: Rect;
  readonly showClock: boolean;
  readonly showBody: boolean;
  readonly clockText: string;
  readonly placeLine: string;
  readonly tubeLine: string;
  readonly actionHint: string;
  /** True when actionHint is the camera's doorway status ("The camera is off. Selection is off.") instead of the
   * "Move your head to OK to start." line: the card never tells a patient to aim at a Target selection cannot charge
   * (icu-nurse second pass, finding 4). The renderer sizes a status hint for the doorway (Req 8.6). */
  readonly statusHint: boolean;
  /**
   * The way in under the card's words: Start camera and the three languages. It shows on the simulated patient's start card
   * and on the first screen's card, where nothing steers the board and the camera is off (icu-nurse review
   * of the one-skin board, finding 4: the camera's message used to take the card's band and hide its words).
   */
  readonly demoEntry: boolean;
  /** The plain label over the way in ("Nurse setup (click):" on the first screen, "Visitor controls (click):" on a
   * simulated patient's card), so click-only buttons are never read as head-tracking Targets (finding 4, CND-50). */
  readonly demoEntryLabel: string | null;
  /**
   * The camera's message and fix in one line under the way in, while nothing steers the board and the camera is off
   * (3.2, 8.6): "The camera is off. Selection is off. Press Start camera when the patient is ready." Null otherwise.
   */
  readonly nurseLine: string | null;
  /**
   * The one-click way in beside the card (TRY_IT): its rectangle, and whether it offers the simulated patient too (on the
   * first screen; a simulated patient's own card offers the mouse only). Null where the card has no way in.
   */
  readonly tryIt: { readonly rect: Rect; readonly ghost: boolean } | null;
};

export type NurseDrawerAskView = {
  readonly presets: readonly { readonly id: AskPresetId; readonly question: string }[];
  readonly activeQuestion: string | null;
  readonly closeControl: NurseControl;
};

export type NurseDrawerLogView = {
  readonly entries: readonly { readonly time: string; readonly text: string; readonly demo: boolean }[];
  readonly notice: string;
  readonly printControl: NurseControl;
  readonly clearControl: NurseControl;
  readonly clearArmed: boolean;
};

export type NurseDrawerView = {
  readonly rect: Rect;
  /** Pinned above the scrolling drawer body whenever any Alert is active (blocker 7, ALR-1, ALR-3). */
  readonly pinnedAcknowledge: NurseControl | null;
  /** Quick drawer tabs (Board / Ask / Log) when clinical input is present (blocker 7). */
  readonly tabs: readonly { readonly id: DrawerTabId; readonly label: string; readonly active: boolean }[];
  readonly activeTab: DrawerTabId;
  /**
   * Level 1, 2 and 3; Mouse mode; Demo pointer; Pause for care or Resume; Acknowledge;
   * Test sound. Acknowledge comes first while an Alert holds, so it is first in the Tab order (17.10).
   */
  readonly controls: readonly NurseControl[];
  /** One line per Unconfirmed_Notice with its Clear control, in the order of the Alerts (17.12, 17.13). */
  readonly unconfirmed: readonly { readonly text: string; readonly clear: NurseControl }[];
  readonly notices: readonly string[];
  /** "Resumes by itself at 03:22." while paused for care (18.4); null otherwise. */
  readonly resumeLine: string | null;
  /** The camera state's own message while a patient's session is down (3.2, 3.5); null otherwise. */
  readonly cameraLine: string | null;
  /** The measured range of a finished session, one line per direction (7.5); empty when none shows now. */
  readonly calibrationLines: readonly string[];
  /** The session's outcome line — floor, skip or ended (7.4, 7.6, 7.10); null when none shows now. */
  readonly outcomeLine: string | null;
  /** "You can skip this at any time." beside the Skip calibration control while it is offered (7.6). */
  readonly skipAnytime: string | null;
  /** The camera's sentence under the Start camera control while the camera controls are offered (CAM-1, 2.1). */
  readonly cameraExplanation: string | null;
  /** The Demo pointer profiles, each with its button and its description (6.7). */
  readonly profiles: readonly { readonly control: NurseControl; readonly description: string }[];
  /** The video inputs of Choose camera (4.1), each with its button; by label where the browser gives one. */
  readonly devices: readonly { readonly control: NurseControl; readonly deviceId: string }[];
  /** Ask-mode drawer tab view (Spec 3, Requirement 3); null when clinical input is omitted. */
  readonly ask: NurseDrawerAskView | null;
  /** Bedside log drawer tab view (Spec 3, Requirement 5); null when clinical input is omitted. */
  readonly log: NurseDrawerLogView | null;
  /** The night-brightness check failure warning (NGT-4, blocker 6); null otherwise. */
  readonly nightWarning: string | null;
  readonly disclaimer: string;
};

/** The Alerts' order on screen: CAN'T BREATHE first (11.1). */
function byAlertOrder<T extends { readonly urgent: UrgentId }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => ALERT_ORDER.indexOf(a.urgent) - ALERT_ORDER.indexOf(b.urgent));
}

/** A row of the handle's notice panel holds this many characters of its 16 px line where the panel is narrowest (1280 wide). */
export const HANDLE_NOTICE_ROW_CHARS = 23;
/**
 * The rows of 16 px text the handle's panel may take beside Care. The top bar is 8.5 units tall and CALL's plate begins
 * right under it, across the panel's whole width: three rows brought the panel to 2 px of the plate, the glass just above
 * CALL lightened, and the plate's line fell to 2.6:1 (measured). Two rows end about 20 px above it.
 */
export const HANDLE_NOTICE_ROWS = 2;

/**
 * The lines the handle writes beside its mark (17.9: the nurse reads a notice without opening the drawer). At first
 * the text showed on hover only, so on a bedside tablet the mark was a bare dot (icu-nurse review of the
 * one-skin board, finding 7). The Panel sits in the top bar between Care and the clock's words, and takes HANDLE_NOTICE_ROWS
 * rows of its text and no more. A line of at most HANDLE_NOTICE_ROW_CHARS characters
 * is one row there — every HANDLE_NOTICES line is — and a longer one, the Unconfirmed_Notice lines (17.11), which the
 * Board also writes at 4vmin, takes two. When the rest do not fit, the last line says where they are.
 *
 * `rows` is the room the screen has for the panel: HANDLE_NOTICE_ROWS where the top-left slot is free, and 0 where the
 * family's Visitor_Hint holds it (a board screen with no camera fault) — there the mark alone shows, and the panel opens
 * on hover, as it always did.
 */
export function handleWrittenLines(lines: readonly string[], rows: number = HANDLE_NOTICE_ROWS): string[] {
  const lineRows = (line: string): number => (line.length <= HANDLE_NOTICE_ROW_CHARS ? 1 : 2);
  const written: string[] = [];
  let used = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    const rest = lines.length - i - 1;
    const fitsAlone = used + lineRows(line) <= rows;
    const fitsWithRest = used + lineRows(line) + (rest === 0 ? 0 : 1) <= rows;
    // The first line never gives way to a lone "More in Nurse menu.": one true line says more than the pointer to the rest.
    if (fitsAlone && (fitsWithRest || written.length === 0)) {
      written.push(line);
      used += lineRows(line);
    } else {
      if (used + 1 <= rows) written.push(MORE_IN_NURSE_MENU);
      break;
    }
  }
  return written;
}

/**
 * The notices in the order the handle and the drawer write them: a camera fault first — it leaves the patient without a
 * voice — then speech, then the rest as they came. The handle writes three rows and no more, so the order decides what is
 * read without opening the drawer: on a fresh load in a browser without voices two older notices had pushed a blocked
 * camera behind "More in Nurse menu." (found in QA).
 */
const CAMERA_FAULT_NOTICES: readonly NoticeId[] = [
  // A refusal first: it names the state and its fix, where camera-stopped only says the session is down (3.5).
  'camera-refused-denied', 'camera-refused-no-camera', 'camera-refused-busy', 'camera-refused-lost',
  'camera-stopped', 'tracking-weak', 'camera-slow',
];
const NOTICE_PRIORITY: readonly NoticeId[] = [...CAMERA_FAULT_NOTICES, 'speech-unavailable', 'language-voice-unavailable'];

/** True of the notices that are a camera fault: the board has no voice, or a poor one, until the nurse acts (3.5, 6.4, 18.3). */
export function isCameraFaultNotice(id: NoticeId): boolean {
  return CAMERA_FAULT_NOTICES.includes(id);
}

/** The notices by urgency, each rank in the order it arrived (the sort is stable). */
export function noticesByUrgency(ids: readonly NoticeId[]): NoticeId[] {
  const rank = (id: NoticeId): number => {
    const i = NOTICE_PRIORITY.indexOf(id);
    return i === -1 ? NOTICE_PRIORITY.length : i;
  };
  return [...ids].sort((a, b) => rank(a) - rank(b));
}

function nurseHandleView(engine: EngineState, nurse: NurseInput, W: number, rows: number): NurseHandleView {
  const noticeLines = [
    ...byAlertOrder(engine.unconfirmed).map((n) => UNCONFIRMED_HANDLE_TEXT[n.urgent]),
    // A camera fault first, each in the words of the state it ended in (finding 7).
    ...noticesByUrgency(nurse.notices).map((id) => HANDLE_NOTICES[id]),
  ];
  return {
    rect: nurseHandleRect(W),
    label: NURSE_MENU,
    noticeMark: noticeLines.length > 0,
    noticeLines,
    written: handleWrittenLines(noticeLines, rows),
  };
}

type NurseDrawerArgs = {
  readonly engine: EngineState;
  readonly env: EngineEnv;
  readonly nurse: NurseInput;
  readonly camera: BoardCameraInput | null;
  readonly clinical: BoardClinicalInput | null;
  readonly level: Level;
  readonly widthUnits: number;
  readonly utcOffsetMin: number;
  readonly careResumeText: string | null;
};

function nurseDrawerView(a: NurseDrawerArgs): NurseDrawerView {
  const alertOn = a.engine.alerts.length > 0;
  const paused = a.env.pausedForCare;
  const camera = a.camera;
  const clinical = a.clinical;
  const session = camera?.session ?? null;
  const cameraState = camera?.state ?? null;
  const running = session !== null && calibrationIsRunning(session.phase);
  // The recommendation (8.2, 8.4): one control beside the Level controls, once per session, while it is offered.
  const recommended = recommendedLevelOf(camera);
  const fixed: NurseControl[] = [
    // Start camera and Stop camera come first (icu-nurse review of the one-skin board, finding 4: setup under
    // half a minute with gloves). They sat after the clinical controls and the languages, seventeenth in a scrolling row.
    // Both stay in place whichever is enabled, so neither moves under a hand when the camera changes.
    ...(cameraState === null ? [] : [
      { key: 'start-camera', label: CAMERA_CONTROLS.startCamera, enabled: cameraState !== 'on', current: false },
      { key: 'stop-camera', label: CAMERA_CONTROLS.stopCamera, enabled: cameraState === 'on', current: false },
    ]),
    // The rest of the camera's cluster follows the Start camera at once (icu-nurse second pass, finding 9):
    // Choose camera, Adjust camera and the calibration steps sat twenty-odd buttons and six demo profiles below, and a
    // gloved nurse running Start camera then Calibrate in under half a minute had to scroll past all of them.
    ...(cameraState === null ? [] : [
      { key: 'choose-camera', label: CAMERA_CONTROLS.chooseCamera, enabled: true, current: false },
      { key: 'adjust-camera', label: CAMERA_CONTROLS.adjustCamera, enabled: true, current: false },
      { key: 'calibrate', label: CAMERA_CONTROLS.calibrate, enabled: cameraState === 'on' && !running, current: false },
      { key: 'skip-calibration', label: CAMERA_CONTROLS.skipCalibration, enabled: cameraState === 'on' && !running, current: false },
      { key: 'recalibrate', label: CAMERA_CONTROLS.recalibrate, enabled: cameraState === 'on' && !running, current: false },
      { key: 'stop-calibration', label: CAMERA_CONTROLS.stopCalibration, enabled: running, current: false },
      { key: 'continue-calibration', label: CAMERA_CONTROLS.continueCalibration, enabled: session?.phase === 'interrupted', current: false },
      { key: 'repeat-step', label: CAMERA_CONTROLS.repeatStep, enabled: session?.phase === 'too-small', current: false },
      { key: 'go-on', label: CAMERA_CONTROLS.goOn, enabled: session?.phase === 'too-small', current: false },
    ] as const),
    ...([1, 2, 3] as const).map((n) => ({
      key: `level-${n}`, label: LEVEL_LABELS[n], enabled: true, current: a.level === n,
    })),
    ...(recommended !== null
      ? [{ key: `use-level-${recommended}`, label: useLevelLabel(recommended), enabled: true, current: false }]
      : []),
    { key: 'mouse-mode', label: DRAWER_CONTROLS.mouseMode, enabled: true, current: a.nurse.pointerSource === 'mouse' },
    { key: 'demo-pointer', label: DRAWER_CONTROLS.demoPointer, enabled: true, current: a.nurse.pointerSource === 'demo' },
    paused
      ? { key: 'resume', label: DRAWER_CONTROLS.resume, enabled: true, current: false }
      : { key: 'pause-for-care', label: DRAWER_CONTROLS.pauseForCare, enabled: true, current: false },
    { key: 'acknowledge', label: DRAWER_CONTROLS.acknowledge, enabled: alertOn, current: false },
    { key: 'test-sound', label: DRAWER_CONTROLS.testSound, enabled: !alertOn, current: false },
    // Spec 3 & 4 clinical quick controls on the default Board tab (blocker 7, Requirements 2, 4, NGT-1 to NGT-4, LNG-1).
    ...(clinical === null ? [] : [
      { key: 'pain-recheck', label: CLINICAL_CONTROLS.painRecheck, enabled: !alertOn && (clinical.nightPhase ?? 'awake') === 'awake', current: clinical.pain?.source === 'recheck' },
      ...(clinical.pain !== null
        ? [{ key: 'close-pain', label: CLINICAL_CONTROLS.closePain, enabled: true, current: false }]
        : []),
      clinical.orientationOpen
        ? { key: 'close-orientation', label: CLINICAL_CONTROLS.closeOrientation, enabled: true, current: false }
        : { key: 'show-orientation', label: CLINICAL_CONTROLS.showOrientation, enabled: !alertOn, current: false },
      ...ORIENTATION_PLACE_IDS.map((placeId) => ({
        key: `orientation-place-${placeId}`,
        label: ORIENTATION_PLACE_BUTTONS[placeId],
        enabled: true,
        current: clinical.orientationPlace === placeId,
      })),
      // Night mode controls (NGT-1 to NGT-4, blocker 6: no blind override on check-failed).
      ...((clinical.nightPhase ?? 'awake') === 'asleep' || (clinical.nightPhase ?? 'awake') === 'checking'
        ? [{ key: 'wake-board', label: NIGHT_CONTROLS.wakeBoard, enabled: true, current: true }]
        : (clinical.nightPhase ?? 'awake') === 'check-failed'
          ? [
              { key: 'keep-awake', label: NIGHT_CONTROLS.keepAwake, enabled: true, current: false },
              { key: 'night-mode', label: NIGHT_CONTROLS.tryNightAgain, enabled: !alertOn, current: false },
            ]
          : [{ key: 'night-mode', label: NIGHT_CONTROLS.nightMode, enabled: !alertOn, current: false }]),
      // Fixed multi-language controls (LNG-1, item 15: accented Français / Español, drawer stays English).
      ...LANGUAGE_CODES.map((code) => ({
        key: `lang-${code}`,
        label: LANGUAGE_BUTTON_LABELS[code],
        enabled: true,
        current: (clinical.language ?? 'en') === code,
      })),
      // On-demand bilingual display for non-English spelled text (LNG-2, blocker 8: nurse-only button).
      ...((clinical.language ?? 'en') !== 'en' && (clinical.lastSpelledText ?? '').length > 0
        ? [{ key: 'translate-spelled', label: NIGHT_CONTROLS.englishSpelled, enabled: true, current: false }]
        : []),
    ]),
  ];
  const acknowledge = fixed.find((c) => c.key === 'acknowledge');
  const controls = alertOn && acknowledge !== undefined
    ? [acknowledge, ...fixed.filter((c) => c.key !== 'acknowledge')]
    : fixed;
  const pinnedAcknowledge = alertOn && acknowledge !== undefined ? acknowledge : null;
  const activeTab: DrawerTabId = clinical?.drawerTab ?? 'board';
  const tabs = clinical === null
    ? []
    : DRAWER_TAB_IDS.map((id) => ({ id, label: DRAWER_TAB_LABELS[id], active: activeTab === id }));
  const ask: NurseDrawerAskView | null = clinical === null
    ? null
    : {
        presets: ASK_PRESET_IDS.map((id) => ({ id, question: ASK_PRESETS[id].question })),
        activeQuestion: clinical.ask?.question ?? null,
        closeControl: { key: 'close-ask', label: CLINICAL_CONTROLS.closeQuestion, enabled: clinical.ask !== null, current: false },
      };
  const log: NurseDrawerLogView | null = clinical === null
    ? null
    : {
        entries: [...clinical.logEntries].reverse().slice(0, 80).map((entry) => ({
          time: formatLogTime(entry.tMs, a.utcOffsetMin),
          text: `${entry.demo ? `${LOG_DEMO_TAG} ` : ''}${describeLogEntry(entry)}`,
          demo: entry.demo,
        })),
        notice: LOG_NOT_MEDICAL_RECORD,
        printControl: { key: 'print-handover', label: CLINICAL_CONTROLS.printHandover, enabled: true, current: false },
        clearControl: {
          key: 'clear-log',
          label: clinical.clearLogArmed ? CLINICAL_CONTROLS.clearLogConfirm : CLINICAL_CONTROLS.clearLog,
          enabled: clinical.logEntries.length > 0,
          current: clinical.clearLogArmed,
        },
        clearArmed: clinical.clearLogArmed,
      };
  const unconfirmed = a.engine.unconfirmed
    .map((n, index) => ({ n, index }))
    .sort((x, y) => ALERT_ORDER.indexOf(x.n.urgent) - ALERT_ORDER.indexOf(y.n.urgent))
    .map(({ n, index }) => ({
      text: unconfirmedDrawerLine(n.urgent, timeText(n.selectedMs, a.utcOffsetMin)),
      clear: { key: `clear-${index}`, label: DRAWER_CONTROLS.clear, enabled: true, current: false },
    }));
  return {
    rect: nurseDrawerRect(a.widthUnits),
    pinnedAcknowledge,
    tabs,
    activeTab,
    controls,
    unconfirmed,
    notices: noticesByUrgency(a.nurse.notices).map((id) => DRAWER_NOTICES[id]),
    resumeLine: paused && a.careResumeText !== null ? resumesByItselfAt(a.careResumeText) : null,
    profiles: a.nurse.profiles.map((p) => ({
      control: { key: `profile-${p.name}`, label: p.name, enabled: true, current: false },
      description: p.description,
    })),
    // The camera picker's rows (4.1): by label where the browser gives one, else its own device id.
    devices: a.nurse.devices.map((d, index) => ({
      control: { key: `device-${index}`, label: d.label.length > 0 ? d.label : d.deviceId, enabled: true, current: false },
      deviceId: d.deviceId,
    })),
    // The camera state's own message while a patient's session is down (3.2, 3.5): the doorway shows the
    // cannot-call line instead of it, so the state's fix lives here, where the nurse reads it. The patient
    // session's no-camera fix never offers mouse mode (3.6).
    cameraLine: cameraState !== null && CAMERA_STATES_WITHOUT_CALL.includes(cameraState)
      ? cameraMessageFor(cameraState, camera?.patientSession ?? false).text
      : null,
    // The measured range of a finished session (7.5), the outcome line (7.4, 7.6, 7.10) and the skip line (7.6).
    calibrationLines: calibrationResultLines(camera),
    outcomeLine: calibrationOutcomeLine(camera),
    skipAnytime: controls.some((c) => c.key === 'skip-calibration' && c.enabled) ? CALIBRATION_SKIP_ANYTIME : null,
    cameraExplanation: cameraState !== null ? CAMERA_EXPLANATION : null,
    ask,
    log,
    nightWarning: clinical?.nightPhase === 'check-failed' ? NIGHT_MESSAGES.checkFailed : null,
    disclaimer: PROTOTYPE_DISCLAIMER,
  };
}

export type ScreenInput = {
  readonly engine: EngineState;
  readonly env: EngineEnv;
  readonly level: Level;
  readonly page: Level2Page;
  readonly widthUnits: number;
  readonly skin: SkinState;
  readonly tMs: number;
  readonly utcOffsetMin: number;
  readonly speechAvailable: boolean;
  readonly strip: StripState;
  readonly pauseMessage: PauseMessageState;
  /** The Target selected most recently and when; its cue shows for SELECTED_CUE_MS. */
  readonly selectionCue: { readonly id: string; readonly tMs: number } | null;
  /** The nurse controls' inputs (10.3). Omitted means the drawer is closed and nothing waits. */
  readonly nurse?: NurseInput;
  /** The camera and the Calibration_Session (camera-calibration 3 to 8, 15). Omitted: no camera in this session. */
  readonly camera?: BoardCameraInput;
  /** Spec 3 clinical modes (Pain_Flow, Ask_Session, Orientation_Card, Bedside_Log). Omitted in slice 1-2 tests. */
  readonly clinical?: BoardClinicalInput;
  /** Spec candlelight-costume: whether speech is playing, the recalibration, and the letters inked so far. Omitted: nothing plays. */
  readonly costume?: CostumeInput;
  /** Spec candlelight-costume (CND-19): the simulated patient's seed for the demo mirror, on a demo link. Omitted: no mirror. */
  readonly mirrorSeed?: number | null;
  /**
   * The pointer's spot when the Orientation_Card last closed, or null (spec 3, Orientation_Card amendment of ).
   * The Target under that spot may not charge until the pointer has left it: the card's OK sits where NO is on the Board,
   * so a pointer still resting there would select NO one dwell later. main.ts keeps it with nextArrivalHold(). Omitted: none.
   */
  readonly arrivalHold?: ArrivalHold | null;
};

/** The pointer's spot while the Target under it waits for the pointer to leave (ScreenInput.arrivalHold). */
export type ArrivalHold = { readonly x: number; readonly y: number };

/**
 * The arrival hold for this frame. main.ts sets it to the pointer's spot when the Orientation_Card closes and calls this
 * every frame with the previous frame's Targets. The hold ends once the spot is on no Target (nothing to wait for) or
 * the pointer has left the Target it is on; a pointer that has not moved keeps it.
 */
export function nextArrivalHold(hold: ArrivalHold | null, pointer: ArrivalHold | null, active: readonly ActiveTarget[]): ArrivalHold | null {
  if (hold === null) return null;
  const under = active.find((t) => pointInRect(hold.x, hold.y, t.rect));
  if (under === undefined) return null;
  if (pointer !== null && !pointInRect(pointer.x, pointer.y, under.rect)) return null;
  return hold;
}

/**
 * The arrival hold for a Target that is new under the pointer since the previous frame (Requirement 7.13, amended). Every screen change puts new Targets where the pointer already is: a step of the pain flow, the next
 * question of an Ask session, a page, a Level, a suggestion tile, a Target a leaving sentence or drawer uncovers. The
 * engine holds only the Target it just selected (7.5); a different one under the same spot charged at once. Measured
 * by the end-to-end suite on a loaded machine: a mouse resting on "7" selected BACK one dwell later and
 * "aching" one dwell after that, and the board said "My pain is 7 out of 10. It's in my back. It feels aching." with no
 * movement at all; resting on CHANGE NUMBER, it then shut the flow on NOT NOW, in silence. The Orientation_Card's closing
 * (nextArrivalHold) was the first case of the rule.
 *
 * Returns the pointer's spot to hold when a chargeable Target under the pointer was not chargeable *there* on the previous
 * frame — it appeared, it moved, or it was uncovered — and null otherwise. A Target is judged by its place, not only by
 * its id: NOT NOW keeps its id across the pain steps and sits, on the amount step, where CHANGE NUMBER was on the location
 * step. A pointer that moves onto a Target that was already chargeable at that place finds no hold. A Target already held
 * is not chargeable in `active`, so the hold is not made again each frame; main.ts keeps it with nextArrivalHold() from
 * the next frame.
 */
export function arrivedHold(
  pointer: ArrivalHold | null,
  previous: readonly ActiveTarget[],
  active: readonly ActiveTarget[],
): ArrivalHold | null {
  if (pointer === null) return null;
  const under = (t: ActiveTarget): boolean => pointInRect(pointer.x, pointer.y, t.rect);
  const before = new Set(previous.filter((t) => t.chargeable && under(t)).map((t) => t.id));
  const arrived = active.some((t) => t.chargeable && !before.has(t.id) && under(t));
  return arrived ? { x: pointer.x, y: pointer.y } : null;
}

/** What the costume view needs that the engine does not hold (spec candlelight-costume). */
export type CostumeInput = {
  readonly speaking: boolean;
  readonly calibration: CostumeCalibration | null;
  readonly inked: readonly Inked[];
};

export type TargetView = {
  readonly id: string;
  readonly kind: TargetKind;
  readonly rect: Rect;
  /** The label lines to draw, from the copy table's fixed breaks. */
  readonly lines: readonly string[];
  readonly chargeable: boolean;
  /** The Charge as a fraction of the arc, 0 to 1. Zero for every Target that is not charging. */
  readonly chargeFraction: number;
  readonly selectedCue: boolean;
  /** True when the Target appeared under the pointer where it rests (Req 7.13): it waits for the pointer to leave, and
   * says so on screen — a distinct static cue, never a silent refusal (icu-nurse second pass, finding 5). */
  readonly arrivalHeld: boolean;
};

export type TextRole =
  | 'clock' | 'visitor-hint' | 'demo-banner' | 'rest' | 'rest-line' | 'target' | 'strip' | 'spelling' | 'pause-reason'
  | 'pause-detail' | 'alert' | 'unconfirmed-notice'
  | 'nurse-menu' | 'nurse-notice' | 'nurse-control' | 'nurse-line' | 'nurse-disclaimer'
  | 'camera-sign' | 'cannot-call' | 'preview-reason'
  | 'calibration-word' | 'calibration-number' | 'calibration-line' | 'calibration-patient' | 'calibration-nurse'
  | 'calibration-small'
  | 'mode-prompt' | 'orientation-line'
  | 'camera-privacy' | 'orientation-nurse-line';

/** One piece of text the screen draws. Lets a test check every string against src/copy/. */
export type ScreenText = { readonly role: TextRole; readonly text: string };

export type ScreenModel = {
  readonly widthUnits: number;
  readonly narrow: boolean;
  readonly mode: BoardMode;
  readonly nightPhase: NightPhase;
  readonly language: LanguageCode;
  readonly level: Level;
  readonly page: Level2Page;
  readonly skin: Skin;
  readonly demoSession: boolean;
  readonly soundBlocked: boolean;
  readonly speechAvailable: boolean;
  readonly clock: { readonly rect: Rect; readonly text: string };
  readonly visitorHint: { readonly rect: Rect; readonly text: string } | null;
  readonly demoBanner: { readonly rect: Rect; readonly text: string } | null;
  /** The anchor of the word "REST": the Rest_Zone's centre (7.11), or the top of the locket while the face stands there.
   * `calling` is true while Re_Arm (9.6) holds every Target and the pointer is away from the Rest_Zone: the word lights, and
   * `line` says the way in under it — null where the simulated patient's face stands in the zone. */
  readonly rest: {
    readonly x: number;
    readonly y: number;
    readonly text: string;
    readonly calling: boolean;
    readonly line: string | null;
  };
  readonly targets: readonly TargetView[];
  /** Prompt box in the top-centre band for Pain_Flow and Ask_Mode (hidden when a Confirm_Offer is open). */
  readonly modePrompt: { readonly rect: Rect; readonly text: string } | null;
  /** Wake-up Orientation_Card view when mode === 'orientation' (SKN-1, SKN-5); null otherwise. */
  readonly orientation: OrientationView | null;
  readonly strip: StripView;
  readonly spelling: { readonly rect: Rect; readonly text: string } | null;
  readonly pause: {
    readonly rect: Rect;
    readonly placement: 'bottom' | 'bottom-low' | 'top-centre';
    readonly reasonLine: string;
    readonly detailLine: string;
    readonly opacity: number;
    /** True while the message is a camera state's: the panel then offers Start camera with the camera's sentence (CAM-1). */
    readonly cameraStart: boolean;
  } | null;
  readonly alert: { readonly rect: Rect; readonly lines: readonly string[] } | null;
  /** "Camera on" in the doorway band while the camera tracks (5.1); null whenever the band is owned or the
   * patient's typed letters need its top rows (layout.ts's doorway rule). */
  readonly cameraSign: { readonly rect: Rect; readonly text: string } | null;
  /** "The board cannot call. Use the call button." at 8vmin while a patient's camera session is down (3.5). */
  readonly cannotCall: { readonly rect: Rect; readonly text: string } | null;
  /** The calibration prompt view while a session shows one (7.1 to 7.4, 7.9); null otherwise. */
  readonly calibration: CalibrationView | null;
  /** The live preview's rectangle and its reason line, while it may show (6.1, 6.3); null otherwise. */
  readonly preview: { readonly rect: Rect; readonly reason: string } | null;
  /**
   * The Unconfirmed_Notices on the Board (Requirement 17.11 as amended at task 5.2): both lines, CAN'T BREATHE first,
   * at their rectangle in the bottom band, whenever no Alert_Panel is up. While an Alert is active they are null: the
   * Nurse_Handle's notice mark and the Nurse_Drawer carry them then.
   */
  readonly unconfirmedNotices: { readonly rect: Rect; readonly lines: readonly string[] } | null;
  /** The Nurse_Handle. Always shown, and never a Target. */
  readonly nurseHandle: NurseHandleView;
  /** The Pause-for-care edge control beside the handle (11.4); never a Target, never carrying a data-target. */
  readonly careControl: { readonly rect: Rect; readonly label: string; readonly paused: boolean };
  /** The Nurse_Drawer while it is open, otherwise null. Never a Target. */
  readonly nurseDrawer: NurseDrawerView | null;
  readonly texts: readonly ScreenText[];
  /** The Targets the engine may test this tick. Same rule as activeTargets(). */
  readonly activeTargets: readonly ActiveTarget[];
  /** Keep this and pass it back as ScreenInput.pauseMessage on the next tick. */
  readonly pauseMessage: PauseMessageState;
  /** Spec candlelight-costume: the living pieces' state as data. Ward reads none of it. */
  readonly costume: CostumeView;
  /**
   * Spec candlelight-costume (CND-19, CND-20): the rectangle the demo mirror may take, or null when it must not show.
   * The mirror is demo-only and stands still for a session: in the Rest_Zone on every Level, through the board, a question
   * and a round of pain (now; Level 1 had the top band until then); never while a Confirm_Target is open,
   * never with the camera on, never on an alert or night mode. `place` says which of its two places it stands in: the
   * Rest_Zone, or the wake-up card's clock plate — the stylesheet gives each its own caption.
   */
  readonly mirror: { readonly rect: Rect; readonly seed: number; readonly place: 'rest' | 'card' } | null;
};

const ALERT_ORDER: readonly UrgentId[] = ['cant-breathe', 'call'];

/** The whole screen at tMs. Pure: the same inputs always give the same model. */
export function buildScreen(input: ScreenInput): ScreenModel {
  const { engine, env, level, page, widthUnits: W, tMs } = input;
  const offset = input.utcOffsetMin;
  const narrow = isNarrowScreen(W);
  const careResumeText = env.careEndsAtMs === null ? null : timeText(env.careEndsAtMs, offset);
  const camera = input.camera ?? null;
  const clinical = input.clinical ?? null;
  const nurse = input.nurse ?? NO_NURSE_INPUT;
  const nightPhase: NightPhase = clinical?.nightPhase ?? 'awake';
  const language: LanguageCode = clinical?.language ?? 'en';
  const pack = localePack(language);
  const mode: BoardMode = clinical === null
    ? 'board'
    : nightPhase === 'asleep'
      ? 'night'
      : clinical.orientationOpen
        ? 'orientation'
        : clinical.pain !== null
          ? 'pain'
          : clinical.ask !== null
            ? 'ask'
            : 'board';
  // The window is the one skin, in every mode: the Orientation_Card, an Alert and Night_Mode wear it too (the owner's
  // amendment to SKN-1, SKN-2 and SKN-5).
  const effectiveSkin: Skin = shownSkin();
  // The engine's pauses are last frame's. On the frame a care pause ends — Resume, the Care control, or the end by
  // itself — the engine still holds 'paused-for-care' while the env no longer does, and there is no resume time to
  // show: messageFor threw "paused for care with no resume time" out of the frame loop, and the board froze for good
  // (found by the QA sweep; there from the start, and no test ended a care pause). The env is
  // the truth about care, so the message reads the care pause from it; the engine drops the reason on its own step
  // this frame.
  // While the sweep measures its DOWN step the head is below the range in force by design — that reach is what is being
  // measured — and the prompt owns the band: "Head below range." took its place for the whole step, and the sweep was held
  // (spec candlelight-costume, CND-62; found on the simulated patient). The pause itself still holds, and on any
  // other step its message still shows. Through the DOWN step's thank-you too (found on every simulated patient
  // but the small-range one): the step ends with the head where it was put — under the line, for any patient whose lower
  // reach is past 11° — and the sweep being over, "Head below range. Selection is off." answered "Thank you. Let your head
  // rest." at once, and stayed two seconds. The thank-you keeps the band until the head is up; a head that stays down
  // after it is told so as before.
  const sessionDown = camera !== null && camera.session !== null && camera.session.step === 'down';
  const measuringDown = sessionDown && calibrationIsRunning(camera.session.phase);
  const downThanks = sessionDown && camera.session.thanksUntilMs !== null && tMs < camera.session.thanksUntilMs;
  const unsaid: PauseReason[] = [];
  if (!env.pausedForCare) unsaid.push('paused-for-care');
  if (measuringDown || downThanks) unsaid.push('head-below-range');
  const pausesForMessage = unsaid.length === 0
    ? engine.pauses
    : new Set([...engine.pauses].filter((r) => !unsaid.includes(r)));
  const pauseMessage = stepPauseMessage(input.pauseMessage, pausesForMessage, tMs, careResumeText, camera);
  const pauseView = pauseViewOf(pauseMessage, tMs);
  const alertActive = engine.alerts.length > 0;
  const strip = stripView(input.strip, tMs, input.speechAvailable, W);
  const spelling = mode === 'board' && level === 3 ? { rect: spellingLineRect(W), text: engine.spelling } : null;

  // The doorway band's camera pieces (layout.ts's doorway rule). The cannot-call line owns the band while a
  // patient's camera session is down (3.5, blocker 1) — even during night mode so a blind camera is never hidden.
  const doorwayOwned = alertActive || nurse.drawerOpen;
  const withoutCall = camera !== null && camera.state !== null
    && CAMERA_STATES_WITHOUT_CALL.includes(camera.state)
    && camera.patientSession && !doorwayOwned && !env.pausedForCare;
  const cannotCall = withoutCall ? { rect: cannotCallRect(W), text: CANNOT_CALL_LINE } : null;
  const calibration = pauseView !== null || mode === 'night' ? null : calibrationViewFor(camera?.session ?? null, tMs, W);
  const spellingHasText = spelling !== null && spelling.text.length > 0;
  const calibrationOwnsBand = calibration !== null && calibration.word !== null;
  const cameraSign = camera !== null && camera.state === 'on' && !doorwayOwned && cannotCall === null
    && !spellingHasText && !calibrationOwnsBand && mode !== 'orientation' && mode !== 'night'
    ? { rect: cameraSignRect(W), text: CAMERA_SIGN }
    : null;
  // CAM-6: never show the live preview on the Orientation_Card, Night_Mode, or an alert screen — and (6.2 as
  // amended) never on the Pain_Flow or Ask_Session screens, where the patient is answering and a picture standing
  // over the pain scale's top or an ask choice would silence exactly those answers. An adjustment left running
  // waits on the board and comes back when the board does.
  const preview = camera !== null && camera.previewShown && !alertActive && !env.pausedForCare
    && mode === 'board'
    ? { rect: previewRect(W), reason: camera.drawerPreview === true ? PREVIEW_DRAWER_REASON : PREVIEW_REASON }
    : null;

  // Nurse review item 15: hide VISITOR_HINT ("Ask a yes or no question.") whenever YES/NO are not on screen.
  // tone.md puts the family line on every board screen (icu-nurse review, finding 9): a pause does not silence the
  // invitation — the pause panel carries the reason, and the hint stays in the top bar. One thing still takes its
  // place, as the pause message once did (8.8): a camera fault's notice at the nurse handle, written out beside Care
  // (icu-nurse review of the one-skin board, finding 7). The slot holds one of them; the fault is what the
  // nurse must read now, and while the camera is down the board cannot take a question anyway.
  // Spec 6 review (icu-nurse BLOCKER): while the nurse runs a calibration the patient is instructed to sweep
  // their head each way, so nothing may charge — a sweep across CALL must never open a Confirm_Offer mid-sweep. The
  // calibration view itself says why (SAF-8): its small line carries "Selection is off." for the whole running flow.
  const calibrationHolds = camera !== null && camera.session !== null && calibrationIsRunning(camera.session.phase);
  const pauseHeld = engine.pauses.size > 0 || calibrationHolds;
  // Re_Arm (9.6) holds every Target until the pointer has rested in the Rest_Zone, and nothing on screen said so: the
  // Targets looked ready and nothing charged — "the camera using my face didn't click on anything" (the owner).
  // While it holds and the pointer is away from REST (the rest timer runs only in the zone), with no pause, guard, roll or
  // alert saying something else, the word REST lights and the way in is said under it and on the wake-up card.
  const reArmShown = engine.reArming && engine.restSinceMs === null && !pauseHeld && !engine.guardBlocked
    && engine.rollHeldSinceMs === null && engine.alerts.length === 0 && mode !== 'night' && !narrow;
  const cameraFault = nurse.notices.some(isCameraFaultNotice);
  // Req 4.3 says "WHILE selection is on", and the amended 8.8 gives the pause message the Visitor_Hint's place: a
  // family line above "Paused for care." reads as an invitation the paused board cannot honour (icu-nurse second
  // pass, finding 7). A pause now takes the hint's slot, as a camera fault already does.
  const visitorShown = mode === 'board' && !cameraFault && !pauseHeld && pauseView === null;
  let pausePlacement: 'bottom' | 'bottom-low' | 'top-centre' | null =
    pauseView === null || mode === 'night' ? null : alertActive ? 'top-centre' : cameraSign !== null ? 'bottom-low' : 'bottom';
  // The message in the pause panel's place is a camera state's (3.4): the "no input" pause while the camera is not on.
  const cameraState = camera?.state ?? null;
  const cameraPause = pauseMessage.reason === 'no-input' && cameraState !== null && cameraState !== 'on';
  // The first screen's state (icu-nurse review of the one-skin board, finding 4): the wake-up card is open,
  // nothing steers the board, and the camera was never asked for — or was stopped before it became the patient's. The
  // camera's message used to take the card's band: "The camera is off." at doorway size stood where "You are in the
  // hospital." should be, and its fix named a button that was nowhere on screen. Now the card keeps its words, shows its
  // way in, and says the camera's message and fix in one line under it. Any other pause keeps the band as before, and an
  // Alert still takes the reason to the top-centre band. A Start camera the browser refused counts too — the camera never
  // came on, so the card returns as it was (Spec 2 Req 3.5, amended; icu-nurse second pass, finding 3).
  const cardIdle = mode === 'orientation' && cameraPause
    && (cameraState === 'not-asked' || cameraState === 'off' || cameraState === 'denied'
      || cameraState === 'no-camera' || cameraState === 'busy')
    && camera?.patientSession !== true;
  if (cardIdle && pausePlacement === 'bottom') pausePlacement = null;
  // SAF-1a: a shown Confirm_Target is never covered. The top-centre band is where the pause reason sits beside an
  // Alert_Panel, and that band is also the Confirm_Target's place. The engine opens no Confirm_Offer while a pause
  // message shows (10.6) and closes an open one when a Pause starts (10.8), so this drops the reason only in a
  // state the engine does not reach, and never hides CALL or CAN'T BREATHE.
  if (pausePlacement === 'top-centre' && engine.confirm !== null) pausePlacement = null;

  // The Unconfirmed_Notices show on the Board while no Alert_Panel holds the bottom band (17.11 as amended). One line
  // per Urgent_Target with a notice, in the Alert_Panel's order, whether it has one notice or several.
  const noticeUrgents = alertActive
    ? []
    : ALERT_ORDER.filter((urgent) => engine.unconfirmed.some((n) => n.urgent === urgent));
  const unconfirmedNotices = noticeUrgents.length === 0
    ? null
    : { rect: unconfirmedNoticesRect(W), lines: noticeUrgents.map((urgent) => UNCONFIRMED_HANDLE_TEXT[urgent]) };

  const confirmUrgent = engine.confirm?.urgent ?? null;
  const confirmBox = confirmUrgent === null ? null : confirmRect(confirmUrgent, W);
  // The demo mirror (spec candlelight-costume, CND-19, CND-20): on a demo link only, and only where nothing else stands —
  // the Rest_Zone, on every Level. The camera's live preview never shares the screen with it (CAM-6), nor does a pause, an
  // alert or night mode. On the wake-up card it takes the clock's plate instead (the owner's decision, the
  // judge's first screen: the face is the first thing seen).
  const mirrorSeed = input.mirrorSeed ?? null;
  // The camera's live preview never shares the screen with the mirror (CAM-6): once a camera is on, or its preview is asked for, the
  // mirror goes. A camera that is merely present but off leaves the mirror alone.
  const cameraOn = camera !== null && (camera.state === 'on' || camera.previewShown);
  // The nurse drawer does not put the face away (CND-19 as amended; the owner, the day before: "when you click the
  // nurse mode the face of simulation gone or hidden"). The drawer is the bottom band and the face stands above it: until this
  // date the mirror went with the drawer's opening, and the board lost its patient whenever the nurse menu was read.
  const mirrorClear = mirrorSeed !== null
    && effectiveSkin === 'candlelight'
    && confirmBox === null
    && !cameraOn
    && pauseView === null
    && !alertActive;

  const overlays = overlayRects({
    widthUnits: W,
    level,
    stripRect: strip.text.length > 0 ? messageStripBlockingRect(strip.rect, W) : null,
    pausePlacement,
    alertActive,
    visitorShown,
    demoSession: input.skin.demoSession,
    drawerOpen: nurse.drawerOpen,
    noticeRect: unconfirmedNotices?.rect ?? null,
    cameraSign: cameraSign !== null,
    cannotCall: cannotCall !== null,
    previewShown: preview !== null,
    calibrationRect: calibration?.rect ?? null,
  });

  // One place for the whole session on each screen (CND-19 as amended; the owner, that day: "the position of
  // camera is bad ... put camera 1st with clean UI then after keep the face"). Until then the face stood at the live
  // preview's rectangle while the board calibrates on the simulated patient and while the drawer is open on Levels 2 and
  // 3 — over the plates and the letters there — and on those Levels it left the board altogether once the sweep was over,
  // so the judge could not see the head move while the patient chose and spelled.
  // In each place it is the face's window, no wider than its picture and its caption (CND-75; the owner, that
  // evening: "the camera or UI size is soooo big and soooo ugly"): on the card, centred in the clock's plate.
  // Now the Rest_Zone on Level 1 too, and through a question and a round of pain on every Level. Level 1's face
  // stood in the top band, and a question takes that band: once the simulated nurse asked its questions, the
  // face was gone whenever one was up — most of the session — and on every Level it left for the length of an Ask or a
  // Pain_Flow. Every Ask and Pain_Flow screen keeps the middle free (layout.ts: their plates end at 63 and start at 97), so
  // the locket stands there through them, two units from every plate.
  const mirror = !mirrorClear ? null
    : mode === 'orientation' ? { rect: faceWindowIn(orientationCardLayout(W).clockRect), seed: mirrorSeed, place: 'card' as const }
      : mode === 'board' || mode === 'ask' || mode === 'pain' ? { rect: restMirrorRect(W), seed: mirrorSeed, place: 'rest' as const }
        : null;
  const mirrorOnCard = mirror?.place === 'card';
  const blockedByOverlay = (rect: Rect): boolean => overlays.some((o) => overlaps(rect, o));
  const cue = input.selectionCue;
  const makeTargetView = (id: string, kind: TargetKind, rect: Rect, lines: readonly string[], chargeable: boolean): TargetView => {
    const charging = chargeable && engine.chargingId === id;
    return {
      id,
      kind,
      rect,
      lines,
      chargeable,
      chargeFraction: charging ? Math.min(1, Math.max(0, engine.charge)) : 0,
      selectedCue: cue !== null && cue.id === id && tMs >= cue.tMs && tMs - cue.tMs < SELECTED_CUE_MS,
      arrivalHeld: false,
    };
  };

  let active: ActiveTarget[];
  let targets: TargetView[];
  let modePrompt: ScreenModel['modePrompt'] = null;
  let orientation: OrientationView | null = null;
  const clock = {
    rect: clockLineRect(W),
    text: language === 'en' ? clockText(tMs, offset) : localizedClockText(tMs, offset, language),
  };

  const localizePainTarget = (entry: ModeTargetLayout): ModeTargetLayout => {
    if (language === 'en') return entry;
    if (entry.id === 'pain-skip-amount' || entry.id === 'pain-kind-not-sure') return { ...entry, lines: pack.painActions.notSure };
    if (entry.id === 'pain-not-now') return { ...entry, lines: pack.painActions.notNow };
    if (entry.id === 'pain-change-number') return { ...entry, lines: pack.painActions.changeNumber };
    if (entry.id === 'pain-skip-location') return { ...entry, lines: [pack.painActions.skip] };
    if (entry.id === 'pain-done') return { ...entry, lines: [pack.painActions.done] };
    if (entry.id.startsWith('pain-loc-')) {
      const region = entry.id.slice(9) as BodyRegionId;
      return { ...entry, lines: [pack.painRegions[region]] };
    }
    if (entry.id.startsWith('pain-kind-')) {
      const kind = entry.id.slice(10) as PainKindId;
      return { ...entry, lines: [pack.painKinds[kind]] };
    }
    return entry;
  };

  if (engine.pauses.has('screen-too-narrow')) {
    active = [];
    targets = [];
  } else if (mode === 'night') {
    // NGT-2: while asleep, ONLY the dim WAKE target is shown and chargeable (never blocked by a night pause).
    const wakeRect = wakeTargetRect(W);
    const wakeChargeable = !pauseHeld && !blockedByOverlay(wakeRect);
    active = [{ id: 'wake', rect: wakeRect, chargeable: wakeChargeable }];
    targets = [makeTargetView('wake', 'switch', wakeRect, [pack.wakeLabel], wakeChargeable)];
  } else if (mode === 'board') {
    const reachable = activeTargets({
      level,
      page,
      widthUnits: W,
      confirm: confirmUrgent,
      overlays,
      pauseHeld,
    });
    const extraLayout: ModeTargetLayout[] = [];
    if (clinical !== null && level === 2 && page === 2) {
      for (const trig of orientationTriggerTargets(W)) {
        const lines = trig.id === 'where-am-i' ? pack.orientationTriggerLabels.whereAmI : pack.orientationTriggerLabels.whatDay;
        extraLayout.push({ ...trig, lines });
      }
    }
    if (clinical !== null && level === 3 && (clinical.completions?.length ?? 0) > 0 && engine.spelling.length > 0) {
      extraLayout.push(...level3CompletionTargets(clinical.completions!, W));
    }
    const extraActive: ActiveTarget[] = [];
    const extraViews: TargetView[] = [];
    for (const extra of extraLayout) {
      if (confirmBox !== null && overlaps(extra.rect, confirmBox)) continue;
      const chargeable = !pauseHeld && !blockedByOverlay(extra.rect);
      extraActive.push({ id: extra.id, rect: extra.rect, chargeable });
      extraViews.push(makeTargetView(extra.id, 'switch', extra.rect, extra.lines, chargeable));
    }
    active = [...reachable, ...extraActive];
    targets = [
      ...reachable.map((a) => {
        if (!isTargetId(a.id)) throw new Error(`model: unknown target ${a.id}`);
        const entry = layoutEntry(a.id);
        if (entry === undefined) throw new Error(`model: no layout entry for ${a.id}`);
        const lines = language === 'en' ? labelLines(a.id) : labelLinesFor(a.id, language);
        return makeTargetView(a.id, entry.kind, a.rect, lines, a.chargeable);
      }),
      ...extraViews,
    ];
    if (nightPhase === 'checking' && confirmBox === null && pausePlacement !== 'top-centre') {
      modePrompt = { rect: modePromptRect(W), text: NIGHT_MESSAGES.checking };
    }
  } else {
    // Non-board clinical mode (orientation | pain | ask): CALL and CAN'T BREATHE stay at their exact LAY-1 rectangles
    // with Confirm_Offer support (SAF-1, SAF-2), plus the mode's own targets (hidden when covered by Confirm_Offer,
    // blocker 6).
    const urgentIds: readonly ('call' | 'cant-breathe')[] = ['call', 'cant-breathe'];
    const builtActive: ActiveTarget[] = [];
    const builtViews: TargetView[] = [];
    for (const uid of urgentIds) {
      const rect = targetRect(uid, W);
      const chargeable = !pauseHeld && !blockedByOverlay(rect);
      const lines = language === 'en' ? labelLines(uid) : labelLinesFor(uid, language);
      builtActive.push({ id: uid, rect, chargeable });
      builtViews.push(makeTargetView(uid, 'urgent', rect, lines, chargeable));
    }
    if (confirmUrgent !== null && confirmBox !== null) {
      const cid = CONFIRM_TARGET_FOR[confirmUrgent];
      const chargeable = !pauseHeld && !blockedByOverlay(confirmBox);
      const lines = language === 'en' ? labelLines(cid) : labelLinesFor(cid, language);
      builtActive.push({ id: cid, rect: confirmBox, chargeable });
      builtViews.push(makeTargetView(cid, 'confirm', confirmBox, lines, chargeable));
    }
    let modeEntries: readonly ModeTargetLayout[] = [];
    if (mode === 'orientation' && clinical !== null) {
      const layout = orientationCardLayout(W);
      modeEntries = [{ ...layout.okTarget, lines: [pack.okLabel] }];
      orientation = {
        clockRect: layout.clockRect,
        bodyRect: layout.bodyRect,
        // With a simulated patient the mirror takes the clock's plate (CND-19 as amended).
        showClock: confirmBox === null && pausePlacement !== 'top-centre' && !mirrorOnCard,
        showBody: !doorwayOwned && (pauseView === null || cardIdle) && cannotCall === null,
        // The way in sits under a simulated patient's start card and under the first screen's card, and nowhere else: click-only
        // controls beside "Move your head to OK" read as head targets (nurse review).
        demoEntry: mirrorOnCard || cardIdle,
        demoEntryLabel: (mirrorOnCard || cardIdle)
          ? (mirrorOnCard ? pack.demoEntryVisitorLabel : pack.demoEntryNurseLabel)
          : null,
        nurseLine: cardIdle ? (pauseMessage.message?.text ?? null) : null,
        tryIt: (mirrorOnCard || cardIdle) && !doorwayOwned ? { rect: tryItRect(W), ghost: !mirrorOnCard } : null,
        clockText: clock.text,
        placeLine: pack.orientationPlaces[clinical.orientationPlace],
        tubeLine: pack.orientationTubeLine,
        // Nothing steers the board here, so nothing may tell the patient to aim (finding 4): the camera's own words
        // take the hint's place, at the doorway size, with the full fix staying in the 16 px line under the way in.
        actionHint: cardIdle && pauseMessage.message !== null
          ? `${pauseMessage.message.reason} ${SELECTION_IS_OFF}`
          // Re_Arm holds: OK cannot charge yet, so the card says the way in instead.
          : reArmShown ? (language === 'en' ? RE_ARM_CARD_HINT : pack.reArmCardHint)
          // A visitor who chose the mouse is told what the mouse does (TRY_IT); a patient, what the head does.
          : nurse.pointerSource === 'mouse' && language === 'en' ? TRY_IT.okHint : pack.orientationActionHint,
        statusHint: cardIdle,
      };
    } else if (mode === 'pain' && clinical?.pain !== null && clinical !== null) {
      modeEntries = painModeTargets(clinical.pain.step, W).map(localizePainTarget);
      if (confirmBox === null && pausePlacement !== 'top-centre') {
        const promptText = clinical.pain.step === 'amount'
          ? (clinical.pain.source === 'recheck' ? pack.painPrompts.amountRecheck : pack.painPrompts.amountPatient)
          : clinical.pain.step === 'location'
            ? pack.painPrompts.location
            : pack.painPrompts.kind;
        modePrompt = { rect: modePromptRect(W), text: promptText };
      }
    } else if (mode === 'ask' && clinical?.ask !== null && clinical !== null) {
      modeEntries = askModeTargets(clinical.ask.choices, W);
      if (confirmBox === null && pausePlacement !== 'top-centre') {
        modePrompt = { rect: modePromptRect(W), text: clinical.ask.question };
      }
    }
    for (const entry of modeEntries) {
      if (confirmBox !== null && overlaps(entry.rect, confirmBox)) continue;
      const chargeable = !pauseHeld && !blockedByOverlay(entry.rect);
      builtActive.push({ id: entry.id, rect: entry.rect, chargeable });
      builtViews.push(makeTargetView(entry.id, 'answer', entry.rect, entry.lines, chargeable));
    }
    active = builtActive;
    targets = builtViews;
  }

  // The arrival hold (ScreenInput.arrivalHold): the one Target under the spot waits for the pointer to leave it. It
  // says so on screen: the held Target carries its own cue, and where the prompt band is free of Targets the board
  // adds one plain line pointing to the way out — REST clears the hold and Head_Parked both (finding 5).
  const arrivalHold = input.arrivalHold ?? null;
  if (arrivalHold !== null) {
    const arrived = (t: { readonly rect: Rect }): boolean => pointInRect(arrivalHold.x, arrivalHold.y, t.rect);
    active = active.map((t) => (arrived(t) ? { ...t, chargeable: false } : t));
    targets = targets.map((t) => (arrived(t) ? { ...t, chargeable: false, arrivalHeld: true } : t));
    if (modePrompt === null && confirmBox === null && pausePlacement !== 'top-centre'
      && targets.some((t) => t.arrivalHeld) && !targets.some((t) => overlaps(t.rect, modePromptRect(W)))) {
      modePrompt = { rect: modePromptRect(W), text: language === 'en' ? ARRIVAL_HOLD_HINT : pack.arrivalHoldHint };
    }
  }

  const visitorHint = visitorShown ? { rect: visitorHintRect(W), text: language === 'en' ? (level === 3 ? VISITOR_HINT_LETTERS.join('\n') : VISITOR_HINT) : pack.visitorHint } : null;
  const demoBanner = input.skin.demoSession ? { rect: demoBannerRect(W), text: DEMO_BANNER } : null;
  // The word REST at the Rest_Zone's centre (7.11) — and at the top of the locket where the simulated patient's face stands
  // in the zone on Levels 2 and 3 (CND-19 as amended), above the face. A demo link only: no patient's board
  // ever moves the word.
  const rest = {
    ...(mirror?.place === 'rest' ? restWordInFace(W) : restWordAnchor(W)),
    text: language === 'en' ? REST_WORD : pack.restWord,
    calling: reArmShown,
    line: reArmShown && mirror?.place !== 'rest' ? (language === 'en' ? RE_ARM_HINT : pack.reArmHint) : null,
  };

  let pause: ScreenModel['pause'] = null;
  if (pauseView !== null && pausePlacement !== null && !withoutCall) {
    // The cannot-call line owns the band while it holds (3.5): the pause message yields to it, and the camera
    // state's own message shows in the drawer instead. Every other pause keeps its slot; with the camera sign
    // above it, the message takes the band's lower slot so both fit at their sizes.
    pause = {
      rect: pausePlacement === 'top-centre'
        ? pauseReasonWithAlertRect(W)
        : pausePlacement === 'bottom-low' ? pauseMessageLowRect(W) : pauseMessageRect(W),
      placement: pausePlacement,
      reasonLine: pauseView.message.reason,
      detailLine: pauseView.message.detail,
      opacity: pauseView.opacity,
      // Start camera with the camera's sentence, right under the message that names it (CAM-1; findings 4 and 5).
      cameraStart: cameraPause,
    };
  }

  let alert: ScreenModel['alert'] = null;
  if (alertActive) {
    const alerts = [...engine.alerts].sort((a, b) => ALERT_ORDER.indexOf(a.urgent) - ALERT_ORDER.indexOf(b.urgent));
    const lines: string[] = [];
    for (const a of alerts) {
      const name = language === 'en' ? ALERT_NAMES[a.urgent] : bilingualAlertName(a.urgent, language);
      lines.push(name, alertStartedAt(timeText(a.startedMs, offset)));
    }
    lines.push(ALERT_ACKNOWLEDGE_HINT, CALL_SYSTEM_DISCLAIMER);
    alert = { rect: alertPanelRect(W), lines };
  }

  const texts: ScreenText[] = [{ role: 'clock', text: clock.text }];
  if (visitorHint !== null) texts.push({ role: 'visitor-hint', text: visitorHint.text });
  if (demoBanner !== null) texts.push({ role: 'demo-banner', text: demoBanner.text });
  texts.push({ role: 'rest', text: rest.text });
  if (rest.line !== null) texts.push({ role: 'rest-line', text: rest.line });
  for (const t of targets) texts.push({ role: 'target', text: t.lines.join(' ') });
  if (modePrompt !== null) texts.push({ role: 'mode-prompt', text: modePrompt.text });
  if (orientation !== null) {
    if (orientation.showBody) {
      texts.push(
        { role: 'orientation-line', text: orientation.placeLine },
        { role: 'orientation-line', text: orientation.tubeLine },
        { role: 'orientation-line', text: orientation.actionHint },
      );
    }
    // The way in and the camera's line on the first screen's card (findings 4 and 5).
    if (orientation.showBody && orientation.demoEntry) {
      texts.push(
        { role: 'nurse-control', text: CAMERA_CONTROLS.startCamera },
        ...LANGUAGE_CODES.map((lang) => ({ role: 'nurse-control' as const, text: LANGUAGE_BUTTON_LABELS[lang] })),
        { role: 'camera-privacy', text: CAMERA_EXPLANATION },
      );
    }
    if (orientation.showBody && orientation.nurseLine !== null) texts.push({ role: 'orientation-nurse-line', text: orientation.nurseLine });
  }
  if (strip.text.length > 0) texts.push({ role: 'strip', text: strip.text });
  if (spelling !== null && spelling.text.length > 0) texts.push({ role: 'spelling', text: spelling.text });
  if (cameraSign !== null) texts.push({ role: 'camera-sign', text: cameraSign.text });
  if (cannotCall !== null) texts.push({ role: 'cannot-call', text: cannotCall.text });
  if (preview !== null) texts.push({ role: 'preview-reason', text: preview.reason });
  if (calibration !== null) {
    if (calibration.word !== null) texts.push({ role: 'calibration-word', text: calibration.word });
    if (calibration.number !== null) texts.push({ role: 'calibration-number', text: calibration.number });
    if (calibration.bigLine !== null) texts.push({ role: 'calibration-line', text: calibration.bigLine });
    if (calibration.patient !== null) texts.push({ role: 'calibration-patient', text: calibration.patient });
    if (calibration.nurse !== null) texts.push({ role: 'calibration-nurse', text: calibration.nurse });
    if (calibration.smallLine !== null) texts.push({ role: 'calibration-small', text: calibration.smallLine });
  }
  if (pause !== null) {
    texts.push({ role: 'pause-reason', text: pause.reasonLine }, { role: 'pause-detail', text: pause.detailLine });
    if (pause.cameraStart) texts.push({ role: 'nurse-control', text: CAMERA_CONTROLS.startCamera }, { role: 'camera-privacy', text: CAMERA_EXPLANATION });
  }
  if (alert !== null) for (const line of alert.lines) texts.push({ role: 'alert', text: line });
  if (unconfirmedNotices !== null) {
    for (const line of unconfirmedNotices.lines) texts.push({ role: 'unconfirmed-notice', text: line });
  }
  const nurseHandle = nurseHandleView(engine, nurse, W, mode !== 'board' || cameraFault ? HANDLE_NOTICE_ROWS : 0);
  const careControl = { rect: careControlRect(W), label: CARE_CONTROL, paused: env.pausedForCare };
  const nurseDrawer = nurse.drawerOpen
    ? nurseDrawerView({
      engine, env, nurse, camera, clinical, level, widthUnits: W, utcOffsetMin: offset, careResumeText,
    })
    : null;
  texts.push({ role: 'nurse-menu', text: nurseHandle.label });
  texts.push({ role: 'nurse-control', text: careControl.label });
  // Every notice line, written out or on hover: the wording scans read them all (17.3).
  for (const line of nurseHandle.noticeLines) texts.push({ role: 'nurse-notice', text: line });
  if (nurseDrawer !== null) {
    for (const c of nurseDrawer.controls) texts.push({ role: 'nurse-control', text: c.label });
    for (const u of nurseDrawer.unconfirmed) {
      texts.push({ role: 'nurse-line', text: u.text }, { role: 'nurse-control', text: u.clear.label });
    }
    for (const n of nurseDrawer.notices) texts.push({ role: 'nurse-line', text: n });
    if (nurseDrawer.resumeLine !== null) texts.push({ role: 'nurse-line', text: nurseDrawer.resumeLine });
    if (nurseDrawer.cameraLine !== null) texts.push({ role: 'nurse-line', text: nurseDrawer.cameraLine });
    if (nurseDrawer.cameraExplanation !== null) texts.push({ role: 'camera-privacy', text: nurseDrawer.cameraExplanation });
    for (const line of nurseDrawer.calibrationLines) texts.push({ role: 'nurse-line', text: line });
    if (nurseDrawer.outcomeLine !== null) texts.push({ role: 'nurse-line', text: nurseDrawer.outcomeLine });
    if (nurseDrawer.skipAnytime !== null) texts.push({ role: 'nurse-line', text: nurseDrawer.skipAnytime });
    for (const p of nurseDrawer.profiles) {
      texts.push({ role: 'nurse-control', text: p.control.label }, { role: 'nurse-line', text: p.description });
    }
    for (const d of nurseDrawer.devices) texts.push({ role: 'nurse-control', text: d.control.label });
    texts.push({ role: 'nurse-disclaimer', text: nurseDrawer.disclaimer });
  }

  return {
    widthUnits: W,
    narrow,
    mode,
    nightPhase,
    language,
    level,
    page,
    skin: effectiveSkin,
    demoSession: input.skin.demoSession,
    soundBlocked: !engine.soundUnlocked,
    speechAvailable: input.speechAvailable,
    clock,
    visitorHint,
    demoBanner,
    rest,
    targets,
    modePrompt,
    orientation,
    strip,
    spelling,
    pause,
    alert,
    cameraSign,
    cannotCall,
    calibration,
    preview,
    unconfirmedNotices,
    texts,
    nurseHandle,
    careControl,
    nurseDrawer,
    activeTargets: active,
    pauseMessage,
    costume: costumeView({
      engine,
      speaking: input.costume?.speaking ?? false,
      calibration: input.costume?.calibration ?? null,
      inked: input.costume?.inked ?? [],
    }),
    mirror,
  };
}
