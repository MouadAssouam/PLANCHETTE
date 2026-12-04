// The Wake_Lock_Keeper as a state machine (task 14.6; Requirement 19, SAF-9). Pure: no DOM, no clock.
// wake-lock.dom.ts reports the browser's events to it and carries out its outputs; nothing here touches navigator.
//
// The caller mirrors `outputs.request` into navigator.wakeLock.request('screen'), `outputs.showWarning` into the
// Nurse_Drawer notice and the Nurse_Handle mark (19.3, 19.5), and `outputs.logRefusal` into one 'wake-lock-refused'
// Session_Log entry. `request` is true exactly on the steps where the API must be called; `showWarning` is the
// warning's state on every step, not an edge, so a caller can mirror it without remembering the last value;
// `logRefusal` is true only on the step a refusal or a missing API arrives, never again for the same one.

export type WakeLockStatus = 'idle' | 'requesting' | 'held' | 'released' | 'refused' | 'unsupported';

export type WakeLockState = {
  readonly status: WakeLockStatus;
  /** The tab is visible: the last visibility the machine was told about. */
  readonly visible: boolean;
  /** The "This screen may turn off by itself." notice is showing (19.3). It stays until a later request succeeds. */
  readonly warning: boolean;
};

/** What the adapter reports: a board start, a visibility change, a sentinel release, or the result of a request. */
export type WakeLockInput =
  | { readonly kind: 'start' }
  | { readonly kind: 'hidden' }
  | { readonly kind: 'visible' }
  | { readonly kind: 'released' }
  | { readonly kind: 'refused' }
  | { readonly kind: 'unsupported' }
  | { readonly kind: 'granted' };

export type WakeLockOutput = {
  /** True when the caller must call the wake-lock API now. */
  readonly request: boolean;
  /** True while the warning is showing, false otherwise (19.3, 19.5). */
  readonly showWarning: boolean;
  /** True on the one step a refusal arrives, so the caller logs it once per refusal event (19.3). */
  readonly logRefusal: boolean;
};

/** The state before the board starts: nothing requested yet, tab visible, no warning. */
export function initialWakeLockState(): WakeLockState {
  return { status: 'idle', visible: true, warning: false };
}

/**
 * One step of the Wake_Lock_Keeper. `start` requests the lock (19.1); `visible` requests it again unless it is still
 * held (19.2); `hidden` asks for nothing, shows nothing new and notes that a held lock is gone; `released` while
 * visible requests it again (19.4) and while hidden waits for the next `visible`; `refused` and `unsupported` switch
 * the warning on and log once (19.3); `granted` marks the lock held and removes the warning (19.5).
 *
 * A board opened in a background tab starts hidden, and no step asks for the lock while the tab is hidden (a request
 * there would only be refused); the next `visible` asks for it, so the board is still covered.
 */
export function stepWakeLock(
  state: WakeLockState,
  input: WakeLockInput,
): { readonly state: WakeLockState; readonly outputs: WakeLockOutput } {
  switch (input.kind) {
    case 'start':
      return state.visible
        ? result({ ...state, status: 'requesting' }, true, false)
        : result({ ...state, status: 'released' }, false, false);
    case 'hidden':
      // The browser drops the wake lock when the tab is hidden, so a held (or in-flight) lock is no longer held. The
      // next `visible` then requests it again (19.2), whether or not the browser also sent a release event.
      return result({ ...state, visible: false, status: heldOrRequesting(state) ? 'released' : state.status }, false, false);
    case 'visible':
      // A tab that becomes visible while the lock is still held needs no new request.
      return state.status === 'held'
        ? result({ ...state, visible: true }, false, false)
        : result({ ...state, status: 'requesting', visible: true }, true, false);
    case 'granted':
      return result({ ...state, status: 'held', warning: false }, false, false);
    case 'released':
      return state.visible
        ? result({ ...state, status: 'requesting' }, true, false)
        : result({ ...state, status: 'released' }, false, false);
    case 'refused':
      return result({ ...state, status: 'refused', warning: true }, false, true);
    case 'unsupported':
      return result({ ...state, status: 'unsupported', warning: true }, false, true);
  }
}

// True while the machine believes the browser holds the lock, or a request for it is still out.
function heldOrRequesting(state: WakeLockState): boolean {
  return state.status === 'held' || state.status === 'requesting';
}

// The step's result. showWarning is read from the state the step produced, so it is the warning's state, not an edge.
function result(
  state: WakeLockState,
  request: boolean,
  logRefusal: boolean,
): { readonly state: WakeLockState; readonly outputs: WakeLockOutput } {
  return { state, outputs: { request, showWarning: state.warning, logRefusal } };
}
