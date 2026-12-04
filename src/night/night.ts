// Pure Night_Mode state machine (Spec 4, Requirements 1, 2, 3; NGT-1 to NGT-4, SKN-2, SKN-5, SAF-8).
// No DOM, no clock: time arrives in `nowMs`.
//
// Rules (including ICU-nurse blockers 1, 2, 6, and items 9, 11):
// - Starts `'awake'`, or `'asleep'` when `?night=1` in a Demo_Session (Req 2.4).
// - When camera is active (`hasLiveCamera: true`), requesting Night_Mode enters `'checking'` for
//   NIGHT_CHECK_DURATION_MS (2000 ms, TUNE) to verify valid head poses still arrive at dim brightness (NGT-4).
// - If tracking succeeds during `'checking'`, transitions automatically to `'asleep'`.
// - If tracking fails or stays weak during `'checking'`, transitions to `'check-failed'` with NO blind-camera override
//   (blocker 6: nurse gets only "Keep screen awake" and "Try night mode again").
// - If a patient camera session loses the camera while `'asleep'`, wakes immediately so the cannot-call line shows
//   at doorway size (blocker 1, CAM-3, NGT-3).
// - While `'asleep'`, only the WAKE target charges (2000 ms dwell, NGT-2).

export const NIGHT_WAKE_DWELL_MS = 2000;
export const NIGHT_CHECK_DURATION_MS = 2000;

export type NightPhase = 'awake' | 'checking' | 'check-failed' | 'asleep';

export type NightState = {
  readonly phase: NightPhase;
  readonly checkStartedMs: number | null;
  readonly sawValidPose: boolean;
};

export type NightInput =
  | { readonly kind: 'request-night'; readonly nowMs: number; readonly hasLiveCamera: boolean; readonly alertActive: boolean }
  | { readonly kind: 'tick'; readonly nowMs: number; readonly trackingValid: boolean }
  | { readonly kind: 'wake' }
  | { readonly kind: 'keep-awake' }
  | { readonly kind: 'camera-lost' }
  | { readonly kind: 'alert-start' };

export function initialNightState(startAsleep = false): NightState {
  return {
    phase: startAsleep ? 'asleep' : 'awake',
    checkStartedMs: null,
    sawValidPose: false,
  };
}

export function stepNight(state: NightState, input: NightInput): NightState {
  switch (input.kind) {
    case 'request-night':
      // Never enter night mode while an Alert is active (Requirement 1.4, ALR-1, SKN-2).
      if (input.alertActive) return state;
      if (!input.hasLiveCamera) {
        return { phase: 'asleep', checkStartedMs: null, sawValidPose: false };
      }
      return { phase: 'checking', checkStartedMs: input.nowMs, sawValidPose: false };

    case 'tick': {
      if (state.phase !== 'checking' || state.checkStartedMs === null) return state;
      const sawValidPose = state.sawValidPose || input.trackingValid;
      if (input.nowMs - state.checkStartedMs < NIGHT_CHECK_DURATION_MS) {
        return sawValidPose === state.sawValidPose ? state : { ...state, sawValidPose };
      }
      // Check window elapsed: require trackingValid on completion AND having seen valid poses (NGT-4).
      if (sawValidPose && input.trackingValid) {
        return { phase: 'asleep', checkStartedMs: null, sawValidPose: false };
      }
      return { phase: 'check-failed', checkStartedMs: null, sawValidPose: false };
    }

    case 'wake':
    case 'keep-awake':
    case 'camera-lost':
    case 'alert-start':
      return { phase: 'awake', checkStartedMs: null, sawValidPose: false };
  }
}

export function isNightDim(state: NightState): boolean {
  return state.phase === 'asleep' || state.phase === 'checking';
}
