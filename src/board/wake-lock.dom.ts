// The Wake_Lock_Keeper's browser adapter (task 14.6; Requirement 19, SAF-9, tech.md "Screen wake lock").
// The only module that touches navigator.wakeLock and document.visibilitychange; it runs the pure machine in
// wake-lock.ts and carries out its outputs, so SAF-9 can be tested against a fake API without a browser.
//
// It never creates a wake lock request on its own beyond what the machine asks for: `start` on creation, `visible`
// or `hidden` on each visibilitychange, then `granted` or `refused` when the request settles. The caller gets one
// callback for a refusal to log (19.3) and one for the warning's state to mirror in the Nurse_Drawer and the
// Nurse_Handle (19.3, 19.5).

import {
  initialWakeLockState,
  stepWakeLock,
  type WakeLockInput,
  type WakeLockState,
} from './wake-lock.ts';

/** The part of a WakeLockSentinel this adapter uses: it can report that the browser released the lock. */
export type WakeLockSentinelLike = {
  addEventListener(type: 'release', listener: () => void): unknown;
};

/** The part of navigator.wakeLock this adapter uses. */
export type WakeLockApiLike = {
  request(type: 'screen'): Promise<WakeLockSentinelLike>;
};

/** The part of a page (document or a fake) this adapter uses. */
export type WakeLockPageLike = {
  addEventListener(type: string, listener: () => void): unknown;
  removeEventListener?(type: string, listener: () => void): unknown;
};

export type KeepScreenAwakeOptions = {
  /** The wake-lock API, or null when the browser has none. Omit to use navigator.wakeLock when it exists. */
  readonly api?: WakeLockApiLike | null;
  /** Whether the tab is visible now; the adapter asks this on creation too. */
  readonly initiallyVisible: boolean;
  /** Called once per refusal or missing API, so the caller records one 'wake-lock-refused' log entry (19.3). */
  readonly onRefusal: () => void;
  /** Called with the warning's state whenever it changes, so the caller shows or removes the notice (19.3, 19.5). */
  readonly onWarning: (shown: boolean) => void;
  /** The page to listen on. Omit to use document when it exists. */
  readonly page?: WakeLockPageLike;
  /** Whether the document is visible now. Omit to read document.visibilityState (a hidden tab is not visible). */
  readonly isVisible?: () => boolean;
};

/** navigator.wakeLock when the browser has one, else null. Safe in Node: it only reads a guarded global. */
export function browserWakeLockApi(): WakeLockApiLike | null {
  if (typeof navigator === 'undefined') return null;
  const withWakeLock = navigator as Navigator & { readonly wakeLock?: WakeLockApiLike };
  return typeof withWakeLock.wakeLock?.request === 'function' ? withWakeLock.wakeLock : null;
}

/** True unless the document is explicitly hidden. A Node run with no document counts as visible. */
function documentVisible(): boolean {
  return typeof document === 'undefined' || document.visibilityState !== 'hidden';
}

/**
 * Keeps the screen awake while the board runs. Requests the lock at once (19.1), again whenever the tab becomes
 * visible (19.2), and again when the browser releases it while the tab is visible (19.4). A refusal, a rejection or a
 * missing API reports the warning; a later success removes it (19.3, 19.5).
 *
 * Returns a stop function that removes the visibility listener, drops the sentinel's release listener and releases
 * the lock if it is still held.
 */
export function keepScreenAwake(options: KeepScreenAwakeOptions): () => void {
  const api = options.api === undefined ? browserWakeLockApi() : options.api;
  const page = options.page ?? (typeof document === 'undefined' ? null : document);
  const isVisible = options.isVisible ?? documentVisible;

  let state: WakeLockState = initialWakeLockState();
  let sentinel: WakeLockSentinelLike | null = null;
  // Bumped for every request and on every stop, so an answer to a request the board no longer wants is ignored.
  let requestSeq = 0;
  let stopped = false;
  let warningShown = false;

  const apply = (input: WakeLockInput): void => {
    const step = stepWakeLock(state, input);
    state = step.state;
    if (step.outputs.logRefusal) options.onRefusal();
    if (step.outputs.showWarning !== warningShown) {
      warningShown = step.outputs.showWarning;
      options.onWarning(warningShown);
    }
    if (step.outputs.request) requestLock();
  };

  const requestLock = (): void => {
    if (api === null) {
      apply({ kind: 'unsupported' });
      return;
    }
    requestSeq += 1;
    const seq = requestSeq;
    let answered: Promise<WakeLockSentinelLike>;
    try {
      answered = api.request('screen');
    } catch {
      // A synchronous throw is a refusal, the same as a rejected promise (19.3).
      if (seq === requestSeq) apply({ kind: 'refused' });
      return;
    }
    answered.then(
      (granted) => {
        if (stopped || seq !== requestSeq) return;
        sentinel = granted;
        hookRelease(granted, seq);
        apply({ kind: 'granted' });
      },
      () => {
        if (stopped || seq !== requestSeq) return;
        apply({ kind: 'refused' });
      },
    );
  };

  // The browser released the lock by itself (a hidden tab, a low battery). Visible: ask again (19.4).
  const hookRelease = (granted: WakeLockSentinelLike, seq: number): void => {
    granted.addEventListener('release', () => {
      if (stopped || seq !== requestSeq) return;
      sentinel = null;
      apply({ kind: 'released' });
    });
  };

  // The browser drops the wake lock when the tab is hidden; the machine notes the change (no request is made).
  const onVisibilityChange = (): void => {
    if (stopped) return;
    const visible = isVisible();
    if (state.visible === visible) return;
    // A request still out when the tab hides answers into a state nobody wants, so invalidate it.
    if (!visible) requestSeq += 1;
    apply({ kind: visible ? 'visible' : 'hidden' });
  };

  if (state.visible !== options.initiallyVisible) {
    apply({ kind: options.initiallyVisible ? 'visible' : 'hidden' });
  }
  apply({ kind: 'start' });
  page?.addEventListener('visibilitychange', onVisibilityChange);

  return () => {
    stopped = true;
    requestSeq += 1;
    page?.removeEventListener?.('visibilitychange', onVisibilityChange);
    const held = sentinel;
    sentinel = null;
    if (held !== null) {
      const releasable = held as WakeLockSentinelLike & { release?: () => Promise<void> };
      try {
        void releasable.release?.();
      } catch {
        // The browser had already dropped it: nothing left to release.
      }
    }
  };
}
