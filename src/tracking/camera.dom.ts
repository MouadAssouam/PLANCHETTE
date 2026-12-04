// The camera state machine's browser adapter (task 11; Requirements 2, 3, 15; CAM-1 to CAM-3).
// The only module that touches navigator.mediaDevices: it runs the pure machine in camera-states.ts and carries out
// its outputs, so the whole camera flow keeps its Node-tested rules (Property C1) and the browser part stays thin.
//
//   - A `request` output (the nurse's Start camera press, or a retry the machine scheduled) calls getUserMedia with
//     Requirement 2.4's constraints (640x480, facingMode user, no audio).
//   - A granted call attaches the stream to the video element this adapter exposes (landmarker.dom.ts reads the
//     frames from it), hooks the video track's `ended` event, and feeds `granted` back to the machine.
//   - A failure is mapped to the machine's inputs by name, exactly as Requirement 3.1 lists them; a failure this
//     table does not name reads as `lost` (10.4: the error's state name, never its details).
//   - A `retry` output is driven by the machine's own schedule: this adapter keeps one timer for nextRetryAtMs,
//     cancelled whenever the machine holds none (denied, off, care), so a suspended retry resumes with the wait it
//     had left (15.3) and Stop camera clears the schedule (15.2).
//
// Every state change is reported once through onStateChange(previous, next), for the log (15's blocker 6: the `on`
// transition after a failure shows "Camera on" the instant the track returns). Browser objects arrive as arguments
// (mediaDevices, video, timers, clock), so a fake can drive this adapter without a browser; the end-to-end set is
// its correctness proof (task 16).

import {
  cameraRetries,
  initialCameraMachine,
  stepCamera,
  type CameraInput,
  type CameraMachine,
} from './camera-states.ts';
import type { CameraState } from '../copy/index.ts';

/** The part of a MediaStreamTrack this adapter uses: its `ended` event and stopping it. */
export type MediaTrackLike = {
  addEventListener(type: 'ended', listener: () => void): unknown;
  removeEventListener(type: 'ended', listener: () => void): unknown;
  stop(): void;
};

/** The part of a MediaStream this adapter uses. */
export type MediaStreamLike = {
  getVideoTracks(): readonly MediaTrackLike[];
};

/** The constraints of Requirement 2.4: one video, 640x480, facing the patient, never audio — plus a chosen device. */
export type MediaConstraintsLike = {
  readonly video: {
    readonly width: number;
    readonly height: number;
    readonly facingMode: 'user';
    readonly deviceId?: { readonly exact: string };
  };
  readonly audio: false;
};

export const CAMERA_CONSTRAINTS: MediaConstraintsLike = {
  video: { width: 640, height: 480, facingMode: 'user' },
  audio: false,
};

/** The part of navigator.mediaDevices this adapter uses. */
export type MediaDevicesLike = {
  getUserMedia(constraints: MediaConstraintsLike): Promise<MediaStreamLike>;
};

/** The part of a video element this adapter uses. Real HTMLVideoElement satisfies it structurally. */
export type CameraVideoLike = {
  srcObject: MediaProvider | null;
  muted: boolean;
  playsInline: boolean;
  autoplay: boolean;
  /** The DOM type reflects the attribute, so a fake accepts what an element does. */
  hidden: boolean | string;
  className: string;
  play(): Promise<void> | void;
  /** The frame clock the landmarker reads: a new frame is a changed currentTime (Requirement 1.3). */
  readonly currentTime: number;
  /** HAVE_CURRENT_DATA (2) or more once a frame is ready; undefined when a fake does not model it. */
  readonly readyState?: number;
};

/** The part of a page this adapter uses to create the video element when none is given. */
export type CameraDocumentLike = {
  createElement(tag: 'video'): CameraVideoLike;
};

/** The element the video is appended to, so the preview has a home in the page. */
export type CameraHostLike = {
  appendChild(node: Node): unknown;
};

/** Schedules the machine's next retry tick; a fake swaps this for a manual clock. */
export type RetryScheduler = (delayMs: number, callback: () => void) => unknown;

/** Cancels a scheduled retry tick. */
export type RetryCanceller = (handle: unknown) => void;

export type CameraAdapterOptions = {
  /** The mediaDevices to request through. Omit to use navigator.mediaDevices when it exists. */
  readonly mediaDevices?: MediaDevicesLike | null;
  /** A chosen camera's deviceId (Requirement 4.2), requested on top of Requirement 2.4's constraints. */
  readonly deviceId?: string;
  /** The video element the stream attaches to. Omit to create one (hidden, muted, class `camera-feed`). */
  readonly video?: CameraVideoLike;
  /** Where the created video element is appended. Without a host the element stays detached. */
  readonly host?: CameraHostLike;
  /** The clock the machine's inputs carry (Requirement 3.3's backoff). Omit to use Date.now(). */
  readonly nowMs?: () => number;
  /** Schedules a retry tick. Omit to use setTimeout. */
  readonly scheduleRetry?: RetryScheduler;
  /** Cancels a retry tick. Omit to use clearTimeout. */
  readonly cancelRetry?: RetryCanceller;
  /** One call per machine state change, for the log (3.1 to 3.5, 15's blocker 6). */
  readonly onStateChange?: (previous: CameraState, next: CameraState) => void;
};

/** navigator.mediaDevices when the browser has one, else null. Safe in Node: it only reads a guarded global. */
export function browserMediaDevices(): MediaDevicesLike | null {
  if (typeof navigator === 'undefined') return null;
  const devices = (navigator as Navigator & { readonly mediaDevices?: MediaDevicesLike }).mediaDevices;
  return typeof devices?.getUserMedia === 'function' ? devices : null;
}

/**
 * True when this page may request a camera at all (Requirement 2.3): a secure context (https, or localhost, where
 * the browser allows getUserMedia) and a mediaDevices to ask. Safe in Node: it only reads guarded globals.
 */
export function browserCameraAvailable(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const secure = window.isSecureContext === true;
  return secure && browserMediaDevices() !== null;
}

/** The video input devices, by label where the browser gives one (labels appear after permission; Requirement 4.1). */
export async function listCameras(): Promise<readonly { readonly deviceId: string; readonly label: string }[]> {
  if (typeof navigator === 'undefined') return [];
  const withEnumeration = (navigator as Navigator & {
    readonly mediaDevices?: { readonly enumerateDevices?: () => Promise<readonly { readonly deviceId?: string; readonly kind?: string; readonly label?: string }[]> };
  }).mediaDevices;
  if (typeof withEnumeration?.enumerateDevices !== 'function') return [];
  try {
    const all = await withEnumeration.enumerateDevices();
    return all
      .filter((device) => device.kind === 'videoinput')
      .map((device) => ({ deviceId: device.deviceId ?? '', label: device.label ?? '' }));
  } catch {
    return [];   // no list is a choice the nurse makes from the default camera instead (4.3)
  }
}

/** Where the chosen camera is remembered (Requirement 4.2). A device id, never a pose or a frame (10.2). */
const CAMERA_DEVICE_KEY = 'planchette.camera';

/** The camera chosen in an earlier session, or null. Safe in Node: it reads a guarded global. */
export function rememberedCameraDevice(): string | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const id = localStorage.getItem(CAMERA_DEVICE_KEY);
    return id === null || id.length === 0 ? null : id;
  } catch {
    return null;   // storage that refuses (private mode): the default camera is asked (4.3)
  }
}

/** Remembers the chosen camera for the next session (Requirement 4.2). Storage that refuses stays silent. */
export function rememberCameraDevice(deviceId: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(CAMERA_DEVICE_KEY, deviceId);
  } catch {
    // Private mode or a full store: the choice lives for this session only.
  }
}

/** The video element of a browser page, hidden until the preview's rules show it (Requirement 6.1). */
function browserVideo(): CameraVideoLike {
  if (typeof document === 'undefined') throw new Error('camera.dom: no video element and no document to create one in');
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.autoplay = true;
  video.hidden = true;   // the preview opens only through the model's rules (6.1); never by the camera itself
  video.className = 'camera-feed';
  return video;
}

/**
 * Maps a getUserMedia rejection to the machine's input, by the name Requirement 3.1 fixes:
 * NotAllowedError -> denied; NotFoundError or OverconstrainedError -> no camera; NotReadableError or AbortError ->
 * busy. The two legacy names of the first two are accepted for older browsers. Anything else reads as `lost`, so an
 * unmapped error reports a camera state name and never its details (10.4).
 */
export function failureInput(error: unknown, nowMs: number): CameraInput {
  const name = typeof error === 'object' && error !== null && 'name' in error
    ? String((error as { readonly name?: unknown }).name)
    : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return { kind: 'denied' };
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
    return { kind: 'no-camera', nowMs };
  }
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') {
    return { kind: 'busy', nowMs };
  }
  return { kind: 'lost', nowMs };
}

export type CameraAdapter = {
  /** The machine's current state. */
  readonly machine: CameraMachine;
  /** The video element the stream attaches to; the landmarker reads its frames. */
  readonly video: CameraVideoLike;
  /** Applies one input (the nurse's Start/Stop, care on/off) and carries out the machine's outputs. */
  apply(input: CameraInput): void;
  /** Tears the adapter down: no more timers, no track left running. */
  stop(): void;
};

/**
 * Runs the camera state machine against navigator.mediaDevices. The machine decides; this adapter only acts on its
 * outputs, so denied never retries (3.8), the backoff walks 5 s, 15 s, 60 s, then stops (3.3), and a Stop camera
 * ends the track and every schedule (15.2) — each rule already Node-tested in camera-states.test.ts.
 */
export function createCameraAdapter(options: CameraAdapterOptions = {}): CameraAdapter {
  const mediaDevices = options.mediaDevices === undefined ? browserMediaDevices() : options.mediaDevices;
  const constraints: MediaConstraintsLike = options.deviceId === undefined
    ? CAMERA_CONSTRAINTS
    : { ...CAMERA_CONSTRAINTS, video: { ...CAMERA_CONSTRAINTS.video, deviceId: { exact: options.deviceId } } };
  const video = options.video ?? browserVideo();
  const now = options.nowMs ?? (() => Date.now());
  const schedule = options.scheduleRetry
    ?? ((delayMs: number, callback: () => void) => setTimeout(callback, delayMs));
  const cancel = options.cancelRetry ?? ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  if (options.host !== undefined) options.host.appendChild(video as unknown as Node);

  let machine = initialCameraMachine();
  let stream: MediaStreamLike | null = null;
  let endedTrack: MediaTrackLike | null = null;
  let requestSeq = 0;   // bumped per getUserMedia call and on stop/teardown, so a late answer to an abandoned request is ignored
  let retryHandle: unknown = null;
  let retryDueAtMs: number | null = null;
  let stopped = false;

  const stopStream = (): void => {
    if (endedTrack !== null) {
      try { endedTrack.removeEventListener('ended', onTrackEnded); } catch { /* already gone */ }
      endedTrack = null;
    }
    if (stream === null) return;
    for (const track of stream.getVideoTracks()) {
      try { track.stop(); } catch { /* the browser had already dropped it */ }
    }
    stream = null;
    video.srcObject = null;
  };

  const onTrackEnded = (): void => {
    // The cable, another app or the device going to sleep: the machine calls this state `lost` (3.1).
    if (!stopped) apply({ kind: 'lost', nowMs: now() });
  };

  const syncRetryTimer = (): void => {
    const due = !stopped && cameraRetries(machine) ? machine.nextRetryAtMs : null;
    if (retryHandle !== null && (due === null || due !== retryDueAtMs)) {
      cancel(retryHandle);
      retryHandle = null;
      retryDueAtMs = null;
    }
    if (due !== null && retryHandle === null) {
      retryDueAtMs = due;
      retryHandle = schedule(Math.max(0, due - now()), () => {
        retryHandle = null;
        retryDueAtMs = null;
        if (!stopped) apply({ kind: 'tick', nowMs: now() });
      });
    }
  };

  const requestCamera = (): void => {
    if (mediaDevices === null) {
      // No mediaDevices at all: the page is not secure or the browser has no camera API (2.3). The machine reads
      // this as `lost`, whose message and cannot-call line show; main.ts's camera button stays unavailable here.
      apply({ kind: 'lost', nowMs: now() });
      return;
    }
    requestSeq += 1;
    const seq = requestSeq;
    let asked: Promise<MediaStreamLike>;
    try {
      asked = mediaDevices.getUserMedia(constraints);
    } catch (error) {
      // A synchronous throw is a failure, the same as a rejected promise.
      if (seq === requestSeq) apply(failureInput(error, now()));
      return;
    }
    asked.then(
      (granted) => {
        if (stopped || seq !== requestSeq) return;
        stopStream();   // replace an older stream, if a retry raced one
        stream = granted;
        // The DOM's srcObject type is MediaProvider, wider than the stream the adapter always holds; this cast is
        // the one boundary between the DOM types and the structural types a fake shares (speech.dom.ts's pattern).
        video.srcObject = granted as unknown as MediaProvider;
        try { void video.play(); } catch { /* a refused play is not a camera failure; the frames still flow */ }
        const track = granted.getVideoTracks()[0];
        if (track !== undefined) {
          endedTrack = track;
          track.addEventListener('ended', onTrackEnded);
        }
        apply({ kind: 'granted' });
      },
      (error: unknown) => {
        if (stopped || seq !== requestSeq) return;
        apply(failureInput(error, now()));
      },
    );
  };

  const apply = (input: CameraInput): void => {
    if (stopped) return;
    const previous = machine;
    const step = stepCamera(machine, input);
    machine = step.state;
    if (step.outputs.request) requestCamera();
    if (step.outputs.stopTrack) {
      requestSeq += 1;   // an answer to a request the board no longer wants is ignored
      stopStream();
    }
    if (machine.state !== previous.state) options.onStateChange?.(previous.state, machine.state);
    syncRetryTimer();
  };

  return {
    get machine(): CameraMachine {
      return machine;
    },
    get video(): CameraVideoLike {
      return video;
    },
    apply(input: CameraInput): void {
      apply(input);
    },
    stop(): void {
      if (stopped) return;
      stopped = true;
      requestSeq += 1;
      if (retryHandle !== null) {
        cancel(retryHandle);
        retryHandle = null;
        retryDueAtMs = null;
      }
      stopStream();
    },
  };
}
