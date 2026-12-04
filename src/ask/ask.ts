// Pure Ask_Mode state machine (Spec 3, Requirement 3; ATT-1, ATT-2, ATT-3, NEV-1, NEV-2, SAF-6).
// No DOM, no clock, imports only src/copy/.
//
// Rules:
// - One question on screen at a time (ATT-1).
// - Every question ALWAYS offers NOT SURE (or SOMETHING ELSE) and NOT NOW (ATT-3).
// - Choices are frozen at creation and never mutate once shown to the patient (product.md item 8).
// - Question text capped at 60 chars, custom choices at 18 chars so labels stay >= 6vmin (nurse review item 14).
// - Nurse gets a calm non-blocking warning if a yes/no question contains the whole word "or" (tone.md).

import {
  ASK_OR_WARNING,
  ASK_PRESETS,
  ASK_STANDARD_LABELS,
  ASK_STANDARD_SENTENCES,
  type AskPresetId,
} from '../copy/index.ts';

export const ASK_QUESTION_MAX_CHARS = 60;
export const ASK_CHOICE_MAX_CHARS = 18;
export const ASK_MAX_CUSTOM_CHOICES = 3;

export type AskChoice = {
  readonly id: string;
  readonly label: string;
  readonly spoken: string;
};

export type AskSession = {
  readonly id: number;
  readonly question: string;
  readonly choices: readonly AskChoice[];
  readonly sentAtMs: number;
};

export type AskAnswerResult = {
  readonly spokenText: string;
  readonly stripText: string;
  readonly choiceLabel: string;
};

function normaliseSpace(text: string): string {
  return text.trim().replace(/\s+/g, ' ');
}

/**
 * `text` capped at `maxChars` UTF-16 code units, which is what the board's text measurement counts. A character
 * outside the Basic Multilingual Plane takes two code units and is never split in half: if the cap would cut one, the
 * whole character goes.
 */
function capUnits(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const head = text.slice(0, maxChars);
  // A high surrogate at the cut is the first half of a character: drop it.
  const last = head.charCodeAt(head.length - 1);
  return last >= 0xD800 && last <= 0xDBFF ? head.slice(0, -1) : head;
}

/**
 * A choice label as the board shows it: upper case, capped. The cap comes after the case change, because uppercasing can
 * lengthen a string (the Greek iota-subscript letters expand to two characters each) and a label capped first could
 * come out over the cap.
 */
function capLabel(text: string, maxChars: number): string {
  return capUnits(text.toUpperCase(), maxChars);
}

function spokenForChoice(label: string): string {
  const upper = label.toUpperCase();
  if (upper === ASK_STANDARD_LABELS.yes) return ASK_STANDARD_SENTENCES.yes;
  if (upper === ASK_STANDARD_LABELS.no) return ASK_STANDARD_SENTENCES.no;
  if (upper === ASK_STANDARD_LABELS.notSure) return ASK_STANDARD_SENTENCES.notSure;
  if (upper === ASK_STANDARD_LABELS.somethingElse) return ASK_STANDARD_SENTENCES.somethingElse;
  if (upper === ASK_STANDARD_LABELS.notNow) return ASK_STANDARD_SENTENCES.notNow;
  return label;
}

/**
 * Creates an immutable Ask_Session with capped text lengths and mandatory ATT-3 fallback choices
 * (NOT SURE or SOMETHING ELSE, plus NOT NOW). Returns null if the question text is empty after trimming.
 */
export function createAskSession(
  id: number,
  rawQuestion: string,
  rawChoices: readonly string[],
  sentAtMs: number,
): AskSession | null {
  // The question keeps the case the nurse wrote it in; only the cap applies, never splitting a character.
  const question = capUnits(normaliseSpace(rawQuestion), ASK_QUESTION_MAX_CHARS);
  if (question.length === 0) return null;

  const cleaned: string[] = [];
  const seen = new Set<string>();
  for (const raw of rawChoices) {
    const label = capLabel(normaliseSpace(raw), ASK_CHOICE_MAX_CHARS);
    if (label.length === 0 || seen.has(label)) continue;
    // Standard ATT-3 fallbacks are appended in their fixed positions below.
    if (label === ASK_STANDARD_LABELS.notNow) continue;
    if (label === ASK_STANDARD_LABELS.notSure || label === ASK_STANDARD_LABELS.somethingElse) {
      seen.add(label);
      cleaned.push(label);
      continue;
    }
    if (cleaned.length < ASK_MAX_CUSTOM_CHOICES) {
      seen.add(label);
      cleaned.push(label);
    }
  }

  // Default to YES / NO when the nurse leaves custom choices blank.
  const primary = cleaned.filter(
    (c) => c !== ASK_STANDARD_LABELS.notSure && c !== ASK_STANDARD_LABELS.somethingElse,
  );
  const baseLabels = primary.length > 0 ? primary.slice(0, ASK_MAX_CUSTOM_CHOICES) : [ASK_STANDARD_LABELS.yes, ASK_STANDARD_LABELS.no];

  // ATT-3: ALWAYS include NOT SURE or SOMETHING ELSE, and always include NOT NOW.
  const uncertaintyLabel = seen.has(ASK_STANDARD_LABELS.somethingElse)
    ? ASK_STANDARD_LABELS.somethingElse
    : ASK_STANDARD_LABELS.notSure;

  const finalLabels = [...baseLabels, uncertaintyLabel, ASK_STANDARD_LABELS.notNow];
  const choices: readonly AskChoice[] = Object.freeze(
    finalLabels.map((label, index) =>
      Object.freeze({
        id: `ask-choice-${index}`,
        label,
        spoken: spokenForChoice(label),
      }),
    ),
  );

  return Object.freeze({ id, question, choices, sentAtMs });
}

/** Builds an Ask_Session from one of the built-in bedside presets (Requirement 3.1). */
export function createPresetAskSession(id: number, presetId: AskPresetId, sentAtMs: number): AskSession {
  const preset = ASK_PRESETS[presetId];
  const session = createAskSession(id, preset.question, preset.choices, sentAtMs);
  if (session === null) throw new Error(`ask: invalid preset ${presetId}`);
  return session;
}

/** True when `targetId` matches one of the active Ask_Session's choices. */
export function isAskChoiceTargetId(targetId: string): boolean {
  return /^ask-choice-\d+$/.test(targetId);
}

/** Characters measured in src/board/text-fit.ts: stripView refuses anything outside this set loudly. */
const MEASURED_STRIP_CHAR = /^[A-Za-wy0-9 ',.:?]+$/;

/**
 * Resolves a patient dwell selection in an Ask_Session.
 * Speaks the plain answer verbatim; displays "<question> <answer>" in the Message_Strip so a nurse at the glass sees
 * what was answered (nurse review item 14), keeping the strip text inside text-fit.ts's measured character set.
 */
export function answerAskSession(session: AskSession, targetId: string): AskAnswerResult | null {
  const choice = session.choices.find((c) => c.id === targetId);
  if (choice === undefined) return null;
  const combined = `${session.question} ${choice.spoken}`;
  const stripText = MEASURED_STRIP_CHAR.test(combined)
    ? combined
    : MEASURED_STRIP_CHAR.test(choice.spoken)
      ? choice.spoken
      : choice.spoken.toUpperCase().replace(/[^A-Z0-9 ',.:?]/g, ' ').replace(/\s+/g, ' ').trim();
  return {
    spokenText: choice.spoken,
    stripText,
    choiceLabel: choice.label,
  };
}

/**
 * Returns the calm nurse warning when a yes/no question contains whole-word "or" (tone.md; nurse review item 14),
 * or null otherwise.
 */
export function askQuestionWarning(rawQuestion: string, customChoices: readonly string[]): string | null {
  const hasCustom = customChoices.some((c) => normaliseSpace(c).length > 0);
  if (hasCustom) return null;
  return /\bor\b/i.test(rawQuestion) ? ASK_OR_WARNING : null;
}
