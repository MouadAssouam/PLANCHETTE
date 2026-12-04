// Wiring entry (task 14.10). It connects the modules and touches no browser API itself: every window, document,
// navigator, audio, speech and clock access lives in a *.dom.ts module. It reads the address switches, builds one
// input source at a time, steps the engine on every frame with the model's activeTargets, and sends the engine's
// events to the log, the speech queue and the chime before rendering the screen model.
//
// Requirements wired here: 2.5 to 2.7 (levels and page switches), 5.6 to 5.10 and 5.12 (input sources, the no-input
// pause), 12.2, 12.3 (Test sound), 13.1 to 13.4, 13.7, 13.12 (speech), 15.3, 15.4 (the log), 16.1 as amended
// (the window is the one skin), 18.1 to 18.6 (pause for care), 21.2 (the unlock gesture), 24.1, 24.2 (no login,
// no network), 25.1 to 25.3 (the switches), SAF-9 (the wake lock).

import './board/board.css';
import './skins/candlelight.css';
import {
  CAMERA_STATES_WITHOUT_CALL,
  DEMO_SPOKEN_WORD,
  ORIENTATION_TRIGGER_SENTENCES,
  PAGE_TURN_CUES,
  cameraRefusedNotice,
  isCameraRefusedNotice,
  isSpokenTargetId,
  isTargetId,
  sentence,
} from './copy/index.ts';
import type { CameraState, DrawerTabId, LanguageCode, NoticeId, OrientationPlaceId } from './copy/index.ts';
import { bilingualFixedSentence, localePack, sentenceFor } from './copy/locales.ts';
import { parseSwitches } from './board/switches.ts';
import { createAudioContext } from './alert/audio.dom.ts';
import { createChimePlayer } from './alert/chime.dom.ts';
import { changeLevel } from './selection/level.ts';
import { acknowledge, clearNotice, DEFAULT_DWELL_MS, DEFAULT_RANGE_PITCH_DEG, initialEngineState, levelChanged, step as engineStep, TUNED_ENGINE } from './selection/engine.ts';
import type { ActiveTarget, EngineEnv, EngineState } from './selection/types.ts';
import { boardWidthUnits, isNarrowScreen, restZone } from './board/layout.ts';
import type { Level2Page } from './board/layout.ts';
import { createBoardDom, currentQueryString, windowSize, type NurseAction } from './board/board.dom.ts';
import { clockText } from './board/clock.ts';
import { createClockTicker } from './board/clock.dom.ts';
import { arrivedHold, buildScreen, EMPTY_STRIP, nextArrivalHold, NO_PAUSE_MESSAGE, showSentence, type ArrivalHold, type NurseInput, type PauseMessageState, type ScreenInput, type StripState } from './board/model.ts';
import { inkedTo } from './board/costume.ts';
import { calibrationIsRunning, DEFAULT_CALIBRATION, initialCalibrationState, interruptsCalibration, stepCalibration } from './board/calibration.ts';
import type { CalibrationState } from './board/calibration.ts';
import { createDemoSession, DEMO_HELD_ANSWER_MS, DEMO_SWEEP_DELAY_MS } from './board/demo-session.ts';
import type { DemoSession } from './board/demo-session.ts';
import { DEFAULT_RANGE_FIXTURE } from './sim/fixtures.ts';
import type { CalibrationFixture } from './sim/fixtures.ts';
import { browserWakeLockApi, keepScreenAwake } from './board/wake-lock.dom.ts';
import { registerOfflineWorker } from './board/sw.dom.ts';
import type { PointerSample, PointerSource } from './pointer/sample.ts';
import { demoCardLifts, demoCardStopsWaiting, nextDemoCardSince, nextDemoFaceWait, type DemoFace } from './board/demo-card.ts';
import { DEFAULT_RANGE } from './pointer/mapper.ts';
import type { RangeDeg } from './pointer/mapper.ts';
import { createCameraPointer } from './pointer/camera-pointer.ts';
import type { CameraPointer } from './pointer/camera-pointer.ts';
import { createMouseSource, type MouseSource } from './pointer/mouse.dom.ts';
import {
  browserCameraAvailable,
  createCameraAdapter,
  listCameras,
  rememberedCameraDevice,
  rememberCameraDevice,
  type CameraAdapter,
} from './tracking/camera.dom.ts';
import { createFaceTracker } from './tracking/landmarker.dom.ts';
import type { FaceTracker } from './tracking/landmarker.dom.ts';
import type { HeadPose } from './tracking/pose.ts';
import { getGhostProfile, GHOST_PROFILES, GHOST_PROFILE_NAMES } from './sim/profiles.ts';
import { browserSpeechSynthesis, createSpeechOutput, type SpeechOutput } from './speech/speech.dom.ts';
import { enqueueSpeech, speechItemsForEvent, takeSpeech, type SpeechItem } from './speech/speech.ts';
import { emptyLog, formatHandover, pruneExpired, record, recordEngineEvent, setInputSource } from './log/log.ts';
import type { SessionLog } from './log/log.ts';
import { createBedsideLogStore } from './log/storage.dom.ts';
import { startSkins, stepSkins } from './skins/skin.ts';
import type { SkinState } from './skins/skin.ts';
import { isPainTargetId, startPain, stepPainSelection, type PainState } from './pain/pain.ts';
import {
  answerAskSession,
  createAskSession,
  createPresetAskSession,
  isAskChoiceTargetId,
  type AskSession,
} from './ask/ask.ts';
import { initialNightState, NIGHT_WAKE_DWELL_MS, stepNight, type NightState } from './night/night.ts';
import { applyCompletion, predictCompletions } from './predict/predict.ts';
import { formatBilingualFreeText, requestSuggestions } from './api/suggest.ts';

// ---- The address switches (25.1 to 25.4) and the session's starting state ----

const start = parseSwitches(currentQueryString(), GHOST_PROFILE_NAMES);
const CARE_MS = 600_000;   // 10 minutes (Requirement 18.3, TUNE)

let engine: EngineState = initialEngineState();
const levelState = { level: start.level, engine };
let page: Level2Page = 1;

// Spec 3 & 4 state: session starts on Ward Orientation_Card unless `?night=1` in a Demo_Session starts asleep.
let painState: PainState | null = null;
let askSession: AskSession | null = null;
let askCounter = 0;
let nightState: NightState = initialNightState(start.nightMode);
let language: LanguageCode = 'en';
let languageVoiceAvailable = true;
let lastSpelledText: string | null = null;
// Spec candlelight-costume: whether speech is playing (CND-14), and the letters inked onto the ivory slip with the moment
// each arrived (CND-13). The slip shows the spelled line; a completion inserts its letters at once, all with that time.
let speaking = false;
let inked: { readonly letter: string; readonly atMs: number }[] = [];
let lastCompletionUndo: { readonly before: string; readonly after: string } | null = null;
let orientationOpen = !start.nightMode;
let orientationReason: 'start' | 'reorient' = 'start';
let orientationYielded = false;
let orientationWasShown = false;
// The pointer's spot when the Orientation_Card left the screen: the Target under it waits for the pointer to leave
// (ScreenInput.arrivalHold). The previous frame's Targets tell nextArrivalHold() which one that is.
let arrivalHold: ArrivalHold | null = null;
let lastActiveTargets: readonly ActiveTarget[] = [];
// When the simulated patient's wake-up card was first seen (src/board/demo-card.ts); null while no such card is up.
let demoCardSince: number | null = null;
// The time the simulated patient's wake-up card began waiting for a face still being drawn (src/board/demo-card.ts).
let demoFaceSince: number | null = null;
// The demo's way in (CND-37): the pointer that steered before the visitor asked for the camera, kept to come
// back if the camera never turns on; and whether the calibration is to start by itself when it does.
let parkedPointer: { readonly kind: 'demo'; readonly name: string } | { readonly kind: 'mouse' } | null = null;
let calibrateWhenCameraOn = false;
// True while a Start camera that takes the pointer's place waits for the camera: its refusal gives the pointer back.
let cameraAsk = false;
let orientationPlace: OrientationPlaceId = 'hospital';
let drawerTab: DrawerTabId = 'board';
let clearLogArmed = false;

// The Board is always shown in the Breathing Window (the owner's amendment). The state only says whether
// this is a Demo_Session and which of the Orientation_Card, Night_Mode and an Alert is active.
let skin: SkinState = start.nightMode
  ? stepSkins(startSkins({ demoSession: start.demoSession }), { kind: 'night-start' })
  : stepSkins(startSkins({ demoSession: start.demoSession }), { kind: 'orientation-open', reason: 'start' });

// Offline PWA Service Worker registration (Spec 4 Req 7; silent no-op if unavailable).
registerOfflineWorker();

// 24-hour device-local Bedside_Log_Store (Requirement 5; clinical-context.md section 6).
const logStore = createBedsideLogStore();
const loadedEntries = logStore.load(Date.now());
let log: SessionLog = { ...emptyLog(), entries: [...loadedEntries] };
function saveLog(next: SessionLog, nowMs: number = Date.now()): void {
  log = next;
  logStore.save(log, nowMs);
}
const env: EngineEnv = {
  tabHidden: false,
  narrowScreen: false,
  pausedForCare: false,
  careEndsAtMs: null,
  hasInput: start.pointerSource !== null,
  soundUnlocked: false,
};

let notices: NoticeId[] = [
  ...start.notices,
  ...(logStore.hasPriorPatientEntries(loadedEntries) ? (['prior-log-present'] as const) : []),
];
logStore.startHourlyPrune(() => {
  const now = Date.now();
  saveLog(pruneExpired(log, now), now);
});
let drawerOpen = false;
let strip: StripState = EMPTY_STRIP;
let pauseMessage: PauseMessageState = NO_PAUSE_MESSAGE;
let selectionCue: { readonly id: string; readonly tMs: number } | null = null;
let speechQueue: readonly SpeechItem[] = [];
let widthUnits = boardWidthUnits(windowSize().widthPx, windowSize().heightPx);
let utcOffsetMin = 0;
let careEndLogged = false;

// ---- The DOM adapters ----

const host = document.getElementById('app');
if (host === null) throw new Error('main: no #app element to render the board into');

const speech: SpeechOutput = createSpeechOutput({
  synthesis: browserSpeechSynthesis(),
  onFailure: () => addNotice('speech-unavailable'),
  // The browser can list its voices after the board's first look (speech.dom.ts): what was concluded without
  // them is concluded again.
  onVoicesChanged: () => speechVoicesChanged(),
  // CND-14: the board leans its flames toward the slip from the first utterance to the last.
  onSpeaking: (value) => {
    speaking = value;
  },
});
if (!speech.available) addNotice('speech-unavailable');

const chime = createChimePlayer({ context: createAudioContext() });

const boardDom = createBoardDom({
  host,
  // The frame's engine and screen time is the wall clock (Date.now), not the rAF timestamp: the Clock_Line, the care
  // resume time and the notice times are clock times (18.7, 11.2, 17.12), and the engine only reads differences.
  onFrame: () => frame(Date.now()),
  onVisibility: (visible) => {
    env.tabHidden = !visible;
  },
  onResize: (widthPx, heightPx) => {
    widthUnits = boardWidthUnits(widthPx, heightPx);
  },
  onUnlock: () => {
    // The first click or key press unlocks sound and speech and selects nothing (21.2, 21.3).
    env.soundUnlocked = true;
    engine = { ...engine, soundUnlocked: true };
    removeNotice('sound-blocked');
  },
  onNurseAction: (action) => nurseAction(action),
});

const clockTicker = createClockTicker((offset) => {
  utcOffsetMin = offset;
});
utcOffsetMin = clockTicker.utcOffsetMin;

// The wake lock: requested at start and on every return to visible; a refusal is logged and surfaced (SAF-9, 19.3).
keepScreenAwake({
  api: browserWakeLockApi(),
  initiallyVisible: true,
  onRefusal: () => {
    saveLog(record(log, { tMs: Date.now(), kind: 'wake-lock-refused', about: 'screen' }));
    addNotice('wake-lock-refused');
  },
  onWarning: (shown) => {
    if (shown) addNotice('wake-lock-refused');
    else removeNotice('wake-lock-refused');
  },
});

// ---- The camera, the tracker and the calibration (spec camera-calibration; Requirements 2, 3, 4, 7, 9, 15) ----
//
// The camera starts only from the nurse (2.1): nothing here asks for it on its own. The adapter carries the pure
// state machine; the face tracker feeds the pure tracker reducer; both hand main their states as data, exactly like
// the mouse source and the demo pointer do. On a page that cannot ask for a camera at all (2.3) there is no camera
// and no camera controls: the board stays what first slice built.

const cameraAvailable = browserCameraAvailable();
let camera: CameraAdapter | null = null;
let faceTracker: FaceTracker | null = null;
let cameraState: CameraState = 'not-asked';
let modelLoad: Promise<boolean> | null = null;
let session: CalibrationState = initialCalibrationState();
let showOutcome = false;   // the session's outcome shows once, until the nurse acts on it (7.4, 7.6, 8.4)
let calibratedRange: RangeDeg = DEFAULT_RANGE;
let calibratedNeutral: HeadPose = { yawDeg: 0, pitchDeg: 0, rollDeg: 0 };
let calibratedNeutralKnown = false;   // a sweep took the neutral; until then the camera pointer learns it from the first still second (GT-7d)
let calibratedRollPerYaw = 0;         // the tracker's roll-per-yaw cross-talk the sweep measured; the pointer takes it off the roll
let cameraPointer: CameraPointer | null = null;
let cameraPointerFor: { range: RangeDeg; neutral: HeadPose; known: boolean; rollPerYaw: number } | null = null;

/** The camera pointer of the calibration in force: a new one (new filter, new neutral estimate) whenever the calibration changes. */
function currentCameraPointer(): CameraPointer {
  const f = cameraPointerFor;
  if (cameraPointer === null || f === null || f.range !== calibratedRange || f.neutral !== calibratedNeutral || f.known !== calibratedNeutralKnown || f.rollPerYaw !== calibratedRollPerYaw) {
    cameraPointer = createCameraPointer({ range: calibratedRange, neutral: calibratedNeutral, rollPerYawDeg: calibratedRollPerYaw }, { learnNeutral: !calibratedNeutralKnown });
    cameraPointerFor = { range: calibratedRange, neutral: calibratedNeutral, known: calibratedNeutralKnown, rollPerYaw: calibratedRollPerYaw };
  }
  return cameraPointer;
}
let adjustPreview = false;   // Adjust camera holds the preview open (6.1), until the same control closes it (6.5)
let deviceList: readonly { readonly deviceId: string; readonly label: string }[] = [];

/** Loads the face model once, the first time the camera is on. A failure surfaces as weak tracking (6.4, 10.4). */
function ensureModel(): void {
  if (faceTracker === null || modelLoad !== null) return;
  modelLoad = faceTracker.load();
  void modelLoad.then(() => {
    modelLoad = null;
  });
}

/**
 * A Start camera outside the drawer's own flow takes the pointer's place (the demo's way in, CND-37; since the icu-nurse
 * review of the one-skin board, the drawer's Start camera too). The camera is the source only while no pointer is chosen
 * (5.1), so the simulated patient or the mouse steps aside and is remembered; the nurse who asked for the camera meant
 * it to steer. From the card or the pause panel the calibration starts by itself when the camera comes on, as the
 * nurse's Calibrate press would (7.1), because a visitor must not have to find it; from the drawer it does not: the
 * nurse has Calibrate, Adjust camera and Skip calibration under their hand, and may want the preview first.
 */
function startVisitorCamera(autoCalibrate: boolean): void {
  yieldStartOrientationForSetup();
  if (ghostName !== null) parkedPointer = { kind: 'demo', name: ghostName };
  else if (mouseSource !== null) parkedPointer = { kind: 'mouse' };
  stopSources();
  pointerSource = null;
  ghostName = null;   // no simulated patient from here: its card rule and its way in must not follow a live camera
  saveLog(setInputSource(log, null, Date.now()));
  cameraAsk = true;
  calibrateWhenCameraOn = autoCalibrate;
  camera?.apply({ kind: 'request' });
}

/** Gives the pointer back: the camera the visitor asked for never turned on, and the board is never left without a hand. */
function restoreParkedPointer(): void {
  const parked = parkedPointer;
  parkedPointer = null;
  if (parked === null) return;
  if (parked.kind === 'demo') startDemo(parked.name);
  else startMouse();
}

function onCameraState(previous: CameraState, next: CameraState): void {
  const t = Date.now();
  cameraState = next;
  // Every camera state change is one log entry whose about is the state name (3.1, 10.4, 15's blocker 6).
  saveLog(record(log, { tMs: t, kind: 'camera', about: next }), t);
  if (previous === next) return;
  if (next === 'on') {
    removeNotice('camera-stopped');
    clearCameraRefused();             // the camera the last Start camera asked for is on now
    cameraAsk = false;
    // The live patient's board is nobody's demo (Spec 1 Req 4.4): the plaque goes when the camera becomes the source —
    // unless the page itself opened from a demo link, which keeps naming its session (finding 1).
    if (!start.demoSession) skin = stepSkins(skin, { kind: 'demo-off' });
    ensureModel();
    // CAM-6, CND-20: the simulated face and the live camera never share the screen. The camera wins, and the mirror stays gone.
    dropMirror();
    // The demo's way in: the calibration starts by itself, once (7.1), and the start card stays yielded while it runs.
    // A sweep that ran on the simulated patient measured that patient (CND-62): the live camera starts from the
    // Default_Range and learns its own neutral, as it would on a page that never had a simulated patient.
    if (ghostSwept) {
      ghostSwept = false;
      session = initialCalibrationState();
      showOutcome = false;
      calibratedRange = DEFAULT_CALIBRATION.range;
      calibratedNeutral = DEFAULT_CALIBRATION.neutral;
      calibratedNeutralKnown = false;
      calibratedRollPerYaw = 0;
    }
    if (calibrateWhenCameraOn) {
      calibrateWhenCameraOn = false;
      applySession(stepCalibration(session, { kind: 'start', nowMs: t }));
      showOutcome = false;
    }
  } else if (cameraAsk && CAMERA_STATES_WITHOUT_CALL.includes(next)) {
    // The camera a Start camera asked for never turned on — refused, missing or busy: the pointer that steered before comes
    // back, the start card that yielded for the setup comes back with its way in, and the handle says what happened, in the
    // words of the state (17.9; icu-nurse review, finding 7).
    cameraAsk = false;
    calibrateWhenCameraOn = false;
    restoreParkedPointer();
    restoreYieldedStartOrientation();
    addNotice(cameraRefusedNotice(next));
  } else if (CAMERA_STATES_WITHOUT_CALL.includes(next) && camera?.machine.grantedOnce === true) {
    // 3.5: the patient's session has no voice while the camera is down; the handle mark and the drawer line say so.
    // A session the camera never drove says nothing here — its refusal has its own notice (finding 3).
    addNotice('camera-stopped');
  }
}

/** Builds (or rebuilds) the camera adapter and the face tracker for a device, or tears them down (Requirement 4). */
function buildCamera(deviceId?: string): void {
  camera?.stop();
  faceTracker?.close();
  camera = null;
  faceTracker = null;
  modelLoad = null;
  cameraState = 'not-asked';
  if (!cameraAvailable) return;
  camera = createCameraAdapter({ deviceId, host: boardDom.previewVideoSlot, onStateChange: onCameraState });
  faceTracker = createFaceTracker({ video: camera.video, onDetectFailure: () => addNotice('tracking-weak') });
  boardDom.previewVideoSlot.appendChild(camera.video as unknown as HTMLVideoElement);
}

buildCamera(rememberedCameraDevice() ?? undefined);

/** A session that ends without a result lands on the Default_Range with a neutral of zero (7.6, 7.10). */
function landOnDefaultRange(): void {
  calibratedRange = DEFAULT_CALIBRATION.range;
  // The sweep's own neutral survives a Skip or a minute with no progress, when it was taken (GT-7d). With none, the camera pointer
  // learns it from the first still second instead of assuming 0°.
  const kept = session.neutral;
  calibratedNeutral = kept ?? DEFAULT_CALIBRATION.neutral;
  calibratedNeutralKnown = kept !== null;
}

function syncOrientationSkin(): void {
  const shown = orientationOpen && !orientationYielded;
  if (shown) {
    skin = stepSkins(skin, { kind: 'orientation-open', reason: orientationReason });
  } else {
    skin = stepSkins(skin, { kind: 'orientation-close' });
  }
}

function yieldStartOrientationForSetup(): void {
  if (orientationOpen && orientationReason === 'start' && !orientationYielded) {
    orientationYielded = true;
    syncOrientationSkin();
  }
}

function restoreYieldedStartOrientation(): void {
  if (orientationOpen && orientationReason === 'start' && orientationYielded && !adjustPreview && !calibrationIsRunning(session.phase)) {
    orientationYielded = false;
    syncOrientationSkin();
  }
}

function speakPatientSentence(text: string): void {
  const items: SpeechItem[] = pointerSource !== null
    ? [
        { kind: 'demo-word', text: DEMO_SPOKEN_WORD, urgent: false, interrupt: false },
        { kind: 'sentence', text, urgent: false, interrupt: false },
      ]
    : [{ kind: 'sentence', text, urgent: false, interrupt: false }];
  speech.speakItems(items);
}

/**
 * The calibration the simulated patient's pointer is read through once a sweep of its own ends (CND-62): what it measured,
 * or — a sweep skipped, stopped or timed out — the Default_Range with the neutral it had taken (7.6, 7.10), as the board lands.
 */
function demoFixtureFor(state: CalibrationState): CalibrationFixture {
  if (state.phase === 'done' && state.result !== null) {
    const r = state.result.range;
    return {
      name: 'ghost-sweep',
      description: `The simulated patient's own sweep: ${r.rightDeg.toFixed(1)}° right, ${r.leftDeg.toFixed(1)}° left, ${r.upDeg.toFixed(1)}° up, ${r.downDeg.toFixed(1)}° down.`,
      range: r,
      neutral: state.result.neutral,
    };
  }
  return { ...DEFAULT_RANGE_FIXTURE, neutral: state.neutral ?? DEFAULT_RANGE_FIXTURE.neutral };
}

/** Applies a session step, showing its outcome once when it ends, and keeps the range it measured (7.5, 9.1). */
function applySession(next: CalibrationState): void {
  const wasRunning = calibrationIsRunning(session.phase);
  const nowRunning = calibrationIsRunning(next.phase);
  if (wasRunning && !nowRunning) showOutcome = true;
  session = next;
  if (next.phase === 'done' && next.result !== null) {
    calibratedRange = next.result.range;
    calibratedNeutral = next.result.neutral;
    calibratedNeutralKnown = true;
    calibratedRollPerYaw = next.result.rollPerYawDeg;
  }
  // The simulated patient's pointer is mapped through the sweep the board has just measured on it (CND-62).
  if (ghostSession !== null && (next.phase === 'done' || (wasRunning && !nowRunning))) {
    const measured = demoFixtureFor(next);
    if (measured.range !== demoFixture.range || measured.neutral !== demoFixture.neutral) demoFixture = measured;
    ghostSwept = true;
  }
  if (wasRunning && !nowRunning) restoreYieldedStartOrientation();
}

// ---- Notices (17.3, 17.9) ----

function addNotice(id: NoticeId): void {
  if (!notices.includes(id)) notices = [...notices, id];
}

function removeNotice(id: NoticeId): void {
  notices = notices.filter((n) => n !== id);
}

/**
 * The browser has listed its voices, after the board's first look found none (speech.dom.ts): the notice that was raised
 * too early is taken back, and the voice of the language in use — English, or one chosen in the nurse menu — is looked for
 * again, with its own notice raised or taken back as that look finds. Before this change the first look was the only one: on
 * a load from cache it came before the list, and the handle said "Speech not available" and the strip stayed swollen for
 * the whole session on a browser that had six voices.
 */
function speechVoicesChanged(): void {
  if (!speech.available) return;
  removeNotice('speech-unavailable');
  languageVoiceAvailable = speech.setLanguage?.(language) ?? true;
  if (language !== 'en' && !languageVoiceAvailable) addNotice('language-voice-unavailable');
  else removeNotice('language-voice-unavailable');
}

/** Every camera-refused notice goes at once: a new source is chosen, or the camera is on (what happened to the last ask is old news). */
function clearCameraRefused(): void {
  notices = notices.filter((n) => !isCameraRefusedNotice(n));
}

// ---- The input source: exactly one at a time (5.1) ----

let mouseSource: MouseSource | null = null;
let demoPointer: ((tMs: number) => { sample: PointerSample; absolutePose: HeadPose | null; facePose: HeadPose | null }) | null = null;
// The simulated patient's session (src/board/demo-session.ts; spec candlelight-costume, CND-62): the sweep it is put
// through and the choices it makes. Null for the mouse, a replay and the camera.
let ghostSession: DemoSession | null = null;
// The calibration the simulated patient's pointer is read through: the Default_Range until its own sweep measures it,
// then what the sweep measured, as the board's own pointer has the camera's.
let demoFixture: CalibrationFixture = DEFAULT_RANGE_FIXTURE;
/** The mouse was just taken up: the Re_Arm its switch starts is let go once (startMouse). */
let mouseTakenUp = false;
// When the simulated patient's own sweep begins: a beat after its start card lifts. Null when none is waiting.
let demoSweepAtMs: number | null = null;
// When the simulated patient's sweep was first seen held (too small, or at "Continue calibration?").
let demoHeldSinceMs: number | null = null;
// True once a sweep ran on the simulated patient: its measurement is the demo's, never the live camera's.
let ghostSwept = false;
// The wall clock of the frame being built: the session reads the calibration's thank-you line against it.
let frameNowMs = 0;
let pointerSource: PointerSource | null = start.pointerSource;
let ghostName: string | null = start.ghostName;

// The replay of a simulated patient (?trial=<seed>, spec ghost-trial GT-18). Its code is a separate chunk, loaded by a
// dynamic import() on that link only, so the patient bundle does not carry the face renderer.
type TrialReplayHandle = { draw(nowMs: number): void; stop(): void };
let trialReplay: TrialReplayHandle | null = null;

// The demo mirror (spec candlelight-costume, CND-19, CND-20). Its code is a lazy chunk under src/trial/, reached only by the
// dynamic import() below, so the patient bundle never carries the face renderer (GT-2). It is asked for on a demo link only:
// the demo pointer (each profile is its own simulated patient, by its seed) or a trial replay. It is never asked for in a
// patient session, and it is stopped the moment the camera comes on (CAM-6), whatever the model would otherwise show.
type MirrorHandle = {
  readonly face: DemoFace;
  setSeed(seed: number): void;
  draw(pose: { yawDeg: number; pitchDeg: number; rollDeg: number } | null, nowMs: number): boolean;
  stop(): void;
};
let mirror: MirrorHandle | null = null;
let mirrorSeed: number | null = null;
let mirrorWanted = false;

/** Asks for the mirror on a demo link for the simulated patient `seed`. Loading is lazy; nothing happens on any other session. */
function wantMirror(seed: number): void {
  mirrorWanted = true;
  if (mirror !== null && mirrorSeed === seed) return;
  mirrorSeed = seed;
  if (mirror !== null) {
    mirror.setSeed(seed);
    return;
  }
  void import('./trial/mirror.dom.ts').then((module) => {
    // The nurse may have moved on to the camera or a real session while the chunk loaded.
    if (!mirrorWanted || mirrorSeed === null) return;
    mirror = module.createMirror(boardDom.mirrorSlot, mirrorSeed);
  }).catch(() => {
    mirror = null;   // the chunk did not load: the board is exactly as it was without the mirror
  });
}

/** Puts the mirror away: the camera is on, or the session is no longer a demo. The face renderer's context goes with it. */
function dropMirror(): void {
  mirrorWanted = false;
  mirrorSeed = null;
  mirror?.stop();
  mirror = null;
}

function stopSources(): void {
  clearCameraRefused();              // a new source is chosen: what happened to the last camera ask is old news
  cameraAsk = false;
  mouseSource?.stop();
  mouseSource = null;
  demoPointer = null;
  ghostSession = null;
  trialReplay?.stop();
  trialReplay = null;
  // The mirror belongs to the source that shows a simulated patient (CND-19): it goes when that source goes.
  dropMirror();
}

function startMouse(): void {
  stopSources();
  // One input source at a time (5.1): mouse mode ends the camera session; Start camera brings it back.
  camera?.apply({ kind: 'stop' });
  mouseSource = createMouseSource(boardDom.root, document);
  pointerSource = 'mouse';
  ghostName = null;
  env.hasInput = true;
  // The no-input pause ends with this switch, and Re_Arm (9.6) would then hold every Target until the pointer had rested on
  // REST: a returning head must not select whatever it points at. A mouse someone has just taken up points at nothing, and a
  // visitor who took it straight to OK held it there and nothing happened — "the mouse didn't click on anything" (the owner;
  // the drawer's Mouse mode had it too). So the Re_Arm this switch starts is let go, once. The head keeps it.
  mouseTakenUp = true;
  // A mouse-steered board is a demo session (Spec 1 Req 4.4): the plaque says so on every screen, at 3 AM too
  // (icu-nurse second pass, finding 1).
  skin = stepSkins(skin, { kind: 'demo-on' });
  saveLog(setInputSource(log, 'mouse', Date.now()));
}

function startDemo(name: string): void {
  const profile = getGhostProfile(name);
  if (profile === undefined) {
    addNotice('unknown-demo-pointer');
    return;
  }
  removeNotice('unknown-demo-pointer');
  stopSources();
  // One input source at a time (5.1); a demo session is never a camera session (camera-calibration 12).
  camera?.apply({ kind: 'stop' });
  // The simulated patient runs a session (src/board/demo-session.ts; CND-62): the board's own sweep once its start card
  // has lifted, with the head following the prompts, and then the plan of the Level the nurse set — answers on Level 1,
  // a need and a round of pain on Level 2, a word spelled and spoken on Level 3. It reads the board as it is now, never
  // a clock: the ghost's own time (fatigue, drift, dozing) counts from zero inside it.
  demoFixture = DEFAULT_RANGE_FIXTURE;
  const ghost = createDemoSession(profile, profile.seed, widthUnits, DEFAULT_DWELL_MS, {
    // A sweep that is waiting to begin counts as its rest step: the head holds still through the beat, and does not start
    // on the Level's plan for the second before the prompts come (CND-62).
    calibrationStep: () => (calibrationIsRunning(session.phase) ? session.step : demoSweepAtMs !== null ? 'neutral' : null),
    calibrationHeld: () => session.phase === 'interrupted',
    calibrationThanks: () => session.thanksUntilMs !== null && frameNowMs < session.thanksUntilMs,
    level: () => levelState.level,
    targets: () => lastActiveTargets,
    // The same rule as the card's own lift below (frame): the start card, shown, with a simulated patient steering.
    cardLiftsAlone: () => pointerSource === 'demo' && ghostName !== null && orientationOpen && !orientationYielded && orientationReason === 'start',
    // The board charges nothing now: the head waits at rest for it (Requirement 9.6).
    held: () => engine.pauses.size > 0 || engine.reArming || engine.guardBlocked,
    fixture: () => demoFixture,
    // The nurse drawer open: the patient waits at rest, the face in view (CND-19 as amended).
    nurseAtBoard: () => drawerOpen,
    // The Spelling_Line as it is: on Level 3 a word is read from the line, and what is not the word's beginning is deleted.
    spelling: () => engine.spelling,
    // Where the board holds a head that dropped below its range (spec 2, 9.3): the simulated patient does not aim under it.
    belowRangePitchDeg: () => DEFAULT_RANGE_PITCH_DEG + (TUNED_ENGINE.belowRangeDeg ?? 0),
    // The board's language: a Level 3 patient spells its words (HOLA, not HELLO, in Spanish).
    language: () => language,
    // A simulated nurse asks Level 1's questions, so the answers mean something (taken in the frame below).
    simulatedNurse: () => true,
  });
  ghostSession = ghost;
  demoSweepAtMs = null;
  demoPointer = (tMs) => ghost.frame(tMs);
  pointerSource = 'demo';
  ghostName = name;
  env.hasInput = true;
  // A simulated patient is a demo session (Spec 1 Req 4.4): the plaque names it on every screen (finding 1).
  skin = stepSkins(skin, { kind: 'demo-on' });
  // The mirror shows this simulated patient (CND-19): each profile is its own face, drawn from the profile's seed.
  wantMirror(profile.seed);
  saveLog(setInputSource(log, 'demo', Date.now()));
}

/** Replays a simulated patient's camera pass: the board moves with the tracker's pose from the saved trace. A Demo_Session, never a patient. */
function startTrial(seed: number): void {
  stopSources();
  camera?.apply({ kind: 'stop' });
  pointerSource = 'demo';
  ghostName = null;
  env.hasInput = true;
  // A replay is a Demo_Session too ("A Demo_Session, never a patient"): the plaque names it (finding 1).
  skin = stepSkins(skin, { kind: 'demo-on' });
  saveLog(setInputSource(log, 'demo', Date.now()));
  void import('./trial/replay.dom.ts').then(async (module) => {
    const replay = await module.loadReplay(seed, boardDom.previewVideoSlot);
    if (pointerSource !== 'demo' || ghostName !== null) { replay.stop(); return; }   // the nurse chose another input meanwhile
    trialReplay = replay;
    // A replay runs no sweep (CND-62), and its face is the replay's own, drawn from the trace: there is no face pose here.
    demoPointer = (tMs) => ({ ...replay.pointer(tMs), absolutePose: null, facePose: null });
  });
}

if (pointerSource === 'mouse') startMouse();
else if (pointerSource === 'demo' && ghostName !== null) startDemo(ghostName);
else if (pointerSource === 'demo' && start.trialSeed !== null) startTrial(start.trialSeed);

// ---- Nurse actions (Requirement 17; 2.6; 12; 16; 18) ----

function nurseAction(action: NurseAction): void {
  const t = Date.now();
  switch (action.kind) {
    case 'drawer-toggle':
      drawerOpen = !drawerOpen;
      if (!drawerOpen) clearLogArmed = false;
      return;
    case 'drawer-close':
      // Only closes (the Close control, Escape, a click outside the drawer): on a closed drawer it is nothing.
      drawerOpen = false;
      clearLogArmed = false;
      return;
    case 'drawer-tab':
      drawerTab = action.tab;
      if (drawerTab !== 'log') clearLogArmed = false;
      return;
    case 'level': {
      levelState.level = action.level;
      engine = changeLevel(levelState, action.level).engine;
      page = 1;   // a Level change shows Level 2's first page, with none remembered (task 5.1 decision)
      showOutcome = false;   // acting on the recommendation dismisses it until the next session (8.4)
      saveLog(record(log, { tMs: t, kind: 'level', about: String(action.level) }), t);
      return;
    }
    case 'mouse-mode':
      startMouse();
      return;
    case 'demo-pointer':
      startDemo(action.profile);
      return;
    case 'pause-for-care':
      env.pausedForCare = true;
      env.careEndsAtMs = t + CARE_MS;
      careEndLogged = false;
      // Nurse item 10: Pause for care closes active Pain_Flow and Ask_Session cleanly.
      painState = null;
      askSession = null;
      // No camera retry runs while care holds (15.3); a scheduled one resumes with its wait when care ends.
      camera?.apply({ kind: 'care-on', nowMs: t });
      saveLog(record(log, { tMs: t, kind: 'care-on', about: 'nurse' }), t);
      return;
    case 'resume':
      env.pausedForCare = false;
      env.careEndsAtMs = null;
      camera?.apply({ kind: 'care-off', nowMs: t });
      if (!careEndLogged) saveLog(record(log, { tMs: t, kind: 'care-off', about: 'resume' }), t);
      careEndLogged = true;
      return;
    case 'acknowledge': {
      // Acknowledge ends every Alert; the chime stops within 200 ms (11.9) and each end is logged (11.10).
      const result = acknowledge(engine, t);
      engine = result.state;
      for (const event of result.events) saveLog(recordEngineEvent(log, event), t);
      chime.stop(t);
      return;
    }
    case 'test-sound':
      chime.playTestSound(t);
      saveLog(record(log, { tMs: t, kind: 'test-sound', about: 'chime' }), t);
      addNotice('test-sound-hint');
      return;
    case 'clear-notice': {
      const result = clearNotice(engine, action.index, t);
      engine = result.state;
      for (const event of result.events) saveLog(recordEngineEvent(log, event), t);
      return;
    }
    // ---- The camera and the calibration (spec camera-calibration; Requirements 2, 4, 6, 7, 15) ----
    case 'start-camera':
      // The nurse's press is the only thing that requests a camera (2.1, CAM-1). Blocker 3: yield start Orientation_Card
      // while the nurse sets up the camera. The camera takes the pointer's place, as it does from the card (icu-nurse review
      // of the one-skin board, finding 2: the drawer's press left a chosen pointer steering over the live camera).
      startVisitorCamera(false);
      return;
    case 'demo-camera':
      // The card's or the pause panel's own Start camera: the visitor asks for the camera (2.1, CAM-1), it takes the pointer's
      // place, and the calibration starts by itself when the camera comes on.
      startVisitorCamera(true);
      return;
    case 'stop-camera':
      camera?.apply({ kind: 'stop' });
      adjustPreview = false;   // no camera, no preview (6.1)
      restoreYieldedStartOrientation();
      return;
    case 'choose-camera': {
      // 4.1: the video inputs by label, where the browser gives labels after permission. The list lands on the
      // next frames; the drawer shows it as soon as it is there.
      void listCameras().then((devices) => {
        deviceList = devices;
      });
      return;
    }
    case 'camera-device':
      // 4.2: the pick restarts the camera with that device and is remembered for the next session. A device that
      // is gone by then fails into the no-camera state's message (4.3).
      rememberCameraDevice(action.deviceId);
      buildCamera(action.deviceId);
      camera?.apply({ kind: 'request' });
      return;
    case 'adjust-camera':
      // 6.1: the preview opens only while the nurse presses Adjust camera; the same control closes it (6.5).
      adjustPreview = !adjustPreview;
      if (adjustPreview) yieldStartOrientationForSetup();
      else restoreYieldedStartOrientation();
      return;
    case 'calibrate':
    case 'recalibrate':
      // 7.1, 7.7: one press starts the session; the recommendation of a previous one goes away.
      yieldStartOrientationForSetup();
      applySession(stepCalibration(session, { kind: 'start', nowMs: t }));
      showOutcome = false;
      return;
    case 'skip-calibration':
      // 7.6: one click lands on the Default_Range and Level 1, and the plain line says what that means.
      applySession(stepCalibration(session, { kind: 'stop', nowMs: t }));
      showOutcome = true;
      landOnDefaultRange();
      restoreYieldedStartOrientation();
      return;
    case 'stop-calibration':
      // 7.10: the same landing as Skip, with the preview closed (the session's phase is no longer running).
      applySession(stepCalibration(session, { kind: 'stop', nowMs: t }));
      showOutcome = true;
      landOnDefaultRange();
      restoreYieldedStartOrientation();
      return;
    case 'continue-calibration':
      applySession(stepCalibration(session, { kind: 'continue', nowMs: t }));
      return;
    case 'repeat-step':
      applySession(stepCalibration(session, { kind: 'repeat', nowMs: t }));
      return;
    case 'go-on':
      applySession(stepCalibration(session, { kind: 'go-on', nowMs: t }));
      return;
    // ---- Spec 3 clinical flows (pain-ask-orientation-log; Requirements 1 to 6) ----
    case 'pain-recheck':
      orientationOpen = false;
      orientationYielded = false;
      syncOrientationSkin();
      askSession = null;
      // A prior sentence on the strip must not ride into the re-check: its swollen band covers NOT SURE and NOT NOW for
      // its whole hold, and permanently where speech is missing (13.9), leaving a pain step with no way out (PAIN-2;
      // icu-nurse second pass, finding 2). The patient-started flow already clears it; so does this one.
      strip = EMPTY_STRIP;
      painState = startPain('recheck');
      drawerOpen = false;
      clearLogArmed = false;
      engine = levelChanged(engine);
      return;
    case 'close-pain':
      painState = null;
      engine = levelChanged(engine);
      return;
    case 'show-orientation':
      painState = null;
      askSession = null;
      orientationOpen = true;
      orientationReason = 'reorient';
      orientationYielded = false;
      adjustPreview = false;   // CAM-6: never show live preview on the Orientation_Card
      syncOrientationSkin();
      drawerOpen = false;
      clearLogArmed = false;
      engine = levelChanged(engine);
      saveLog(record(log, { tMs: t, kind: 'orientation', about: 'nurse' }), t);
      return;
    case 'close-orientation':
      orientationOpen = false;
      orientationYielded = false;
      syncOrientationSkin();
      drawerOpen = false;
      clearLogArmed = false;
      engine = levelChanged(engine);
      saveLog(record(log, { tMs: t, kind: 'orientation', about: 'closed-by-nurse' }), t);
      return;
    case 'orientation-place':
      orientationPlace = action.place;
      return;
    case 'ask-preset': {
      askCounter += 1;
      orientationOpen = false;
      orientationYielded = false;
      syncOrientationSkin();
      painState = null;
      strip = EMPTY_STRIP;
      askSession = createPresetAskSession(askCounter, action.presetId, t);
      drawerOpen = false;
      clearLogArmed = false;
      engine = levelChanged(engine);
      saveLog(record(log, { tMs: t, kind: 'ask-question', about: askSession.question }), t);
      return;
    }
    case 'ask-custom': {
      askCounter += 1;
      const nextAsk = createAskSession(askCounter, action.question, action.choices, t);
      if (nextAsk === null) return;
      orientationOpen = false;
      orientationYielded = false;
      syncOrientationSkin();
      painState = null;
      strip = EMPTY_STRIP;
      askSession = nextAsk;
      drawerOpen = false;
      clearLogArmed = false;
      engine = levelChanged(engine);
      saveLog(record(log, { tMs: t, kind: 'ask-question', about: nextAsk.question }), t);
      return;
    }
    case 'close-ask':
      askSession = null;
      engine = levelChanged(engine);
      return;
    case 'print-handover': {
      const report = formatHandover(pruneExpired(log, t), utcOffsetMin);
      boardDom.printHandover(report, clockText(t, utcOffsetMin));
      return;
    }
    case 'clear-log':
      if (!clearLogArmed) {
        clearLogArmed = true;
        return;
      }
      logStore.clear();
      log = { entries: [], source: log.source };
      clearLogArmed = false;
      removeNotice('prior-log-present');
      return;
    // ---- Spec 4: Night mode, Languages, and on-demand bilingual spelled text (NGT-1..4, LNG-1..2) ----
    case 'night-mode': {
      if (engine.alerts.length > 0) return;
      // Nurse item 11: close any open Confirm_Offer as not confirmed before sleeping (SAF-2).
      if (engine.confirm !== null) {
        saveLog(record(log, { tMs: t, kind: 'not-confirmed', about: engine.confirm.urgent }), t);
        engine = { ...engine, confirm: null };
      }
      painState = null;
      askSession = null;
      orientationOpen = false;
      orientationYielded = false;
      adjustPreview = false;
      skin = stepSkins(skin, { kind: 'night-start' });
      const hasLiveCamera = cameraState === 'on' && pointerSource === null;
      nightState = stepNight(nightState, { kind: 'request-night', nowMs: t, hasLiveCamera, alertActive: false });
      drawerOpen = false;
      clearLogArmed = false;
      engine = levelChanged(engine);
      if (nightState.phase === 'asleep') {
        saveLog(record(log, { tMs: t, kind: 'skin', about: 'night-on' }), t);
      }
      return;
    }
    case 'wake-board':
      wakeFromNight(t, 'nurse');
      return;
    case 'keep-awake':
      nightState = stepNight(nightState, { kind: 'keep-awake' });
      skin = stepSkins(skin, { kind: 'night-end' });
      return;
    case 'language': {
      language = action.lang;
      const hasVoice = speech.setLanguage?.(action.lang) ?? true;
      languageVoiceAvailable = hasVoice;
      if (action.lang !== 'en' && !hasVoice) addNotice('language-voice-unavailable');
      else removeNotice('language-voice-unavailable');
      return;
    }
    case 'translate-spelled': {
      // Blocker 8 & item 15: nurse explicitly asks to translate spelled free text; original stays untouched.
      const sourceText = lastSpelledText;
      if (sourceText === null || sourceText.length === 0) return;
      void requestSuggestions({ kind: 'translate', text: sourceText, lang: language, targetLang: 'en' }).then((res) => {
        if (res.translatedText !== null) {
          const now = Date.now();
          const bilingual = formatBilingualFreeText(sourceText, res.translatedText);
          strip = showSentence(bilingual, now);
          saveLog(record(log, { tMs: now, kind: 'spelled', about: `${sourceText} | Translation: ${res.translatedText}` }), now);
        }
      });
      return;
    }
  }
}

/**
 * A simulated patient is already oriented and never presses OK (the owner's decision, the judge's first
 * screen): once its face has been seen on the wake-up card, the card lifts by itself, where a real patient's waits for OK
 * or the nurse. The log says it was the demo's doing: never the patient's OK, never the nurse's click.
 */
function liftDemoCard(tMs: number): void {
  orientationOpen = false;
  orientationYielded = false;
  syncOrientationSkin();
  engine = levelChanged(engine);
  saveLog(record(log, { tMs, kind: 'orientation', about: 'closed-by-demo' }), tMs);
}

/** Wakes from Night_Mode directly onto the Orientation_Card with CALL/CAN'T BREATHE immediately chargeable (blocker 2, NGT-3, SKN-5). */
function wakeFromNight(tMs: number, by: 'wake-target' | 'nurse' | 'camera-lost'): void {
  nightState = stepNight(nightState, by === 'camera-lost' ? { kind: 'camera-lost' } : { kind: 'wake' });
  skin = stepSkins(skin, { kind: 'night-end' });
  if (by !== 'camera-lost') {
    orientationOpen = true;
    orientationReason = 'reorient';
    orientationYielded = false;
    syncOrientationSkin();
  }
  drawerOpen = false;
  clearLogArmed = false;
  // Clear Re_Arm so a waking patient can reach CALL / CAN'T BREATHE immediately without returning to REST (blocker 2).
  engine = { ...levelChanged(engine), reArming: false };
  saveLog(record(log, { tMs, kind: 'skin', about: `night-off:${by}` }), tMs);
}

// ---- The frame loop ----

const NURSE_PROFILES = GHOST_PROFILES.map((p) => ({ name: p.name, description: p.description }));

/** True for CALL and CAN'T BREATHE: they open a Confirm_Offer and must say nothing until it is confirmed (13.2). */
function isUrgentSelection(id: string): boolean {
  return id === 'call' || id === 'cant-breathe';
}

function frame(tMs: number): void {
  frameNowMs = tMs;
  // The care pause ends by itself at the resume time (18.3); the end is logged as by-itself, once (18.6).
  if (env.pausedForCare && env.careEndsAtMs !== null && tMs >= env.careEndsAtMs) {
    env.pausedForCare = false;
    env.careEndsAtMs = null;
    if (!careEndLogged) {
      saveLog(record(log, { tMs, kind: 'care-off', about: 'by-itself' }), tMs);
      careEndLogged = true;
    }
  }
  env.narrowScreen = isNarrowScreen(widthUnits);
  // Exactly one input source at a time (5.1): the camera is the source while it is on and no pointer is chosen.
  env.hasInput = mouseSource !== null || demoPointer !== null || (camera !== null && cameraState === 'on');

  // The camera and the tracker: one poll per frame; the machine's retries carry their own timer. With the camera
  // off or lost the tracker simply sees no new frames, and the session pauses as Face_Out_Of_View (15.5).
  if (faceTracker !== null && cameraState === 'on') faceTracker.poll(tMs);
  trialReplay?.draw(tMs);   // the drawn face in the preview slot, 30 frames a second at most, paused while the tab is hidden

  // The calibration session measures whatever the tracker sees this frame (7.2); it feeds only while it runs.
  if (faceTracker !== null && calibrationIsRunning(session.phase)) {
    applySession(stepCalibration(session, { kind: 'pose', nowMs: tMs, pose: faceTracker.state.pose }));
  }

  // The simulated patient's own sweep (CND-62). It starts by itself once the start card has lifted — nobody presses Calibrate
  // for a simulated patient — a beat later, so the Board is seen first; and what only the nurse would answer from the
  // drawer, a step too small to steer or a sweep held at "Continue calibration?", the demo answers after a moment, as a
  // nurse would, or the judge would be left at a question with nobody to click it.
  const demoCardLifted = pointerSource === 'demo' && ghostName !== null && !orientationOpen && nightState.phase === 'awake';
  if (ghostSession !== null && demoSweepAtMs === null && demoCardLifted && session.phase === 'idle') {
    demoSweepAtMs = tMs + DEMO_SWEEP_DELAY_MS;
  }
  if (demoSweepAtMs !== null && tMs >= demoSweepAtMs) {
    demoSweepAtMs = null;
    applySession(stepCalibration(session, { kind: 'start', nowMs: tMs }));
    showOutcome = false;
  }
  if (ghostSession !== null && (session.phase === 'too-small' || session.phase === 'interrupted')) {
    demoHeldSinceMs ??= tMs;
    if (tMs - demoHeldSinceMs >= DEMO_HELD_ANSWER_MS) {
      applySession(stepCalibration(session, { kind: session.phase === 'too-small' ? 'go-on' : 'continue', nowMs: tMs }));
      demoHeldSinceMs = null;
    }
  } else {
    demoHeldSinceMs = null;
  }

  // One Pointer_Sample from the one input source; with none on, the engine holds its no-input pause (5.12).
  let sample: PointerSample;
  let pointerPosition: { x: number; y: number } | null = null;
  if (mouseSource !== null) {
    sample = mouseSource.sample(tMs);
    // The pointer is drawn in Mouse_Mode too: without it the Charge_Ring fills on a target with nothing visibly
    // pointing at it, which is confusing during setup and in demos (16.5 draws one aiming point in every input mode).
    pointerPosition = sample.position;
  } else if (demoPointer !== null) {
    const demo = demoPointer(tMs);
    // The simulated nurse's question (demo-session.ts, Level 1), asked as the drawer's preset or pain re-check asks it.
    const nurseCue = ghostSession?.takeNurseCue() ?? null;
    if (nurseCue !== null) nurseAction(nurseCue.kind === 'ask' ? { kind: 'ask-preset', presetId: nurseCue.preset } : { kind: 'pain-recheck' });
    sample = demo.sample;
    pointerPosition = sample.position;
    // The face's window draws the head the planchette is steering by (CND-19, CND-76): the pose that maps to where the
    // planchette lies this frame, so the two move together — before this change the face was drawn at the sample's own pose and
    // led the planchette by the smoothing's lag. A null pose is the face out of view, and the glass clouds over.
    mirror?.draw(demo.facePose, tMs);
    // The simulated patient's sweep measures the head that steers (7.2): the pose as a tracker would report it (CND-62).
    if (ghostSession !== null && calibrationIsRunning(session.phase)) {
      applySession(stepCalibration(session, { kind: 'pose', nowMs: tMs, pose: demo.absolutePose }));
    }
  } else if (faceTracker !== null && cameraState === 'on') {
    // The camera pointer (pointer/camera-pointer.ts): the pose relative to the Calibrated_Neutral (9.1), the slow neutral estimate taken
    // off, the calibrated range, and the smoothing, the same pipeline the simulations and the ghost trial run (GT-7a). The sample
    // carries the pose relative to the neutral, so the doze and roll rules read from where the head rests.
    sample = currentCameraPointer().sample(faceTracker.state, tMs, widthUnits);
    pointerPosition = sample.position;
  } else {
    sample = { tMs, position: null, pose: null, source: 'mouse' };
  }

  // The camera notices (3.5, 6.4, 18.3), deduplicated by the notice list itself. "The camera stopped" is true only of a
  // camera that ran: a request the browser refused is the refused ask's own notice (camera-refused-*), and saying both
  // duplicates the fix at the handle and in the drawer (finding 3).
  if (camera !== null && camera.machine.nurseStarted && camera.machine.grantedOnce
    && CAMERA_STATES_WITHOUT_CALL.includes(cameraState)) {
    addNotice('camera-stopped');
  } else {
    removeNotice('camera-stopped');
  }
  const trackingOn = cameraState === 'on' && faceTracker !== null;
  const age = trackingOn ? faceTracker?.poseAge() ?? null : null;
  const trackingValid = trackingOn && faceTracker?.loaded !== false && (age === null || age <= 500) && faceTracker?.state.pose !== null;
  if (trackingOn && (faceTracker?.loaded === false || (age !== null && age > 500))) addNotice('tracking-weak');
  else removeNotice('tracking-weak');
  const interval = faceTracker?.state.frameIntervalMs ?? null;
  if (trackingOn && interval !== null && 1000 / interval < 15) addNotice('camera-slow');
  else removeNotice('camera-slow');

  // NGT-4: step the 2 s pre-flight brightness check; blocker 1: wake if patient camera session loses camera during sleep.
  if (nightState.phase === 'checking') {
    const prevPhase = nightState.phase;
    nightState = stepNight(nightState, { kind: 'tick', nowMs: tMs, trackingValid });
    if (prevPhase === 'checking' && nightState.phase === 'asleep') {
      saveLog(record(log, { tMs, kind: 'skin', about: 'night-on' }), tMs);
    } else if (prevPhase === 'checking' && nightState.phase === 'check-failed') {
      skin = stepSkins(skin, { kind: 'night-end' });
      drawerOpen = true;
    }
  } else if (
    nightState.phase === 'asleep'
    && camera !== null
    && camera.machine.grantedOnce
    && pointerSource === null
    && CAMERA_STATES_WITHOUT_CALL.includes(cameraState)
  ) {
    wakeFromNight(tMs, 'camera-lost');
  }

  // Instant local Level 3 completions (AI-1, AI-2, blocker 10: zero flicker, never swapped by late network reply).
  const completions = levelState.level === 3 && engine.spelling.length > 0 && painState === null && askSession === null && !orientationOpen
    ? predictCompletions(engine.spelling, language, 2)
    : [];

  // When the Orientation_Card leaves the screen, the pointer is resting on OK, which is where NO is on the Board: the
  // Target under it waits until the pointer has left (ScreenInput.arrivalHold, src/board/model.ts).
  const orientationShown = orientationOpen && !orientationYielded;
  if (orientationWasShown && !orientationShown) {
    // The frame the card leaves: the hold is set here and not judged against lastActiveTargets, which on this frame are
    // still the card's Targets. Judged there, a hold on any other spot — the nurse's control, over a letter on Level 3 —
    // found no Target under it and dropped at once, and the letter charged (found in QA: a stray "G"). From the next
    // frame the Targets are the Board's, and the hold holds until the pointer leaves.
    arrivalHold = pointerPosition;
  } else {
    if (!orientationWasShown && orientationShown) arrivalHold = null;
    arrivalHold = nextArrivalHold(arrivalHold, pointerPosition, lastActiveTargets);
  }
  orientationWasShown = orientationShown;

  // The simulated patient's wake-up card lifts by itself once its face has been seen (src/board/demo-card.ts). Only the
  // start card, and only with a simulated patient: a replay (?trial=) keeps its card as any session does.
  const demoCardShown = pointerSource === 'demo' && ghostName !== null && orientationShown && orientationReason === 'start';
  // The card holds while the face is still being made ready: the face's shaders compile for seconds on a real
  // GPU, and the card is the judge's first screen. It does not hold longer than DEMO_FACE_WAIT_MS for a face that never comes.
  const demoFace: DemoFace = mirror === null ? (mirrorWanted ? 'pending' : 'none') : mirror.face;
  const demoCardUp = demoCardShown && demoFace !== 'pending';
  if (demoCardStopsWaiting(demoFaceSince, tMs)) liftDemoCard(tMs);
  demoFaceSince = nextDemoFaceWait(demoFaceSince, demoCardShown && demoFace === 'pending', tMs);
  if (demoCardLifts(demoCardSince, demoCardUp, tMs)) liftDemoCard(tMs);
  demoCardSince = nextDemoCardSince(demoCardSince, demoCardUp, tMs);

  const nurse: NurseInput = { drawerOpen, notices, pointerSource, profiles: NURSE_PROFILES, devices: deviceList };
  // The nurse drawer open with the camera on keeps the patient's face on screen (Requirement 6.1 as amended; the
  // owner: the face went when the nurse menu was opened, "exactly" as with a real camera). It is the live preview, at its
  // own place, and it closes with the drawer — unless an adjustment or a running session asked for it, which keeps its own reason.
  const liveAsked = adjustPreview || calibrationIsRunning(session.phase);
  const drawerPreview = trialReplay === null && drawerOpen && cameraState === 'on' && !liveAsked;
  const screenInput: ScreenInput = {
    engine,
    env,
    level: levelState.level,
    page,
    widthUnits,
    skin,
    tMs,
    utcOffsetMin,
    speechAvailable: speech.available && languageVoiceAvailable,
    strip,
    pauseMessage,
    selectionCue,
    nurse,
    // The camera on the screen. A page with no camera module at all has none — except while a simulated patient is put
    // through its sweep (CND-62): then the board needs the session's view, its prompts and its hold on selection, as it
    // would with a camera.
    camera: camera === null && ghostSession === null ? undefined : {
      state: cameraState,
      patientSession: camera?.machine.grantedOnce === true && pointerSource === null,
      // While a simulated patient steers, the live preview is never asked for: its face is the mirror's, in the mirror's
      // own place (model.ts), and the preview slot has no picture to hold.
      previewShown: trialReplay !== null
        || (camera !== null && ghostSession === null && (liveAsked || drawerPreview)),
      drawerPreview,
      session,
      showOutcome,
    },
    clinical: {
      pain: painState,
      ask: askSession,
      orientationOpen: orientationOpen && !orientationYielded,
      orientationPlace,
      drawerTab,
      clearLogArmed,
      logEntries: log.entries,
      nightPhase: nightState.phase,
      language,
      completions,
      lastSpelledText,
    },
    // Spec candlelight-costume: the living pieces' inputs. A calibration running in Candlelight is a recalibration or an
    // Adjust by construction: the first wake and setup are always Ward (SKN-1, SKN-2), so the mist never shows there.
    costume: {
      speaking,
      calibration: calibrationIsRunning(session.phase)
        ? { session, recalibrating: true }
        : null,
      inked,
    },
    // The demo mirror (CND-19): the seed of the simulated patient on the demo link; the model decides when it may show.
    mirrorSeed,
    arrivalHold,
  };
  let screen = buildScreen(screenInput);
  // A Target that is new under the pointer since the previous frame — a step of the pain flow, the next question of an Ask
  // session, a page, a Level, a suggestion tile, a Target a leaving sentence or the drawer uncovers — waits like the card's
  // NO, until the pointer has left it (Requirement 7.13; arrivedHold in src/board/model.ts). The engine holds only the
  // Target it just selected, and a mouse resting on "7" said "It's in my back. It feels aching." with no movement
  //. The screen is built once more with the hold, so nothing charges on the frame the Target appears.
  const arrived = arrivedHold(pointerPosition, lastActiveTargets, screen.activeTargets);
  if (arrived !== null) {
    arrivalHold = arrived;
    screen = buildScreen({ ...screenInput, arrivalHold });
  }
  pauseMessage = screen.pauseMessage;
  lastActiveTargets = screen.activeTargets;

  const result = engineStep(engine, sample, screen.activeTargets, {
    dwellMs: nightState.phase === 'asleep' ? NIGHT_WAKE_DWELL_MS : DEFAULT_DWELL_MS,
    restZone: restZone(widthUnits),
    ...TUNED_ENGINE,
  }, env);
  engine = result.state;
  // The Re_Arm a switch to the mouse started is let go (startMouse). Only that one: once every pause is over.
  if (mouseTakenUp && engine.pauses.size === 0) {
    mouseTakenUp = false;
    if (engine.reArming && mouseSource !== null) engine = { ...engine, reArming: false };
  }

  for (const event of result.events) {
    handleEngineEvent(event, tMs, completions);
  }
  inked = inkedTo(engine.spelling, inked, tMs);

  // The chime schedules ahead on the AudioContext clock, so the repeat holds in a hidden tab (11.14).
  chime.schedule(tMs);
  boardDom.setChimeState(engine.alerts.length > 0 ? 'playing' : 'stopped');
  boardDom.render(screen, pointerPosition);
}

function handleEngineEvent(
  event: ReturnType<typeof engineStep>['events'][number],
  tMs: number,
  completions: readonly string[],
): void {
  // 7.9: an urgent Selection or a camera Pause holds a running session at "Continue calibration?" — one click to
  // resume, never a self-resume. As amended, a Head_Held_Rolled pause does not, nor does a Head_Below_Range
  // pause on the DOWN step, which measures that very reach (interruptsCalibration).
  if (calibrationIsRunning(session.phase) && interruptsCalibration(event, session.step)) {
    applySession(stepCalibration(session, { kind: 'interrupt', nowMs: tMs }));
  }
  // The simulated patient's session learns that the Target under its head was selected (CND-62).
  if (event.kind === 'selection' && ghostSession !== null) ghostSession.note(event.id);

  // Spec 3 & 4 mode selections intercept speech/log so WAKE, completions, PAIN, Ask, and Orientation behave cleanly.
  if (event.kind === 'selection') {
    if (event.id === 'wake') {
      wakeFromNight(tMs, 'wake-target');
      return;
    }
    if (event.id.startsWith('suggest-')) {
      const idx = Number(event.id.slice(8));
      const word = completions[idx];
      if (word !== undefined) {
        const before = engine.spelling;
        const after = applyCompletion(before, word);
        // AI-2, SAF-6: inserting a completion updates Spelling_Line ONLY, never speaks automatically.
        lastCompletionUndo = { before, after };
        engine = { ...levelChanged(engine), spelling: after };
      }
      return;
    }
    if (event.id === 'delete' && lastCompletionUndo !== null && engine.spelling === lastCompletionUndo.after.slice(0, -1)) {
      // Nurse item 10: one DELETE right after inserting a completion undoes the entire inserted word.
      engine = { ...engine, spelling: lastCompletionUndo.before };
      lastCompletionUndo = null;
      return;
    }
    if (event.id !== 'delete') lastCompletionUndo = null;

    if (event.id === 'orientation-ok') {
      orientationOpen = false;
      orientationYielded = false;
      syncOrientationSkin();
      engine = levelChanged(engine);
      saveLog(record(log, { tMs, kind: 'orientation', about: 'ok' }), tMs);
      return;
    }
    if (event.id === 'where-am-i' || event.id === 'what-day') {
      selectionCue = { id: event.id, tMs };
      const pack = localePack(language);
      const localSpoken = event.id === 'where-am-i' ? pack.orientationTriggerSentences.whereAmI : pack.orientationTriggerSentences.whatDay;
      const enSpoken = event.id === 'where-am-i' ? ORIENTATION_TRIGGER_SENTENCES.whereAmI : ORIENTATION_TRIGGER_SENTENCES.whatDay;
      speakPatientSentence(localSpoken);
      strip = showSentence(bilingualFixedSentence(localSpoken, enSpoken, language), tMs);
      painState = null;
      askSession = null;
      orientationOpen = true;
      orientationReason = 'reorient';
      orientationYielded = false;
      adjustPreview = false;   // CAM-6
      syncOrientationSkin();
      engine = levelChanged(engine);
      saveLog(record(log, { tMs, kind: 'orientation', about: event.id }), tMs);
      return;
    }
    if (event.id === 'pain' && painState === null) {
      painState = startPain('patient');
      // The flow starts with a clear strip: a sentence still showing keeps the strip swollen, and swollen it covers NOT SURE
      // and NOT NOW — for good without speech — so the patient could not leave the flow (nurse review).
      strip = EMPTY_STRIP;
      engine = levelChanged(engine);
      return;
    }
    if (painState !== null && isPainTargetId(event.id)) {
      const step = stepPainSelection(painState, event.id);
      painState = step.state;
      engine = levelChanged(engine);
      if (step.effect.kind === 'speak-and-log') {
        const pack = localePack(language);
        let spoken = step.effect.spokenText;
        let display = step.effect.stripText;
        if (language !== 'en') {
          if (step.effect.logKind === 'pain-kind') {
            spoken = pack.painKindSentences[step.effect.logAbout as keyof typeof pack.painKindSentences] ?? spoken;
          } else {
            spoken = pack.painSentence(
              painState?.amount ?? (step.effect.logAbout.startsWith('0/') ? 0 : null),
              painState?.location ?? null,
            );
          }
          display = bilingualFixedSentence(spoken, step.effect.stripText, language);
        }
        speakPatientSentence(spoken);
        strip = showSentence(display, tMs);
        saveLog(record(log, { tMs, kind: step.effect.logKind, about: step.effect.logAbout }), tMs);
      } else if (step.effect.kind === 'log-unanswered') {
        saveLog(record(log, { tMs, kind: step.effect.logKind, about: step.effect.logAbout }), tMs);
      }
      return;
    }
    if (askSession !== null && isAskChoiceTargetId(event.id)) {
      const answered = answerAskSession(askSession, event.id);
      if (answered !== null) {
        speakPatientSentence(answered.spokenText);
        strip = showSentence(answered.stripText, tMs);
        saveLog(record(log, { tMs, kind: 'ask-answer', about: answered.choiceLabel }), tMs);
        askSession = null;
        engine = levelChanged(engine);
      }
      return;
    }
  }

  saveLog(recordEngineEvent(log, event), tMs);

  // Speech (13.1 to 13.4, 13.7, 13.12): localized spoken sentence when lang !== 'en' (LNG-1).
  if (language !== 'en' && event.kind === 'selection' && !isUrgentSelection(event.id) && isSpokenTargetId(event.id)) {
    speakPatientSentence(sentenceFor(event.id, language));
  } else if (language !== 'en' && event.kind === 'speak' && isTargetId(event.textKey) && isSpokenTargetId(event.textKey)) {
    speakPatientSentence(sentenceFor(event.textKey, language));
  } else {
    speechQueue = enqueueSpeech(speechQueue, speechItemsForEvent(event, pointerSource !== null));
    const items: SpeechItem[] = [];
    for (;;) {
      const taken = takeSpeech(speechQueue);
      if (taken.item === null) break;
      items.push(taken.item);
      speechQueue = taken.rest;
    }
    if (items.length > 0) speech.speakItems(items);
  }

  // The chime: started at the Alert's start time, so its first note is due within 1 s (11.3) and the 6 s repeat
  // holds on the AudioContext clock (11.14). schedule() below picks the notes up on the next frames.
  if (event.kind === 'alert-start') {
    painState = null;
    askSession = null;
    orientationOpen = false;
    orientationYielded = false;
    nightState = stepNight(nightState, { kind: 'alert-start' });
    skin = stepSkins(skin, { kind: 'alert-start' });
    chime.startAlert(event.tMs, tMs);
  }
  if (event.kind === 'alert-ack' && engine.alerts.length === 0) {
    skin = stepSkins(skin, { kind: 'alert-end' });
  }

  // The Message_Strip, the page switches and the selection cue (13.1 to 13.3, 2.3, 7.9, blocker 4).
  if (event.kind === 'selection') {
    selectionCue = { id: event.id, tMs };
    if (event.id === 'more' || event.id === 'back') {
      // A page switch acts in one selection and resets the Charge, like a Level change (2.3, 2.7).
      page = event.id === 'more' ? 2 : 1;
      engine = levelChanged(engine);
      strip = showSentence(PAGE_TURN_CUES[event.id], tMs);
      return;
    }
    // An Urgent_Target's sentence shows only after its Confirm_Target is chosen (13.2): selecting CALL opens the
    // offer and says nothing, so the strip must say nothing either. The sentence arrives with the `speak` event.
    if (isUrgentSelection(event.id)) return;
    if (isSpokenTargetId(event.id)) {
      const enText = sentence(event.id);
      const localText = sentenceFor(event.id, language);
      strip = showSentence(bilingualFixedSentence(localText, enText, language), tMs);
    }
    return;
  }
  if (event.kind === 'speak') {
    if (isTargetId(event.textKey)) {
      if (isSpokenTargetId(event.textKey)) {
        const enText = sentence(event.textKey);
        const localText = sentenceFor(event.textKey, language);
        strip = showSentence(bilingualFixedSentence(localText, enText, language), tMs);
      }
    } else if (event.textKey.length > 0) {
      lastSpelledText = event.textKey;
      strip = showSentence(event.textKey, tMs);   // spelled text, exactly as spelled (13.3, 14.6)
    }
  }
}

