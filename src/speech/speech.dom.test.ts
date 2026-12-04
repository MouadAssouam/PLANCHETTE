// Feature: first-slice, Property 8: SAF-6a — speech is exactly the selected sentences, in order
//
// The adapter half of SAF-6 (task 14.8; Requirements 13.7, 13.8, 13.10, 13.12, 21.1, 21.2): one utterance per
// SpeechItem in order, the urgent interrupt, the "Demo." utterance of a Demo_Session, the voice choice and the
// failure paths, all against a fake speechSynthesis. The queue half is speech.test.ts and speech.saf-6.test.ts.
//
// No DOM: the adapter takes the synthesis object and the utterance factory as arguments, so plain Node runs it.

import { describe, expect, it } from 'vitest';
import { DEMO_SPOKEN_WORD, sentence } from '../copy/index.ts';
import { speechItemsForEvent } from './speech.ts';
import {
  createSpeechOutput,
  pickVoice,
  type SpeechSynthesisLike,
  type SpeechUtteranceLike,
  type SpeechVoiceLike,
} from './speech.dom.ts';

// ---- A fake speechSynthesis ------------------------------------------------------------------------------------

type Call = { kind: 'speak'; text: string; voice: SpeechVoiceLike | null; rate: number } | { kind: 'cancel' };

type Fake = {
  readonly synthesis: SpeechSynthesisLike;
  readonly calls: Call[];
  readonly utterances: SpeechUtteranceLike[];
  /** The texts spoken so far, in call order: read it after the call, it grows with the fake's calls. */
  spoken(): string[];
};

// Builds a fake with no voices (getVoices returns an empty list) unless voices are given.
function fakeSynthesis(options: { voices?: readonly SpeechVoiceLike[]; throwOnSpeak?: boolean } = {}): Fake {
  const calls: Call[] = [];
  const utterances: SpeechUtteranceLike[] = [];
  const voices = options.voices ?? [];
  const synthesis: SpeechSynthesisLike = {
    voices,
    getVoices: () => voices,
    speak(utterance) {
      utterances.push(utterance);
      calls.push({ kind: 'speak', text: utterance.text, voice: utterance.voice, rate: utterance.rate });
      if (options.throwOnSpeak === true) throw new Error('speak refused');
    },
    cancel() {
      calls.push({ kind: 'cancel' });
    },
  };
  return {
    synthesis,
    calls,
    utterances,
    spoken: () => calls.flatMap((call) => (call.kind === 'speak' ? [call.text] : [])),
  };
}

// The utterance factory a fake uses: a plain object with the four fields the adapter touches.
const makeUtterance = (text: string): SpeechUtteranceLike => ({
  text,
  voice: null,
  rate: 1,
  onend: null,
  onerror: null,
});

const LOCAL_EN: SpeechVoiceLike = { lang: 'en-GB', localService: true, name: 'Fake local English' };
const REMOTE_EN: SpeechVoiceLike = { lang: 'en-US', localService: false, name: 'Fake remote English' };
const LOCAL_FR: SpeechVoiceLike = { lang: 'fr-FR', localService: true, name: 'Fake local French' };
const REMOTE_DE: SpeechVoiceLike = { lang: 'de-DE', localService: false, name: 'Fake remote German' };

// ---- The two items a Demo_Session sends --------------------------------------------------------------

// A Demo_Session selection of YES: the "Demo." item first, then the sentence (13.12).
const DEMO_YES = speechItemsForEvent({ kind: 'selection', id: 'yes', tMs: 0 }, true);
// A confirmed CAN'T BREATHE, which interrupts: "Demo." first, both items interrupt-ready (13.7).
const URGENT_BREATHE = speechItemsForEvent({ kind: 'speak', textKey: 'cant-breathe', tMs: 0 }, true);

// ---- Tests -----------------------------------------------------------------------------------------------------

describe('SAF-6 speech adapter', () => {
  it('SAF-6 speaks one utterance per SpeechItem, in order', () => {
    const fake = fakeSynthesis({ voices: [LOCAL_EN] });
    const output = createSpeechOutput({ synthesis: fake.synthesis, makeUtterance });
    output.speakItems(DEMO_YES);
    expect(fake.spoken()).toEqual([DEMO_SPOKEN_WORD, sentence('yes')]);
    expect(fake.utterances).toHaveLength(2);
    expect(fake.calls.filter((call) => call.kind === 'cancel')).toHaveLength(0);
  });

  it('SAF-6 an item with interrupt cancels before it speaks (13.7)', () => {
    const fake = fakeSynthesis({ voices: [LOCAL_EN] });
    const output = createSpeechOutput({ synthesis: fake.synthesis, makeUtterance });
    output.speakItems(URGENT_BREATHE);
    // Cancel comes first: nothing of the sentence is left playing when the urgent one starts.
    expect(fake.calls[0]).toEqual({ kind: 'cancel' });
    expect(fake.spoken()).toEqual([DEMO_SPOKEN_WORD, sentence('cant-breathe')]);
  });

  it('SAF-10 in a Demo_Session "Demo." is its own utterance before the sentence (13.12)', () => {
    const fake = fakeSynthesis({ voices: [LOCAL_EN] });
    const output = createSpeechOutput({ synthesis: fake.synthesis, makeUtterance });
    output.speakItems(DEMO_YES);
    expect(DEMO_SPOKEN_WORD).toBe('Demo.');
    expect(fake.utterances[0]?.text).toBe(DEMO_SPOKEN_WORD);
    // The sentence that follows is unchanged: no "Demo." inside it (14.6).
    expect(fake.utterances[1]?.text).toBe(sentence('yes'));
    expect(sentence('yes').startsWith('Demo')).toBe(false);
  });

  it('SAF-6 available is false with no synthesis API and with no voices, true with a voice (13.8)', () => {
    const none = createSpeechOutput({ synthesis: null, makeUtterance });
    expect(none.available).toBe(false);
    expect(none.voice).toBeNull();

    const silent = createSpeechOutput({ synthesis: fakeSynthesis().synthesis, makeUtterance });
    expect(silent.available).toBe(false);
    expect(silent.voice).toBeNull();

    const voiced = createSpeechOutput({ synthesis: fakeSynthesis({ voices: [LOCAL_EN] }).synthesis, makeUtterance });
    expect(voiced.available).toBe(true);
    expect(voiced.voice).toEqual(LOCAL_EN);
  });

  it('SAF-6 pickVoice prefers a local English voice, then an English one, then any voice, then null (13.10)', () => {
    expect(pickVoice([REMOTE_DE, REMOTE_EN, LOCAL_EN, LOCAL_FR])).toEqual(LOCAL_EN);
    expect(pickVoice([REMOTE_DE, REMOTE_EN])).toEqual(REMOTE_EN);
    expect(pickVoice([REMOTE_DE, LOCAL_FR])).toEqual(REMOTE_DE);
    expect(pickVoice([])).toBeNull();
  });

  it('SAF-6 a speak that throws calls onFailure once and does not throw (13.8, 21.2)', () => {
    const fake = fakeSynthesis({ voices: [LOCAL_EN], throwOnSpeak: true });
    let failures = 0;
    const output = createSpeechOutput({
      synthesis: fake.synthesis,
      makeUtterance,
      onFailure: () => {
        failures += 1;
      },
    });
    expect(() => output.speakItems(DEMO_YES)).not.toThrow();
    // The loop keeps going, so both items were offered to the API, but the failure is reported once.
    expect(fake.spoken()).toHaveLength(2);
    expect(failures).toBe(1);
  });

  it('SAF-6 an utterance onerror calls onFailure, and only once', () => {
    const fake = fakeSynthesis({ voices: [LOCAL_EN] });
    let failures = 0;
    const output = createSpeechOutput({
      synthesis: fake.synthesis,
      makeUtterance,
      onFailure: () => {
        failures += 1;
      },
    });
    output.speakItems(DEMO_YES);
    expect(failures).toBe(0);
    fake.utterances[0]?.onerror?.({ error: 'synthesis-failed' });
    expect(failures).toBe(1);
    // A second error from the same or another utterance does not report again.
    fake.utterances[1]?.onerror?.({ error: 'audio-busy' });
    expect(failures).toBe(1);
  });

  it('SAF-6 with no synthesis the sentences are not spoken and onFailure is told, without throwing', () => {
    let failures = 0;
    const output = createSpeechOutput({
      synthesis: null,
      makeUtterance,
      onFailure: () => {
        failures += 1;
      },
    });
    expect(() => output.speakItems(DEMO_YES)).not.toThrow();
    expect(failures).toBe(1);
    expect(() => output.cancel()).not.toThrow();
  });

  it('SAF-6 every utterance uses the chosen voice and cancel reaches the API', () => {
    const fake = fakeSynthesis({ voices: [REMOTE_EN, LOCAL_EN] });
    const output = createSpeechOutput({ synthesis: fake.synthesis, makeUtterance });
    output.speakItems(DEMO_YES);
    for (const utterance of fake.utterances) expect(utterance.voice).toEqual(LOCAL_EN);
    output.cancel();
    expect(fake.calls.at(-1)).toEqual({ kind: 'cancel' });
  });
});

// ---- Spec candlelight-costume (CND-14): the board knows while speech is playing ----

describe('CND-14 the speech output reports while it is speaking', () => {
  it('CND-14: speaking is true from the first utterance until the last one ends, and the board is told at both edges', () => {
    const fake = fakeSynthesis({ voices: [LOCAL_EN] });
    const edges: boolean[] = [];
    const output = createSpeechOutput({ synthesis: fake.synthesis, makeUtterance, onSpeaking: (v) => edges.push(v) });
    expect(output.speaking).toBe(false);
    // Two items ("Demo." then the sentence) are two utterances: speaking holds until BOTH have ended.
    output.speakItems(DEMO_YES);
    expect(output.speaking).toBe(true);
    expect(edges).toEqual([true]);
    fake.utterances[0]!.onend?.();
    expect(output.speaking).toBe(true);          // the second is still to finish
    expect(edges).toEqual([true]);                // no second start
    fake.utterances[1]!.onend?.();
    expect(output.speaking).toBe(false);
    expect(edges).toEqual([true, false]);
  });

  it('CND-14: a failed utterance ends speech like a finished one, so the flames never lean forever', () => {
    const fake = fakeSynthesis({ voices: [LOCAL_EN] });
    const output = createSpeechOutput({ synthesis: fake.synthesis, makeUtterance });
    output.speakItems(DEMO_YES);
    fake.utterances[0]!.onerror?.({ error: 'synthesis-failed' });
    fake.utterances[1]!.onerror?.({ error: 'synthesis-failed' });
    expect(output.speaking).toBe(false);
  });

  it('CND-14: an interrupting item cancels what played, and a late end from the cancelled utterance does not end the new one', () => {
    const fake = fakeSynthesis({ voices: [LOCAL_EN] });
    const output = createSpeechOutput({ synthesis: fake.synthesis, makeUtterance });
    output.speakItems([{ kind: 'sentence', text: 'My mouth is dry.', urgent: false, interrupt: false }]);
    const stale = fake.utterances[0]!;
    // The urgent item interrupts: what played is cancelled, then the urgent sentence speaks.
    output.speakItems([{ kind: 'sentence', text: "I can't breathe. Please come now.", urgent: true, interrupt: true }]);
    expect(output.speaking).toBe(true);
    stale.onend?.();                              // the browser reports the cancelled one late
    expect(output.speaking).toBe(true);          // the urgent sentence is still speaking
    fake.utterances[1]!.onend?.();
    expect(output.speaking).toBe(false);
  });

  it('CND-14: cancel() ends speech at once', () => {
    const fake = fakeSynthesis({ voices: [LOCAL_EN] });
    const output = createSpeechOutput({ synthesis: fake.synthesis, makeUtterance });
    output.speakItems(DEMO_YES);
    output.cancel();
    expect(output.speaking).toBe(false);
  });
});

// ---- Voices that arrive after the start ----------------------------------------------------------------
//
// A browser lists its voices a moment after the page has started, and on a load from cache that moment comes after the
// board's first look for them: measured in the system browser, the list arrived at 70 ms and the board had concluded it had
// no speech — and said so, with the strip swollen, for the whole session — on a browser that had six voices.

describe('13.8, 13.10: voices the browser lists after the page has started are picked up', () => {
  /** A fake whose list starts empty, as on that load, and is published later through the browser's own event. */
  function lateVoices(): { synthesis: SpeechSynthesisLike; voices: SpeechVoiceLike[]; utterances: SpeechUtteranceLike[]; publish(): void } {
    const voices: SpeechVoiceLike[] = [];
    const listeners: (() => void)[] = [];
    const base = fakeSynthesis({ voices });
    return {
      voices,
      utterances: base.utterances,
      synthesis: { ...base.synthesis, addEventListener: (_type, listener) => { listeners.push(listener); } },
      publish: () => { for (const notify of listeners) notify(); },
    };
  }

  it('13.8: a board that found no voice at the start takes speech up when the list arrives, and tells the caller once', () => {
    const late = lateVoices();
    let told = 0;
    const output = createSpeechOutput({ synthesis: late.synthesis, makeUtterance, onVoicesChanged: () => { told += 1; } });
    expect(output.available).toBe(false);          // the first look, before the browser's list
    expect(output.voice).toBeNull();
    late.voices.push(LOCAL_EN);
    late.publish();
    expect(output.available).toBe(true);
    expect(output.voice).toBe(LOCAL_EN);
    expect(told).toBe(1);
    late.publish();                                // the same list again: nothing changed, nobody is told
    expect(told).toBe(1);
    // And what is said next carries the voice, as it would have from the start.
    output.speakItems(DEMO_YES);
    expect(late.utterances.map((u) => u.voice)).toEqual([LOCAL_EN, LOCAL_EN]);
  });

  it('13.8: a browser that never lists a voice stays without speech, and the caller is told nothing', () => {
    const late = lateVoices();
    let told = 0;
    const output = createSpeechOutput({ synthesis: late.synthesis, makeUtterance, onVoicesChanged: () => { told += 1; } });
    late.publish();
    expect(output.available).toBe(false);
    expect(told).toBe(0);
  });

  it('13.10, nurse item 12: a language without a voice at the start gets it when the list brings one', () => {
    const late = lateVoices();
    let told = 0;
    const output = createSpeechOutput({ synthesis: late.synthesis, makeUtterance, onVoicesChanged: () => { told += 1; } });
    late.voices.push(LOCAL_EN, REMOTE_DE);
    late.publish();
    expect(output.setLanguage?.('fr')).toBe(false);   // French chosen in the nurse menu, and no French voice yet
    expect(output.available).toBe(false);
    late.voices.push(LOCAL_FR);
    late.publish();
    expect(output.voice).toBe(LOCAL_FR);
    expect(output.available).toBe(true);
    expect(told).toBe(2);
  });

  it('13.8: a fake with no event to listen to is left as it was', () => {
    const fake = fakeSynthesis({ voices: [LOCAL_EN] });
    const output = createSpeechOutput({ synthesis: fake.synthesis, makeUtterance });
    expect(output.available).toBe(true);
    expect(output.voice).toBe(LOCAL_EN);
  });
});
