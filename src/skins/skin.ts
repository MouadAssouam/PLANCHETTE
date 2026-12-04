/**
 * The Skin_Manager: says which Skin the Board is shown in. Pure code, no DOM, no clock.
 *
 * The Breathing Window is the one skin. That is the owner's decision, and it amends Requirements 16.1,
 * 16.8, 16.9, 16.11, 11.7, 11.11 and 25.2, SKN-1, SKN-2, SKN-5, CND-17 and CND-18 and clinical rules 14 and 15: the Board
 * wears the window from the first screen — the Orientation_Card included — through an Alert and Night_Mode, in a demo
 * session and in a camera session alike. There is no offer, no choice and no plain look to go back to, so nothing changes
 * the skin any more. What the state still keeps is what other rules read from it: whether this is a Demo_Session (the
 * Demo_Banner, SAF-10), and which of the three states that used to be plain is active.
 *
 * Words the people see are not here. Copy lives in src/copy/.
 */

export type Skin = 'ward' | 'candlelight';

export interface SkinConfig {
  /** True while Mouse_Mode or the Demo_Pointer is on at session start. */
  readonly demoSession: boolean;
  /**
   * Ignored. The address once chose the skin (25.2); it chooses nothing now, and the field stays only so earlier callers
   * compile.
   */
  readonly addressCandlelight?: boolean;
}

export interface SkinState {
  readonly demoSession: boolean;
  readonly alertActive: boolean;
  /** True while Night_Mode is asleep or checking. */
  readonly nightActive?: boolean;
  /** True while the Orientation_Card is shown. */
  readonly orientationActive?: boolean;
  /** Always the window. */
  readonly chosen: Skin;
}

export type SkinInput =
  | { readonly kind: 'alert-start' }
  | { readonly kind: 'alert-end' }
  | { readonly kind: 'orientation-open'; readonly reason: 'start' | 'reorient' }
  | { readonly kind: 'orientation-close' }
  | { readonly kind: 'night-start' }
  | { readonly kind: 'night-end' }
  | { readonly kind: 'demo-on' }
  | { readonly kind: 'demo-off' };

/** The state at session start: the window, awake, in a demo session or not. */
export function startSkins(config: SkinConfig): SkinState {
  return {
    demoSession: config.demoSession,
    alertActive: false,
    nightActive: false,
    orientationActive: false,
    chosen: 'candlelight',
  };
}

/** Applies one input and returns the next state. The skin never changes; only the activity flags do. */
export function stepSkins(state: SkinState, input: SkinInput): SkinState {
  switch (input.kind) {
    case 'alert-start':
      return { ...state, alertActive: true };
    case 'alert-end':
      return state.alertActive ? { ...state, alertActive: false } : state;
    case 'night-start':
      return { ...state, nightActive: true };
    case 'night-end':
      return (state.nightActive ?? false) ? { ...state, nightActive: false } : state;
    case 'orientation-open':
      return { ...state, orientationActive: true };
    case 'orientation-close':
      return (state.orientationActive ?? false) ? { ...state, orientationActive: false } : state;
    case 'demo-on':
      return { ...state, demoSession: true };
    case 'demo-off':
      return { ...state, demoSession: false };
  }
}

/** The skin on screen: the window, always — through the Orientation_Card, an Alert and Night_Mode alike. */
export function shownSkin(): Skin {
  return 'candlelight';
}
