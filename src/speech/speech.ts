// Speech queue (design, "Speech"; Requirements 13.1 to 13.4, 13.7, 13.12). Pure: no DOM, no clock, no speech API.
// speech.dom.ts is the only module that calls speechSynthesis; it takes SpeechItems from here in order.
//
// Only the sentences of 13.1 to 13.3 are queued: a non-urgent Target's sentence, a confirmed Urgent_Target's
// sentence, and spelled text from SPEAK, passed through exactly as spelled. In a Demo_Session each sentence item is
// preceded by its own "Demo." item (13.12). The Message_Strip and the Session_Log never read these items, so they
// never carry "Demo." (13.13).
//
// An urgent item has interrupt set on its first item. The adapter cancels the utterance in progress when it takes
// such an item, and enqueueSpeech has already dropped every item queued before it (13.7).

import {
  DEMO_SPOKEN_WORD,
  isSpokenTargetId,
  isTargetId,
  sentence,
  URGENT_TARGET_IDS,
  type UrgentTargetId,
} from '../copy/index.ts';
import type { EngineEvent } from '../selection/types.ts';

export type SpeechItem = {
  kind: 'demo-word' | 'sentence';
  text: string;
  urgent: boolean;
  interrupt: boolean;
};

export function isUrgentSpeechKey(key: string): key is UrgentTargetId {
  return (URGENT_TARGET_IDS as readonly string[]).includes(key);
}

// One sentence, with "Demo." in front of it in a Demo_Session. Only the first item of an urgent group interrupts.
function sentenceItems(text: string, urgent: boolean, demoSession: boolean): SpeechItem[] {
  if (!demoSession) return [{ kind: 'sentence', text, urgent, interrupt: urgent }];
  return [
    { kind: 'demo-word', text: DEMO_SPOKEN_WORD, urgent, interrupt: urgent },
    { kind: 'sentence', text, urgent, interrupt: false },
  ];
}

// The items one engine event adds to speech, in order. Events other than selection and speak add nothing.
export function speechItemsForEvent(event: EngineEvent, demoSession: boolean): SpeechItem[] {
  if (event.kind === 'selection') {
    // CALL and CAN'T BREATHE open a Confirm_Offer and speak nothing (13.2). Their sentence comes from the speak event.
    if (isUrgentSpeechKey(event.id) || !isSpokenTargetId(event.id)) return [];
    return sentenceItems(sentence(event.id), false, demoSession);
  }
  if (event.kind === 'speak') {
    if (isUrgentSpeechKey(event.textKey)) return sentenceItems(sentence(event.textKey), true, demoSession);
    // Spelled text is upper case, so it never equals a Target id. An id here would be a wrong event: say nothing.
    if (event.textKey.length === 0 || isTargetId(event.textKey)) return [];
    return sentenceItems(event.textKey, false, demoSession);
  }
  return [];
}

// Adds items to the queue. An interrupting item drops every queued item before it, and goes first.
export function enqueueSpeech(queue: readonly SpeechItem[], items: readonly SpeechItem[]): SpeechItem[] {
  let next: SpeechItem[] = [...queue];
  for (const item of items) {
    if (item.interrupt) next = [];
    next.push(item);
  }
  return next;
}

// Takes the next item to speak. item is null when the queue is empty.
export function takeSpeech(queue: readonly SpeechItem[]): { item: SpeechItem | null; rest: SpeechItem[] } {
  const [item, ...rest] = queue;
  return { item: item ?? null, rest };
}
