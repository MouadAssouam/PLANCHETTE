// Isolated optional AI suggestion client (Spec 4, Requirements 5 and 6; AI-1 to AI-4, NEV-4, NEV-5, NEV-6).
// THE ONLY module in src/ allowed to call fetch('/api/suggest', ...) (enforced by src/nev-6.network-scan.test.ts).
//
// Rules:
// - Accepts ONLY text + language + one of the 3 allowed kinds ('complete' | 'ask-options' | 'translate').
// - Never accepts or sends camera frames, head poses, orientation cards, or bedside logs (NEV-4, NEV-5).
// - Strips names before sending via stripNames() (AI-4).
// - Hard 2000 ms AbortController timeout -> falls back immediately to Local_Predictor and discards late answers (AI-3).
// - Completely optional: offline or unconfigured deployments return the local fallback cleanly (NEV-6).

import type { LanguageCode } from '../copy/index.ts';
import { localAskFallbackChoices, predictCompletions } from '../predict/predict.ts';
import { stripNames } from './strip-names.ts';

export const SUGGEST_ENDPOINT = '/api/suggest';
export const SUGGEST_TIMEOUT_MS = 2000;

export type SuggestKind = 'complete' | 'ask-options' | 'translate';

export type SuggestRequest = {
  readonly kind: SuggestKind;
  readonly text: string;
  readonly lang: LanguageCode;
  readonly targetLang?: LanguageCode;
  readonly knownNames?: readonly string[];
};

export type SuggestResult = {
  readonly kind: SuggestKind;
  readonly source: 'ai' | 'local';
  readonly options: readonly string[];
  readonly translatedText: string | null;
};

export type FetchLike = (
  input: string,
  init?: { readonly method: string; readonly headers: Record<string, string>; readonly body: string; readonly signal?: AbortSignal },
) => Promise<{ readonly ok: boolean; json(): Promise<unknown> }>;

/** Local zero-network fallback for every allowed SuggestKind (AI-3, NEV-6). */
export function localFallbackFor(request: SuggestRequest): SuggestResult {
  switch (request.kind) {
    case 'complete':
      return { kind: 'complete', source: 'local', options: predictCompletions(request.text, request.lang, 3), translatedText: null };
    case 'ask-options':
      return { kind: 'ask-options', source: 'local', options: localAskFallbackChoices(request.text), translatedText: null };
    case 'translate':
      return { kind: 'translate', source: 'local', options: [], translatedText: null };
  }
}

/** Formats the bilingual free-text strip showing verbatim patient text on line 1 and marked translation on line 2 (LNG-2, item 15). */
export function formatBilingualFreeText(originalText: string, translatedText: string | null): string {
  if (translatedText === null || translatedText.trim().length === 0) return originalText;
  return `${originalText}\nTranslation: ${translatedText.trim()}`;
}

/**
 * Calls same-origin `/api/suggest` with name-stripped text and a hard 2000 ms timeout.
 * Always resolves (never throws) to either validated AI suggestions or the immediate local fallback.
 */
export async function requestSuggestions(
  request: SuggestRequest,
  options?: { readonly fetchImpl?: FetchLike; readonly timeoutMs?: number },
): Promise<SuggestResult> {
  const fallback = localFallbackFor(request);
  const cleanedText = stripNames(request.text, request.knownNames ?? []).slice(0, 240);
  if (cleanedText.length === 0) return fallback;

  const fetchFn: FetchLike | undefined = options?.fetchImpl
    ?? (typeof fetch === 'function' ? (fetch as unknown as FetchLike) : undefined);
  if (fetchFn === undefined) return fallback;

  const timeoutMs = options?.timeoutMs ?? SUGGEST_TIMEOUT_MS;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const payload = JSON.stringify({
    kind: request.kind,
    text: cleanedText,
    lang: request.lang,
    targetLang: request.targetLang ?? 'en',
  });

  const networkPromise = fetchFn(SUGGEST_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: payload,
    signal: controller?.signal,
  })
    .then(async (res): Promise<SuggestResult> => {
      if (timedOut || !res.ok) return fallback;
      const body = (await res.json()) as Record<string, unknown> | null;
      if (timedOut || body === null || typeof body !== 'object') return fallback;
      if (request.kind === 'translate') {
        const translated = typeof body.translatedText === 'string' ? body.translatedText.trim().slice(0, 240) : null;
        return translated && translated.length > 0
          ? { kind: 'translate', source: 'ai', options: [], translatedText: translated }
          : fallback;
      }
      const rawOptions = Array.isArray(body.options) ? body.options : [];
      const cleaned = rawOptions
        .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
        .map((v) => v.trim().slice(0, 18).toUpperCase())
        .slice(0, 3);
      return cleaned.length > 0
        ? { kind: request.kind, source: body.source === 'ai' ? 'ai' : 'local', options: cleaned, translatedText: null }
        : fallback;
    })
    .catch(() => fallback);

  const timeoutPromise = new Promise<SuggestResult>((resolve) => {
    timer = setTimeout(() => {
      timedOut = true;
      controller?.abort();
      resolve(fallback);
    }, timeoutMs);
  });

  const winner = await Promise.race([networkPromise, timeoutPromise]);
  if (timer !== null) clearTimeout(timer);
  return winner;
}
