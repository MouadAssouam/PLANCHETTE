// The selection engine (design, "The selection engine"; task 7.2 is the dwell core, 7.3 the pauses, 7.4 the
// head-drop and roll guard and Re_Arm). Pure: no DOM, no clock. Time arrives on each sample (tMs). Rectangles arrive
// as data in `active`. The Confirm_Offer, Unconfirmed_Notices (7.5), Alerts (7.6) and spelling (7.7) are in place.

import { pointInRect, rectsOverlap } from './geometry.ts';
import type {
  Alert, ActiveTarget, EngineConfig, EngineEnv, EngineEvent, EngineState, PauseReason, PoseTrace, Unconfirmed, UrgentId,
} from './types.ts';
import type { PointerSample } from '../pointer/sample.ts';
import type { HeadPose } from '../tracking/pose.ts';

// The Dwell_Time until the Dwell_Sweep (task 12.2) changes it (Requirement 7.10).
export const DEFAULT_DWELL_MS = 1500;

// Pitch of the lowest point of the Default_Range: 8° down (Glossary, TUNE). Head_Below_Range is more than
// config.belowRangeDeg (3°) below it, so a pitch under -11° holds the pause.
export const DEFAULT_RANGE_PITCH_DEG = 8;

/** A yaw change of this much within rollWindowMs is a changed view (TUNE 20; camera-calibration 16.1). */
export const YAW_JUMP_DEG = 20;
/** Outside the Rest_Zone for this long without a Selection, no Urgent_Target or Confirm_Target charges (TUNE 8000; 17). */
export const PARKED_MS = 8000;
/** A pose older than this many input intervals holds the Charge (TUNE 2; camera-calibration 18.1). */
export const FRAME_INTERVALS_FRESH = 2;
/**
 * Head_Still is judged on each axis averaged over this long (TUNE 250). A moving average of this length removes a
 * tremor from 3 Hz up: a 6 Hz swing of 2° moves the level by 0.4°, a 4 Hz one not at all, and a 3 Hz swing of 2° by
 * 1.2°. It keeps slow movement: a drift or a recovery from a Head_Drop moves the level by its own size. Head_Still is
 * recognised this long after the pose settles, so the guard and the camera-view pause hold a quarter second longer
 * than in first-slice.
 */
export const STILL_LEVEL_MS = 250;

/**
 * The engine's TUNE values that depend on neither the Board nor the Dwell_Time (design, "Data Models"). The app, the
 * simulation runner and the sweep all build their EngineConfig from this, so they share one set of values.
 */
export const TUNED_ENGINE: Readonly<Omit<EngineConfig, 'dwellMs' | 'restZone'>> = {
  headDropDeg: 8, headDropWindowMs: 500,
  rollDeg: 10, rollWindowMs: 500,
  stillDeg: 2, stillWindowMs: 1000,
  faceGapMs: 500,
  belowRangeDeg: 3,
  // The roll gate and the Head_Held_Rolled pause both start at this roll (Requirement 8.12 as amended at task 11.9).
  // 3° (TUNE; it was 10° until task 11.9): with the roll-to-pointer coupling, a roll of about 2.9° is what moves the
  // pointer out of the Rest_Zone, so at 3° no Target is reachable by roll alone. Held at 3°: a field
  // tester was read as tilted three times in one evening (a real webcam carries a constant roll bias until a clean
  // calibration absorbs it), and 8° — the plausible-resting bound — was tried and REJECTED by Property 32 (SAF-3b):
  // a slow roll through 4–7° walked the pointer onto a Target and selected it before any pause engaged. The slow-roll
  // defense needs the gate early in the ramp. The field fix is the neutral, not the threshold: recalibration is what
  // re-anchors the gate's reference (camera-calibration 7.9, amended the same evening, may no longer be interrupted
  // by this very pause).
  // Raised from 3 degrees after the 200-patient trial and live use showed the reading roll of a straight head
  // crossing 3 degrees for seconds at a time (the tracker's roll estimate wanders; docs/evidence/counterexamples.md,
  // the seed-26 entry). 3.5 degrees is the highest value Property 32 proves safe: 4.5 and 4 degrees both produced
  // shrunk counterexamples (slow-drift, a roll ramping at 1 degree per second, sometimes starting mid-run after the
  // drift had already carried the pointer near a Target) where the roll couples into yaw and pitch, the pointer
  // walks onto a Target, and the dwell completes before the gate engages. At 3.5 degrees the property passes over
  // a thousand fresh random cases. It stays inside the spec's Sideways_Roll concern size of 10 degrees, so the
  // care signal keeps its meaning. The change is owed a nurse review like every amendment.
  heldRollDeg: 3.5, heldRollMs: 2000,
  reArmMs: 400,
  // The offer's rest-close is quicker than Re_Arm: in active use the pauses between aims are about a second, and only
  // the tail of one is inside the Rest_Zone once the pointer's lag is paid (counterexamples.md GT-7i).
  offerRestCloseMs: 150,
  selectPulseMs: 1000,
  // spec camera-calibration (design.md, "TUNE table").
  yawJumpDeg: YAW_JUMP_DEG,
  parkedMs: PARKED_MS,
  frameIntervalsFresh: FRAME_INTERVALS_FRESH,
  belowRangeFloorDeg: DEFAULT_RANGE_PITCH_DEG,
  stillLevelMs: STILL_LEVEL_MS,
};

// The optional config values, each at its TUNE default when a config leaves it out.
function yawJumpDeg(config: EngineConfig): number { return config.yawJumpDeg ?? YAW_JUMP_DEG; }
function parkedMs(config: EngineConfig): number { return config.parkedMs ?? PARKED_MS; }

function frameIntervalsFresh(config: EngineConfig): number { return config.frameIntervalsFresh ?? FRAME_INTERVALS_FRESH; }
function belowRangeFloorDeg(config: EngineConfig): number { return config.belowRangeFloorDeg ?? DEFAULT_RANGE_PITCH_DEG; }
function stillLevelMs(config: EngineConfig): number { return config.stillLevelMs ?? STILL_LEVEL_MS; }

/** The offer's rest-close (TUNE 150; counterexamples.md GT-7g and GT-7i). */
export const OFFER_REST_CLOSE_MS = 150;
function offerRestCloseMs(config: EngineConfig): number { return config.offerRestCloseMs ?? OFFER_REST_CLOSE_MS; }

// Ids of the Urgent_Targets and their Confirm_Targets, as the Layout_Table names them (src/board/layout.ts).
// The engine takes ids as data and never imports the layout (the one-way chain).
const URGENT_ID: Record<UrgentId, string> = { call: 'call', 'cant-breathe': 'cant-breathe' };
const CONFIRM_ID: Record<UrgentId, string> = { call: 'confirm-call', 'cant-breathe': 'confirm-cant-breathe' };

/** True for CALL and CAN'T BREATHE: the Urgent_Targets. */
function isUrgentId(id: string): boolean {
  return id === URGENT_ID.call || id === URGENT_ID['cant-breathe'];
}

/** True for the two Confirm_Targets. */
function isConfirmId(id: string): boolean {
  return id === CONFIRM_ID.call || id === CONFIRM_ID['cant-breathe'];
}

// The pause message stays up for at least 2 s (Requirement 8.9, TUNE), then fades over 300 ms (8.9).
export const PAUSE_MESSAGE_HOLD_MS = 2000;
export const PAUSE_MESSAGE_FADE_MS = 300;

// Fixed order for the pause events, so that one tick with several changes always emits them the same way.
const PAUSE_ORDER: readonly PauseReason[] = [
  'screen-hidden', 'screen-too-narrow', 'no-input', 'paused-for-care',
  'face-out-of-view', 'head-below-range', 'head-held-rolled', 'camera-view-changed',
];

const CHARGE_EPSILON = 1e-9;

export function initialEngineState(): EngineState {
  return {
    lastTMs: null,
    holdId: null,
    chargingId: null,
    charge: 0,
    pauses: new Set(),
    reArming: false,
    restSinceMs: null,
    poseHistory: [],
    guardBlocked: false,
    rollHeldSinceMs: null,
    viewJumpAtMs: null,
    parkedSinceMs: null,
    noPoseSinceMs: null,
    confirm: null,
    alerts: [],
    spelling: '',
    unconfirmed: [],
    lastSelectionId: null,
    soundUnlocked: false,
    pauseMessageUntilMs: null,
  };
}

// A Level change sets the Charge to zero (Requirement 2.7). The caller passes no clock: the change clears the charge only.
export function levelChanged(state: EngineState): EngineState {
  return { ...state, chargingId: null, charge: 0 };
}

export type StepResult = { state: EngineState; events: EngineEvent[] };

// One tick. `active` lists the rectangles that may charge right now; the caller builds it from the layout and the overlay rules.
// `env` carries what the sample cannot say: the tab, the screen width, the care pause and whether any input is on.
export function step(
  state: EngineState,
  sample: PointerSample,
  active: readonly ActiveTarget[],
  config: EngineConfig,
  env: EngineEnv,
): StepResult {
  const events: EngineEvent[] = [];
  // Elapsed time since the previous sample. The first sample and any clock step backwards add nothing (Requirement 7.1).
  const dtMs = state.lastTMs === null ? 0 : Math.max(0, sample.tMs - state.lastTMs);

  // How far this sample may be trusted (spec camera-calibration, Requirement 18): a pose older than two input
  // intervals holds the Charge, and one older than the Face_Out_Of_View gap counts as no pose at all.
  const fresh = freshnessOf(sample, dtMs, config);
  // The pose the rules read this tick: none when the newest pose is too old to trust.
  const pose = fresh.faceLost ? null : sample.pose;

  // The head-drop and roll guard reads the pose history (Requirements 9.1 to 9.4). Mouse_Mode has no pose, so it is inert.
  const guard = guardStep(state, pose, sample.tMs, config);

  // Pose timing first, because the pause reasons read it. A head-pose source is the demo pointer or the camera.
  const tracked = trackPose(state, sample, pose, guard.poseHistory, config);
  const reasons = holdingPauses(pose, sample.tMs, config, env, tracked, fresh.gapMs);
  events.push(...pauseEvents(state.pauses, reasons, sample.tMs));
  const pauseMessageUntilMs = pauseMessageWindow(state, reasons, sample.tMs);

  // The roll gate (Requirement 8.12 as amended at task 11.9): while the head is rolled heldRollDeg or more, no Target
  // charges, from the first sample at that roll. The Pause, its message and its log entries start heldRollMs later.
  const rollGated = tracked.rollHeldSinceMs !== null;

  // Head_Parked (spec camera-calibration, Requirement 17): the pointer has stayed outside the Rest_Zone for parkedMs
  // without a Selection. A parked head is not an aim, so no Urgent_Target and no Confirm_Target may charge.
  const inRest = sample.position !== null && pointInRect(sample.position.x, sample.position.y, config.restZone);
  // Whether the previous tick was parked: outside the Rest_Zone for parkedMs or more. Only the end of a real park
  // starts Re_Arm (17.3); a brief pass through the centre changes nothing else.
  const wasParked =
    state.parkedSinceMs !== null && state.lastTMs !== null && state.lastTMs - state.parkedSinceMs >= parkedMs(config);
  let parkedSinceMs = state.parkedSinceMs;
  let parkedEnded = false;
  if (inRest) {
    parkedEnded = wasParked;
    parkedSinceMs = null;
  } else if (parkedSinceMs === null) {
    parkedSinceMs = sample.tMs;
  }
  const parked = !inRest && parkedSinceMs !== null && sample.tMs - parkedSinceMs >= parkedMs(config);

  // Re_Arm starts when the last pause ends, when a Head_Drop or Sideways_Roll clears, when a roll that gated charging
  // eases back under heldRollDeg without ever having paused, and when the pointer comes back to the Rest_Zone after a
  // park (Requirement 9.6; camera-calibration 17.3).
  const pauseEnded = state.pauses.size > 0 && reasons.size === 0;
  const rollEased = !rollGated && state.rollHeldSinceMs !== null;
  const reArmStarts = pauseEnded || guard.guardCleared || rollEased || parkedEnded;
  const { reArming, restSinceMs } = reArmStep(state, sample, config, {
    reArmStarts,
    held: reasons.size > 0 || guard.guardBlocked || rollGated,
  });

  const base: EngineState = {
    ...state,
    ...tracked,
    lastTMs: sample.tMs,
    pauses: reasons,
    poseHistory: guard.poseHistory,
    guardBlocked: guard.guardBlocked,
    reArming,
    restSinceMs,
    pauseMessageUntilMs,
    parkedSinceMs,
  };

  // The face is lost: a head-pose source sent no pose, or the newest one is too old. The pointer's place is unknown,
  // so it has not left its Target.
  const faceLost = pose === null && isHeadPoseSource(sample);

  // Which chargeable Target the pointer is on. The Rest_Zone wins over any Target it overlaps (Requirement 7.6).
  const pointedId = pointedChargeableId(sample.position, active, config, state.confirm, parked);

  // The pointer has left the Target whose Selection it made, so that Target may charge again (Requirement 7.5).
  const holdId = faceLost
    ? state.holdId
    : base.holdId !== null && base.holdId === pointedId ? base.holdId : null;

  // A Pause holds: the Charge goes to zero and nothing charges or selects (Requirements 8.2 and 8.3).
  if (reasons.size > 0) {
    // A Pause closes an open Confirm_Offer as not confirmed, and that close raises a notice (Requirements 10.8, 10.9, 10.11).
    let unconfirmed = base.unconfirmed;
    if (base.confirm !== null) {
      const closed = closeNotConfirmed(base.confirm, base.unconfirmed, sample.tMs);
      unconfirmed = closed.unconfirmed;
      events.push(...closed.events);
    }
    return { state: { ...base, holdId, chargingId: null, charge: 0, confirm: null, unconfirmed }, events };
  }

  // The face has been lost for the gap or less, or the newest pose is stale: hold the Charge, without growing it
  // (Requirement 8.4; camera-calibration 18.1).
  if (faceLost || fresh.hold) {
    return { state: { ...base, holdId }, events };
  }

  // A park closes an open Confirm_Offer as not confirmed, like a Pause does (camera-calibration 17.2).
  let confirm = base.confirm;
  let unconfirmed = base.unconfirmed;
  if (parked && confirm !== null) {
    const closed = closeNotConfirmed(confirm, unconfirmed, sample.tMs);
    confirm = null;
    unconfirmed = closed.unconfirmed;
    events.push(...closed.events);
  }

  // A head that has come back to rest has let the question go: an open Confirm_Offer closes as not confirmed, and the nurse is told (GT-7g).
  // There is no time limit and no countdown (ATT-2): a patient may take as long as they like while pointing. Before this, an offer opened by an
  // accidental dwell on CALL or CAN'T BREATHE stayed open while the head went on to other Targets and returned to rest between them, and the
  // Confirm_Target, which covers other Targets, took the next dwell meant for a covered Target: a false alarm 11 s later (seed 32, Level 2).
  // The close reads offerRestCloseMs, not reArmMs: the pauses of real active use are about a second, and once the pointer's
  // lag is paid only the tail of such a pause is inside the Rest_Zone — at 400 ms the close never fired during an
  // Active_Use_Run, and the next aim crossed the covered confirm for the false alarm of seed 74 (GT-7i). The journey from
  // an Urgent_Target to its confirm never dips into the Rest_Zone, so the quicker close cannot interrupt a real confirm.
  if (confirm !== null && inRest && base.restSinceMs !== null && sample.tMs - base.restSinceMs >= offerRestCloseMs(config)) {
    const closed = closeNotConfirmed(confirm, unconfirmed, sample.tMs);
    confirm = null;
    unconfirmed = closed.unconfirmed;
    events.push(...closed.events);
  }

  // The guard blocks every Target until Head_Still holds (Requirements 9.1 to 9.3), the roll gate blocks every Target
  // while the head is rolled (8.12 as amended), and Re_Arm charges nothing until the pointer has rested in the
  // Rest_Zone (Requirement 9.6).
  if (guard.guardBlocked || rollGated || reArming) {
    return { state: { ...base, holdId, chargingId: null, charge: 0, confirm, unconfirmed }, events };
  }

  if (pointedId === null || pointedId === holdId) {
    // Off the board, in a gap, in the Rest_Zone, on a Target that may not charge (parked included), or still on a
    // Target that was just selected.
    return { state: { ...base, holdId, chargingId: null, charge: 0, confirm, unconfirmed }, events };
  }

  if (pointedId !== base.chargingId) {
    // A new Target: it starts at zero, with no credit for time spent elsewhere (Requirement 7.3).
    return { state: { ...base, holdId, chargingId: pointedId, charge: 0, confirm, unconfirmed }, events };
  }

  // Still on the Target being charged: grow in proportion to the elapsed time, moving or not (Requirement 7.1).
  // The tolerance stops float rounding from leaving a charge of 0.9999… at exactly one dwell period.
  const grown = base.charge + fresh.creditMs / config.dwellMs;
  if (grown < 1 - CHARGE_EPSILON) {
    return { state: { ...base, holdId, charge: grown, confirm, unconfirmed }, events };
  }

  // Charge reached 1: exactly one Selection, then the Charge resets (Requirement 7.2). A long gap between two
  // samples still gives one Selection, not one per dwell period.
  events.push({ kind: 'selection', id: pointedId, tMs: sample.tMs });
  // No Confirm_Offer opens while a pause message is shown or fading (Amendment 3 at task 5.2, rule b).
  const mayOpen = base.pauseMessageUntilMs === null || sample.tMs >= base.pauseMessageUntilMs;
  const offer = afterSelection({ ...base, confirm, unconfirmed }, pointedId, sample.tMs, mayOpen);
  events.push(...offer.events);
  // Letters, SPACE, DELETE and SPEAK edit or speak the Spelling_Line (task 7.7). Other Targets leave it alone.
  const spelt = spellingFor(base.spelling, pointedId, sample.tMs);
  events.push(...spelt.events);
  return {
    state: {
      ...base,
      holdId: pointedId,
      chargingId: null,
      charge: 0,
      lastSelectionId: pointedId,
      confirm: offer.confirm,
      unconfirmed: offer.unconfirmed,
      alerts: offer.alerts,
      spelling: spelt.spelling,
      // A Selection restarts the park clock (camera-calibration 17.6).
      parkedSinceMs: sample.tMs,
    },
    events,
  };
}

// ---- Freshness (spec camera-calibration, Requirement 18) ---------------------------------------------------

type Freshness = {
  /** No pose may be read this tick: none arrived, or the newest is older than the Face_Out_Of_View gap. */
  faceLost: boolean;
  /** The newest pose is older than frameIntervalsFresh input intervals: hold the Charge without growing it (18.1). */
  hold: boolean;
  /** The time this tick may count: the whole gap, or at most frameIntervalsFresh input intervals (18.1). */
  creditMs: number;
  /** The Face_Out_Of_View gap for this sample: faceGapMs, or two input intervals if that is longer (18.2). */
  gapMs: number;
};

/**
 * What the sample says about its own freshness. A sample that carries no interval and no pose age (the mouse and the
 * demo pointer in first-slice) is trusted for the whole gap, exactly as before.
 */
function freshnessOf(sample: PointerSample, dtMs: number, config: EngineConfig): Freshness {
  const interval = sample.inputIntervalMs ?? null;
  const age = sample.poseAgeMs ?? null;
  const staleAfterMs = interval !== null && interval > 0 ? frameIntervalsFresh(config) * interval : null;
  const gapMs = Math.max(config.faceGapMs, staleAfterMs ?? 0);
  // A pose age only means something for a head-pose source: the mouse has no pose to be stale.
  const agedOut = isHeadPoseSource(sample) && age !== null && age > gapMs;
  const faceLost = (isHeadPoseSource(sample) && sample.pose === null) || agedOut;
  const hold = !faceLost && isHeadPoseSource(sample) && age !== null && staleAfterMs !== null && age > staleAfterMs;
  return { faceLost, hold, creditMs: staleAfterMs === null ? dtMs : Math.min(dtMs, staleAfterMs), gapMs };
}

/** True for a sample from a head-pose source: the demo pointer or the camera. Mouse_Mode carries no pose. */
function isHeadPoseSource(sample: PointerSample): boolean {
  return sample.source !== 'mouse';
}

// ---- Confirm_Offer and Unconfirmed_Notices (task 7.5) ------------------------------------------------------

// The Urgent_Target whose Confirm_Target has this id, or null.
function ownerOfConfirm(id: string): UrgentId | null {
  return (Object.keys(CONFIRM_ID) as UrgentId[]).find((u) => CONFIRM_ID[u] === id) ?? null;
}

// The Urgent_Target with this id, or null.
function ownerOfUrgent(id: string): UrgentId | null {
  return (Object.keys(URGENT_ID) as UrgentId[]).find((u) => URGENT_ID[u] === id) ?? null;
}

// A Confirm_Offer closes without its Confirm_Target: the close is recorded as not confirmed, and a notice
// names the Urgent_Target and the time it was selected (Requirements 10.9 and 10.11). A notice makes no sound,
// no speech and no Alert, so it emits no speak or alert event (10.13).
function closeNotConfirmed(
  offer: { urgent: UrgentId; openedMs: number },
  unconfirmed: readonly Unconfirmed[],
  tMs: number,
): { unconfirmed: Unconfirmed[]; events: EngineEvent[] } {
  return {
    unconfirmed: [...unconfirmed, { urgent: offer.urgent, selectedMs: offer.openedMs }],
    events: [
      { kind: 'confirm-close', urgent: offer.urgent, confirmed: false, tMs },
      { kind: 'unconfirmed', urgent: offer.urgent, selectedMs: offer.openedMs },
    ],
  };
}

// What one Selection does to the Confirm_Offer (Requirements 10.1, 10.5, 10.6, 10.7, 10.9, 10.11, 11.16).
// `mayOpen` is false while a pause message is shown or fading, so the Selection goes ahead but no offer opens.
function afterSelection(
  state: EngineState,
  id: string,
  tMs: number,
  mayOpen: boolean,
): { confirm: EngineState['confirm']; unconfirmed: Unconfirmed[]; alerts: Alert[]; events: EngineEvent[] } {
  const offer = state.confirm;
  const confirmOwner = ownerOfConfirm(id);
  const urgent = ownerOfUrgent(id);

  // The Confirm_Target of the open offer: confirmed. It starts the Alert, or repeats one already active for it.
  if (confirmOwner !== null && offer !== null && offer.urgent === confirmOwner) {
    const started = startAlert(state.alerts, confirmOwner, tMs);
    return {
      confirm: null,
      unconfirmed: state.unconfirmed,
      alerts: started.alerts,
      events: [
        { kind: 'confirm-close', urgent: confirmOwner, confirmed: true, tMs },
        started.repeat
          ? { kind: 'alert-repeat', urgent: confirmOwner, tMs }
          : { kind: 'alert-start', urgent: confirmOwner, tMs },
        { kind: 'speak', textKey: confirmOwner, tMs },
      ],
    };
  }

  // The Urgent_Target whose offer is already open: that offer keeps its original time and is not reopened.
  if (urgent !== null && offer !== null && offer.urgent === urgent) {
    return { confirm: offer, unconfirmed: state.unconfirmed, alerts: state.alerts, events: [] };
  }

  // Any other Selection closes an open offer as not confirmed; the Selection then goes ahead (10.7).
  const closed = offer === null
    ? { unconfirmed: state.unconfirmed, events: [] as EngineEvent[] }
    : closeNotConfirmed(offer, state.unconfirmed, tMs);

  // Selecting an Urgent_Target opens its own offer, unless a pause message is up (Requirements 10.1 and 10.7).
  if (urgent !== null && mayOpen) {
    return {
      confirm: { urgent, openedMs: tMs },
      unconfirmed: closed.unconfirmed,
      alerts: state.alerts,
      events: [...closed.events, { kind: 'confirm-open', urgent, tMs }],
    };
  }
  // A pause message is up, so no Confirm_Offer opens and this Urgent_Target can never be confirmed. It is unconfirmed
  // now, so its notice is raised at once (Requirements 10.6 and 10.9). Before this, the notice was never raised: the
  // Selection closed no offer, so the next Selection or Pause had nothing to close. Found by SAF-2b in confirm.saf-2.test.ts.
  if (urgent !== null) {
    return {
      confirm: null,
      unconfirmed: [...closed.unconfirmed, { urgent, selectedMs: tMs }],
      alerts: state.alerts,
      events: [...closed.events, { kind: 'unconfirmed', urgent, selectedMs: tMs }],
    };
  }
  return { confirm: null, unconfirmed: closed.unconfirmed, alerts: state.alerts, events: closed.events };
}

// The pause message is shown while a Pause holds, except for screen hidden, which shows none (Requirement 8.5).
// When the last visible reason ends, the message stays up for PAUSE_MESSAGE_HOLD_MS and fades for
// PAUSE_MESSAGE_FADE_MS. The window written here runs to the end of that fade, measured from the pause end. The
// shown time ends no later than that, so the window covers it (Amendment 3 at task 5.2).
function pauseMessageWindow(prev: EngineState, reasons: ReadonlySet<PauseReason>, tMs: number): number | null {
  const endsMessage = reasons.size === 0 && [...prev.pauses].some((r) => r !== 'screen-hidden');
  return endsMessage ? tMs + PAUSE_MESSAGE_HOLD_MS + PAUSE_MESSAGE_FADE_MS : prev.pauseMessageUntilMs;
}

// The nurse clears one Unconfirmed_Notice (Requirements 10.12 and 17.13). The other notices stay.
export function clearNotice(state: EngineState, index: number, tMs: number): StepResult {
  const notice = state.unconfirmed[index];
  if (notice === undefined) return { state, events: [] };
  return {
    state: { ...state, unconfirmed: state.unconfirmed.filter((_, i) => i !== index) },
    events: [{ kind: 'notice-cleared', urgent: notice.urgent, selectedMs: notice.selectedMs, tMs }],
  };
}

// ---- Spelling (task 7.7) -----------------------------------------------------------------------------------

const LETTER_ID = /^letter-([a-z])$/;

// What one selected Target does to the Spelling_Line (Requirements 13.3, 14.1 to 14.7). The text is kept exactly as
// spelled: nothing is filtered, corrected, completed or changed (14.6, NEV-2). Letters, SPACE and DELETE are never
// spoken. SPEAK speaks the text only when it holds at least one letter, and then empties the line (14.4, 14.5).
// Other Targets return the text unchanged with no events.
export function spellingFor(text: string, id: string, tMs: number): { spelling: string; events: EngineEvent[] } {
  const letter = LETTER_ID.exec(id);
  if (letter !== null) {
    const next = text + letter[1]!.toUpperCase();
    return { spelling: next, events: [{ kind: 'spelling', text: next, tMs }] };
  }
  if (id === 'space') {
    const next = text + ' ';
    return { spelling: next, events: [{ kind: 'spelling', text: next, tMs }] };
  }
  if (id === 'delete') {
    if (text.length === 0) return { spelling: text, events: [] };
    const next = text.slice(0, -1);
    return { spelling: next, events: [{ kind: 'spelling', text: next, tMs }] };
  }
  if (id === 'speak') {
    if (!/[A-Z]/.test(text)) return { spelling: text, events: [] };
    return {
      spelling: '',
      events: [{ kind: 'speak', textKey: text, tMs }, { kind: 'spelling', text: '', tMs }],
    };
  }
  return { spelling: text, events: [] };
}

// ---- Alerts (task 7.6) -------------------------------------------------------------------------------------

// The order the Alert_Panel names them in: CAN'T BREATHE first (Requirement 11.13).
const ALERT_ORDER: readonly UrgentId[] = ['cant-breathe', 'call'];

// The Alert for an Urgent_Target, one per Urgent_Target (Requirement 11.12). A confirm while its Alert is active keeps the
// Alert and its original start time, and reports a repeat. The chime module keeps lastChimeMs and step current; the engine
// sets them only when the Alert starts.
function startAlert(alerts: readonly Alert[], urgent: UrgentId, tMs: number): { alerts: Alert[]; repeat: boolean } {
  if (alerts.some((a) => a.urgent === urgent)) return { alerts: [...alerts], repeat: true };
  const added: Alert = { urgent, startedMs: tMs, lastChimeMs: tMs, step: 0 };
  const ordered = [...alerts, added].sort((a, b) => ALERT_ORDER.indexOf(a.urgent) - ALERT_ORDER.indexOf(b.urgent));
  return { alerts: ordered, repeat: false };
}

// The nurse presses Acknowledge in the Nurse_Drawer (Requirements 11.9, 11.10 and ALR-3). It ends every Alert, with one
// alert-ack per Alert that carries its Urgent_Target and start time for the log. It leaves the notices, the open offer
// and the pauses as they are (Requirement 17.13).
export function acknowledge(state: EngineState, tMs: number): StepResult {
  const events: EngineEvent[] = state.alerts.map((a): EngineEvent => ({
    kind: 'alert-ack', urgent: a.urgent, startedMs: a.startedMs, tMs,
  }));
  return { state: { ...state, alerts: [] }, events };
}

// ---- Head-drop and roll guard (task 7.4) ------------------------------------------------------------------

type GuardStep = { poseHistory: PoseTrace[]; guardBlocked: boolean; guardCleared: boolean };

// Adds this sample's pose to the history, then sets or clears the guard. A sample with no pose is not guarded,
// so it leaves the history and the guard as they were (Requirement 9.4 and the design's Mouse_Mode rule).
function guardStep(state: EngineState, pose: HeadPose | null, now: number, config: EngineConfig): GuardStep {
  if (pose === null) {
    return { poseHistory: state.poseHistory, guardBlocked: state.guardBlocked, guardCleared: false };
  }
  const trace = pruneTrace(
    [...state.poseHistory, { tMs: now, yawDeg: pose.yawDeg, pitchDeg: pose.pitchDeg, rollDeg: pose.rollDeg }],
    now,
    guardKeepMs(config),
  );
  if (isDropOrRoll(trace, config)) {
    // Requirement 9.1: the drop or roll sets the Charge to zero and blocks every Target (9.2).
    return { poseHistory: trace, guardBlocked: true, guardCleared: false };
  }
  if (state.guardBlocked && isStill(trace, now, config)) {
    return { poseHistory: trace, guardBlocked: false, guardCleared: true };
  }
  return { poseHistory: trace, guardBlocked: state.guardBlocked, guardCleared: false };
}

// The longest window any guard rule looks back over: Head_Still's window plus the average its levels are taken over.
// One sample older than it stays, so Head_Still can compare against the pose at the start of its 1000 ms window.
function guardKeepMs(config: EngineConfig): number {
  return Math.max(config.headDropWindowMs, config.rollWindowMs, config.stillWindowMs + stillLevelMs(config));
}

// Drops samples older than keepMs, except the newest one that is at least keepMs old.
function pruneTrace(trace: PoseTrace[], nowMs: number, keepMs: number): PoseTrace[] {
  // The trace is in time order, so the last sample at or before the cutoff is the index to keep from.
  let start = 0;
  trace.forEach((p, i) => {
    if (p.tMs <= nowMs - keepMs) start = i;
  });
  return start === 0 ? trace : trace.slice(start);
}

// Head_Drop: the pitch fell by headDropDeg or more within headDropWindowMs. Sideways_Roll: the roll changed by
// rollDeg or more, either way, within rollWindowMs. Both compare the newest sample with the earlier ones.
function isDropOrRoll(trace: readonly PoseTrace[], config: EngineConfig): boolean {
  const last = trace[trace.length - 1];
  if (last === undefined) return false;
  for (const p of trace) {
    const age = last.tMs - p.tMs;
    if (age <= config.headDropWindowMs && p.pitchDeg - last.pitchDeg >= config.headDropDeg) return true;
    if (age <= config.rollWindowMs && Math.abs(last.rollDeg - p.rollDeg) >= config.rollDeg) return true;
  }
  return false;
}

// Head_Still: over the last stillWindowMs, the pitch and the roll have each kept their level, to within stillDeg. A
// level is the axis averaged over the last stillLevelMs (a moving average), which removes a tremor and keeps slow
// movement: a 6 Hz swing of 2° moves the level by 0.4°, while a drift or a recovery from a Head_Drop moves it by its
// own size. The test on the level is the one first-slice made on the pose, the top of the window minus its bottom. On
// the pose itself a 2° tremor was never still, so one guard trip locked a tremor patient out of every Target, the
// urgent ones included, until the tremor paused for a second (spec camera-calibration, task 10;
// docs/evidence/counterexamples.md). The window starts at the newest sample that is at least stillWindowMs old, so a
// change just before the window still counts. Without such a sample, the history does not yet cover the window and the
// head is not yet known to be still.
function isStill(trace: readonly PoseTrace[], nowMs: number, config: EngineConfig): boolean {
  // The newest sample at least stillWindowMs old. The trace is in time order, so that is the last such index.
  let start = -1;
  trace.forEach((p, i) => {
    if (nowMs - p.tMs >= config.stillWindowMs) start = i;
  });
  if (start < 0) return false;
  const levelMs = stillLevelMs(config);
  return levelSpread(trace, start, levelMs, (p) => p.pitchDeg) < config.stillDeg
    && levelSpread(trace, start, levelMs, (p) => p.rollDeg) < config.stillDeg;
}

/** The axis averaged over the samples from `index` back over levelMs, the sample at `index` included. */
function levelAt(trace: readonly PoseTrace[], index: number, levelMs: number, axis: (p: PoseTrace) => number): number {
  const tMs = (trace[index] as PoseTrace).tMs;
  let sum = 0;
  let count = 0;
  for (let j = index; j >= 0; j--) {
    const p = trace[j];
    if (p === undefined || tMs - p.tMs > levelMs) break;
    sum += axis(p);
    count += 1;
  }
  return count === 0 ? 0 : sum / count;
}

/** How far the axis's level moved over the part of the trace from `start` on: its top minus its bottom. */
function levelSpread(trace: readonly PoseTrace[], start: number, levelMs: number, axis: (p: PoseTrace) => number): number {
  let low = Number.POSITIVE_INFINITY;
  let high = Number.NEGATIVE_INFINITY;
  for (let i = start; i < trace.length; i++) {
    const level = levelAt(trace, i, levelMs, axis);
    low = Math.min(low, level);
    high = Math.max(high, level);
  }
  return high - low;
}

// The pose has kept its level for stillWindowMs in yaw, pitch and roll alike, counted from a sample at or after
// `sinceMs`. The camera-view pause ends on this (camera-calibration 16.3): the window of stillness has to lie
// entirely after the change, so a face that jumped across the frame without turning waits a full window too.
function isStillAllAxes(trace: readonly PoseTrace[], nowMs: number, sinceMs: number, config: EngineConfig): boolean {
  // The newest sample at least stillWindowMs old.
  let start = -1;
  trace.forEach((p, i) => {
    if (nowMs - p.tMs >= config.stillWindowMs) start = i;
  });
  if (start < 0) return false;
  if ((trace[start] as PoseTrace).tMs < sinceMs) return false;
  const levelMs = stillLevelMs(config);
  return levelSpread(trace, start, levelMs, (p) => p.yawDeg) < config.stillDeg
    && levelSpread(trace, start, levelMs, (p) => p.pitchDeg) < config.stillDeg
    && levelSpread(trace, start, levelMs, (p) => p.rollDeg) < config.stillDeg;
}

// Camera view changed (camera-calibration 16.1): the yaw moved by yawJumpDeg or more within rollWindowMs. A reach
// never does this: the whole Board is 10 degrees of yaw each way, and the jump is twice that.
function yawJumped(trace: readonly PoseTrace[], config: EngineConfig): boolean {
  const last = trace[trace.length - 1];
  if (last === undefined) return false;
  return trace.some((p) => last.tMs - p.tMs <= config.rollWindowMs && Math.abs(last.yawDeg - p.yawDeg) >= yawJumpDeg(config));
}

// ---- Re_Arm (task 7.4, Requirement 9.6) -------------------------------------------------------------------

type ReArmInput = { reArmStarts: boolean; held: boolean };

// Re_Arm holds until the pointer has stayed inside the Rest_Zone for reArmMs. The rest timer only runs while no
// pause and no guard holds, so the 400 ms counts from the moment the head is free.
function reArmStep(
  state: EngineState,
  sample: PointerSample,
  config: EngineConfig,
  input: ReArmInput,
): { reArming: boolean; restSinceMs: number | null } {
  const reArming = state.reArming || input.reArmStarts;
  const inRest =
    sample.position !== null && pointInRect(sample.position.x, sample.position.y, config.restZone);
  if (input.held || !inRest) {
    return { reArming, restSinceMs: null };
  }
  const restSinceMs = state.restSinceMs ?? sample.tMs;
  const done = reArming && sample.tMs - restSinceMs >= config.reArmMs;
  return { reArming: reArming && !done, restSinceMs };
}

// ---- Pauses (task 7.3) -----------------------------------------------------------------------------------

// The time each pose-based timer started. Null means the timer is not running.
type PoseTracking = Pick<EngineState, 'noPoseSinceMs' | 'rollHeldSinceMs' | 'viewJumpAtMs'>;

function trackPose(
  state: EngineState,
  sample: PointerSample,
  pose: HeadPose | null,
  trace: readonly PoseTrace[],
  config: EngineConfig,
): PoseTracking {
  // A head-pose source carries no pose (Mouse_Mode never runs these timers, Requirement 8.13). The loss counts from
  // when poses stopped arriving: this sample, or the newest pose there is (camera-calibration 18.2).
  const noPoseSinceMs = pose === null && isHeadPoseSource(sample)
    ? (state.noPoseSinceMs ?? (sample.pose === null ? sample.tMs : sample.tMs - (sample.poseAgeMs ?? 0)))
    : null;
  // Head_Held_Rolled needs a pose, and the roll must stay at least heldRollDeg from 0° without a break (Requirement 8.12).
  const rollHeldSinceMs =
    pose !== null && Math.abs(pose.rollDeg) >= config.heldRollDeg ? (state.rollHeldSinceMs ?? sample.tMs) : null;
  // Camera view changed (camera-calibration 16.1, 16.3): a yaw jump or the tracker's own flag starts it, and it ends
  // once the pose has been still on every axis for Head_Still's window.
  let viewJumpAtMs = state.viewJumpAtMs;
  if (pose !== null) {
    if (sample.viewChanged === true || yawJumped(trace, config)) {
      viewJumpAtMs ??= sample.tMs;
    } else if (viewJumpAtMs !== null && isStillAllAxes(trace, sample.tMs, viewJumpAtMs, config)) {
      viewJumpAtMs = null;
    }
  }
  return { noPoseSinceMs, rollHeldSinceMs, viewJumpAtMs };
}

// The Pause_Reasons that hold on this sample (Requirements 8.1, 8.5, 8.12, 3.8, 5.12; camera-calibration 9.3, 16, 18.2).
function holdingPauses(
  pose: HeadPose | null,
  t: number,
  config: EngineConfig,
  env: EngineEnv,
  tracked: PoseTracking,
  faceGapMs: number,
): Set<PauseReason> {
  const reasons = new Set<PauseReason>();
  if (env.tabHidden) reasons.add('screen-hidden');
  if (env.narrowScreen) reasons.add('screen-too-narrow');
  if (!env.hasInput) reasons.add('no-input');
  // The care pause ends by itself at careEndsAtMs (Requirement 18.3). Resume clears pausedForCare in the caller.
  if (env.pausedForCare && (env.careEndsAtMs === null || t < env.careEndsAtMs)) reasons.add('paused-for-care');
  // No pose for more than the face gap is Face_Out_Of_View (Requirement 8.1 and the glossary).
  if (tracked.noPoseSinceMs !== null && t - tracked.noPoseSinceMs > faceGapMs) reasons.add('face-out-of-view');
  // Pitch more than belowRangeDeg below the patient's down reach (camera-calibration 9.3).
  if (pose !== null && pose.pitchDeg < -(belowRangeFloorDeg(config) + config.belowRangeDeg)) reasons.add('head-below-range');
  // Roll held at heldRollDeg or more for at least heldRollMs (Requirement 8.12).
  if (pose !== null && tracked.rollHeldSinceMs !== null && t - tracked.rollHeldSinceMs >= config.heldRollMs) {
    reasons.add('head-held-rolled');
  }
  // Camera view changed (camera-calibration 16.1 to 16.3).
  if (pose !== null && tracked.viewJumpAtMs !== null) reasons.add('camera-view-changed');
  return reasons;
}

// The pause-start and pause-end events for the reasons that changed on this tick (Requirements 8.10 and 8.1).
function pauseEvents(prev: ReadonlySet<PauseReason>, next: ReadonlySet<PauseReason>, tMs: number): EngineEvent[] {
  const events: EngineEvent[] = [];
  for (const reason of PAUSE_ORDER) {
    if (prev.has(reason) && !next.has(reason)) events.push({ kind: 'pause-end', reason, tMs });
  }
  for (const reason of PAUSE_ORDER) {
    if (!prev.has(reason) && next.has(reason)) events.push({ kind: 'pause-start', reason, tMs });
  }
  return events;
}

// The id of the chargeable Target under the pointer, or null. A Target that exists but may not charge counts as none,
// so leaving a Target for one that may not charge still resets the charge.
function pointedChargeableId(
  pos: PointerSample['position'],
  active: readonly ActiveTarget[],
  config: EngineConfig,
  offer: EngineState['confirm'],
  parked: boolean,
): string | null {
  if (pos === null) return null;
  if (pointInRect(pos.x, pos.y, config.restZone)) return null;
  const hit = active.find((t) => pointInRect(pos.x, pos.y, t.rect));
  if (hit === undefined || !hit.chargeable) return null;
  // A parked head is not an aim: no Urgent_Target and no Confirm_Target charges (camera-calibration 17.1).
  if (parked && (isUrgentId(hit.id) || isConfirmId(hit.id))) return null;
  // A Confirm_Target charges only while its own Confirm_Offer is open (Requirement 10.1).
  const owner = ownerOfConfirm(hit.id);
  if (owner !== null && offer?.urgent !== owner) return null;
  // While an offer is open, a Target that overlaps its Confirm_Target does not charge (Requirements 10.10 and 1.11).
  if (offer !== null && hit.id !== CONFIRM_ID[offer.urgent]) {
    const shown = active.find((t) => t.id === CONFIRM_ID[offer.urgent]);
    if (shown !== undefined && rectsOverlap(hit.rect, shown.rect)) return null;
  }
  return hit.id;
}

