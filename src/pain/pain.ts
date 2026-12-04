// Pure 3-step Pain_Flow state machine (Spec 3, Requirements 1 and 2; PAIN-1, PAIN-2, PAIN-3).
// No DOM, no clock, imports only src/copy/.
//
// Flow:
//   amount (0..10 | NOT SURE | NOT NOW)
//     -> 0 finishes immediately ("My pain is 0 out of 10."), logs score 0, returns null (nurse item 9)
//     -> 1..10 or NOT SURE advances to location
//     -> NOT NOW exits silently (logs "not answered" if source === 'recheck', blocker 2)
//   location (9 Body_Regions | SKIP | CHANGE NUMBER | NOT NOW)
//     -> CHANGE NUMBER clears amount and returns to amount before anything is spoken/logged (PAIN-2, blocker 1)
//     -> NOT NOW exits silently (logs "not answered" if recheck)
//     -> recheck + skipped amount + skipped location exits silently and logs "not answered" (blocker 2)
//     -> otherwise speaks & logs first-person sentence immediately and advances to optional kind (PAIN-2)
//   kind (SHARP | BURNING | ACHING | PRESSURE | NOT SURE | DONE)
//     -> kind speaks ONLY the kind sentence while strip displays "<base> <kind>" (blocker 8), logs 'pain-kind', exits
//     -> NOT SURE or DONE exits silently

import {
  BODY_REGION_IDS,
  PAIN_KIND_IDS,
  PAIN_KIND_SENTENCES,
  PAIN_PROMPTS,
  painSentence,
  type BodyRegionId,
  type PainKindId,
} from '../copy/index.ts';

export type PainStep = 'amount' | 'location' | 'kind';
export type PainSource = 'patient' | 'recheck';

export type PainState = {
  readonly step: PainStep;
  readonly source: PainSource;
  readonly amount: number | null;
  readonly location: BodyRegionId | null;
  readonly baseSentence: string | null;
};

export type PainEffect =
  | { readonly kind: 'none' }
  | {
      readonly kind: 'speak-and-log';
      readonly spokenText: string;
      readonly stripText: string;
      readonly logKind: 'pain' | 'pain-recheck' | 'pain-kind';
      readonly logAbout: string;
    }
  | {
      readonly kind: 'log-unanswered';
      readonly logKind: 'pain-recheck';
      readonly logAbout: string;
    };

export type PainStepResult = {
  readonly state: PainState | null;
  readonly effect: PainEffect;
};

const REGION_SET: ReadonlySet<string> = new Set<string>(BODY_REGION_IDS);
const KIND_SET: ReadonlySet<string> = new Set<string>(PAIN_KIND_IDS);

/** Starts a Pain_Flow at step 1 (amount) with nothing spoken or logged yet (PAIN-2). */
export function startPain(source: PainSource): PainState {
  return { step: 'amount', source, amount: null, location: null, baseSentence: null };
}

/** The calm prompt line for the active step (Requirements 1 and 2, PAIN-3). */
export function painPromptFor(state: PainState): string {
  switch (state.step) {
    case 'amount': return state.source === 'recheck' ? PAIN_PROMPTS.amountRecheck : PAIN_PROMPTS.amountPatient;
    case 'location': return PAIN_PROMPTS.location;
    case 'kind': return PAIN_PROMPTS.kind;
  }
}

/** Parses `pain-0`..`pain-10` into its integer score, or null if not a score target. */
export function painScoreFromTargetId(id: string): number | null {
  if (!id.startsWith('pain-')) return null;
  const raw = id.slice(5);
  if (!/^(?:10|[0-9])$/.test(raw)) return null;
  return Number(raw);
}

/** Parses `pain-loc-<region>` into a BodyRegionId, or null. */
export function painRegionFromTargetId(id: string): BodyRegionId | null {
  if (!id.startsWith('pain-loc-')) return null;
  const raw = id.slice(9);
  return REGION_SET.has(raw) ? (raw as BodyRegionId) : null;
}

/** Parses `pain-kind-<kind>` into a PainKindId, or null. */
export function painKindFromTargetId(id: string): PainKindId | null {
  if (!id.startsWith('pain-kind-')) return null;
  const raw = id.slice(10);
  return KIND_SET.has(raw) ? (raw as PainKindId) : null;
}

/** True when `id` is any Pain_Flow target id. */
export function isPainTargetId(id: string): boolean {
  return (
    painScoreFromTargetId(id) !== null ||
    painRegionFromTargetId(id) !== null ||
    painKindFromTargetId(id) !== null ||
    id === 'pain-skip-amount' ||
    id === 'pain-not-now' ||
    id === 'pain-change-number' ||
    id === 'pain-skip-location' ||
    id === 'pain-kind-not-sure' ||
    id === 'pain-done'
  );
}

/** Structured summary for Session_Log `about` containing ONLY patient-selected fields (PAIN-1). */
export function formatPainLogAbout(amount: number | null, location: BodyRegionId | null): string {
  const parts: string[] = [];
  if (amount !== null) parts.push(`${amount}/10`);
  if (location !== null) parts.push(location);
  return parts.length > 0 ? parts.join(', ') : 'unspecified';
}

/** Advances the Pain_Flow for one selected target id. Pure: never mutates `state`. */
export function stepPainSelection(state: PainState, targetId: string): PainStepResult {
  if (state.step === 'amount') {
    if (targetId === 'pain-not-now') {
      return state.source === 'recheck'
        ? { state: null, effect: { kind: 'log-unanswered', logKind: 'pain-recheck', logAbout: 'not answered' } }
        : { state: null, effect: { kind: 'none' } };
    }
    if (targetId === 'pain-skip-amount') {
      return {
        state: { ...state, step: 'location', amount: null },
        effect: { kind: 'none' },
      };
    }
    const score = painScoreFromTargetId(targetId);
    if (score !== null) {
      // Score 0 finishes immediately without asking location or kind (nurse item 9).
      if (score === 0) {
        const text = painSentence(0, null);
        return {
          state: null,
          effect: {
            kind: 'speak-and-log',
            spokenText: text,
            stripText: text,
            logKind: state.source === 'recheck' ? 'pain-recheck' : 'pain',
            logAbout: formatPainLogAbout(0, null),
          },
        };
      }
      return {
        state: { ...state, step: 'location', amount: score },
        effect: { kind: 'none' },
      };
    }
    return { state, effect: { kind: 'none' } };
  }

  if (state.step === 'location') {
    // CHANGE NUMBER returns to amount clearing the selected score before anything is spoken or logged (PAIN-2, blocker 1).
    if (targetId === 'pain-change-number') {
      return {
        state: { ...state, step: 'amount', amount: null, location: null, baseSentence: null },
        effect: { kind: 'none' },
      };
    }
    if (targetId === 'pain-not-now') {
      return state.source === 'recheck'
        ? { state: null, effect: { kind: 'log-unanswered', logKind: 'pain-recheck', logAbout: 'not answered' } }
        : { state: null, effect: { kind: 'none' } };
    }
    const region = painRegionFromTargetId(targetId);
    const isSkip = targetId === 'pain-skip-location';
    if (region !== null || isSkip) {
      const location = isSkip ? null : region;
      // Nurse re-check double-skip speaks nothing and logs "not answered" (blocker 2).
      if (state.source === 'recheck' && state.amount === null && location === null) {
        return {
          state: null,
          effect: { kind: 'log-unanswered', logKind: 'pain-recheck', logAbout: 'not answered' },
        };
      }
      const base = painSentence(state.amount, location);
      return {
        state: { ...state, step: 'kind', location, baseSentence: base },
        effect: {
          kind: 'speak-and-log',
          spokenText: base,
          stripText: base,
          logKind: state.source === 'recheck' ? 'pain-recheck' : 'pain',
          logAbout: formatPainLogAbout(state.amount, location),
        },
      };
    }
    return { state, effect: { kind: 'none' } };
  }

  // Step 3: kind (optional follow-up).
  if (targetId === 'pain-done' || targetId === 'pain-kind-not-sure') {
    return { state: null, effect: { kind: 'none' } };
  }
  const painKind = painKindFromTargetId(targetId);
  if (painKind !== null) {
    const kindText = PAIN_KIND_SENTENCES[painKind];
    // Speak ONLY the follow-up sentence, while displaying score + site + kind together in the strip (blocker 8).
    const combined = state.baseSentence !== null ? `${state.baseSentence} ${kindText}` : kindText;
    return {
      state: null,
      effect: {
        kind: 'speak-and-log',
        spokenText: kindText,
        stripText: combined,
        logKind: 'pain-kind',
        logAbout: painKind,
      },
    };
  }
  return { state, effect: { kind: 'none' } };
}
