// The Speech_Output's browser adapter (task 14.8; Requirements 13.7, 13.8, 13.10, 13.12, 21.1, 21.2).
// The only module that touches speechSynthesis. It takes the synthesis object and the utterance factory as
// arguments, so speech.dom.test.ts drives it with a fake; in the browser main.ts passes window.speechSynthesis and
// `new SpeechSynthesisUtterance`. Every user-facing word still comes from src/copy/ through speech.ts's items.
//
// One utterance per SpeechItem, in order, so the "Demo." item of a Demo_Session is spoken as its own utterance and
// the sentence after it is left exactly as written (13.12, 14.6). An urgent item cancels what is playing first
// (13.7). Speech never blocks a selection: a missing API, a missing voice, a throwing speak or an utterance error
// all report the failure and carry on (13.8, SAF-6).

import type { SpeechItem } from './speech.ts';

/** The parts of SpeechSynthesisVoice this module uses. */
export type SpeechVoiceLike = {
  readonly lang: string;
  readonly localService: boolean;
  readonly name: string;
};

/** The parts of SpeechSynthesisUtterance this module uses. */
export type SpeechUtteranceLike = {
  readonly text: string;
  lang?: string;
  voice: SpeechVoiceLike | null;
  readonly rate: number;
  onend: (() => void) | null;
  onerror: ((event: { readonly error: string }) => void) | null;
};

/** The parts of SpeechSynthesis this module uses. Real objects have `voices`; a fake may only have getVoices(). */
export type SpeechSynthesisLike = {
  readonly voices?: readonly SpeechVoiceLike[] | undefined;
  getVoices?(): readonly SpeechVoiceLike[];
  /** The browser's way of saying its list of voices has changed — the list can arrive after the page has started. */
  addEventListener?(type: 'voiceschanged', listener: () => void): void;
  speak(utterance: SpeechUtteranceLike): void;
  cancel(): void;
};

/** Builds an utterance for a text. In the browser: `(text) => new SpeechSynthesisUtterance(text)`. */
export type SpeechSynthesisFactory = (text: string) => SpeechUtteranceLike;

export type SpeechOutput = {
  /** False when speech cannot run here: no synthesis API or no voice (13.8). The caller shows the drawer notice. */
  readonly available: boolean;
  /** The chosen voice, or null. */
  readonly voice: SpeechVoiceLike | null;
  /** Speaks each item as its own utterance, in order. If an item has `interrupt`, what is playing is cancelled first (13.7). */
  speakItems(items: readonly SpeechItem[]): void;
  /** Selects the voice for `langCode` ('en' | 'fr' | 'es'). Returns true if a matching voice exists (nurse item 12). */
  setLanguage?(langCode: string): boolean;
  /** Cancels everything. */
  cancel(): void;
  /** True while at least one utterance of this output is still to finish (spoken or failed). Read, never a clock. */
  readonly speaking: boolean;
};

/** Picks a local voice matching `langPrefix` first, then any matching voice, or null if none exists on the device. */
export function pickVoiceForLang(voices: readonly SpeechVoiceLike[], langPrefix: string): SpeechVoiceLike | null {
  const prefix = langPrefix.toLowerCase();
  const matches = (voice: SpeechVoiceLike): boolean => voice.lang.toLowerCase().startsWith(prefix);
  return voices.find((voice) => voice.localService && matches(voice)) ?? voices.find(matches) ?? null;
}

/**
 * The voice to use (13.10): a local English voice first, then any English voice, then any voice at all, then null
 * when the device has none (13.8).
 */
export function pickVoice(voices: readonly SpeechVoiceLike[]): SpeechVoiceLike | null {
  return pickVoiceForLang(voices, 'en') ?? voices[0] ?? null;
}

/** window.speechSynthesis when the browser has one, else null. Safe in Node: it only reads a guarded global. */
export function browserSpeechSynthesis(): SpeechSynthesisLike | null {
  if (typeof window === 'undefined') return null;
  const withSpeech = window as Window & { readonly speechSynthesis?: SpeechSynthesisLike };
  return withSpeech.speechSynthesis ?? null;
}

/** The browser's utterance constructor, or null outside a browser. */
function browserUtteranceFactory(): SpeechSynthesisFactory | null {
  if (typeof SpeechSynthesisUtterance === 'undefined') return null;
  // The DOM's handlers take an event argument, and its voice type carries more fields than the adapter reads. The
  // adapter only ever assigns its own handlers and reads the four fields above, so this cast is the one boundary
  // between the DOM types and the structural types a fake shares.
  return (text) => new SpeechSynthesisUtterance(text) as unknown as SpeechUtteranceLike;
}

/** The voices a synthesis object has, from `voices` or from getVoices(). */
function voicesOf(synthesis: SpeechSynthesisLike): readonly SpeechVoiceLike[] {
  const direct = synthesis.voices;
  if (direct !== undefined && direct.length > 0) return direct;
  return synthesis.getVoices?.() ?? [];
}

/**
 * Wraps a speechSynthesis object. `available` is false when there is no synthesis API, no voice or no way to build an
 * utterance; the caller then shows the "Speech is not available on this device." notice (13.8). speakItems speaks one
 * utterance per item in order, cancelling first when an item interrupts (13.7). It never throws: a failed utterance
 * calls onFailure once and the rest are still tried, so a selection is never blocked (SAF-6, 21.2).
 */
export function createSpeechOutput(options: {
  readonly synthesis: SpeechSynthesisLike | null;
  readonly makeUtterance?: SpeechSynthesisFactory;
  readonly onFailure?: () => void;
  /**
   * Called when the browser's list of voices has changed and the voice to use with it: the list can be
   * published after the page has started, and what was concluded without it — `available`, above all — is concluded again.
   */
  readonly onVoicesChanged?: () => void;
  /** Called with true when the first utterance starts and with false when the last one has finished or failed (CND-14). */
  readonly onSpeaking?: (speaking: boolean) => void;
}): SpeechOutput {
  const synthesis = options.synthesis;
  const makeUtterance = options.makeUtterance ?? browserUtteranceFactory();
  let activeLang = 'en';
  let voice = synthesis === null ? null : pickVoice(voicesOf(synthesis));
  // The browser lists its voices a moment after the page has started, and on a load from cache that moment comes after
  // this first look: measured in the system browser, the list arrived at 70 ms and the board had already
  // concluded it had no speech — and said so, with the strip swollen, for the whole session. So the voice is picked again
  // whenever the list changes, and `available` reads the voice, not a verdict of the first moment.
  const pickAgain = (): void => {
    if (synthesis === null) return;
    const before = voice;
    voice = pickVoiceForLang(voicesOf(synthesis), activeLang) ?? (activeLang === 'en' ? pickVoice(voicesOf(synthesis)) : null);
    if (before !== voice) options.onVoicesChanged?.();
  };
  synthesis?.addEventListener?.('voiceschanged', pickAgain);

  // Reports a failure at most once per output, so one broken utterance does not flood the caller with notices.
  let failureReported = false;
  const reportFailure = (): void => {
    if (failureReported) return;
    failureReported = true;
    options.onFailure?.();
  };

  // How many utterances are still to finish (spec candlelight-costume, CND-14): the board leans its flames toward the slip
  // from the first one to the last. An utterance that ends, errors or is cancelled by a later interrupt counts as done.
  // A cancelled utterance may still report its end later, so each one carries a token that is cleared when it is settled:
  // a stale end from a cancelled utterance never ends the one that replaced it.
  let outstanding = 0;
  let speaking = false;
  const live = new Set<{ live: boolean }>();
  const setSpeaking = (value: boolean): void => {
    if (speaking === value) return;
    speaking = value;
    options.onSpeaking?.(value);
  };
  const settle = (t: { live: boolean }): void => {
    if (!t.live) return;
    t.live = false;
    live.delete(t);
    outstanding = Math.max(0, outstanding - 1);
    if (outstanding === 0) setSpeaking(false);
  };
  const begin = (t: { live: boolean }): void => {
    outstanding += 1;
    live.add(t);
    setSpeaking(true);
  };

  const cancel = (): void => {
    if (synthesis === null) return;
    // What was playing is cut off: those utterances never report an end, so they settle here.
    for (const t of live) settle(t);
    try {
      synthesis.cancel();
    } catch {
      // A cancel that throws leaves nothing to do here; the next speak is independent.
    }
  };

  return {
    get available(): boolean {
      return synthesis !== null && voice !== null && makeUtterance !== null;
    },
    get voice(): SpeechVoiceLike | null {
      return voice;
    },
    cancel,
    setLanguage(langCode: string): boolean {
      activeLang = langCode;
      if (synthesis === null) return false;
      const matched = pickVoiceForLang(voicesOf(synthesis), langCode);
      if (matched !== null) {
        voice = matched;
        return true;
      }
      // Keep English fallback voice only when English was requested; for fr/es without a voice, report missing (item 12).
      voice = langCode === 'en' ? pickVoice(voicesOf(synthesis)) : null;
      return voice !== null;
    },
    speakItems(items: readonly SpeechItem[]): void {
      if (synthesis === null || makeUtterance === null) {
        if (items.length > 0) reportFailure();
        return;
      }
      // When a non-English language has no voice on this device, skip speaking so we don't speak French/Spanish
      // in an unintelligible English accent (nurse item 12); sentences stay at 8vmin on screen.
      if (activeLang !== 'en' && voice === null) return;
      // An interrupting item clears what is playing before its own utterance starts (13.7). The queue has already
      // dropped the items before it, so cancelling the audible one is all that is left.
      if (items.some((item) => item.interrupt)) cancel();
      for (const item of items) {
        let utterance: SpeechUtteranceLike;
        try {
          utterance = makeUtterance(item.text);
        } catch {
          reportFailure();
          continue;
        }
        utterance.voice = voice;
        if (voice !== null) utterance.lang = voice.lang;
        const t: { live: boolean } = { live: true };
        utterance.onerror = () => {
          reportFailure();
          settle(t);
        };
        utterance.onend = () => settle(t);
        try {
          begin(t);
          synthesis.speak(utterance);
        } catch {
          reportFailure();
          settle(t);
        }
      }
    },
    get speaking(): boolean {
      return speaking;
    },
  };
}
