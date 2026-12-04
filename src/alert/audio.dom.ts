// The AudioContext factory (Requirement 21.2). The only file that creates the board's AudioContext: main.ts calls it
// on the first click or key press, when the browser allows sound to start. Until then the chime cannot play and the
// drawer shows the sound notice (21.1).
//
// The structural type matches what src/alert/chime.dom.ts accepts, so the real context and a test fake are
// interchangeable. The AudioParam entries carry only what the chime player automates; the real AudioParam has the
// same methods, so it satisfies the shape.

export type AudioParamLike = {
  value: number;
  setValueAtTime(value: number, time: number): unknown;
  linearRampToValueAtTime(value: number, time: number): unknown;
  setValueCurveAtTime(values: Float32Array, startTime: number, duration: number): unknown;
  cancelScheduledValues(time: number): unknown;
};

export type AudioContextLike = {
  readonly currentTime: number;
  readonly state: 'suspended' | 'running' | 'closed';
  readonly destination: { connect(node: unknown): unknown; disconnect(): unknown };
  resume(): Promise<void>;
  createOscillator(): {
    readonly frequency: AudioParamLike;
    type: string;
    onended: (() => void) | null;
    connect(node: unknown): unknown;
    disconnect(): unknown;
    start(time?: number): void;
    stop(time?: number): void;
  };
  createGain(): { readonly gain: AudioParamLike; connect(node: unknown): unknown; disconnect(): unknown };
};

/** The board's AudioContext, or null when the browser has none (21.1). Suspended until a gesture resumes it. */
export function createAudioContext(): AudioContextLike | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext;
  if (typeof Ctor !== 'function') return null;
  return new Ctor() as unknown as AudioContextLike;
}
