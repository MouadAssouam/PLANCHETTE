// The Chime's Web Audio player (task 14.9; Requirements 11.3, 11.4, 11.9, 11.14, 11.15, 12.2, 21.1, 21.2).
// The only module that touches AudioContext. chime.ts decides which notes are due and at what gain; this adapter
// puts them on the AudioContext's own clock, so a scheduled note plays on time even in a hidden tab (11.14) instead
// of depending on a setTimeout per note. The context is created and resumed by main.ts on the first gesture (21.1,
// 21.2); this module only accepts it, so a fake can be passed in chime.dom.test.ts.
//
// Times stay in two clocks: `nowMs` is the board's ms clock, given by the caller, and `context.currentTime` is the
// audio clock in seconds. A note at `atMs` is scheduled at `context.currentTime + (atMs - nowMs) / 1000`.

import {
  DEFAULT_CHIME_CONFIG,
  nextChimeTimes,
  testSoundNotes,
  type ChimeConfig,
  type ChimeNote,
} from './chime.ts';

/** Stop limit of 11.9: every note silent within 200 ms of Acknowledge. */
export const CHIME_STOP_MS = 200;

/** The fade used to silence a note on stop: well inside the 200 ms limit, and long enough to avoid a click. */
const STOP_RAMP_MS = 50;

/** Points in the raised-cosine attack curve. Enough for a smooth onset, small enough to build every note. */
const ATTACK_CURVE_POINTS = 32;

/** The parts of AudioParam this module uses. */
export type AudioParamLike = {
  value: number;
  setValueAtTime(value: number, time: number): unknown;
  linearRampToValueAtTime(value: number, time: number): unknown;
  setValueCurveAtTime(values: Float32Array, startTime: number, duration: number): unknown;
  cancelScheduledValues(time: number): unknown;
};

/** The parts of an AudioNode this module uses. */
export type AudioNodeLike = {
  connect(node: AudioNodeLike): unknown;
  disconnect(): void;
};

/** The parts of a GainNode this module uses: a gain parameter to shape the note. */
export type GainLike = AudioNodeLike & { readonly gain: AudioParamLike };

/** The parts of an OscillatorNode this module uses. */
export type OscillatorLike = AudioNodeLike & {
  readonly frequency: AudioParamLike;
  type: string;
  onended: (() => void) | null;
  start(time?: number): void;
  stop(time?: number): void;
};

/** The parts of AudioContext this module uses. */
export type AudioContextLike = {
  readonly currentTime: number;
  readonly state: 'suspended' | 'running' | 'closed';
  readonly destination: AudioNodeLike;
  resume(): Promise<void>;
  createOscillator(): OscillatorLike;
  createGain(): GainLike;
};

export type ChimePlayer = {
  /** False when there is no AudioContext, so sound cannot play (11.15, 21.1). */
  readonly canPlay: boolean;
  /** Starts the repeating chime for an alert that started at startedAtMs (same ms clock as nowMs). The first note is due within 1 s (11.3). */
  startAlert(startedAtMs: number, nowMs: number): void;
  /** Stops every note of every alert within CHIME_STOP_MS (11.9). */
  stop(nowMs: number): void;
  /** One pattern at the starting level, now (Test sound, 12.2). */
  playTestSound(nowMs: number): void;
  /** Call on every frame: schedules the notes that fall in the next lookahead window on the context clock. Never schedules a note twice. */
  schedule(nowMs: number): void;
  /** The number of notes currently scheduled and not yet finished, for tests. */
  readonly pendingCount: number;
};

/** One scheduled note: its oscillator, its gain and the context time at which it goes silent. */
type LiveVoice = { readonly oscillator: OscillatorLike; readonly gain: GainLike; readonly endContextSeconds: number };

/** The alert being chimed: when it started, and the ms time up to which notes are already scheduled. */
type ActiveAlert = { readonly startedAtMs: number; scheduledUntilMs: number };

/**
 * Turns the chime notes into Web Audio nodes on the context clock. `canPlay` is false only when the context is null,
 * which the caller reports in the Nurse_Handle and Nurse_Drawer notices (11.15, 21.1). Every method is safe with a
 * null context: it does nothing.
 */
export function createChimePlayer(options: {
  readonly context: AudioContextLike | null;
  readonly config?: ChimeConfig;
}): ChimePlayer {
  const context = options.context;
  const config = options.config ?? DEFAULT_CHIME_CONFIG;
  const voices = new Set<LiveVoice>();
  let alert: ActiveAlert | null = null;

  // Drops voices whose note has ended, so pendingCount describes what is still ahead of the audio clock.
  const prune = (): void => {
    if (context === null) return;
    const nowSeconds = context.currentTime;
    for (const voice of voices) {
      if (voice.endContextSeconds <= nowSeconds) voices.delete(voice);
    }
  };

  // Plays one note: a sine at its frequency through a gain that rises on a raised-cosine attack, holds at the
  // note's gain, and falls linearly over its release, ending at durationMs (11.5).
  const scheduleNote = (note: ChimeNote, atContextSeconds: number): void => {
    if (context === null) return;
    // A note whose time has already passed (the first note of an alert that started a moment ago) plays at once.
    const startSeconds = Math.max(atContextSeconds, context.currentTime);
    const durationSeconds = note.durationMs / 1000;
    const attackSeconds = Math.min(note.attackMs / 1000, durationSeconds);
    const releaseSeconds = Math.min(note.releaseMs / 1000, durationSeconds - attackSeconds);
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(note.freqHz, startSeconds);

    gain.gain.setValueAtTime(0, startSeconds);
    if (attackSeconds > 0) {
      // Raised cosine from silence to the note's gain, so the onset is gentle and never a click (ATT-2, 11.5).
      const curve = new Float32Array(ATTACK_CURVE_POINTS);
      for (let index = 0; index < curve.length; index += 1) {
        const x = index / (curve.length - 1);
        curve[index] = note.gain * 0.5 * (1 - Math.cos(Math.PI * x));
      }
      gain.gain.setValueCurveAtTime(curve, startSeconds, attackSeconds);
    } else {
      gain.gain.setValueAtTime(note.gain, startSeconds);
    }
    // Hold the note's gain, then release it linearly to silence at the end of the note.
    gain.gain.setValueAtTime(note.gain, startSeconds + (durationSeconds - releaseSeconds));
    gain.gain.linearRampToValueAtTime(0, startSeconds + durationSeconds);

    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(startSeconds);
    oscillator.stop(startSeconds + durationSeconds);

    const voice: LiveVoice = { oscillator, gain, endContextSeconds: startSeconds + durationSeconds };
    voices.add(voice);
    oscillator.onended = () => {
      voices.delete(voice);
    };
  };

  const schedule = (nowMs: number): void => {
    const current = alert;
    if (context === null || current === null) return;
    prune();
    // Scan from the first ms not yet accounted for. Normally that is `nowMs`; after a stall it is the watermark, so
    // the notes missed during the stall are caught up rather than skipped. Each step covers one lookahead window,
    // because that is all nextChimeTimes returns, and the step uses the context clock relative to `nowMs`.
    const untilMs = nowMs + config.lookaheadMs;
    let fromMs = Math.min(current.scheduledUntilMs, nowMs);
    while (fromMs < untilMs) {
      for (const note of nextChimeTimes(current.startedAtMs, fromMs, config)) {
        // The watermark filter is what keeps a note from being scheduled twice across overlapping windows.
        if (note.atMs < current.scheduledUntilMs) continue;
        scheduleNote(note, context.currentTime + (note.atMs - nowMs) / 1000);
      }
      fromMs += config.lookaheadMs;
    }
    if (untilMs > current.scheduledUntilMs) current.scheduledUntilMs = untilMs;
  };

  return {
    canPlay: context !== null,
    get pendingCount(): number {
      prune();
      return voices.size;
    },
    startAlert(startedAtMs: number, nowMs: number): void {
      if (context === null) return;
      // An alert that is started again keeps its start time and its watermark, so no note of it plays twice (11.12).
      if (alert !== null && alert.startedAtMs === startedAtMs) {
        schedule(nowMs);
        return;
      }
      alert = { startedAtMs, scheduledUntilMs: startedAtMs };
      schedule(nowMs);
    },
    stop(_nowMs: number): void {
      // Stopping reads the audio clock, because that is the clock the notes were scheduled on. The ms clock the
      // caller passes is only the board's input, and the two need not agree to within a frame.
      alert = null;
      if (context === null) {
        voices.clear();
        return;
      }
      const nowSeconds = context.currentTime;
      const rampSeconds = STOP_RAMP_MS / 1000;
      for (const voice of voices) {
        // Fade what is audible to silence well inside 200 ms, and stop the oscillator at the end of the fade (11.9).
        voice.gain.gain.cancelScheduledValues(nowSeconds);
        voice.gain.gain.setValueAtTime(voice.gain.gain.value, nowSeconds);
        voice.gain.gain.linearRampToValueAtTime(0, nowSeconds + rampSeconds);
        voice.oscillator.onended = null;
        voice.oscillator.stop(nowSeconds + rampSeconds);
      }
      voices.clear();
    },
    playTestSound(_nowMs: number): void {
      if (context === null) return;
      // One pattern at the starting level, from now: no alert, no repeat, nothing after it (12.2).
      const nowSeconds = context.currentTime;
      for (const note of testSoundNotes(config)) {
        scheduleNote(note, nowSeconds + note.atMs / 1000);
      }
    },
    schedule,
  };
}
