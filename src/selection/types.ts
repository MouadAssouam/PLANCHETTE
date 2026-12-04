// Selection types (design, "Data Models"). Plain types: no DOM, no clock.
// Units are in the names: Ms is milliseconds, Deg is degrees. Rects are in Board_Units (1 unit = 1% of the Shorter_Side).

export type Rect = { x: number; y: number; w: number; h: number };  // Board_Units, top-left + size
export type Level = 1 | 2 | 3;
export type ActiveTarget = { id: string; rect: Rect; chargeable: boolean };
export type PauseReason =
  | 'paused-for-care' | 'no-input' | 'face-out-of-view' | 'head-below-range' | 'screen-hidden'
  | 'screen-too-narrow'       // Requirement 3.8
  | 'head-held-rolled'        // Requirement 8.12
  | 'camera-view-changed';    // spec camera-calibration, Requirement 16: a different face, or a jump in the view
export type UrgentId = 'call' | 'cant-breathe';

export type EngineConfig = {
  dwellMs: number;            // from the Dwell_Sweep; 1500 until it has run
  restZone: Rect;
  headDropDeg: number; headDropWindowMs: number;     // 8°, 500 (TUNE)
  rollDeg: number; rollWindowMs: number;             // 10°, 500 (TUNE)
  stillDeg: number; stillWindowMs: number;           // 2°, 1000 (TUNE)
  faceGapMs: number;          // 500 (TUNE): no pose for longer => face-out-of-view
  belowRangeDeg: number;      // 3° below the Default_Range floor (TUNE)
  heldRollDeg: number; heldRollMs: number;           // 3°, 2000 (TUNE): the roll gate and Head_Held_Rolled (8.12, amended at task 11.9)
  reArmMs: number;            // 400 (TUNE)
  selectPulseMs: number;      // 1000 (TUNE): the "selected" outline/text cue
  // The one below comes from the ghost trial. It is optional: a config that leaves it out gets the engine's TUNE value.
  /** How long the pointer has to rest in the Rest_Zone before an open Confirm_Offer closes as "not confirmed"
   *  (TUNE 150; SAF-2, counterexamples.md GT-7g and GT-7i). Shorter than reArmMs: in active use the pauses between
   *  aims are about a second, and with the pointer's lag only the tail of such a pause is inside the zone — at 400 ms
   *  the close never fired there, and the next aim crossed the covered Confirm_Target. The journey from an Urgent_
   *  Target to its confirm stays at the top of the board and never dips into the Rest_Zone, so a close this quick
   *  cannot interrupt a real confirm. */
  offerRestCloseMs?: number;
  // engine's TUNE values (TUNED_ENGINE), which is what first-slice's own test configs do.
  /** A yaw change of this much within rollWindowMs is a changed view (TUNE 20; Requirement 16). */
  yawJumpDeg?: number;
  /** Outside the Rest_Zone for this long without a Selection, no Urgent_Target or Confirm_Target charges (TUNE 8000; 17). */
  parkedMs?: number;
  /** A pose older than this many input intervals holds the Charge (TUNE 2; Requirement 18). */
  frameIntervalsFresh?: number;
  /** The pitch the patient can reach down: Head_Below_Range is more than belowRangeDeg under it (TUNE 8; 9.3). */
  belowRangeFloorDeg?: number;
  /**
   * Head_Still is judged on each axis averaged over this long (TUNE 250): a moving average removes a tremor and keeps
   * slow movement, so a tremor patient's head can be still.
   */
  stillLevelMs?: number;
};

export type Alert = { urgent: UrgentId; startedMs: number; lastChimeMs: number; step: number };
export type Unconfirmed = { urgent: UrgentId; selectedMs: number };

// What the engine cannot derive from a sample (design, "The selection engine"). Read by the pause rules (task 7.3).
export type EngineEnv = {
  tabHidden: boolean;
  narrowScreen: boolean;
  pausedForCare: boolean;
  careEndsAtMs: number | null;
  hasInput: boolean;
  soundUnlocked: boolean;
};

// One head-pose sample kept for the Head_Drop, Sideways_Roll and Head_Still windows (task 7.4).
export type PoseTrace = { tMs: number; yawDeg: number; pitchDeg: number; rollDeg: number };

export type EngineState = {
  lastTMs: number | null;     // time of the previous sample; null before the first. Dwell grows by the gap (task 7.2)
  holdId: string | null;      // the Target whose Selection the pointer has not left yet (7.2, Requirement 7.5)
  chargingId: string | null;
  charge: number;             // 0..1
  pauses: Set<PauseReason>;
  reArming: boolean;          // Re_Arm (Requirement 9.6): no Target charges until the rest-zone hold below ends
  restSinceMs: number | null; // when the pointer entered the Rest_Zone for the current stretch; null outside it or while held
  poseHistory: PoseTrace[];   // recent pose samples, pruned to the longest guard window plus one earlier sample
  guardBlocked: boolean;                   // a drop/roll is in progress or not yet still
  rollHeldSinceMs: number | null;          // when |roll| last reached heldRollDeg; null while under it
  viewJumpAtMs: number | null;             // when the view last changed (Requirement 16); null while the view is steady
  parkedSinceMs: number | null;            // when the pointer last left the Rest_Zone without a Selection since (Requirement 17)
  noPoseSinceMs: number | null;            // when a head-pose source last lost its pose; null while poses arrive (8.4)
  confirm: { urgent: UrgentId; openedMs: number } | null;   // the open Confirm_Offer and when its Urgent_Target was selected (7.5)
  pauseMessageUntilMs: number | null;      // the pause message is shown or fading until this time (Amendment 3 at task 5.2); null when none
  alerts: Alert[];                         // 0..2, CAN'T BREATHE named first
  spelling: string;           // the Spelling_Line, exactly as spelled (task 7.7); survives Level changes
  unconfirmed: Unconfirmed[];
  lastSelectionId: string | null;
  soundUnlocked: boolean;
};

export type EngineEvent =
  | { kind: 'selection'; id: string; tMs: number }
  | { kind: 'confirm-open'; urgent: UrgentId; tMs: number }
  | { kind: 'confirm-close'; urgent: UrgentId; confirmed: boolean; tMs: number }
  | { kind: 'unconfirmed'; urgent: UrgentId; selectedMs: number }
  | { kind: 'notice-cleared'; urgent: UrgentId; selectedMs: number; tMs: number }
  | { kind: 'alert-start'; urgent: UrgentId; tMs: number }
  | { kind: 'alert-repeat'; urgent: UrgentId; tMs: number }
  | { kind: 'alert-ack'; urgent: UrgentId; startedMs: number; tMs: number }
  | { kind: 'speak'; textKey: string; tMs: number }       // a copy key for a confirmed Urgent_Target, or the spelled text for SPEAK
  | { kind: 'spelling'; text: string; tMs: number }
  | { kind: 'pause-start'; reason: PauseReason; tMs: number }
  | { kind: 'pause-end'; reason: PauseReason; tMs: number };
