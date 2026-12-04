// The fixed demo script (Requirement 6.6, task 11.3): the Targets the Demo_Pointer aims at, per Level.
//
// Data only: target ids, never geometry (the Layout_Table owns positions). No script contains an Urgent_Target
// or a Confirm_Target, so a demo can never send an alert or a call. Level 3's script spells one word from the
// reviewed demo word list in src/copy/ and then selects SPEAK.
//
// Level 2 aims only at page 1 (the needs shown before any MORE press), so the script never has to know about
// paging. Imports only src/copy/ and the Level type.

import { DEMO_WORDS, type DemoWord, type TargetId, type LetterTargetId } from '../copy/index.ts';
import type { Level } from '../selection/types.ts';

/** The word Level 3's demo script spells. It is one of the reviewed DEMO_WORDS (copy, 6.6). */
export const DEMO_SCRIPT_WORD: DemoWord = DEMO_WORDS[0];

/** The letter Target id for one letter of a demo word, for example 'H' to 'letter-h'. */
export function letterTargetId(letter: string): LetterTargetId {
  const lower = letter.toLowerCase();
  if (!/^[a-z]$/.test(lower)) throw new Error(`demo-script: not a letter: ${letter}`);
  return `letter-${lower}` as LetterTargetId;
}

/** The ids that spell a word, one letter Target each, in order. */
export function spellingIds(word: string): readonly TargetId[] {
  return [...word].map(letterTargetId);
}

/** The ordered Target ids the Demo_Pointer aims at, per Level (Requirement 6.6). */
export const DEMO_SCRIPTS: Readonly<Record<Level, readonly TargetId[]>> = {
  1: ['yes', 'no', 'yes', 'no'],
  2: ['mouth-dry', 'pain', 'suction', 'move-me'],
  3: [...spellingIds(DEMO_SCRIPT_WORD), 'speak'],
};

/** The demo script for a Level. */
export function demoScript(level: Level): readonly TargetId[] {
  return DEMO_SCRIPTS[level];
}
