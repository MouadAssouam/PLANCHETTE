# Implementation Plan — Spec 4: night mode, languages, AI suggestions, and offline use

Gate for every task: `npm run check:task` green. Record counterexamples in `docs/evidence/counterexamples.md`.

## Tasks

- [x] 1. Fixed multi-language tables (`src/copy/locales.ts`), Night/Language copy (`src/copy/index.ts`), and accented glyph metrics (`src/board/text-fit.ts`)
  - Built static compile-time `en`, `fr`, `es` tables in `src/copy/locales.ts` covering every patient/family string (`TargetId`, `WAKE`, `OK`, orientation card, clock weekdays/months, pain flow, Ask presets/fallbacks, visitor hint), bilingual staff helpers (`bilingualFixedSentence`, `bilingualAlertName`), and accented glyph advance widths in `text-fit.ts`. Verified by `locales.lng-1.test.ts` and all `src/copy/*.test.ts` scans.

- [x] 2. Night mode pure state machine (`src/night/night.ts`), Skin_Manager (`night-start`/`night-end`), Switches (`?night=1`), and tests
  - Built `src/night/night.ts` + `night.test.ts` (`NGT-1`–`4`, 2 s brightness check, no blind override, camera-loss wake, 60-minute sleep simulation including drops, rolls, and upward pillow tilt); extended `skin.ts` + `skin.skn-2.test.ts` (`SKN-2`, `SKN-5`); extended `switches.ts` + `switches.test.ts` (`?night=1` in Demo_Session only, forcing Ward).

- [x] 3. Local-first predictor (`src/predict/predict.ts` + `src/predict/predict.test.ts`)
  - ICU-weighted Level 3 completions for `en`, `fr`, `es`, `applyCompletion()`, and `localAskFallbackChoices()` (`AI-1`, `AI-3`, `NEV-6`).

- [x] 4. Name_Stripper (`src/api/strip-names.ts`), optional `/api/suggest` client (`src/api/suggest.ts`), Vercel serverless handler (`api/suggest.ts`), tests, and `NEV-6` scan update
  - Case-insensitive optional-period `en`/`fr`/`es` `stripNames` preserving `"CALL NURSE"`/`"CALL DOCTOR"`; isolated same-origin `/api/suggest` client with hard 2 s `AbortController` timeout and local fallback; Vercel serverless handler reading keys only from `process.env` and rejecting logs/orientation cards/frames; `nev-6.network-scan.test.ts` updated to permit `fetch(` ONLY in `./api/suggest.ts` against `'/api/suggest'`.

- [x] 5. Offline PWA (`public/manifest.webmanifest`, `public/sw.js`, `scripts/gen-sw-assets.mjs`, `src/board/sw.dom.ts`, `index.html`, `package.json`)
  - Pre-caches app shell, all built Vite JS/CSS chunks injected at build time, manifest, and `/models/face_landmarker.task` + `/models/wasm/*`; matches static assets by pathname for `crossorigin` module scripts; `/api/suggest` stays network-only.

- [x] 6. Layout (`src/board/layout.ts` + `src/board/layout.spec4.test.ts`)
  - Added `wakeTargetRect` (`{ x: 56, y: 9, w: 48, h: 19 }`, 9 units above `REST`) and `level3CompletionTargets` (`suggest-0` and `suggest-1` strictly clear of drop zone, all 29 Level 3 keys, `REST`, `Camera on`, and steady `Message_Strip`).

- [x] 7. Screen model (`src/board/model.ts` + `src/board/model.spec4.test.ts`) and speech language selection (`src/speech/speech.dom.ts`)
  - Added Night mode rendering, language-aware labels/clock/orientation/pain/bilingual alerts, Level 3 completion strip, Night/Language drawer controls, and language-aware voice lookup with missing-voice notice + 8vmin strip fallback.

- [x] 8. DOM renderer (`src/board/board.dom.ts`), CSS (`src/board/board.css`), and `src/main.ts` wiring
  - Wired warm-dim Night CSS, language switching, Ask `"Suggest options"` nurse preview + post-send drop, nurse-only `"Show English text"` bilingual free-text display, Level 3 completion insert + 1-`DELETE` undo, 2 s `Night_Brightness_Check`, wake → Ward Orientation_Card with immediate `CALL` reach, and SW registration.

- [x] 9. E2E (`e2e/slice4.spec.ts`), visual screenshots, full gate (`check:task`, `build`, `e2e`, `contrast`, `audit`), docs
  - Verified 15/15 Playwright e2e tests (including offline Service Worker reload + switching to `Español` offline), visual screenshots (`docs/evidence/screenshots/spec4-*.jpg`), `check:task`, `contrast`, and `scripts/audit.mjs`; updated `README.md`, `docs/kiro-usage.md`, and `docs/evidence/counterexamples.md`.
