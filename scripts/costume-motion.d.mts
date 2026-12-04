// The types of scripts/costume-motion.mjs for the test that imports it (src/board/costume-motion.cnd.test.ts). scripts/ is plain
// Node outside the TypeScript program, so this declaration is what the test sees; it names exactly what the script exports.

export interface RunningMotions {
  readonly normal: readonly string[];
  readonly reduced: readonly string[];
  readonly normalCharging: readonly string[];
  readonly reducedCharging: readonly string[];
}

export interface LuminanceDrift {
  readonly worst: { readonly ratio: number; readonly x: number; readonly y: number };
  readonly worstClock: number;
  readonly clockTick: boolean;
  readonly spanMs: number;
  readonly frames: number;
}

export const CND28_WINDOW_MS: number;
export const CND28_LIMIT: number;

export function boardServerUp(): Promise<boolean>;
export function measureReducedMotion(query?: string, dwellTarget?: string): Promise<RunningMotions>;
export function measureLuminanceDrift(query?: string, sampleMs?: number, samples?: number): Promise<LuminanceDrift>;
export function passesCnd27(result: RunningMotions): boolean;
export function passesCnd28(result: LuminanceDrift): boolean;
