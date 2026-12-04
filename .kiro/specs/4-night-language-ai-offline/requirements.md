# Requirements Document — Spec 4: night mode, languages, AI suggestions, and offline use

*Updated with all 15 findings (8 blockers, 6 SHOULDs, 1 NICE) from `reviews/icu-nurse.md` applied.*

## Introduction

This spec covers slice 4 of the build order in `product.md`: night mode, fixed multi-language board tables plus bilingual free-text display, local-first word/sentence completion and optional AI suggestions (`/api/suggest`), and offline PWA reload. Slices 1 (`first-slice`), 2 (`camera-calibration`), and 3 (`pain-ask-orientation-log`) are complete and stay unchanged except where this spec extends them.

Not in this spec: **the Nurse link** — per `product.md` line 42, it gets its own separate spec (no database, no accounts, no names) and is labelled planned.

PLANCHETTE is a prototype. It is not a medical device, not a clinical assessment tool, and does not replace the hospital's call system.

Numbers marked TUNE are starting values. Rule IDs in **Covers** lines refer to `.kiro/steering/safety.md`.

## Glossary

- **Night_Mode**: low warm-light sleep screen (`NGT-1` to `NGT-4`). While asleep, only `WAKE` can charge (`NGT-2`).
- **Night_State**: `'awake'` | `'checking'` (2000 ms pre-flight tracking check at night brightness, `NGT-4`) | `'check-failed'` (warning to nurse offering only `"Keep screen awake"` and `"Try night mode again"` — no blind-camera override, nurse blocker 6) | `'asleep'`.
- **Wake_Target**: the single dim target (`data-target="wake"`, label `WAKE`) shown while asleep, narrowed and centered well above the Rest_Zone (`x: 56..104, y: 9..28`, gap 9 units above `REST`) so neither a head drop, a sideways roll, nor an upward pillow tilt lands on it accidentally (`NGT-2`, `SAF-7`, nurse item 9).
- **Wake_Dwell_Time**: continuous hold time on `WAKE` required to wake the board: 2000 ms (TUNE; `NGT-2`).
- **Language_Code**: `'en'` (English, default), `'fr'` (French), `'es'` (Spanish).
- **Fixed_Language_Table**: static compile-time table in `src/copy/locales.ts` covering ALL patient- and family-facing static copy for `'en'`, `'fr'`, and `'es'` (`TargetId`, `WAKE`, `OK`, `Orientation_Card`, `Clock_Line` weekdays/months, `Pain_Flow`, `Ask_Mode` presets/fallbacks, `WHERE AM I`/`WHAT DAY IS IT`, `Visitor_Hint`; `LNG-1`, nurse blocker 5). Prototype copy marked clearly as requiring native ICU-nurse review before clinical use.
- **Local_Predictor**: pure module (`src/predict/predict.ts`) generating ICU-weighted Level 3 completions (`en`/`fr`/`es`) and Ask-mode local fallback choices with zero network access (`AI-3`, `NEV-6`).
- **Name_Stripper**: pure case-insensitive, optional-period name stripper (`src/api/strip-names.ts`) across `en`/`fr`/`es` (`MY NAME IS`, `DR`, `MR`, `MRS`, `MS`, `JE M APPELLE`, `ME LLAMO`, `DOCTEUR`, `SENOR`, `CALL <name>` without stripping `"CALL NURSE"`/`"CALL DOCTOR"`; `AI-4`, `NEV-5`, nurse blocker 8).
- **Completion_Strip**: instant local completion targets (`data-target="suggest-0"`, `"suggest-1"`) on Level 3, placed strictly clear of the head-drop zone, all 29 Level 3 keys, `REST`, and `Message_Strip` (nurse blockers 3 & 10).
- **Bilingual_Display**: stacked free-text display showing exact patient original on line 1 and `"Translation: <text>"` on line 2 (`LNG-2`, nurse item 15), plus bilingual staff English alongside non-English fixed selections and Alert names (nurse blocker 4).

## Requirements

### Requirement 1: Night mode appearance, camera-loss safety, and skin rules

**Covers:** NGT-1, NGT-3, SKN-2, SKN-5, SAF-2, SAF-8, CAM-3, CAM-6, ATT-2, ATT-4

1. WHILE `Night_State === 'asleep'` or `'checking'`, THE Board SHALL dim to a low-luminance warm amber-on-near-black palette (`NGT-1`) with zero decorative motion and zero flashing (`ATT-2`).
2. WHEN Night_Mode starts, THE Skin_Manager SHALL keep the Breathing Window, the one skin (`SKN-5` as amended; until then it switched to Ward and kept Ward after waking until a fresh nurse offer, `SKN-2`), close any active Pain_Flow or Ask_Session, and close any open `Confirm_Offer` as `"not confirmed"` (`SAF-2`, nurse item 11).
3. WHILE `Night_State === 'asleep'`, THE Board SHALL suppress the bright doorway pause banner ONLY for `'night-asleep'` itself (`SAF-8` exception). IF a patient's camera session loses the camera (`lost`, `no-camera`, `denied`, `busy`) during sleep, THE Board SHALL wake from `'asleep'` or surface `"The board cannot call. Use the call button."` at doorway size plus the `Nurse_Handle` notice while retrying every 5 s (nurse blocker 1, `CAM-3`, `NGT-3`).
4. WHILE `Night_State === 'asleep'`, THE Board SHALL NOT show live camera preview (`CAM-6`), `Candlelight_Offer`, or any regular Target (`NGT-2`). IF any Alert is active, Night_Mode SHALL NOT be enterable (`ALR-1`, `SKN-2`).

### Requirement 2: Safe WAKE target, 2-second hold, and immediate CALL reach on wake

**Covers:** NGT-2, NGT-3, SKN-1, SKN-5, SAF-1, SAF-3, SAF-4, SAF-5, SAF-7

1. THE Layout_Table SHALL place `WAKE` (`data-target="wake"`) at `{ x: 56, y: 9, w: 48, h: 19 }` (centered horizontally, 9 units above `REST`, clear of drop zone and sideways rolls, `NGT-2`, `SAF-7`, nurse item 9).
2. WHILE `Night_State === 'asleep'`, ONLY `WAKE` may charge (never blocked by `'night-asleep'`), all regular targets are unshown/unchargeable, partial dwell clears on entry, `Head_Drop_Guard` and roll gate stay active (`SAF-3`), and `WAKE` requires continuous dwell for `Wake_Dwell_Time` (2000 ms, TUNE; nurse blocker 2).
3. WHEN `WAKE` completes its 2000 ms dwell (or the nurse clicks `"Wake board"`), THE Board SHALL transition to `'awake'`, open the Orientation_Card, in the window (`SKN-1`, `SKN-5`, as amended), clear `Re_Arm` so `CALL` and `CAN'T BREATHE` are immediately chargeable without a `REST` return trip (nurse blocker 2, `NGT-3`, `SAF-1`), and log `'night-off'`.
4. `?night=1` SHALL start in Night_Mode `'asleep'` ONLY in a `Demo_Session` (`?mouse=1` or valid `?ghost=`; nurse item 14), in the window like every other state, keeping `Demo_Banner` and never skipping confirm steps or camera consent (`tech.md`).

### Requirement 3: Pre-flight tracking check at night brightness (no blind override)

**Covers:** NGT-4, CAM-6

1. WHEN the nurse presses `"Night mode"` while the camera is on (`Tracking_State === 'on'`), THE Board SHALL enter `Night_State = 'checking'`, dim to night brightness for 2000 ms (TUNE), display `"Checking face tracking at night brightness. Step clear of the camera."` (nurse item 11), and observe whether valid head poses arrive (`NGT-4`).
2. IF valid head poses arrive during the check, THE Board SHALL transition to `'asleep'`.
3. IF tracking drops or stays weak during the check, THE Board SHALL transition to `'check-failed'` (restoring normal brightness), show `"Face tracking stopped at night brightness. Add soft room light, or keep the screen awake."` in the Nurse_Drawer, and offer ONLY `"Keep screen awake"` and `"Try night mode again"` — NEVER a blind-camera override (nurse blocker 6).
4. WHEN the nurse presses `"Night mode"` in Mouse_Mode or Demo_Pointer (no live camera), THE Board SHALL enter `'asleep'` directly.

### Requirement 4: Complete fixed multi-language tables (`en`, `fr`, `es`) & bilingual staff safety

**Covers:** LNG-1, LAY-1, SKN-3, SKN-4, ATT-3, ATT-4, ALR-1, NEV-2, NEV-7

1. `src/copy/locales.ts` SHALL hold static compile-time tables for `'en'`, `'fr'`, and `'es'` covering ALL patient- and family-facing static copy: `TargetId` labels & sentences, `WAKE`, `OK`, `Orientation_Card`, `Clock_Line` weekdays/months, `Pain_Flow` prompts/regions/kinds/actions/sentences, `Ask_Mode` presets/fallbacks, `WHERE AM I`/`WHAT DAY IS IT`, and `Visitor_Hint` (nurse blocker 5).
2. `src/board/text-fit.ts` SHALL include measured advance widths for French and Spanish accented glyphs (`é`, `è`, `ê`, `à`, `ç`, `ñ`, `ó`, `í`, `á`, `ú`, `¿`, uppercase equivalents, `x`, `z`, `/`, `-`) so no `fr`/`es` label throws or overflows (nurse blocker 5).
3. `Nurse_Drawer` controls SHALL stay in English for staff operation, with language buttons spelled `"English"`, `"Français"`, `"Español"` (nurse item 15). WHEN `lang !== 'en'`, `Alert_Panel` urgent names SHALL show bilingual text (`"<patient label> / CAN'T BREATHE"`), and `Message_Strip` and `Session_Log` SHALL show the patient's sentence alongside the fixed-table English sentence (nurse blocker 4).
4. WHEN switching language, `Speech_Output` SHALL check `getVoices()` for a matching `Language_Code` voice; IF missing, THE Board SHALL keep `Message_Strip` at 8vmin and show the drawer notice `"No voice for this language on this device. Sentences show on screen only."` (nurse item 12).
5. ZERO runtime translation or network calls in `src/copy/`; English `label(id)` and `sentence(id)` remain unchanged; `SKN-4` and `NEV-7` pass on all three tables.

### Requirement 5: On-demand free-text bilingual display (`LNG-2`)

**Covers:** LNG-2, AI-1, AI-2, AI-3, AI-4, NEV-2, NEV-5

1. WHEN the patient spells text on Level 3 and selects `SPEAK`, THE Board SHALL always display, speak, and log the patient's exact original text immediately (`NEV-2`, `SAF-6`), never uploading spelled text automatically (nurse blocker 8).
2. ONLY when the nurse explicitly presses `"Translate spelled text"` in the Nurse_Drawer, THE Board SHALL call `/api/suggest` (`kind: 'translate'`, name-stripped, 2000 ms timeout). On success, THE Message_Strip SHALL stack exact original text on line 1 and `"Translation: <text>"` on line 2 (`LNG-2`), and `Session_Log` SHALL record both verbatim original and marked translation (nurse item 15).
3. IF offline, unconfigured, or > 2000 ms, THE Board drops late responses and keeps the original text untouched (`AI-3`, `NEV-6`). Urgent labels and fixed board targets are NEVER sent (`LNG-1`).

### Requirement 6: Local-first Level 3 completions, nurse-reviewed Ask suggestions, and `/api/suggest`

**Covers:** AI-1, AI-2, AI-3, AI-4, NEV-1, NEV-2, NEV-3, NEV-4, NEV-5, NEV-6, SAF-1, SAF-6, SAF-7

1. `src/predict/predict.ts` SHALL run 100% locally with zero network access, returning ICU-weighted Level 3 completions (`en`/`fr`/`es`) and local Ask-mode fallback options (always including `NOT SURE` and `NOT NOW`, `ATT-3`).
2. ON Level 3 when `engine.spelling` is non-empty, THE Board SHALL show up to 2 instant local completion targets (`suggest-0` at `{ x: 77.31, y: 22.21, w: 23.52, h: 11.21 }`, `suggest-1` at `{ x: 125, y: 88.84, w: 33, h: 11.16 }`), strictly clear of the head-drop zone, all 29 Level 3 keys, `REST`, `Camera on`, and `Message_Strip` (nurse blocker 3), gated by `Head_Drop_Guard`, never swapped by a late AI reply (nurse item 10), never auto-spoken on selection (`AI-2`, `SAF-6`), and undoable in one `DELETE` immediately after insertion (nurse item 10).
3. IN the Nurse_Drawer `Ask` tab, a `"Suggest options"` control SHALL call `/api/suggest` (`kind: 'ask-options'`, 2 s timeout to local fallback), populating the editable choice inputs for nurse review first; choices reach the patient ONLY when the nurse clicks `"Send question"`, and any in-flight request is dropped once sent (`AI-2`, `AI-3`, nurse blocker 7).
4. `src/api/strip-names.ts` SHALL strip explicit names and case-insensitive optional-period patterns across `en`/`fr`/`es` (`MY NAME IS`, `DR`, `MR`, `MRS`, `MS`, `JE M APPELLE`, `ME LLAMO`, `DOCTEUR`, `SENOR`, `CALL <name>` preserving `"CALL NURSE"`/`"CALL DOCTOR"`; nurse blocker 8, `AI-4`).
5. `src/api/suggest.ts` SHALL be the ONLY module in `src/` permitted to call `fetch('/api/suggest', ...)` (enforced by `src/nev-6.network-scan.test.ts`), accept ONLY text + language + allowed `kind` (`'complete' | 'ask-options' | 'translate'`, `AI-1`), reject orientation cards/bedside logs/frames (`NEV-4`, `NEV-5`), and abort strictly at 2000 ms to local fallback (`AI-3`).
6. `api/suggest.ts` (Vercel serverless function) SHALL read keys strictly from `process.env`, validate length & `kind`, apply defense-in-depth name stripping, forbid medical advice/diagnosis (`NEV-1`, `NEV-3`), and return clean local-fallback JSON when unconfigured.

### Requirement 7: Offline PWA with full asset pre-cache

**Covers:** NEV-6, tech.md "Offline PWA"

1. `public/manifest.webmanifest` SHALL be linked from `index.html`, and `public/sw.js` registered via `src/board/sw.dom.ts` (silent no-op if unavailable, `NEV-6`).
2. A build script (`scripts/gen-sw-assets.mjs`) SHALL populate the pre-cache list in `dist/sw.js` with ALL built Vite JS/CSS chunks (`dist/assets/*`) plus `/`, `/index.html`, `/manifest.webmanifest`, and `/models/face_landmarker.task` + `/models/wasm/*` (nurse item 13), while keeping `/api/suggest` strictly network-only.
3. AN end-to-end Playwright test SHALL verify going offline (`setOffline(true)`), reloading the page from Service Worker cache, switching languages, and completing a dwell selection offline (`NEV-6`, nurse item 13).

## Changes after the ICU nurse review

All 15 findings (8 blockers, 6 SHOULDs, 1 NICE) from `reviews/icu-nurse.md` are applied:
- **Blockers 1–8:** camera loss during sleep surfaces cannot-call (Req 1.3); `WAKE` charges exclusively during sleep and wakes straight to chargeable `CALL`/`CAN'T BREATHE` with no `REST` return trip (Req 2.2, 2.3); Level 3 `Completion_Strip` moved strictly outside drop zone, `letter-y`/`letter-z`, and `Message_Strip` (Req 6.2); bilingual `Alert_Panel` urgent names + bilingual English alongside `fr`/`es` strip/log entries (Req 4.3); complete `en`/`fr`/`es` patient/family static copy in `src/copy/locales.ts` + accented metrics in `text-fit.ts` (Req 4.1, 4.2); blind-camera override removed from `check-failed` (Req 3.3); explicit Ask-tab `"Suggest options"` nurse preview & post-send drop (Req 6.3); case-insensitive optional-period `en`/`fr`/`es` `Name_Stripper` + explicit nurse-only `"Translate spelled text"` (Req 5.2, 6.4).
- **SHOULDs 9–14 & NICE 15:** narrowed `WAKE` 9 units above `REST` + upward-pillow-tilt sleep test (Req 2.1); strictly local instant Level 3 completions + one-`DELETE` word undo (Req 6.2); close open `Confirm_Offer` as not confirmed on night start + step-clear checking prompt (Req 1.2, 3.1); voice availability check per language with 8vmin strip + notice fallback (Req 4.4); full Vite chunk pre-caching in `dist/sw.js` (Req 7.2); `?night=1` limited to Demo_Session (Req 2.4); stacked original + `"Translation: ..."` display/log and accented `"Français"`/`"Español"` buttons (Req 4.3, 5.2).
