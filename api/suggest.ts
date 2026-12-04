// Vercel serverless function: /api/suggest (Spec 4, Req 6.6; AI-1 to AI-4, NEV-1, NEV-3, NEV-5, NEV-6).
// Provider API keys come ONLY from server environment variables (`process.env`), never bundled into src/.
// When no provider key is configured, returns a clean local-fallback JSON response with HTTP 200 so deployments
// without an AI key work cleanly with zero errors.

import { stripNames } from '../src/api/strip-names.ts';
import { localAskFallbackChoices, predictCompletions } from '../src/predict/predict.ts';
import type { LanguageCode } from '../src/copy/index.ts';

export type ServerlessReq = {
  readonly method?: string;
  readonly body?: unknown;
};

export type ServerlessRes = {
  status(code: number): ServerlessRes;
  json(payload: unknown): void;
  setHeader?(name: string, value: string): void;
};

const ALLOWED_KINDS = new Set(['complete', 'ask-options', 'translate']);
const ALLOWED_LANGS = new Set<LanguageCode>(['en', 'fr', 'es']);
const MAX_TEXT_CHARS = 240;

/** System prompt rules enforced if an upstream LLM provider key is configured (NEV-1, NEV-3). */
export const SUGGEST_SYSTEM_PROMPT =
  'You assist an ICU talking board. Return JSON only. Never diagnose, assess pain or delirium, answer medical questions, or add commentary. Keep every choice short (<= 18 chars) and plain.';

function fallbackPayload(kind: string, text: string, lang: LanguageCode): Record<string, unknown> {
  if (kind === 'complete') {
    return { source: 'local', options: predictCompletions(text, lang, 3), translatedText: null };
  }
  if (kind === 'ask-options') {
    return { source: 'local', options: localAskFallbackChoices(text), translatedText: null };
  }
  return { source: 'local', options: [], translatedText: null };
}

/** Pure handler testable without a live HTTP server or API key. */
export async function handleSuggestRequest(
  req: ServerlessReq,
  env: Readonly<Record<string, string | undefined>> = {},
): Promise<{ readonly status: number; readonly body: Record<string, unknown> }> {
  if (req.method !== 'POST') {
    return { status: 405, body: { error: 'Method not allowed' } };
  }
  const raw = typeof req.body === 'string'
    ? (() => { try { return JSON.parse(req.body) as unknown; } catch { return null; } })()
    : req.body;
  if (raw === null || typeof raw !== 'object') {
    return { status: 400, body: { error: 'Invalid request body' } };
  }
  const obj = raw as Record<string, unknown>;
  const kind = typeof obj.kind === 'string' ? obj.kind : '';
  if (!ALLOWED_KINDS.has(kind)) {
    return { status: 400, body: { error: 'Unsupported suggestion kind' } };
  }
  // Defense-in-depth NEV-5: reject payloads carrying orientation cards, bedside logs, or image/frame fields.
  if ('orientationCard' in obj || 'bedsideLog' in obj || 'log' in obj || 'frame' in obj || 'image' in obj) {
    return { status: 400, body: { error: 'Disallowed payload field' } };
  }
  const rawText = typeof obj.text === 'string' ? obj.text : '';
  const lang: LanguageCode = typeof obj.lang === 'string' && ALLOWED_LANGS.has(obj.lang as LanguageCode)
    ? (obj.lang as LanguageCode)
    : 'en';
  const cleanedText = stripNames(rawText).slice(0, MAX_TEXT_CHARS);
  if (cleanedText.length === 0) {
    return { status: 200, body: fallbackPayload(kind, '', lang) };
  }

  // Optional upstream AI call ONLY if server environment key is set; unconfigured deployments return local fallback cleanly.
  const apiKey = env.OPENAI_API_KEY ?? env.AI_SUGGEST_API_KEY;
  if (!apiKey) {
    return { status: 200, body: fallbackPayload(kind, cleanedText, lang) };
  }

  // If a provider key is configured, return local fallback on any upstream error so the endpoint stays resilient.
  try {
    const targetLang = typeof obj.targetLang === 'string' && ALLOWED_LANGS.has(obj.targetLang as LanguageCode)
      ? obj.targetLang
      : 'en';
    const userPrompt = kind === 'translate'
      ? `Translate literally from ${lang} to ${targetLang} without altering meaning. Return {"translatedText":"..."}: ${cleanedText}`
      : kind === 'ask-options'
        ? `Return {"options":["...","..."]} with 2 or 3 short uppercase answers (<=18 chars) for this bedside question: ${cleanedText}`
        : `Return {"options":["...","..."]} with up to 3 uppercase word completions for: ${cleanedText}`;
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: env.AI_SUGGEST_MODEL ?? 'gpt-4o-mini',
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: SUGGEST_SYSTEM_PROMPT },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    if (!response.ok) return { status: 200, body: fallbackPayload(kind, cleanedText, lang) };
    const data = (await response.json()) as { choices?: { message?: { content?: string } }[] };
    const content = data.choices?.[0]?.message?.content;
    if (!content) return { status: 200, body: fallbackPayload(kind, cleanedText, lang) };
    const parsed = JSON.parse(content) as Record<string, unknown>;
    if (kind === 'translate' && typeof parsed.translatedText === 'string') {
      return { status: 200, body: { source: 'ai', options: [], translatedText: parsed.translatedText.trim().slice(0, MAX_TEXT_CHARS) } };
    }
    if (Array.isArray(parsed.options)) {
      const options = parsed.options
        .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
        .map((v) => v.trim().slice(0, 18).toUpperCase())
        .slice(0, 3);
      if (options.length > 0) return { status: 200, body: { source: 'ai', options, translatedText: null } };
    }
  } catch {
    // Fall back silently to local suggestions.
  }
  return { status: 200, body: fallbackPayload(kind, cleanedText, lang) };
}

/** Vercel serverless default export. */
export default async function handler(req: ServerlessReq, res: ServerlessRes): Promise<void> {
  res.setHeader?.('Cache-Control', 'no-store');
  const env = typeof process !== 'undefined' && process.env ? process.env : {};
  const result = await handleSuggestRequest(req, env);
  res.status(result.status).json(result.body);
}
