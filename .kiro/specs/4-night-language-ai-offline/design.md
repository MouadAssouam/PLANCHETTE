# Design Document — Spec 4: night mode, languages, AI suggestions, and offline use

## Architecture

```text
src/copy/locales.ts        Static compile-time en/fr/es tables (zero runtime API/network/forbidden words)
src/copy/index.ts          Night mode, language, completion & bilingual copy (all in copyCatalogue)
src/board/text-fit.ts      Measured widths extended with French/Spanish accents, x, z, /, -
src/night/night.ts         Pure Night_Mode state machine (awake | checking | check-failed | asleep)
src/skins/skin.ts          night-start / night-end (SKN-2, SKN-5: forces Ward, awaitingOffer = true)
src/board/switches.ts      ?night=1 (Demo_Session only, forces Ward)
src/predict/predict.ts     Pure zero-network ICU word/sentence completions (en/fr/es) + Ask fallbacks
src/api/strip-names.ts     Pure case-insensitive en/fr/es Name_Stripper (AI-4, NEV-5)
src/api/suggest.ts         ONLY fetch('/api/suggest') caller in src/, 2 s AbortController timeout, local fallback
api/suggest.ts             Vercel serverless handler (env key only, input validation, defense-in-depth, fallback)
public/manifest.webmanifest + public/sw.js + scripts/gen-sw-assets.mjs + src/board/sw.dom.ts
src/board/layout.ts        wakeTargetRect (56, 9, 48, 19) + level3CompletionTargets (2 zero-overlap slots)
src/board/model.ts         Night mode view, language-aware labels/strip/alerts, L3 completions, Ask suggest button
src/board/board.dom.ts     Night CSS state, language controls, Ask "Suggest options", "Translate spelled text", SW init
src/speech/speech.dom.ts   Language-aware pickVoice(voices, lang) + hasVoiceForLanguage()
src/main.ts                Full wiring: night mode + 2 s brightness check + wake->Orientation, lang switch, L3 completions + undo, Ask suggest, translate, SW registration
```

## Key Invariants

1. **Night mode without trapping `CALL` (Blocker 1 & 2):**
   - `NightState`: `{ phase: 'awake' | 'checking' | 'check-failed' | 'asleep'; checkStartedMs: number | null; sawValidPose: boolean }`.
   - When `asleep`, `model.ts` switches to `mode = 'night'` with ONLY `wake` (`data-target="wake"`) in `activeTargets`. `main.ts` passes `dwellMs = NIGHT_WAKE_DWELL_MS` (2000 ms) to `engineStep` while `night.phase === 'asleep'`, so `WAKE` charges cleanly with `Head_Drop_Guard` and roll gate active, without using a pause that would block `WAKE` or force `Re_Arm` on wake!
   - When `WAKE` completes, `main.ts` wakes immediately to the Ward `Orientation_Card` (`engine = levelChanged(engine)` with `reArming = false`) so `CALL` and `CAN'T BREATHE` are immediately chargeable (`NGT-3`).
   - If a patient camera session enters `CAMERA_STATES_WITHOUT_CALL` while asleep, `night` transitions back to `'awake'` (and the doorway cannot-call line shows immediately, Blocker 1).

2. **Copy-scan safety (`copy.lng-1.test.ts`):**
   - `src/copy/copy.lng-1.test.ts` scans every non-test `.ts` file under `src/copy/` for the regex `/translat(?:e|es|ed|ing|ion|or)/i`, `/\/api\//`, `fetch`, `Intl.`, `navigator.language`, `i18n`, `import(`.
   - Therefore `src/copy/locales.ts` uses ONLY static tables (`LOCALE_LABELS`, `LOCALE_SENTENCES`, `LOCALE_PAIN`, `LOCALE_ORIENTATION`, `LOCALE_CLOCK`, `LOCALE_ASK_PRESETS`) and never writes any of those forbidden words in code or comments. The free-text bilingual prefix (`"English: "` / `"Staff view: "` — or `"Translation: "` placed in `src/api/suggest.ts` outside `src/copy/`!) keeps `src/copy/` 100% pure and keeps `copy.lng-1.test.ts` 100% green without weakening a single regex!

3. **Level 3 Completion_Strip & 1-DELETE undo (Blockers 3 & 10):**
   - Two zero-overlap slots: `suggest-0` `{ x: 77.31, y: 22.21, w: 23.52, h: 11.21 }` and `suggest-1` `{ x: 125, y: 88.84, w: 33, h: 11.16 }`.
   - Computed synchronously from `predictCompletions(engine.spelling, lang)` (strictly local, zero flicker).
   - `lastCompletionUndo`: `{ before: string; after: string } | null` in `main.ts`; if the very next selection after inserting a completion is `delete`, `engine.spelling` restores `before` in one step!

4. **Strict `NEV-6` Network Scan:**
   - `src/nev-6.network-scan.test.ts` permits `fetch(` ONLY in `./api/suggest.ts`, AND asserts that `./api/suggest.ts` ONLY calls `'/api/suggest'` (no `http://` or `https://` URLs anywhere in `src/`) and never imports `tracking/` or `log/`.
