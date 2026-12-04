// Unit tests for Vercel serverless handler api/suggest.ts (AI-1 to AI-4, NEV-1, NEV-3, NEV-5, NEV-6).
import { describe, expect, it } from 'vitest';
import { handleSuggestRequest, SUGGEST_SYSTEM_PROMPT } from './suggest.ts';

describe('api/suggest.ts serverless handler (AI-1, AI-4, NEV-1, NEV-3, NEV-5, NEV-6)', () => {
  it('AI-1: rejects non-POST methods and unsupported suggestion kinds', async () => {
    expect((await handleSuggestRequest({ method: 'GET' })).status).toBe(405);
    expect((await handleSuggestRequest({ method: 'POST', body: { kind: 'diagnose', text: 'pain' } })).status).toBe(400);
  });

  it('NEV-5: rejects payloads carrying orientation cards, bedside logs, or camera frames', async () => {
    const withLog = await handleSuggestRequest({ method: 'POST', body: { kind: 'complete', text: 'WA', bedsideLog: [] } });
    expect(withLog.status).toBe(400);
    const withCard = await handleSuggestRequest({ method: 'POST', body: { kind: 'complete', text: 'WA', orientationCard: {} } });
    expect(withCard.status).toBe(400);
    const withFrame = await handleSuggestRequest({ method: 'POST', body: { kind: 'complete', text: 'WA', frame: 'base64' } });
    expect(withFrame.status).toBe(400);
  });

  it('NEV-6: returns clean local fallback when no API key is configured', async () => {
    const res = await handleSuggestRequest({ method: 'POST', body: { kind: 'complete', text: 'WA', lang: 'en' } }, {});
    expect(res.status).toBe(200);
    expect(res.body.source).toBe('local');
    expect(res.body.options).toContain('WATER');

    const askRes = await handleSuggestRequest({ method: 'POST', body: { kind: 'ask-options', text: 'Are you too hot?', lang: 'en' } }, {});
    expect(askRes.status).toBe(200);
    expect(askRes.body.options).toEqual(['TOO HOT', 'TOO COLD', 'OK']);
  });

  it('NEV-1, NEV-3: system prompt explicitly forbids diagnosis, clinical assessment, and medical answers', () => {
    expect(SUGGEST_SYSTEM_PROMPT).toMatch(/never diagnose/i);
    expect(SUGGEST_SYSTEM_PROMPT).toMatch(/medical questions/i);
  });
});
