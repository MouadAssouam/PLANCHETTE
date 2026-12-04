# Implementation Plan — Spec 3: pain flow, Ask mode, orientation card, and bedside log

Gate for every task: `npm run check:task` green. Record counterexamples in `docs/evidence/counterexamples.md`.

## Tasks

- [x] 1. Extend copy (`src/copy/index.ts`) with all Spec 3 strings
  - Added Pain_Flow labels (`HEAD`, `THROAT`, `CHEST`, `STOMACH`, `BACK`, `ARMS`, `LEGS`, `EVERYWHERE`, `OTHER PLACE`, `CHANGE NUMBER`, `NOT SURE`, `NOT NOW`, `SKIP`, `DONE`, `SHARP`, `BURNING`, `ACHING`, `PRESSURE`), prompts, and `painSentence()`; Ask_Mode 6 bedside presets, fallback labels/sentences, and `"or"` warning; Orientation_Card presets and copy (`"Move your head to OK to start."`); Log/Handover notices and `prior-log-present`. Every string lives in `copyCatalogue()` and stays within `text-fit.ts`'s measured character table (91/91 copy tests green).

- [x] 2. Build the pure Pain_Flow state machine (`src/pain/pain.ts`) and property tests (`src/pain/pain.test.ts`)
  - Implemented `startPain`, `stepPainSelection`, `painPromptFor`, `formatPainLogAbout` covering `PAIN-1` (never infer a score), `PAIN-2` (amount → location → kind, `0` finishes immediately, `CHANGE NUMBER` clears amount before speech/log, every step skippable), `PAIN-3` (re-check double-skip logs `"not answered"` silently), and combined step-3 strip text.

- [x] 3. Build the pure Ask_Mode state machine (`src/ask/ask.ts`) and property tests (`src/ask/ask.test.ts`)
  - Implemented `createAskSession`, `createPresetAskSession`, `answerAskSession`, `askQuestionWarning` with `ATT-1` (one question at a time), `ATT-3` (always `NOT SURE` or `SOMETHING ELSE`, plus `NOT NOW`), `Object.freeze` immutability, length caps (60 / 18 chars), and live `"or"` warning.

- [x] 4. Extend Skin_Manager (`src/skins/skin.ts`) for Orientation_Card (`SKN-1`, `SKN-2`, `SKN-5`)
  - Added `orientationActive`, `'orientation-open'` (`start` | `reorient`), `'orientation-close'`; `shownSkin()` always returns `'ward'` while `orientationActive` is true; `'reorient'` forces Ward and sets `awaitingOffer = true`. Verified by fast-check property in `src/skins/skin.skn-2.test.ts`.

- [x] 5. Extend Session_Log (`src/log/log.ts`) and build 24-hour Bedside_Log_Store (`src/log/storage.dom.ts`) + tests
  - Added `'pain'`, `'pain-kind'`, `'pain-recheck'`, `'ask-question'`, `'ask-answer'`, `'orientation'` log kinds; pure `pruneExpired`, `handoverEntries` (`SAF-10`), `formatHandover` (collapses routine pauses), `serializeLog`, `deserializeLog`; `storage.dom.ts` with `StorageLike` injection, 24-hour purge on load + hourly prune, and `hasPriorPatientEntries`. Verified by `src/log/log.handover.test.ts`.

- [x] 6. Extend Layout_Table (`src/board/layout.ts`) with Level 2 page 2 triggers and Pain / Ask / Orientation layouts + geometry tests
  - Added `orientationTriggerTargets` (`WHERE AM I`, `WHAT DAY IS IT` on Level 2 page 2), `painModeTargets`, `askModeTargets`, `orientationCardLayout`, `modePromptRect` — zero slice-1 rectangles moved (`LAY-1`), all bottom step-3 / Ask targets placed strictly outside `MESSAGE_STRIP_SWELL_REF` (`x ∈ [27, 133]`), zero targets in the head-drop zone below `REST`. Verified by `src/board/layout.spec3.test.ts` and all 50 `layout.lay-1.test.ts` checks.

- [x] 7. Extend Screen_Model (`src/board/model.ts`) for Board_Mode, Orientation_Card, Pain_Flow, Ask_Mode, tabbed Nurse_Drawer, and pinned Acknowledge + tests
  - Added `BoardClinicalInput`, `BoardMode`, `modePrompt`, `orientation`, `pinnedAcknowledge`, `tabs` (`board` | `ask` | `log`), `ask` and `log` drawer views; `CAM-6` preview hidden on Orientation_Card; `VISITOR_HINT` hidden outside `'board'`; safe `stripView` fallback for nurse-typed characters outside `text-fit.ts`'s fixed copy table. Verified by `src/board/model.spec3.test.ts`.

- [x] 8. Wire DOM renderer (`src/board/board.dom.ts`), CSS (`src/board/board.css`, `src/skins/candlelight.css`), and `src/main.ts`
  - Rendered mode prompt, `≥ 6vmin` Orientation_Card, pinned non-scrolling Alert Acknowledge bar, drawer tabs, persistent Ask form with live `"or"` warning, Log tab with two-click Clear confirm, and `@media print` handover sheet. Wired start Orientation_Card with setup yield during `Start camera` / `Adjust camera` / `Calibrate`, `PAIN` → Pain_Flow, `WHERE AM I` / `WHAT DAY IS IT` → Orientation_Card (`reorient`), `Pause for care` & Alert closure of active flows, and 24-hour `localStorage` persistence.

- [x] 9. End-to-end Playwright tests (`e2e/clinical-flows.spec.ts` + updated existing e2e), build, contrast, visual verification, audit, and docs
  - Updated existing e2e tests and `scripts/skin-contrast.mjs` for the wake-up Orientation_Card at session start; added `e2e/clinical-flows.spec.ts` (11/11 e2e passing); captured and visually inspected screenshots (`docs/evidence/screenshots/spec3-*.jpg`), fixing two visual issues found by inspection (swollen strip overlap on step 3/Ask; `CHANGE NUMBER` box fit on step 2); updated `README.md`, `docs/kiro-usage.md`, and `docs/evidence/counterexamples.md`.
