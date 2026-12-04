// The Copy_Module (task 4.1, Requirement 20): every string a patient, family member or nurse reads or hears, and the
// stable ids of every Target and Confirm_Target, which the layout table, the engine and the speech queue key off.
//
// Rules for this file:
// - Pure data and pure functions. No DOM, no clock, and no imports: any stage of the one-way chain may import it, and
//   plain Node (type stripping) imports it through the simulation runner, so it uses erasable syntax only.
// - The same strings for every skin. Nothing here takes a skin as input (20.5), and the board labels are one fixed,
//   human-reviewed English table (LNG-1, 20.6).
// - Wording follows tone.md: board labels are short, upper case and in the patient's voice; the patient's sentences
//   are full first-person sentences; system text is calm, literal and short, never speaks as "I" and never uses an
//   exclamation mark. Pause and notice wording names a position or a setup step, never a clinical state (8.7, 17.14).
// - Text people see calls the simulated patient's pointer "Demo pointer" (6.7). The name "the plain look" (16.13)
//   left behind: the window is the one skin.
// - Strings that carry a clock time are functions of the time text ("03:22"), which src/board/clock.ts formats.
// - copyCatalogue() lists every string, for the wording tests (20.3). A new string must be added there too;
//   index.test.ts checks that every exported constant is in it.

// ---------------------------------------------------------------------------------------------------------------
// Target ids. Every Target and Confirm_Target renders with data-target="<id>" (structure.md).
// ---------------------------------------------------------------------------------------------------------------

/** YES, NO, CALL and CAN'T BREATHE: on every Level, at the same rectangles (2.1). */
export const FIXED_TARGET_IDS = ['yes', 'no', 'call', 'cant-breathe'] as const;
/** CALL and CAN'T BREATHE. The same union as UrgentId in src/selection/types.ts. */
export const URGENT_TARGET_IDS = ['call', 'cant-breathe'] as const;
/** The Confirm_Targets "YES, CALL" and "YES, CAN'T BREATHE" (10.3). */
export const CONFIRM_TARGET_IDS = ['confirm-call', 'confirm-cant-breathe'] as const;
/** The Level 2 needs, in the order of 2.3 and clinical-context.md section 2. */
export const NEED_TARGET_IDS = [
  'mouth-dry', 'pain', 'suction', 'move-me',
  'too-hot', 'too-cold', 'toilet', 'lights', 'noise', 'glasses', 'hearing-aid', 'the-tube',
] as const;
/** The Level 3 letters A to Z, in alphabetical order. */
export const LETTER_TARGET_IDS = [
  'letter-a', 'letter-b', 'letter-c', 'letter-d', 'letter-e', 'letter-f', 'letter-g', 'letter-h', 'letter-i',
  'letter-j', 'letter-k', 'letter-l', 'letter-m', 'letter-n', 'letter-o', 'letter-p', 'letter-q', 'letter-r',
  'letter-s', 'letter-t', 'letter-u', 'letter-v', 'letter-w', 'letter-x', 'letter-y', 'letter-z',
] as const;
/** SPACE, DELETE and SPEAK on Level 3 (2.4). */
export const SPELLING_TARGET_IDS = ['space', 'delete', 'speak'] as const;
/**
 * MORE and BACK: the Level 2 paging switches (Requirement 2.3 as amended, task 5.1 decision). Navigation controls,
 * not needs from clinical-context.md section 2, so they carry no Usage_Tier (1.8) and no spoken sentence: selecting
 * one shows a brief page-turn cue in the Message_Strip (PAGE_TURN_CUES below), never a spoken, logged sentence.
 * Level 3 shows neither (2.4 note): Candidate B's Level 3 fits every letter, SPACE, DELETE and SPEAK on one page.
 */
export const SWITCH_TARGET_IDS = ['more', 'back'] as const;

export type FixedTargetId = (typeof FIXED_TARGET_IDS)[number];
export type UrgentTargetId = (typeof URGENT_TARGET_IDS)[number];
export type ConfirmTargetId = (typeof CONFIRM_TARGET_IDS)[number];
export type NeedTargetId = (typeof NEED_TARGET_IDS)[number];
export type LetterTargetId = (typeof LETTER_TARGET_IDS)[number];
export type SpellingTargetId = (typeof SPELLING_TARGET_IDS)[number];
export type SwitchTargetId = (typeof SWITCH_TARGET_IDS)[number];
/** Every id that is drawn with a data-target attribute: the Targets of all three Levels and both Confirm_Targets. */
export type TargetId = FixedTargetId | ConfirmTargetId | NeedTargetId | LetterTargetId | SpellingTargetId | SwitchTargetId;
/** The ids that have a spoken sentence (13.1, 13.2): the Fixed_Targets and the needs. MORE and BACK never speak. */
export type SpokenTargetId = FixedTargetId | NeedTargetId;

/** Every Target and Confirm_Target id, each once. */
export const TARGET_IDS: readonly TargetId[] = [
  ...FIXED_TARGET_IDS, ...CONFIRM_TARGET_IDS, ...NEED_TARGET_IDS, ...LETTER_TARGET_IDS, ...SPELLING_TARGET_IDS,
  ...SWITCH_TARGET_IDS,
];
/** Every id with a sentence in SENTENCES. */
export const SPOKEN_TARGET_IDS: readonly SpokenTargetId[] = [...FIXED_TARGET_IDS, ...NEED_TARGET_IDS];

/** The Confirm_Target that a selection of each Urgent_Target opens (10.1). */
export const CONFIRM_TARGET_FOR: Readonly<Record<UrgentTargetId, ConfirmTargetId>> = {
  call: 'confirm-call',
  'cant-breathe': 'confirm-cant-breathe',
};
/** The Urgent_Target whose Alert each Confirm_Target starts (10.5). */
export const URGENT_TARGET_FOR: Readonly<Record<ConfirmTargetId, UrgentTargetId>> = {
  'confirm-call': 'call',
  'confirm-cant-breathe': 'cant-breathe',
};

const TARGET_ID_SET: ReadonlySet<string> = new Set<string>(TARGET_IDS);
const SPOKEN_TARGET_ID_SET: ReadonlySet<string> = new Set<string>(SPOKEN_TARGET_IDS);

/** True when `value` is a Target or Confirm_Target id. Nurse controls such as Acknowledge are never one (ALR-3). */
export function isTargetId(value: string): value is TargetId {
  return TARGET_ID_SET.has(value);
}

/**
 * True when `value` is the id of a Target with a sentence. The engine's speak event carries such an id or the spelled
 * text; spelled text is upper-case letters and spaces, and every id is lower case, so the two never collide.
 */
export function isSpokenTargetId(value: string): value is SpokenTargetId {
  return SPOKEN_TARGET_ID_SET.has(value);
}

// ---------------------------------------------------------------------------------------------------------------
// Board labels and the patient's sentences.
// ---------------------------------------------------------------------------------------------------------------

/** The board label of every Target and Confirm_Target: short, plain, upper case, in the patient's voice. */
export const LABELS: Readonly<Record<TargetId, string>> = {
  yes: 'YES',
  no: 'NO',
  call: 'CALL',
  'cant-breathe': "CAN'T BREATHE",
  'confirm-call': 'YES, CALL',
  'confirm-cant-breathe': "YES, CAN'T BREATHE",
  'mouth-dry': 'MOUTH DRY',
  pain: 'PAIN',
  suction: 'SUCTION',
  'move-me': 'MOVE ME',
  'too-hot': 'TOO HOT',
  'too-cold': 'TOO COLD',
  toilet: 'TOILET',
  lights: 'LIGHTS',
  noise: 'NOISE',
  glasses: 'GLASSES',
  'hearing-aid': 'HEARING AID',
  'the-tube': 'THE TUBE',
  'letter-a': 'A',
  'letter-b': 'B',
  'letter-c': 'C',
  'letter-d': 'D',
  'letter-e': 'E',
  'letter-f': 'F',
  'letter-g': 'G',
  'letter-h': 'H',
  'letter-i': 'I',
  'letter-j': 'J',
  'letter-k': 'K',
  'letter-l': 'L',
  'letter-m': 'M',
  'letter-n': 'N',
  'letter-o': 'O',
  'letter-p': 'P',
  'letter-q': 'Q',
  'letter-r': 'R',
  'letter-s': 'S',
  'letter-t': 'T',
  'letter-u': 'U',
  'letter-v': 'V',
  'letter-w': 'W',
  'letter-x': 'X',
  'letter-y': 'Y',
  'letter-z': 'Z',
  space: 'SPACE',
  delete: 'DELETE',
  speak: 'SPEAK',
  more: 'MORE',
  back: 'BACK',
};

/**
 * The fixed line break for a label that must never be re-wrapped by the browser (Requirement 10.3, 22.2; the ICU
 * nurse's review item 9, reviews/icu-nurse-layout.md): CAN'T BREATHE breaks as "CAN'T" over "BREATHE" so it reaches
 * 6vmin without covering CALL, and "YES, CAN'T BREATHE" breaks as "YES, CAN'T" over "BREATHE" — never "YES," alone
 * on its own line, which a confused patient could mistake for the YES Target. "YES, CALL" holds on one line; it is
 * listed here too so a renderer always reads a label's lines from this one table, rather than wrapping some labels
 * itself and not others.
 */
export const TARGET_LABEL_LINES: Readonly<Partial<Record<TargetId, readonly string[]>>> = {
  'cant-breathe': ["CAN'T", 'BREATHE'],
  'confirm-call': ['YES, CALL'],
  'confirm-cant-breathe': ["YES, CAN'T", 'BREATHE'],
  // Spec candlelight-costume (CND-4): the needs too long for the one Level 2 tile break on two lines, like CAN'T BREATHE.
  'mouth-dry': ['MOUTH', 'DRY'],
  'too-cold': ['TOO', 'COLD'],
  'hearing-aid': ['HEARING', 'AID'],
  'the-tube': ['THE', 'TUBE'],
};

/** The lines to draw for a Target's label: its fixed break above if one is set, otherwise its label on one line. */
export function labelLines(id: TargetId): readonly string[] {
  return TARGET_LABEL_LINES[id] ?? [LABELS[id]];
}

/**
 * The lines a Target shows for the second after it was selected (Requirement 7.9): its label lines with a full stop
 * after the last one. The thick outline is the first cue and this change in the text is the second, so the cue never
 * relies on colour. The full stop echoes the sentence the Message_Strip shows at the same moment ("Yes.").
 */
export function selectedCueLines(id: TargetId): readonly string[] {
  const lines = labelLines(id);
  const last = lines[lines.length - 1];
  return last === undefined ? lines : [...lines.slice(0, -1), `${last}.`];
}

/**
 * The page-turn cue shown briefly in the Message_Strip when MORE or BACK is selected (task 5.1 decision): plain
 * text, not a spoken sentence and not logged as one (SpokenTargetId has no 'more' or 'back'), just a cue that the
 * page turned. "More needs." stands in for "next needs" without the letter "x", which src/board/text-fit.ts has not
 * measured (its tables cover only the characters the Copy_Module already used); it says the same thing.
 */
export const PAGE_TURN_CUES: Readonly<Record<SwitchTargetId, string>> = {
  more: 'More needs.',
  back: 'Back.',
};

/**
 * The sentence shown in the Message_Strip and spoken for each Target (13.5), as a full first-person sentence.
 * CALL's and CAN'T BREATHE's sentences are shown and spoken only after their Confirm_Target is selected (13.2, SAF-2).
 * Letters, SPACE and DELETE have none; SPEAK speaks the spelled text exactly as spelled (13.3, 14.6).
 */
export const SENTENCES: Readonly<Record<SpokenTargetId, string>> = {
  yes: 'Yes.',
  no: 'No.',
  call: 'I need the nurse. Please come.',
  'cant-breathe': "I can't breathe. Please come now.",
  'mouth-dry': 'My mouth is dry.',
  pain: "I'm in pain.",
  suction: 'I need suction.',
  'move-me': 'Please move me.',
  'too-hot': "I'm too hot.",
  'too-cold': "I'm too cold.",
  toilet: 'I need the toilet.',
  lights: 'Please change the lights.',
  noise: 'The noise is bothering me.',
  glasses: 'I need my glasses.',
  'hearing-aid': 'I need my hearing aid.',
  'the-tube': "It's about my breathing tube.",
};

/** The board label of a Target or Confirm_Target. Takes no skin and no language: the table is fixed (20.5, 20.6). */
export function label(id: TargetId): string {
  return LABELS[id];
}

/** The sentence of a Target that has one (13.5). Takes no skin and no language (20.5, 20.6). */
export function sentence(id: SpokenTargetId): string {
  return SENTENCES[id];
}

const LETTER_TARGET_BY_LETTER: ReadonlyMap<string, LetterTargetId> = new Map(
  LETTER_TARGET_IDS.map((id): [string, LetterTargetId] => [LABELS[id], id]),
);

/** The letter Target for one upper-case letter, "A" to "Z", or undefined for any other text. */
export function letterTargetId(letter: string): LetterTargetId | undefined {
  return LETTER_TARGET_BY_LETTER.get(letter);
}

// ---------------------------------------------------------------------------------------------------------------
// Lines on the board.
// ---------------------------------------------------------------------------------------------------------------

/** The Visitor_Hint, shown while selection is on (4.3). */
export const VISITOR_HINT = 'Ask a yes or no question. Watch the board.';
/**
 * The Visitor_Hint on Level 3 only (spec 6 review, icu-nurse finding 5): the arch's reading order is not discoverable by
 * scanning rows, so the family line gains the orientation and keeps the invitation. Two fixed lines, joined with a
 * newline at render time (the hint renders pre-line) — the second line fits its rectangle at the hint's size.
 */
export const VISITOR_HINT_LETTERS: readonly string[] = ['Ask a yes or no question.', 'A to O up the left, P to Z down.'];
/** The Demo_Banner, shown on every screen of a Demo_Session (4.4, SAF-10). */
export const DEMO_BANNER = 'Demo, not the patient.';
/** The word at the centre of the Rest_Zone (7.11). Never a Target and never spoken (7.12). */
export const REST_WORD = 'REST';
/** The one plain line the board shows while a Target waits under the resting pointer (7.13; icu-nurse second pass,
 * finding 5): the way out — REST clears the arrival hold and Head_Parked both — named where it lies. */
export const ARRIVAL_HOLD_HINT = `Move to ${REST_WORD}, then back to select.`;
/** The line under REST while Re_Arm (9.6) holds every Target and the pointer is away from the Rest_Zone. Nothing said so
 * before: the Targets looked ready and nothing charged — "the camera using my face didn't click on anything" (the owner). The word REST is right above it, so the line says only the way in. */
export const RE_ARM_HINT = 'Come here first.';
/** The wake-up card's hint while Re_Arm holds: the card's own line would send the head to OK, where nothing charges yet. */
export const RE_ARM_CARD_HINT = `Come to ${REST_WORD} first, then OK.`;
/** The plain label over the wake-up card's click-only way in, so a Start camera or a language button is never read as
 * a head-tracking Target (icu-nurse second pass, finding 4, CND-50). */
export const DEMO_ENTRY_NURSE_LABEL = 'Nurse setup (click):';
export const DEMO_ENTRY_VISITOR_LABEL = 'Visitor controls (click):';

// ---------------------------------------------------------------------------------------------------------------
// Speech and the demo pointer.
// ---------------------------------------------------------------------------------------------------------------

/**
 * Spoken as its own utterance before each sentence in a Demo_Session, spelled text included (13.12). The one system
 * word that may be spoken (13.4). The Message_Strip and the Session_Log never carry it (13.13).
 */
export const DEMO_SPOKEN_WORD = 'Demo.';

/**
 * The fixed demo word list (6.6): Level 3's demo script spells one of these with the letter Targets, then selects
 * SPEAK. Plain, everyday words, upper case, letters only.
 */
export const DEMO_WORDS = ['HELLO', 'THANKS', 'HOME'] as const;
export type DemoWord = (typeof DEMO_WORDS)[number];

// ---------------------------------------------------------------------------------------------------------------
// Pause messages (8.5, 8.6, 3.8, 18.1). The Board shows the reason line at doorway size, then the detail.
// ---------------------------------------------------------------------------------------------------------------

/** The line that follows every pause reason (8.6). */
export const SELECTION_IS_OFF = 'Selection is off.';

/** A pause message: the reason line, then "Selection is off." and the fix or the resume time where there is one. */
export type PauseMessage = {
  /** The reason line, shown with a cap height of at least 8vmin (8.6). */
  reason: string;
  /** "Selection is off." and, where one exists, the fix or the resume time. */
  detail: string;
  /** The whole message: the reason line, then the detail. */
  text: string;
};

/**
 * The Pause_Reasons whose message has no time in it. Paused for care carries its resume time, so its message comes
 * from pausedForCareMessage(). Screen hidden has no message, because it cannot be seen (8.5).
 */
export type PauseMessageReason =
  | 'screen-too-narrow' | 'no-input' | 'face-out-of-view' | 'head-below-range' | 'head-held-rolled'
  | 'camera-view-changed';      // spec camera-calibration, Requirement 16

function pauseMessage(reason: string, fix: string | null): PauseMessage {
  const detail = fix === null ? SELECTION_IS_OFF : `${SELECTION_IS_OFF} ${fix}`;
  return { reason, detail, text: `${reason} ${detail}` };
}

/** The pause message for each Pause_Reason with a fixed message (3.8, 8.6, 8.12; camera-calibration 16.2). */
export const PAUSE_MESSAGES: Readonly<Record<PauseMessageReason, PauseMessage>> = {
  'screen-too-narrow': pauseMessage('Screen too narrow.', 'Turn the screen sideways or use a wider screen.'),
  'no-input': pauseMessage('No pointer is on.', 'Open the nurse menu and choose Mouse mode or Demo pointer.'),
  'face-out-of-view': pauseMessage('Face out of view.', null),
  'head-below-range': pauseMessage('Head below range.', null),
  'head-held-rolled': pauseMessage('Head tilted to one side.', null),
  'camera-view-changed': pauseMessage('Camera view changed.', null),
};

/**
 * "Resumes by itself at 03:22.": the clock time at which a care pause ends by itself, in the pause message (18.7) and
 * in the Nurse_Drawer (18.4). The time is fixed when care starts, so it never counts down (ATT-2).
 */
export function resumesByItselfAt(resumeTimeText: string): string {
  return `Resumes by itself at ${resumeTimeText}.`;
}

/** "Paused for care. Selection is off. Resumes by itself at 03:22." (8.6, 18.1). */
export function pausedForCareMessage(resumeTimeText: string): PauseMessage {
  return pauseMessage('Paused for care.', resumesByItselfAt(resumeTimeText));
}

// ---------------------------------------------------------------------------------------------------------------
// The Alert_Panel (11.1, 11.2, 11.13).
// ---------------------------------------------------------------------------------------------------------------

/** The name of each Alert, in words, as on its board label (11.1). */
export const ALERT_NAMES: Readonly<Record<UrgentTargetId, string>> = {
  call: LABELS.call,
  'cant-breathe': LABELS['cant-breathe'],
};

/** "Started at 03:14.": the time an Alert started, under its name (11.2). */
export function alertStartedAt(startTimeText: string): string {
  return `Started at ${startTimeText}.`;
}

/** Where the nurse acknowledges an Alert (11.2, 11.8). */
export const ALERT_ACKNOWLEDGE_HINT = 'Acknowledge in the nurse menu.';
/** Shown on every alert screen (11.2, ALR-2). */
export const CALL_SYSTEM_DISCLAIMER = "This board does not replace the hospital's call system.";

// ---------------------------------------------------------------------------------------------------------------
// The Candlelight_Offer (16.8, 16.9) left behind when the window became the one skin.
// ---------------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------
// The Nurse_Handle and the Nurse_Drawer (17).
// ---------------------------------------------------------------------------------------------------------------

/** The Nurse_Handle's label (17.1). */
export const NURSE_MENU = 'Nurse menu';

/** The Level controls (17.3, 2.6). */
export const LEVEL_LABELS: Readonly<Record<1 | 2 | 3, string>> = {
  1: 'Level 1',
  2: 'Level 2',
  3: 'Level 3',
};

/** The other drawer controls (17.3). The Demo pointer list shows each profile's own name and description (6.7). */
export const DRAWER_CONTROLS = {
  mouseMode: 'Mouse mode',
  demoPointer: 'Demo pointer',
  pauseForCare: 'Pause for care',
  resume: 'Resume',
  acknowledge: 'Acknowledge',
  testSound: 'Test sound',
  clear: 'Clear',
} as const;

/** Shown in the drawer after Test sound is pressed (12.2). */
export const TEST_SOUND_HINT = 'If you did not hear a chime, turn the volume up.';

/** The drawer's disclaimer line (17.3). */
export const PROTOTYPE_DISCLAIMER =
  "PLANCHETTE is a prototype. It is not a medical device and does not replace the hospital's call system.";

/** The notices that wait in the drawer and raise the handle's notice mark (17.3, 17.9, 12.2). */
export type NoticeId =
  | 'unknown-demo-pointer' | 'speech-unavailable' | 'wake-lock-refused' | 'sound-blocked' | 'test-sound-hint'
  | 'camera-stopped' | 'tracking-weak' | 'camera-slow'
  | 'camera-refused-denied' | 'camera-refused-no-camera' | 'camera-refused-busy' | 'camera-refused-lost'
  | 'prior-log-present'
  | 'language-voice-unavailable';

/** Each notice as the drawer shows it (5.9, 12.2, 13.8, 19.3, 21.1; camera-calibration 3.5, 6.4, 18.3; spec 3-4). */
export const DRAWER_NOTICES: Readonly<Record<NoticeId, string>> = {
  'unknown-demo-pointer': 'No demo pointer has that name. Choose one from the list.',
  'speech-unavailable': 'Speech is not available on this device. Sentences show on screen only.',
  'wake-lock-refused': 'This screen may turn off by itself. Change the power settings so it stays on.',
  'sound-blocked': 'Sound is off until someone clicks this page. Click anywhere to turn it on.',
  'test-sound-hint': TEST_SOUND_HINT,
  'camera-stopped': 'The camera stopped. The patient cannot call with the board.',
  'tracking-weak': 'Tracking is weak. Press Adjust camera.',
  'camera-slow': 'The camera is running slowly. Press Adjust camera.',
  'camera-refused-denied': 'Camera access is blocked. Click the camera icon in the address bar, choose Allow, then press Start camera again.',
  'camera-refused-no-camera': 'No camera was found. Plug one in, then press Start camera again.',
  'camera-refused-busy': 'Another app is using the camera. Close it, then press Start camera again.',
  'camera-refused-lost': 'The camera stopped. Check the cable, then press Start camera again.',
  'prior-log-present': 'Previous bedside log entries are still on this device. Clear log before a new patient.',
  'language-voice-unavailable': 'No voice for this language on this device. Sentences show on screen only.',
};

/** Each notice as the text beside the handle's notice mark, so it reads without opening the drawer (17.9). */
export const HANDLE_NOTICES: Readonly<Record<NoticeId, string>> = {
  'unknown-demo-pointer': 'Demo pointer not found',
  'speech-unavailable': 'Speech not available',
  'wake-lock-refused': 'Screen may turn off',
  'sound-blocked': 'Sound off until a click',
  'test-sound-hint': 'Chime played',
  'camera-stopped': 'Camera stopped',
  'tracking-weak': 'Tracking is weak',
  'camera-slow': 'Camera is slow',
  'camera-refused-denied': 'Camera blocked',
  'camera-refused-no-camera': 'No camera found',
  'camera-refused-busy': 'Camera in use',
  'camera-refused-lost': 'Camera lost',
  'prior-log-present': 'Previous log on device',
  'language-voice-unavailable': 'No voice for language',
};

// ---------------------------------------------------------------------------------------------------------------
// The camera (spec camera-calibration, Requirements 2, 3, 5, 6, 15, 16, 18). The wording is tone.md's, each message
// saying what happened and then what to do. These are camera messages, not Pause_Reasons: the engine holds its
// "no input" Pause while the camera is not on, and the Board shows the camera's own message instead (3.4).
// ---------------------------------------------------------------------------------------------------------------

/** What the nurse reads before the camera may start (CAM-1). */
export const CAMERA_EXPLANATION = 'The camera only follows head movement. Nothing is recorded or sent anywhere.';

/** The camera's state in a session (Requirement 3.1, 15). */
export type CameraState = 'not-asked' | 'denied' | 'no-camera' | 'busy' | 'lost' | 'off' | 'on';

/** The sign shown on every screen while the camera is on (CAM-5). */
export const CAMERA_SIGN = 'Camera on';

/** A camera message: the reason line, then what to do. */
export type CameraMessage = { readonly reason: string; readonly detail: string; readonly text: string };

/**
 * A camera message. While the camera is not on and no pointer steers, the Selection_Engine holds its "no input" Pause,
 * and the Board shows this message in the pause panel's place (3.4): so it is a pause message, and like every pause
 * message it says "Selection is off." before the fix (8.6). It did not — CALL, CAN'T BREATHE and OK shone at full
 * brightness over a screen that never said nothing could be selected (icu-nurse review of the one-skin board,
 * finding 4; the amendment of 3.2 is dated the same day).
 */
function cameraMessage(reason: string, detail: string): CameraMessage {
  const line = detail.length === 0 ? '' : `${SELECTION_IS_OFF} ${detail}`;
  return { reason, detail: line, text: `${reason} ${line}`.trim() };
}

/**
 * Each camera state's message. A state has two forms where the fix differs for a patient's session: before a camera
 * session has started, mouse mode is a fair answer; once the camera is the patient's input, it is not (3.6).
 */
export const CAMERA_MESSAGES: Readonly<Record<CameraState, CameraMessage>> = {
  'not-asked': cameraMessage('The camera is off.', 'Press Start camera when the patient is ready.'),
  denied: cameraMessage('Camera access is blocked.', 'Click the camera icon in the address bar, choose Allow, then press Start camera.'),
  'no-camera': cameraMessage('No camera found.', 'Plug one in, or use mouse mode.'),
  busy: cameraMessage('Another app is using the camera.', 'Close it, then press Start camera.'),
  lost: cameraMessage('The camera stopped.', 'Check the cable, then press Start camera.'),
  off: cameraMessage('The camera is off.', 'Press Start camera when the patient is ready.'),
  on: cameraMessage('The camera is on.', ''),
};

/** The no-camera message for a patient's camera session: no mouse mode is offered as the fix (3.6). */
export const CAMERA_NO_CAMERA_PATIENT: CameraMessage = cameraMessage('No camera found.', 'Plug one in.');

/** The message for a camera state, in a session that has or has not become the patient's (3.2, 3.6). */
export function cameraMessageFor(state: CameraState, patientSession: boolean): CameraMessage {
  if (state === 'no-camera' && patientSession) return CAMERA_NO_CAMERA_PATIENT;
  return CAMERA_MESSAGES[state];
}

/** The camera states a Start camera can end in when the camera never turns on (spec candlelight-costume, CND-41). */
export type CameraRefusedState = 'denied' | 'no-camera' | 'busy' | 'lost';

/**
 * The camera-refused notices, one per state the camera ended in (CND-41). The state lives in the notice's own id, because
 * by the time anyone reads the notice the pointer that steered before is back and the camera is off again. One wording had
 * lumped a blocked camera, a missing one and a busy one together, and spoke of a simulated patient to a visitor whose mouse
 * had come back (icu-nurse review of the one-skin board, finding 7). Each drawer line is the state's own fix
 * and Start camera again; nothing is said about the pointer — it is steering again.
 */
export const CAMERA_REFUSED_IDS: Readonly<Record<CameraRefusedState, NoticeId>> = {
  denied: 'camera-refused-denied',
  'no-camera': 'camera-refused-no-camera',
  busy: 'camera-refused-busy',
  lost: 'camera-refused-lost',
};

/** The notice for the camera state a Start camera ended in; any other state is not a refusal. */
export function cameraRefusedNotice(state: CameraState): NoticeId {
  const id = (CAMERA_REFUSED_IDS as Partial<Record<CameraState, NoticeId>>)[state];
  if (id === undefined) throw new Error(`copy: ${state} is not a refused camera state`);
  return id;
}

/** True of each camera-refused notice. */
export function isCameraRefusedNotice(id: NoticeId): boolean {
  return (Object.values(CAMERA_REFUSED_IDS) as readonly NoticeId[]).includes(id);
}

/** What the handle writes when more notices wait than it has room for (17.9). */
export const MORE_IN_NURSE_MENU = 'More in Nurse menu.';

/** Shown at doorway size while the camera is not on in a session the nurse started (3.5). */
export const CANNOT_CALL_LINE = 'The board cannot call. Use the call button.';

/** The camera states that leave a patient's session without a voice, so the cannot-call line shows (3.5). */
export const CAMERA_STATES_WITHOUT_CALL: readonly CameraState[] = ['denied', 'no-camera', 'busy', 'lost', 'off'];

/** The new Pause_Reason of Requirement 16: a different face, or a jump in the view. */
export const CAMERA_VIEW_CHANGED_REASON = 'camera-view-changed';

/** Why the live picture is showing (CAM-6, Requirement 6.3). */
export const PREVIEW_REASON = 'Showing the camera so it can be adjusted. It will hide again.';

/** Why the live picture is showing while the nurse drawer is open with the camera on (Requirement 6.1, as amended). */
export const PREVIEW_DRAWER_REASON = 'Showing the patient while the nurse menu is open. It hides when it closes.';

/** Requirement 18.3: the camera is too slow to steer with, and the fix. */
export const CAMERA_SLOW_LINE = 'The camera is running slowly.';
/** tone.md: tracking is weak, and the fix. */
export const TRACKING_WEAK_LINE = 'Tracking is weak. Press Adjust camera.';

/** The camera and calibration controls of the Nurse_Drawer (Requirements 2, 4, 6, 7, 8, 15). */
export const CAMERA_CONTROLS = {
  startCamera: 'Start camera',
  stopCamera: 'Stop camera',
  chooseCamera: 'Choose camera',
  adjustCamera: 'Adjust camera',
  calibrate: 'Calibrate',
  skipCalibration: 'Skip calibration',
  recalibrate: 'Recalibrate',
  stopCalibration: 'Stop calibration',
  continueCalibration: 'Continue calibration',
  repeatStep: 'Repeat this step',
  goOn: 'Go on',
} as const;

/** "Use Level 2": the recommended level as one control (Requirement 8.2). */
export function useLevelLabel(level: 1 | 2 | 3): string {
  return `Use Level ${level}`;
}

/** The edge control beside the Nurse_Handle: one click pauses selection for care (Requirement 11.4, blocker 2). */
export const CARE_CONTROL = 'Care';

// ---------------------------------------------------------------------------------------------------------------
// Calibration (Requirement 7). Each step shows one large word, the line for the patient, and the sentence the nurse
// says aloud (7.1). "Your right" is the patient's own right, which is the right of the board as they see it.
// ---------------------------------------------------------------------------------------------------------------

export type CalibrationStepId = 'neutral' | 'right' | 'left' | 'up' | 'down';

export type CalibrationPrompt = {
  /** One short word at the pause-message size, with the arrow (7.1). */
  readonly word: string;
  /** The line for the patient. */
  readonly patient: string;
  /** The sentence the nurse says aloud, shown in the same view. */
  readonly nurse: string;
};

const COMFORTABLE = 'as far as is comfortable';

export const CALIBRATION_PROMPTS: Readonly<Record<CalibrationStepId, CalibrationPrompt>> = {
  neutral: {
    word: 'STILL',
    patient: 'Rest your head. Look at the board.',
    nurse: 'Ask the patient to rest their head and look at the board.',
  },
  right: {
    word: 'RIGHT',
    patient: `Turn your head to your right, ${COMFORTABLE}.`,
    nurse: `Ask the patient to turn their head to their right, ${COMFORTABLE}, and hold.`,
  },
  left: {
    word: 'LEFT',
    patient: `Turn your head to your left, ${COMFORTABLE}.`,
    nurse: `Ask the patient to turn their head to their left, ${COMFORTABLE}, and hold.`,
  },
  up: {
    word: 'UP',
    patient: `Lift your head, ${COMFORTABLE}.`,
    nurse: `Ask the patient to lift their head, ${COMFORTABLE}, and hold.`,
  },
  down: {
    word: 'DOWN',
    patient: `Lower your head, ${COMFORTABLE}.`,
    nurse: `Ask the patient to lower their head, ${COMFORTABLE}, and hold.`,
  },
};

/** The first prompt states the budget, and that skipping is legitimate (Requirement 14.1, 7.1). */
export const CALIBRATION_BUDGET_LINE = 'This takes about 20 seconds.';
export const CALIBRATION_SKIP_ANYTIME = 'You can skip this at any time.';
/** Shown when a step ends by itself, so nobody holds a maximum turn until someone says stop (7.3). */
export const CALIBRATION_THANKS = 'Thank you. Let your head rest.';
/** The session holds here after an interruption and resumes only on this control (7.9). */
export const CALIBRATION_CONTINUE = 'Continue calibration?';
/** A direction measured below its Usable_Floor (7.4). */
export const CALIBRATION_TOO_SMALL = 'This movement is small.';
/** After a repeat that is still below the floor: the nurse's plain line (7.4, 7.5). */
export const CALIBRATION_FLOOR_LINE = 'The board is set to the range the patient has. Only the middle targets will be precise.';
/** After Skip calibration: the board is set for a range the patient may not have (7.6). */
export const CALIBRATION_SKIP_LINE = 'The board is set for a wide range of head movement. The patient may reach only the middle targets.';
/** When a session ends by itself after a minute with no step moving (7.10): what happened, then the same consequence. */
export const CALIBRATION_ENDED_LINE = 'Calibration stopped: no movement for a minute. The board is set for a wide range of head movement. The patient may reach only the middle targets.';

/**
 * The camera lost the face in too many frames of the sweep (spec ghost-trial GT-15): what to change, in plain words. It comes before the
 * other outcome lines because it says what to fix first. Numbers only decide when it shows; it says nothing about the patient.
 */
export const CALIBRATION_SEEN_RARELY_LINE = 'The camera often loses the face. Press Adjust camera. Add soft light or move the camera closer. Then press Recalibrate, or choose a Level yourself.';

/**
 * The recommended Level is lower than the patient's range alone would give, because of what the sweep saw (spec ghost-trial GT-7c). It says
 * so, so a nurse with seconds does not take the one button without knowing why. It describes the pointer and the camera view, never the patient.
 */
export function calibrationLevelCappedLine(level: 1 | 2 | 3): string {
  return `Level ${level} is suggested because the pointer is unsteady or the camera loses the face. You can choose another Level.`;
}

/**
 * The handle text for each Urgent_Target with an Unconfirmed_Notice not yet cleared (17.11). It reports the selection
 * and the missing confirm only (17.14).
 */
export const UNCONFIRMED_HANDLE_TEXT: Readonly<Record<UrgentTargetId, string>> = {
  call: 'CALL selected, not confirmed',
  'cant-breathe': "CAN'T BREATHE selected, not confirmed",
};

const UNCONFIRMED_DRAWER_LINES: Readonly<Record<UrgentTargetId, (selectedTimeText: string) => string>> = {
  call: (time) => `CALL was selected at ${time} and not confirmed.`,
  'cant-breathe': (time) => `CAN'T BREATHE was selected at ${time} and not confirmed.`,
};

/**
 * "CALL was selected at 03:14 and not confirmed.": the drawer line of one Unconfirmed_Notice, shown beside its Clear
 * control (17.12). It reports the selection, its time and the missing confirm only (17.14).
 */
export function unconfirmedDrawerLine(urgent: UrgentTargetId, selectedTimeText: string): string {
  return UNCONFIRMED_DRAWER_LINES[urgent](selectedTimeText);
}

// ---------------------------------------------------------------------------------------------------------------
// Spec 3: Pain flow, Ask mode, Orientation card, and Bedside log (pain-ask-orientation-log Requirements 1 to 6).
// Every patient-voice label and sentence lives here alongside every calm system prompt, control and handover line.
// ---------------------------------------------------------------------------------------------------------------

/** The nine plain-language Body_Regions of Pain_Flow step 2 (Requirement 1.5; nurse review item 11). */
export const BODY_REGION_IDS = [
  'head', 'throat', 'chest', 'stomach', 'back', 'arms', 'legs', 'everywhere', 'other',
] as const;
export type BodyRegionId = (typeof BODY_REGION_IDS)[number];

/** The four optional Pain_Kinds of Pain_Flow step 3 (Requirement 1.9). */
export const PAIN_KIND_IDS = ['sharp', 'burning', 'aching', 'pressure'] as const;
export type PainKindId = (typeof PAIN_KIND_IDS)[number];

/** Plain one-click place presets for the Orientation_Card (Requirement 4.2; nurse review item 17). */
export const ORIENTATION_PLACE_IDS = ['hospital', 'icu'] as const;
export type OrientationPlaceId = (typeof ORIENTATION_PLACE_IDS)[number];

/** The Nurse_Drawer tabs (Requirement 6.5; nurse review blocker 7). */
export const DRAWER_TAB_IDS = ['board', 'ask', 'log'] as const;
export type DrawerTabId = (typeof DRAWER_TAB_IDS)[number];

/** Pain_Flow target labels (patient's voice, upper case). Step-2 go-back is CHANGE NUMBER, never BACK (blocker 1). */
export const PAIN_REGION_LABELS: Readonly<Record<BodyRegionId, string>> = {
  head: 'HEAD',
  throat: 'THROAT',
  chest: 'CHEST',
  stomach: 'STOMACH',
  back: 'BACK',
  arms: 'ARMS',
  legs: 'LEGS',
  everywhere: 'EVERYWHERE',
  other: 'OTHER PLACE',
};

export const PAIN_KIND_LABELS: Readonly<Record<PainKindId, string>> = {
  sharp: 'SHARP',
  burning: 'BURNING',
  aching: 'ACHING',
  pressure: 'PRESSURE',
};

export const PAIN_ACTION_LABELS = {
  notSure: 'NOT SURE',
  notNow: 'NOT NOW',
  skip: 'SKIP',
  changeNumber: 'CHANGE NUMBER',
  done: 'DONE',
} as const;

/** Fixed line break for CHANGE NUMBER on step 2 so it fits cleanly at >= 6vmin. */
export const PAIN_CHANGE_NUMBER_LINES: readonly string[] = ['CHANGE', 'NUMBER'];

/** Pain_Flow spoken phrases for each region (used inside first-person sentences, Requirement 1.8). */
export const PAIN_REGION_IN_PHRASES: Readonly<Record<BodyRegionId, string>> = {
  head: 'in my head',
  throat: 'in my throat',
  chest: 'in my chest',
  stomach: 'in my stomach',
  back: 'in my back',
  arms: 'in my arms',
  legs: 'in my legs',
  everywhere: 'everywhere',
  other: 'somewhere else',
};

/** Step-3 follow-up sentences spoken when the patient chooses a Pain_Kind (Requirement 1.10). */
export const PAIN_KIND_SENTENCES: Readonly<Record<PainKindId, string>> = {
  sharp: 'It feels sharp.',
  burning: 'It feels burning.',
  aching: 'It feels aching.',
  pressure: 'It feels like pressure.',
};

/** Calm nurse/system prompts shown above the Pain_Flow steps (Requirements 1 and 2). */
export const PAIN_PROMPTS = {
  amountPatient: 'How strong is your pain? 0 is none, 10 is worst.',
  amountRecheck: 'How is your pain now?',
  location: 'Where does it hurt?',
  kind: 'What does it feel like?',
} as const;

/** First-person pain sentences built strictly from patient-selected values (PAIN-1, PAIN-2, Requirement 1.3, 1.8). */
export function painSentence(amount: number | null, location: BodyRegionId | null): string {
  if (amount !== null && location !== null) {
    return `My pain is ${amount} out of 10. It's ${PAIN_REGION_IN_PHRASES[location]}.`;
  }
  if (amount !== null) {
    return `My pain is ${amount} out of 10.`;
  }
  if (location !== null) {
    return `I have pain ${PAIN_REGION_IN_PHRASES[location]}.`;
  }
  return SENTENCES.pain;
}

/** Ask_Mode preset ids (Requirement 3.1). Keys are ids, not text. */
export const ASK_PRESET_IDS = [
  'comfortable', 'call-family', 'mouth-care', 'sit-up', 'understood', 'bothering',
] as const;
export type AskPresetId = (typeof ASK_PRESET_IDS)[number];

/** Ask_Mode built-in bedside presets (Requirement 3.1): short, plain, one idea each, never containing "or". */
export const ASK_PRESETS: Readonly<Record<AskPresetId, { readonly question: string; readonly choices: readonly string[] }>> = {
  comfortable: { question: 'Are you comfortable?', choices: ['YES', 'NO'] },
  'call-family': { question: 'Do you want your family called?', choices: ['YES', 'NO'] },
  'mouth-care': { question: 'Would you like mouth care?', choices: ['YES', 'NO'] },
  'sit-up': { question: 'Are you ready to sit up?', choices: ['YES', 'NO'] },
  understood: { question: 'Do you understand what the doctor said?', choices: ['YES', 'NO'] },
  bothering: { question: 'Is something bothering you?', choices: ['YES', 'NO'] },
};

/** Mandatory Ask_Mode fallback choice labels and their first-person spoken answers (ATT-3, Requirement 3.3, 3.5). */
export const ASK_STANDARD_LABELS = {
  yes: 'YES',
  no: 'NO',
  notSure: 'NOT SURE',
  somethingElse: 'SOMETHING ELSE',
  notNow: 'NOT NOW',
} as const;

export const ASK_STANDARD_SENTENCES = {
  yes: 'Yes.',
  no: 'No.',
  notSure: "I'm not sure.",
  somethingElse: 'Something else.',
  notNow: 'Not now.',
} as const;

/** Non-blocking nurse warning when a yes/no Ask question contains 'or' (tone.md; Requirement 3.1). */
export const ASK_OR_WARNING = "Yes or no questions work best without 'or'. Split into two questions if needed.";

/** Orientation_Card copy (Requirement 4.2; SKN-1, SKN-3; nurse review blocker 4 & item 17). */
export const ORIENTATION_PLACES: Readonly<Record<OrientationPlaceId, string>> = {
  hospital: 'You are in the hospital.',
  icu: 'You are in intensive care.',
};

export const ORIENTATION_PLACE_BUTTONS: Readonly<Record<OrientationPlaceId, string>> = {
  hospital: 'Place: Hospital',
  icu: 'Place: Intensive care',
};

export const ORIENTATION_TUBE_LINE = 'You have a breathing tube. That is why you cannot speak.';
export const ORIENTATION_ACTION_HINT = 'Move your head to OK to start.';

/**
 * The one-click way in for a visitor or a judge, beside the first screen's card (; the owner's review: "Give judges
 * a one-click way in. Right now trying it means a camera, calibration and digging through the Nurse menu"). Click-only, and
 * labelled so: never read as a head-tracking Target.
 */
export const TRY_IT = {
  label: 'Try it now (click):',
  mouse: 'Try it with your mouse',
  mouseHow: 'Hold it still on a tile to choose. No clicking.',
  ghost: 'Watch a simulated patient',
  /** The card's hint while the mouse steers: the mouse, not the head, is what goes to OK. */
  okHint: 'Hold the mouse still on OK to start.',
} as const;
export const ORIENTATION_OK_LABEL = 'OK';

/** Level 2 page 2 orientation trigger labels and sentences (Requirement 4.6, 6.1). */
export const ORIENTATION_TRIGGER_LABELS = {
  whereAmI: 'WHERE AM I',
  whatDay: 'WHAT DAY IS IT',
} as const;

export const ORIENTATION_TRIGGER_SENTENCES = {
  whereAmI: 'Where am I?',
  whatDay: 'What day is it?',
} as const;

/** Drawer tab labels and Spec 3 nurse controls (Requirements 2, 3, 4, 5, 6). */
export const DRAWER_TAB_LABELS: Readonly<Record<DrawerTabId, string>> = {
  board: 'Board',
  ask: 'Ask',
  log: 'Log',
};

export const CLINICAL_CONTROLS = {
  painRecheck: 'Pain recheck',
  closePain: 'Close pain',
  showOrientation: 'Show orientation card',
  closeOrientation: 'Close orientation',
  sendQuestion: 'Send question',
  closeQuestion: 'Close question',
  printHandover: 'Print handover',
  clearLog: 'Clear log',
  clearLogConfirm: 'Press again to clear',
} as const;

/** Ask form labels and placeholders (nurse-facing, Requirement 3.1). */
export const ASK_FORM_COPY = {
  heading: 'Ask the patient one question',
  questionLabel: 'Question',
  questionPlaceholder: 'Type a short yes or no question',
  choicesLabel: 'Optional choices. Leave blank for YES and NO.',
  choicePlaceholder: 'Choice',
} as const;

/** Bedside log and handover print copy (Requirement 5.4, 5.5; clinical-context.md section 6). */
export const LOG_NOT_MEDICAL_RECORD = 'PLANCHETTE is a prototype. This log is not a medical record.';
export const HANDOVER_HEADER =
  "PLANCHETTE. Bedside communication handover, not a medical record. Does not replace the hospital's call system.";
export const HANDOVER_EMPTY_LINE = 'No patient entries in the last 24 hours.';
export const LOG_DEMO_TAG = 'Demo:';

/** Spec 4: Night mode, Language controls, and Ask-mode suggestion controls (NGT-1 to NGT-4, LNG-1, LNG-2, AI-1 to AI-3). */
export const LANGUAGE_CODES = ['en', 'fr', 'es'] as const;
export type LanguageCode = (typeof LANGUAGE_CODES)[number];

export const LANGUAGE_BUTTON_LABELS: Readonly<Record<LanguageCode, string>> = {
  en: 'English',
  fr: 'Français',
  es: 'Español',
};

export const NIGHT_WAKE_LABEL = 'WAKE';

export const NIGHT_CONTROLS = {
  nightMode: 'Night mode',
  wakeBoard: 'Wake board',
  keepAwake: 'Keep screen awake',
  tryNightAgain: 'Try night mode again',
  suggestOptions: 'Suggest options',
  englishSpelled: 'Show English text',
} as const;

export const NIGHT_MESSAGES = {
  checking: 'Checking face tracking at night brightness. Step clear of the camera.',
  checkFailed: 'Face tracking stopped at night brightness. Add soft room light, or keep the screen awake.',
} as const;

/** Every Spec 3 and Spec 4 patient-voice string, for copyCatalogue() and index.test.ts. */
export const CLINICAL_PATIENT_TEXTS: readonly string[] = [
  ...Object.values(PAIN_REGION_LABELS),
  ...Object.values(PAIN_KIND_LABELS),
  ...Object.values(PAIN_ACTION_LABELS),
  ...PAIN_CHANGE_NUMBER_LINES,
  ...Object.values(PAIN_REGION_IN_PHRASES),
  ...Object.values(PAIN_KIND_SENTENCES),
  painSentence(0, null),
  painSentence(7, 'chest'),
  painSentence(null, 'chest'),
  painSentence(null, 'other'),
  ...Object.values(ASK_STANDARD_LABELS),
  ...Object.values(ASK_STANDARD_SENTENCES),
  ORIENTATION_OK_LABEL,
  NIGHT_WAKE_LABEL,
  ...Object.values(ORIENTATION_TRIGGER_LABELS),
  ...Object.values(ORIENTATION_TRIGGER_SENTENCES),
];

// ---------------------------------------------------------------------------------------------------------------
// The Clock_Line (4.1). src/board/clock.ts builds the line from these names.
// ---------------------------------------------------------------------------------------------------------------

/** English weekday names, indexed like Date's getUTCDay(): 0 is Sunday. */
export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
/** English month names, indexed like Date's getUTCMonth(): 0 is January. */
export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

// ---------------------------------------------------------------------------------------------------------------
// Every string, for the wording tests (20.3).
// ---------------------------------------------------------------------------------------------------------------

/** Every string in this module, split by voice, each once. */
export type CopyCatalogue = {
  /** Board labels, the patient's sentences and the demo words: the patient's voice, where "I" belongs. */
  patientVoice: readonly string[];
  /** Every other string: system text, which never speaks as "I" (20.2). */
  system: readonly string[];
};

function pauseMessageParts(message: PauseMessage): string[] {
  return [message.reason, message.detail, message.text];
}

/** Every line fragment in TARGET_LABEL_LINES, each once: the patient's words, same as every other board label. */
function targetLabelLineFragments(): string[] {
  return Object.values(TARGET_LABEL_LINES).flat();
}

/**
 * Every string in this module. The strings that carry a clock time are filled in with `sampleTimeText`, such as
 * "03:22". A string added to this module must be added here too.
 */
export function copyCatalogue(sampleTimeText: string): CopyCatalogue {
  const patientVoice = [
    ...Object.values(LABELS), ...Object.values(SENTENCES), ...DEMO_WORDS, ...targetLabelLineFragments(),
    ...TARGET_IDS.map((id) => selectedCueLines(id).join(' ')),
    ...CLINICAL_PATIENT_TEXTS,
  ];
  const system = [
    VISITOR_HINT,
    ...VISITOR_HINT_LETTERS,
    DEMO_BANNER,
    REST_WORD,
    ARRIVAL_HOLD_HINT,
    RE_ARM_HINT,
    RE_ARM_CARD_HINT,
    DEMO_ENTRY_NURSE_LABEL,
    DEMO_ENTRY_VISITOR_LABEL,
    DEMO_SPOKEN_WORD,
    SELECTION_IS_OFF,
    ...Object.values(PAGE_TURN_CUES),
    ...Object.values(PAUSE_MESSAGES).flatMap(pauseMessageParts),
    ...pauseMessageParts(pausedForCareMessage(sampleTimeText)),
    resumesByItselfAt(sampleTimeText),
    ...Object.values(ALERT_NAMES),
    alertStartedAt(sampleTimeText),
    ALERT_ACKNOWLEDGE_HINT,
    CALL_SYSTEM_DISCLAIMER,
    NURSE_MENU,
    ...Object.values(LEVEL_LABELS),
    ...Object.values(DRAWER_CONTROLS),
    TEST_SOUND_HINT,
    PROTOTYPE_DISCLAIMER,
    ...Object.values(DRAWER_NOTICES),
    ...Object.values(HANDLE_NOTICES),
    ...Object.values(UNCONFIRMED_HANDLE_TEXT),
    ...URGENT_TARGET_IDS.map((urgent) => unconfirmedDrawerLine(urgent, sampleTimeText)),
    // The camera and calibration (spec camera-calibration).
    CAMERA_EXPLANATION,
    CAMERA_SIGN,
    ...Object.values(CAMERA_MESSAGES).flatMap(pauseMessageParts),
    ...pauseMessageParts(CAMERA_NO_CAMERA_PATIENT),
    MORE_IN_NURSE_MENU,
    CANNOT_CALL_LINE,
    PREVIEW_REASON,
    PREVIEW_DRAWER_REASON,
    CAMERA_SLOW_LINE,
    TRACKING_WEAK_LINE,
    ...Object.values(CAMERA_CONTROLS),
    useLevelLabel(1),
    useLevelLabel(2),
    useLevelLabel(3),
    CARE_CONTROL,
    ...Object.values(CALIBRATION_PROMPTS).flatMap((p) => [p.word, p.patient, p.nurse]),
    CALIBRATION_BUDGET_LINE,
    CALIBRATION_SKIP_ANYTIME,
    CALIBRATION_THANKS,
    CALIBRATION_CONTINUE,
    CALIBRATION_TOO_SMALL,
    CALIBRATION_FLOOR_LINE,
    CALIBRATION_SKIP_LINE,
    CALIBRATION_ENDED_LINE,
  CALIBRATION_SEEN_RARELY_LINE,
    // Spec 3: Pain flow, Ask mode, Orientation card, Bedside log.
    ...Object.values(PAIN_PROMPTS),
    ...Object.values(ASK_PRESETS).flatMap((p) => [p.question, ...p.choices]),
    ASK_OR_WARNING,
    ...Object.values(ORIENTATION_PLACES),
    ...Object.values(ORIENTATION_PLACE_BUTTONS),
    ORIENTATION_TUBE_LINE,
    ORIENTATION_ACTION_HINT,
    ...Object.values(TRY_IT),
    ...Object.values(DRAWER_TAB_LABELS),
    ...Object.values(CLINICAL_CONTROLS),
    ...Object.values(ASK_FORM_COPY),
    LOG_NOT_MEDICAL_RECORD,
    HANDOVER_HEADER,
    HANDOVER_EMPTY_LINE,
    LOG_DEMO_TAG,
    // Spec 4: Night mode & languages.
    ...Object.values(LANGUAGE_BUTTON_LABELS),
    ...Object.values(NIGHT_CONTROLS),
    ...Object.values(NIGHT_MESSAGES),
    ...WEEKDAY_NAMES,
    ...MONTH_NAMES,
    // Spec ghost-trial: the replay of a simulated patient.
    trialReplayLabel(0),
    TRIAL_REPLAY_SAVED_LABEL,
    trialReplayMissing(0),
    // Spec candlelight-costume: the demo mirror.
    MIRROR_LABEL(0),
    MIRROR_CLOUD_LINE,
    calibrationLevelCappedLine(1),
  ];
  return { patientVoice: [...new Set(patientVoice)], system: [...new Set(system)] };
}

// ---- Spec ghost-trial: the replay of a simulated patient (GT-18). Plain, calm and literal in every skin. ----

/** The caption under the drawn face where the live preview goes. Never a camera, never a person. */
export function trialReplayLabel(seed: number): string {
  return `Simulated patient ${seed}. No camera.`;
}

/** The caption when the replay is of head movements saved by the dev-only page, not of a simulated patient. */
export const TRIAL_REPLAY_SAVED_LABEL = 'Saved head movements. No camera.';

/** What the nurse reads when a replay has no saved trace. */
export function trialReplayMissing(seed: number): string {
  return `No saved head movements for simulated patient ${seed}. Open the nurse drawer and choose Mouse mode or a Demo pointer.`;
}

// ---- Spec candlelight-costume: the demo mirror (CND-19). Plain, calm and literal in every skin. ----

/** The caption under the mirror on a demo link. It says what is shown and that no camera is involved. */
export function MIRROR_LABEL(seed: number): string {
  return `Simulated patient ${seed}. No camera.`;
}

/** What the mirror says while the simulated face is out of view: the same plain words as the pause reason. */
export const MIRROR_CLOUD_LINE = PAUSE_MESSAGES['face-out-of-view'].reason;
