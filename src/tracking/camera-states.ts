// The camera's state machine (spec camera-calibration, task 2; Requirements 3 and 15; CAM-1 to CAM-3).
//
// Pure: no DOM, no clock. Time arrives on the inputs that need it (a failure schedules a retry, a tick asks whether
// one is due), so the whole camera flow can be tested in Node with a fake adapter, like the wake lock.
//
// It decides, and never acts: every step returns outputs that say what the adapter (camera.dom.ts) should do next.
//   - request: call getUserMedia now.
//   - retry:   a scheduled retry is due now (it implies request).
//   - stopTrack: end the camera track now.
//
// Rules (Requirement 3, as the ICU nurse's review amended it):
//   - The nurse starts the camera; nothing requests it on its own (CAM-1).
//   - denied never retries: only the nurse can change a browser permission (3.8).
//   - no camera, busy and lost retry with the same device, backing off 5 s, 15 s, 60 s, then stop (3.3).
//   - No retry runs after Stop camera, or while a Pause for care holds (15.3). Care suspends a scheduled retry and
//     it resumes, with the wait it had left, when care ends.
//   - Stop camera ends the track and keeps everything the session learned (15.2).

import type { CameraState } from '../copy/index.ts';

/** The waits before each retry, then no more retries (TUNE; Requirement 3.3). */
export const RETRY_BACKOFF_MS: readonly number[] = [5000, 15000, 60000];

/** The states that retry on their own. denied is not among them (3.8). */
export const CAMERA_RETRY_STATES: readonly CameraState[] = ['no-camera', 'busy', 'lost'];

export type CameraInput =
  /** The nurse pressed Start camera. */
  | { readonly kind: 'request' }
  | { readonly kind: 'granted' }
  | { readonly kind: 'denied' }
  | { readonly kind: 'no-camera'; readonly nowMs: number }
  | { readonly kind: 'busy'; readonly nowMs: number }
  /** The camera's track ended (the cable, another app, the device going to sleep). */
  | { readonly kind: 'lost'; readonly nowMs: number }
  /** The nurse pressed Stop camera (Requirement 15). */
  | { readonly kind: 'stop' }
  /** Time passed; the adapter asks whether a retry is due. */
  | { readonly kind: 'tick'; readonly nowMs: number }
  | { readonly kind: 'care-on'; readonly nowMs: number }
  | { readonly kind: 'care-off'; readonly nowMs: number };

export type CameraMachine = {
  readonly state: CameraState;
  /** True once the nurse has pressed Start camera in this page's life: the session is then "one the nurse started". */
  readonly nurseStarted: boolean;
  /** True once the camera actually reached 'on' in this page's life, and it stays true through Stop camera (15.2 keeps
   * what the session learned). "The patient's session" begins here — when the camera has been the source — not when it
   * was merely asked for: a Start camera the browser refused must not raise the patient-session rules (the cannot-call
   * band, "camera-stopped") over a board the camera never drove (icu-nurse second pass, finding 3). */
  readonly grantedOnce: boolean;
  /** True while a Pause for care holds: no retry runs (15.3). */
  readonly care: boolean;
  /** How many retries have fired in the current backoff, up to RETRY_BACKOFF_MS.length. */
  readonly retryIndex: number;
  /** When the next retry is due, or null when none is scheduled. */
  readonly nextRetryAtMs: number | null;
  /** While care holds, the wait that was left on the scheduled retry. */
  readonly retryRemainingMs: number;
};

export type CameraOutput = {
  readonly request: boolean;
  readonly retry: boolean;
  readonly stopTrack: boolean;
};

const NO_OUTPUTS: CameraOutput = { request: false, retry: false, stopTrack: false };

export function initialCameraMachine(): CameraMachine {
  return {
    state: 'not-asked',
    nurseStarted: false,
    grantedOnce: false,
    care: false,
    retryIndex: 0,
    nextRetryAtMs: null,
    retryRemainingMs: 0,
  };
}

/** True when a retry is scheduled and care does not hold it. */
export function cameraRetries(machine: CameraMachine): boolean {
  return machine.nextRetryAtMs !== null && !machine.care;
}

/** When the backoff's step `step` is due (0 is the first), or null once the backoff is spent. */
function retryAt(state: CameraState, step: number, nowMs: number): number | null {
  const wait = RETRY_BACKOFF_MS[step];
  return CAMERA_RETRY_STATES.includes(state) && wait !== undefined ? nowMs + wait : null;
}

/** Applies one input and returns the next machine and what the adapter should do now. */
export function stepCamera(prev: CameraMachine, input: CameraInput): { state: CameraMachine; outputs: CameraOutput } {
  switch (input.kind) {
    case 'request':
      // The nurse's own request supersedes any scheduled retry; a new failure schedules a fresh one.
      return {
        state: { ...prev, nurseStarted: true, retryIndex: 0, nextRetryAtMs: null, retryRemainingMs: 0 },
        outputs: { request: true, retry: false, stopTrack: false },
      };

    case 'granted':
      return {
        state: { ...prev, state: 'on', nurseStarted: true, grantedOnce: true, retryIndex: 0, nextRetryAtMs: null, retryRemainingMs: 0 },
        outputs: NO_OUTPUTS,
      };

    case 'denied':
      // Only the nurse can change a browser permission, so denied waits for the nurse (3.8).
      return { state: { ...prev, state: 'denied', nextRetryAtMs: null, retryRemainingMs: 0 }, outputs: NO_OUTPUTS };

    case 'no-camera':
    case 'busy':
    case 'lost': {
      // A failure that answers a retry keeps the step the retry's own tick already scheduled, so the backoff walks
      // 5 s, 15 s, 60 s. A failure with no retry waiting schedules the backoff's next step that has not fired, and
      // nothing once all three have fired, until the nurse presses Start camera (3.3: "stop retrying after that").
      // (The first count was of steps scheduled, not retries fired: a denial after two retries cleared the schedule
      // and the last retry could then never be scheduled. Found by Property C1 on a rare seed; counterexamples.md.)
      const fired = prev.retryIndex;
      const waiting = prev.nextRetryAtMs !== null;
      const spent = !waiting && fired >= RETRY_BACKOFF_MS.length;
      const schedule = waiting || spent
        ? prev.nextRetryAtMs
        : retryAt(input.kind, fired, input.nowMs);
      const fresh = !waiting && !spent;
      return {
        state: {
          ...prev,
          state: input.kind,
          nextRetryAtMs: schedule,
          // A first failure during care waits its first step from the moment care ends.
          retryRemainingMs: fresh && prev.care ? (RETRY_BACKOFF_MS[fired] ?? 0) : prev.retryRemainingMs,
        },
        outputs: NO_OUTPUTS,
      };
    }

    case 'tick': {
      if (!cameraRetries(prev) || prev.nextRetryAtMs === null || input.nowMs < prev.nextRetryAtMs) {
        return { state: prev, outputs: NO_OUTPUTS };
      }
      // The retry fires: it counts, and the step after it is scheduled while one remains.
      const fired = prev.retryIndex + 1;
      return {
        state: { ...prev, retryIndex: fired, nextRetryAtMs: retryAt(prev.state, fired, input.nowMs) },
        outputs: { request: true, retry: true, stopTrack: false },
      };
    }

    case 'stop':
      return {
        state: { ...prev, state: 'off', retryIndex: 0, nextRetryAtMs: null, retryRemainingMs: 0 },
        outputs: { request: false, retry: false, stopTrack: prev.state === 'on' },
      };

    case 'care-on':
      return {
        state: {
          ...prev,
          care: true,
          retryRemainingMs: prev.nextRetryAtMs === null ? 0 : Math.max(0, prev.nextRetryAtMs - input.nowMs),
        },
        outputs: NO_OUTPUTS,
      };

    case 'care-off':
      return {
        state: {
          ...prev,
          care: false,
          nextRetryAtMs: prev.nextRetryAtMs === null ? null : input.nowMs + prev.retryRemainingMs,
          retryRemainingMs: 0,
        },
        outputs: NO_OUTPUTS,
      };
  }
}
