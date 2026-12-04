# Requirements Document — Spec 3: pain flow, Ask mode, orientation card, and bedside log

## Introduction

This spec covers slice 3 of the build order in `product.md`: the four bedside clinical communication workflows that turn the talking board from a basic need/spelling board into a complete ICU communication aid. Slices 1 (`first-slice`) and 2 (`camera-calibration`) are complete and stay unchanged except where this spec extends them.

The slice contains:
- **Pain flow** (`PAIN-1`, `PAIN-2`, `PAIN-3`, `SAF-1`, `SAF-6`, `NEV-3`, `ATT-3`): selecting `PAIN` on Level 2 (or a nurse starting a pain re-check) opens a 3-step self-report flow — amount (`0` to `10`) → location (body map regions) → optional kind (`SHARP`, `BURNING`, `ACHING`, `PRESSURE`). The first-person sentence is spoken and logged immediately after location ("My pain is 7 out of 10. It's in my chest."), so reporting pain score and site takes 3 selections and under 60 seconds (`product.md`). Selecting `0` reports `"My pain is 0 out of 10."` immediately without asking location or kind. Every step can be skipped, `CHANGE NUMBER` returns from location to amount before anything is spoken or logged, and no score is ever inferred or filled in.
- **Ask mode** (`ATT-1`, `ATT-2`, `ATT-3`, `SAF-1`, `SAF-6`, `NEV-1`, `NEV-2`): a strictly nurse-operated control in the Nurse_Drawer where the nurse chooses a preset bedside question or types a short plain question with choices and sends it in one click. The patient sees one question at a time at board-label size (`≥ 6vmin`), with the offered choices plus `NOT SURE` (or `SOMETHING ELSE`) and `NOT NOW`. Choices never change once shown to the patient. Selecting an answer speaks it as a first-person sentence, displays the question and answer together in the Message_Strip, logs both with timestamps, and returns to the board.
- **Wake-up orientation card** (`SKN-1`, `SKN-2`, `SKN-3`, `SKN-5`, `ATT-4`, `CAM-6`, `SAF-1`): rendered in the Breathing Window, the one skin (`SKN-1`; until the one-skin amendment, always in Ward style), showing where the patient is (plain one-click nurse presets, never free text or patient names), the day, date and time at `≥ 6vmin`, why they cannot speak (`"You have a breathing tube. That is why you cannot speak."`), and `"Move your head to OK to start."` with a large `OK` target clear of the head-drop zone. Shown on session start (never skipped by URL switches; temporarily yields during camera setup/calibration and returns when calibration finishes or is skipped), and re-opened whenever the patient selects `WHERE AM I` or `WHAT DAY IS IT` or the nurse opens it. Never shows the live camera preview (`CAM-6`), and keeps `CALL` and `CAN'T BREATHE` reachable in one selection (`SAF-1`). **Amendment (found while demoing the candlelight costume):** when the card leaves the screen, the Target under the pointer's spot at that moment may not charge until the pointer has left it. The card's `OK` sits where `NO` is on the Board, so every pointer that dismissed the card by holding `OK` was still resting there when the Board appeared, and `NO` charged at once: a pointer that lingered 2.5 s made the board answer "No." the patient never gave. Proven in `src/board/arrival-hold.test.ts` over the real screen model and engine.
- **Bedside log screen, 24-hour local persistence, and printable handover** (`SAF-10`, `ALR-3`, `PAIN-1`, `PAIN-3`, `NEV-4`, `clinical-context.md §6`): stores log entries on the device in `localStorage`, automatically purges entries older than 24 hours on load and every hour, warns the nurse when prior non-demo entries already exist on load, offers a readable log tab and two-click `"Clear log"` confirm in the Nurse_Drawer, and provides a clean scannable print view (`@media print`) leaving out all Demo entries (`SAF-10`), collapsing routine sub-minute pause chatter, and clearly stating it is not a medical record.

Not in this spec:
- Night mode (`NGT-1` to `NGT-4`), the Nurse link, languages other than English (`LNG-1` multi-language / `LNG-2`), AI suggestions (`/api/suggest`), and offline PWA reload (slice 4).
- New input channels for patients with no volitional head movement (blink / switch — separate design decision).

PLANCHETTE is a prototype. It is not a medical device, not a clinical assessment tool, and does not replace the hospital's call system.

Numbers marked TUNE are starting values. Rule IDs in **Covers** lines refer to `.kiro/steering/safety.md`. Every requirement that tests a safety rule names its ID.

## Glossary

New terms:

- **Board_Mode**: what screen the patient is currently seeing: `'board'` (Levels 1–3), `'pain'` (the 3-step Pain_Flow), `'ask'` (an active Ask_Session), or `'orientation'` (the Orientation_Card). `CALL` and `CAN'T BREATHE` remain reachable in one selection in every Board_Mode (`SAF-1`).
- **Pain_Flow**: the 3-step self-report state machine (`src/pain/pain.ts`): `'amount'` (`0`–`10` + `SKIP` + `NOT NOW`) → `'location'` (body regions + `SKIP` + `CHANGE NUMBER` + `NOT NOW`) → `'kind'` (`SHARP`, `BURNING`, `ACHING`, `PRESSURE` + `NOT SURE` + `DONE`).
- **Pain_Source**: `'patient'` (patient selected `PAIN` on Level 2) or `'recheck'` (nurse pressed `"Pain re-check"`).
- **Pain_Report**: the structured self-report recorded from patient selections: `{ amount: number | null, location: BodyRegionId | null, kind: PainKindId | null, source: PainSource }`. Only values explicitly selected by the patient are populated (`PAIN-1`).
- **Body_Region**: one of nine plain-language regions selectable on step 2 of Pain_Flow: `HEAD`, `THROAT`, `CHEST`, `STOMACH`, `BACK`, `ARMS`, `LEGS`, `EVERYWHERE`, `OTHER PLACE` (nurse review item 11: covers lines, catheters, and wounds).
- **Pain_Kind**: one of four optional descriptors selectable on step 3 of Pain_Flow: `SHARP`, `BURNING`, `ACHING`, `PRESSURE`.
- **Pain_Recheck**: a nurse-initiated follow-up asking gently `"How is your pain now?"`, entering Pain_Flow at step 1 with `source: 'recheck'` and logging the answer with its time (`PAIN-3`).
- **Ask_Session**: one nurse-to-patient question shown on screen (`src/ask/ask.ts`): `{ id, question, choices: readonly AskChoice[], sentAtMs }`. Only one Ask_Session may be active at a time (`ATT-1`).
- **Ask_Choice**: one selectable answer option in an Ask_Session. Every Ask_Session automatically includes either `NOT SURE` or `SOMETHING ELSE`, and `NOT NOW` (`ATT-3`).
- **Ask_Preset**: a built-in plain-language bedside question in `src/copy/` sendable in one click inside the drawer's Ask tab.
- **Orientation_Card**: the calm Ward-only bedside reorientation screen (`SKN-1`, `SKN-5`) showing one-click preset place text (`"You are in the hospital."` or `"You are in intensive care."`), the current day, date and time at `≥ 6vmin`, `"You have a breathing tube. That is why you cannot speak."`, `"Move your head to OK to start."`, and dwell target `OK` (`data-target="orientation-ok"`).
- **Bedside_Log_Store**: the 24-hour device-local persistence layer (`src/log/storage.dom.ts`) wrapping `localStorage` (`planchette.log.v1`) with automatic 24-hour expiry on load and every hour, and a two-click Clear confirm.
- **Handover_Print_View**: the formatted print document (`@media print`) built from non-demo entries (`SAF-10`), listing patient communication, pain reports, and alerts cleanly first and collapsing routine sub-minute pause chatter.
- **Drawer_Tab**: one of the Nurse_Drawer's quick views (`'board'` | `'ask'` | `'log'`), with `Acknowledge` always pinned in a non-scrolling top bar whenever any Alert is active (nurse review blocker 7).

Changes to earlier terms:

- **Level 2 needs (`layout.ts`, `copy/index.ts`)**: `PAIN` stays at its exact Level 2 page 1 rectangle (`LAY-1`); selecting it now enters `Pain_Flow` at step 1 (`source: 'patient'`). `WHERE AM I` and `WHAT DAY IS IT` are added to Level 2 page 2 (without moving any existing target, `LAY-1`) so patients can re-open the Orientation_Card (`product.md` item 10).
- **Session_Log (`src/log/log.ts`)**: gains `'pain'`, `'pain-kind'`, `'pain-recheck'`, `'ask-question'`, `'ask-answer'`, and `'orientation'` log kinds, plus pure `pruneExpired(log, nowMs, maxAgeMs)`, `handoverEntries(log)`, `formatHandover(entries, utcOffsetMin)`, and `serializeLog` / `deserializeLog`.
- **Skin_Manager (`src/skins/skin.ts`)**: gains `orientationActive` plus `'orientation-open'` (`{ kind: 'orientation-open'; reason: 'start' | 'reorient' }`) and `'orientation-close'`. While `orientationActive` is true, `shownSkin()` ALWAYS returns `'ward'` (`SKN-1`). Opening for `'reorient'` (`WHERE AM I`, `WHAT DAY IS IT`, or nurse `"Show orientation card"`) resets `chosen` to `'ward'` and sets `awaitingOffer = true` so Ward stays after closing until a fresh nurse offer (nurse review item 13).

## Requirements

### Requirement 1: Pain flow — self-reported amount, location, and optional kind

**Covers:** PAIN-1, PAIN-2, PAIN-3, SAF-1, SAF-4, SAF-6, SAF-7, NEV-2, NEV-3, ATT-2, ATT-3

**User Story:** As an ICU patient in pain, I want to tell my nurse how bad my pain is and where it hurts in three quick head movements — and be able to skip, say "not now", or fix a wrong number — without the system ever guessing my pain score.

#### Acceptance Criteria

1. WHEN the patient selects `PAIN` on Level 2, THE Board SHALL enter `Board_Mode = 'pain'` at step 1 (`amount`, `source: 'patient'`) with `Charge` cleared to zero and nothing spoken or logged yet (`PAIN-2`).
2. ON step 1 (`amount`), THE Board SHALL show `CALL`, `CAN'T BREATHE` (at their exact `LAY-1` rectangles), the `Rest_Zone`, the eleven numeric targets `0` through `10` sized large enough for `10` to render at `≥ 6vmin` cap height (`w ≥ 13`, `h ≥ 14` Board_Units, with `0` physically separated from `10` on opposite halves and NO pain score placed directly below the `Rest_Zone`, nurse review blocker 5), `SKIP` (labelled `NOT SURE`), and `NOT NOW` (exits Pain_Flow speaking nothing; on a re-check logs `"not answered"`, nurse review blockers 2 & 11).
3. WHEN the patient selects `0` on step 1, THE Board SHALL immediately speak and show `"My pain is 0 out of 10."`, record `{ amount: 0, location: null, kind: null, source }` in `Session_Log`, and return directly to `'board'` without asking location or kind (nurse review item 9).
4. WHEN the patient selects `1`–`10` (or `NOT SURE` to skip amount) on step 1, THE Pain_Flow SHALL record that explicit number (or `null` if skipped) in memory and advance to step 2 (`location`). NO part of the system SHALL ever infer, default, or fill in a pain score (`PAIN-1`, `NEV-3`).
5. ON step 2 (`location`), THE Board SHALL show `CALL`, `CAN'T BREATHE`, the `Rest_Zone`, the nine plain-language Body_Region targets (`HEAD`, `THROAT`, `CHEST`, `STOMACH`, `BACK`, `ARMS`, `LEGS`, `EVERYWHERE`, `OTHER PLACE` — nurse review item 11), `SKIP`, `CHANGE NUMBER` (never labelled `BACK`, avoiding collision with body region `BACK`, nurse review blocker 1), and `NOT NOW`.
6. WHEN the patient selects `CHANGE NUMBER` on step 2, THE Pain_Flow SHALL return to step 1 (`amount`) clearing the selected amount before anything is spoken or logged (`PAIN-2`).
7. WHEN the patient selects `NOT NOW` on step 1 or step 2, THE Board SHALL return to `'board'` speaking nothing; if `source === 'recheck'`, `Session_Log` SHALL record `'pain-recheck'` with `'not answered'` and no pain score (`PAIN-1`, nurse review blocker 2).
8. WHEN the patient selects a Body_Region (or `SKIP`) on step 2:
   - IF `source === 'recheck'` AND both amount and location were skipped, THEN THE Board SHALL speak nothing, log `'pain-recheck'` as `'not answered'`, and return directly to `'board'` (nurse review blocker 2);
   - OTHERWISE, THE Board SHALL immediately speak and show in the Message_Strip the exact first-person sentence built ONLY from what the patient selected (`SAF-6`, `PAIN-2`):
     - amount + location: `"My pain is <N> out of 10. It's in my <region>."` (or `"It's everywhere."` / `"It's somewhere else."`), matching `clinical-context.md`: `PAIN 7, CHEST` → `"My pain is 7 out of 10. It's in my chest."`
     - amount + skipped location: `"My pain is <N> out of 10."`
     - skipped amount + location (`source === 'patient'` or `'recheck'`): `"I have pain in my <region>."` (or `"I have pain everywhere."` / `"I have pain somewhere else."`)
     - both skipped (`source === 'patient'` only): `"I'm in pain."`
   - record the Pain_Report in `Session_Log` with its clock time and ONLY patient-selected fields (`PAIN-1`);
   - advance to step 3 (`kind`) as an optional follow-up.
9. ON step 3 (`kind`), THE Board SHALL show `CALL`, `CAN'T BREATHE`, the `Rest_Zone`, the four Pain_Kind targets (`SHARP`, `BURNING`, `ACHING`, `PRESSURE`), `NOT SURE`, and `DONE` (returns to `'board'` speaking nothing new; nurse review item 11).
10. WHEN the patient selects a Pain_Kind on step 3, THE Board SHALL speak ONLY the follow-up sentence (`"It feels sharp."` / `"It feels burning."` / `"It feels aching."` / `"It feels like pressure."`), SHALL display the full combined summary in the Message_Strip (`"<base sentence> <kind sentence>"`, so a nurse at the glass still sees score, site, and kind — nurse review blocker 8), log `'pain-kind'` in `Session_Log`, and return to `'board'`. Selecting `NOT SURE` or `DONE` returns to `'board'` speaking nothing new.
11. REPORTING `"PAIN 7, CHEST"` from Level 2 SHALL take exactly 3 selections (`PAIN` → `7` → `CHEST`) with no countdowns and no time limits (`ATT-2`, `product.md`).
12. WHILE in Pain_Flow, THE Nurse_Drawer SHALL offer a one-click `"Close pain"` control so the nurse can exit step 3 (or any step) without forcing an extra patient movement (nurse review blocker 8).
13. WHILE in Pain_Flow, brief involuntary pauses (`face-out-of-view`, `head-below-range`, `head-held-rolled`) SHALL hold Pain_Flow at its current step with Charge cleared (`SAF-5`), while `Pause for care` or a confirmed Alert SHALL close Pain_Flow cleanly (nurse review item 10).

### Requirement 2: Nurse-initiated pain re-check

**Covers:** PAIN-1, PAIN-3, SAF-6, ATT-1, ATT-2

**User Story:** As a nurse checking back after giving pain relief, I want a one-click pain re-check on the drawer's default tab that asks gently and logs the patient's answer with its time.

#### Acceptance Criteria

1. THE Nurse_Drawer SHALL include `"Pain re-check"` on its default tab (reachable in at most two clicks without scrolling, never a Target, `17.4`, `17.6`, nurse review blocker 7).
2. WHEN the nurse presses `"Pain re-check"`, THE Board SHALL close the Nurse_Drawer, enter `Pain_Flow` at step 1 (`amount`, `source: 'recheck'`) with the approved gentle prompt from `src/copy/` displayed at `≥ 6vmin`: `"How is your pain now?"`, and log the resulting self-report (or `"not answered"` if skipped/dismissed) with its timestamp (`PAIN-3`).
3. THE pain re-check SHALL follow `PAIN-1` strictly: no score is ever inferred or filled in.

### Requirement 3: Nurse Ask mode

**Covers:** ATT-1, ATT-2, ATT-3, SAF-1, SAF-4, SAF-6, SAF-7, NEV-1, NEV-2

**User Story:** As a nurse asking a specific bedside question, I want to send one clear question with choices in seconds, so the patient can answer without spelling, always has NOT SURE / SOMETHING ELSE and NOT NOW, and I can read both question and answer from outside the room.

#### Acceptance Criteria

1. THE Nurse_Drawer SHALL provide a dedicated `"Ask"` tab (strictly a nurse control, never family-facing — nurse review item 14) containing:
   - six built-in plain-language ICU `Ask_Preset` buttons from `src/copy/` (`"Are you comfortable?"`, `"Do you want your family called?"`, `"Would you like mouth care?"`, `"Are you ready to sit up?"`, `"Do you understand what the doctor said?"`, `"Is something bothering you?"`), each sendable in one click inside the tab;
   - a custom question input capped at 60 characters (`accessibility.md` ≥ 6vmin fit) with a live non-blocking nurse warning if a yes/no question contains the word `"or"` (`tone.md`: "A yes/no question never contains 'or'; split it into two questions"; nurse review item 14), plus up to 3 optional custom choice inputs capped at 18 characters each (defaulting to `YES` and `NO` when empty), `"Send question"`, and `"Close question"` while an Ask_Session is active.
2. WHEN the nurse sends a question, THE Board SHALL close the Nurse_Drawer, enter `Board_Mode = 'ask'`, clear partial Charge, and show EXACTLY ONE question at a time (`ATT-1`) at `≥ 6vmin` cap height (`accessibility.md`).
3. EVERY Ask_Session screen SHALL show:
   - `CALL` and `CAN'T BREATHE` at their exact `LAY-1` rectangles (`SAF-1`);
   - the `Rest_Zone` with plain text `REST` (`SAF-4`);
   - the offered answer choice targets (each ≥ 15% of Shorter_Side, ≥ 2% gaps, clear of the Rest_Zone, urgent targets, and `Camera on` / `Message_Strip` bands);
   - ALWAYS `NOT SURE` (or `SOMETHING ELSE`, chosen automatically when custom choices include neither) AND `NOT NOW` (`ATT-3`), appended deterministically by `createAskSession()`.
4. ONCE an Ask_Session is shown to the patient, ITS question text and choices SHALL BE IMMUTABLE until the patient selects an answer, the nurse presses `"Close question"`, `Pause for care` starts, or an Alert confirms (`product.md` item 8, nurse review item 10).
5. WHEN the patient selects an answer choice in Ask mode:
   - THE Board SHALL speak the patient's plain first-person answer (`YES` → `"Yes."`, `NO` → `"No."`, `NOT SURE` → `"I'm not sure."`, `SOMETHING ELSE` → `"Something else."`, `NOT NOW` → `"Not now."`, or custom choice text verbatim — `SAF-6`, `NEV-2`);
   - THE Message_Strip SHALL display the question and answer together (`"<question> — <answer>"`, nurse review item 14) so a nurse at the glass sees what was answered;
   - THE Session_Log SHALL record `'ask-question'` and `'ask-answer'` with timestamps;
   - THE Board SHALL return to `'board'`.
6. ASK mode SHALL impose NO time limit and NO countdown (`ATT-2`), and SHALL never generate medical answers (`NEV-1`).

### Requirement 4: Wake-up orientation card

**Covers:** SKN-1, SKN-2, SKN-3, SKN-5, ATT-4, CAM-6, SAF-1, SAF-4, SAF-6

**User Story:** As a patient waking up confused in an ICU bed with a breathing tube, I want a calm, plain screen that tells me where I am, what day and time it is at large size, and why I cannot speak, before anything else appears.

#### Acceptance Criteria

1. WHILE `Board_Mode === 'orientation'`, THE Board SHALL ALWAYS display in Ward style (`SKN-1`), regardless of whether Candlelight was previously chosen or passed in the URL (`?skin=candlelight`).
2. THE Orientation_Card SHALL display in plain, calm, literal text from `src/copy/` (`SKN-3`, cap height `≥ 6vmin`, `accessibility.md`, nurse review item 17):
   - where the patient is, chosen from plain one-click nurse presets (`"You are in the hospital."` default, or `"You are in intensive care."` — no free text, no abbreviations, no patient names);
   - the current day, date and time rendered at `≥ 6vmin` inside the card (`ATT-4`, nurse review item 17);
   - why they cannot speak (`"You have a breathing tube. That is why you cannot speak."`);
   - `"Move your head to OK to start."` (never `"Look at"`, nurse review blocker 4).
3. THE Orientation_Card SHALL keep `CALL` and `CAN'T BREATHE` visible and selectable at their exact `LAY-1` rectangles (`SAF-1`), keep the `Rest_Zone` active (`SAF-4`), and place the large `OK` target (`data-target="orientation-ok"`, `≥ 15%` Shorter_Side) clear of the head-drop zone below `REST` (placed beside `REST` in the same row as `YES`/`NO`, clear of `Camera on` and `Confirm_Offer`, nurse review blockers 4 & 6).
4. THE Orientation_Card SHALL NEVER show the live camera preview (`CAM-6`).
5. WHEN a new session starts (never skipped by URL switches, `tech.md`), THE Board SHALL start on the Orientation_Card in Ward style (`SKN-5`). WHEN the nurse presses `Start camera`, `Adjust camera`, or `Calibrate` while the start Orientation_Card is open, THE Orientation_Card SHALL temporarily yield so camera setup, preview, and calibration run cleanly under 30 seconds, and SHALL re-appear in Ward style once calibration finishes or is skipped (nurse review blocker 3).
6. WHEN the patient selects `WHERE AM I` or `WHAT DAY IS IT` on Level 2, OR when the nurse presses `"Show orientation card"` in the Nurse_Drawer, THE Board SHALL open the Orientation_Card in Ward style (`SKN-1`, forcing Ward and requiring a fresh Candlelight offer after closing — nurse review item 13), speak `"Where am I?"` or `"What day is it?"` if patient-selected (`SAF-6`), and log `'orientation'`.
7. WHEN the patient dwells on `OK` (or the nurse presses `"Close orientation"` in the Nurse_Drawer), THE Board SHALL return to `'board'`. After closing from `reorient` (`WHERE AM I`, `WHAT DAY IS IT`, `"Show orientation card"`), Ward SHALL stay active until the nurse offers Candlelight again (`SKN-2`, nurse review item 13). After closing from `start` in a patient session, Ward stays active (`SKN-2`); in a Demo_Session opened with `?skin=candlelight`, the demo address switch applies once the start card closes.

> **Amendment (the ICU nurse's review of the one-skin board, findings 4, 5 and 7):** 4.2 is kept, and the start card shows the way in when nothing steers it. At the start of a session that is not the patient's — the camera off or never asked for, no pointer chosen — the card keeps every word of 4.2 and its `OK`, and under them shows Start camera with English, Français and Español (as on a simulated-patient link, spec 6, CND-37), the camera's sentence (spec 2, 2.1) on that row, and the camera state's message in one line of 16 CSS px under it: "The camera is off. Selection is off. Press Start camera when the patient is ready." The pause panel stands back for the card: until this amendment it took the card's band with "No pointer is on. Selection is off. Open the nurse menu and choose Mouse mode or Demo pointer." — a reason whose fix was nowhere on that screen, as the owner reported. The card does not lift by itself here; it waits for `OK`, and then the pause panel offers the same Start camera (spec 1, 8). 4.5 gains a second return: when the camera the nurse asked for never comes on, the card comes back as it was (spec 2, 3). Proven in `src/board/model.first-screen.test.ts` and `e2e/first-screen.spec.ts`.

### Requirement 5: Bedside log — 24-hour device storage, viewer, two-click clear, and printable handover

**Covers:** SAF-10, ALR-3, PAIN-1, PAIN-3, NEV-4, NEV-5, clinical-context.md §6

**User Story:** As an ICU nurse at shift handover, I want to read and print a concise summary of what the patient communicated over the last 24 hours — with demo entries left out, routine pause chatter collapsed, and clear non-medical-record labelling — and safely clear the log between patients.

#### Acceptance Criteria

1. THE `Session_Log` (`src/log/log.ts`) SHALL remain pure and gain:
   - new entry kinds `'pain'`, `'pain-kind'`, `'pain-recheck'`, `'ask-question'`, `'ask-answer'`, `'orientation'`;
   - `pruneExpired(log, nowMs, maxAgeMs = 86_400_000)`: drops every entry older than 24 hours (`nowMs - entry.tMs > maxAgeMs`);
   - `handoverEntries(log)`: returns only entries where `demo === false` (`SAF-10`);
   - `formatHandover(entries, utcOffsetMin)`: produces a concise handover model grouping patient selections, pain reports/re-checks/kinds, Ask Q&A, and Alert start/acknowledge pairs first, while collapsing sub-minute routine pauses into a single summary count so handover fits on 1–2 pages (nurse review item 16);
   - `serializeLog(log)` / `deserializeLog(raw, nowMs)`: safe JSON round-trip that drops malformed records, purges entries older than 24 hours, and strips any disallowed fields (`NEV-4`, `PAIN-1`).
2. THE `Bedside_Log_Store` (`src/log/storage.dom.ts`) SHALL persist entries only in `localStorage` (`planchette.log.v1`), purge entries older than 24 hours on every page load AND every hour while open (`tech.md`), and never send log data over the network (`NEV-5`, `NEV-6`).
3. IF non-demo entries from an earlier session already exist in `localStorage` on page load, THEN THE Board SHALL raise a calm drawer notice (`"Previous bedside log entries are still on this device. Clear log before a new patient."`, nurse review item 12).
4. THE Nurse_Drawer SHALL provide a `"Log"` tab containing:
   - recent entries with clock times and `[Demo]` tags on demo entries, plus `"PLANCHETTE is a prototype. This log is not a medical record."`;
   - `"Print handover"` button populating the dedicated print container with ONLY non-demo entries (`handoverEntries`, `SAF-10`), print timestamp, and header `"PLANCHETTE — Bedside communication handover (not a medical record). Does not replace the hospital's call system."`, then calling `window.print()`;
   - `"Clear log"` with an inline two-click confirm (`"Clear log"` → `"Press again to clear"`, resetting when the drawer closes, nurse review item 12) that empties both memory and `localStorage`.
5. IN `@media print`, THE page SHALL hide the interactive board and print ONLY the high-contrast `Handover_Print_View` on white paper, containing zero Demo entries (`SAF-10`), or `"No patient entries in the last 24 hours."` when empty.

### Requirement 6: Layout, overlay reservation, and Nurse_Drawer ergonomics

**Covers:** LAY-1, LAY-3, SAF-1, SAF-2, SAF-7, ALR-1, ALR-3, CAM-5, accessibility.md

**User Story:** As a nurse in gloves during an alert or a patient using the camera, I want Acknowledge pinned at the top of the drawer, every mode target clear of overlays and the drop zone, and the family hint hidden when YES/NO are not on screen.

#### Acceptance Criteria

1. EVERY existing Target from slices 1 and 2 SHALL keep its exact rectangle (`LAY-1`). `WHERE AM I` and `WHAT DAY IS IT` SHALL sit on Level 2 page 2 at `≥ 15%` Shorter_Side with `≥ 2%` gaps, clear of all existing targets, `Rest_Zone`, and overlays.
2. EVERY Pain_Flow target, Ask_Mode target, and `orientation-ok` SHALL live in `src/board/layout.ts` (one source of truth), render with `data-target="<id>"`, keep `≥ 2%` gaps from each other, `Rest_Zone`, and urgent targets, stay strictly clear of the `Camera on` band (`y = 64..78`, centered), steady `Message_Strip`, and the head-drop zone directly below `Rest_Zone` (`x ∈ [66, 94], y ≥ 63`, `SAF-7`), and hide/disable automatically whenever an open `Confirm_Offer` overlaps its rectangle (nurse review blockers 5 & 6).
3. `VISITOR_HINT` (`"Ask a yes or no question. Watch the board."`) SHALL hide whenever `Board_Mode !== 'board'` (nurse review item 15).
4. WHILE any Alert is active, THE Nurse_Drawer SHALL pin `Acknowledge` in a fixed, non-scrolling top bar above the drawer tabs so it can never scroll off-screen (`ALR-1`, `ALR-3`, nurse review blocker 7).
5. THE Nurse_Drawer SHALL organize controls cleanly into three one-click tabs (`Board`, `Ask`, `Log`), with the default `Board` tab holding all existing board + camera controls plus `"Pain re-check"`, `"Close pain"` (when in Pain_Flow), `"Show orientation card"` / `"Close orientation"`, and orientation place presets, keeping every existing control reachable without extra clicks (nurse review blocker 7).
6. EVERY new patient-facing and system-facing string SHALL live in `src/copy/index.ts` and appear in `copyCatalogue()`, passing `SKN-4`, `NEV-3`, `NEV-7`, and `LNG-1` scans (nurse review item 17).

### Requirement 7: Verification and safety non-regression

**Covers:** PAIN-1, PAIN-2, PAIN-3, ATT-1, ATT-2, ATT-3, ATT-4, SKN-1, SKN-2, SKN-5, SAF-1 to SAF-10, LAY-1

**User Story:** As a reviewer, I want fast-check properties named after every safety.md ID introduced in slice 3, plus end-to-end Playwright verification of the orientation card, "PAIN 7, CHEST", Ask mode, and handover print view.

#### Acceptance Criteria

1. FAST-CHECK properties SHALL verify `PAIN-1`, `PAIN-2`, `PAIN-3`, `ATT-1`, `ATT-3`, `SKN-1`, `SKN-5`, `SAF-10` (24-hour expiry + zero Demo entries in handover), and `SAF-1`/`SAF-4`/`SAF-7`/`LAY-1` layout invariants across all new modes and landscape viewports.
2. END-TO-END Playwright tests SHALL verify:
   - Orientation card shows at start in Ward style, yields cleanly during camera setup/calibration, and dismisses via dwell on `OK` (or nurse click);
   - Pain flow: Level 2 → `PAIN` → `7` → `CHEST` → `"My pain is 7 out of 10. It's in my chest."` in 3 selections; `CHANGE NUMBER` returns before speech/log; `0` returns immediately with `"My pain is 0 out of 10."`; step-3 `PRESSURE` combines in the strip;
   - Ask mode: nurse sends preset question → patient sees question + choices + `NOT SURE` + `NOT NOW` → selects answer → strip shows `"<question> — <answer>"`;
   - Bedside log: persists in `localStorage`, handover print container contains zero Demo entries, two-click Clear empties storage.
3. ALL existing slice-1 and slice-2 tests (914+ unit/property tests, e2e tests updated for the start orientation card per `tech.md`, `npm run contrast`, `scripts/audit.mjs`) SHALL pass green.

## Coverage

| safety.md ID | Requirements | Status | Why |
|---|---|---|---|
| PAIN-1 | 1, 2, 5, 7 | In scope (full) | Self-report only; 0–10 number strictly from patient selection; never inferred or filled in. |
| PAIN-2 | 1, 7 | In scope (full) | `amount → location → optional kind`; spoken right after location; `0` finishes immediately; every step skippable; `CHANGE NUMBER` returns before speech/log. |
| PAIN-3 | 2, 5, 7 | In scope (full) | Nurse-started gentle pain re-check (`"How is your pain now?"`) logged with time; double-skip logs `"not answered"` silently. |
| ATT-1 | 3, 7 | In scope (full) | One Ask-mode question on screen at a time. |
| ATT-2 | 1, 2, 3 | In scope | No countdowns, no time limits, no flashing in Pain flow, Ask mode, or Orientation card. |
| ATT-3 | 1, 3, 7 | In scope (full) | Every Ask question and every Pain step includes `NOT SURE` (or `SOMETHING ELSE`) and `NOT NOW` / `DONE`. |
| ATT-4 | 4, 6 | In scope | Day, date and time visible on every screen, and at `≥ 6vmin` inside the Orientation_Card. |
| SKN-1 | 4, 7 | In scope (full) | Orientation card always renders in Ward style. |
| SKN-2 | 4 | Extended | Orientation card never shows Candlelight; re-orientation resets to Ward until a fresh nurse offer. |
| SKN-3 | 4, 6 | In scope | Orientation card and all new messages stay plain and literal in every skin, living in `src/copy/`. |
| SKN-5 | 4, 7 | Partly (start + triggers; night wake in slice 4) | Orientation card shows at start (yielding cleanly for camera setup) and after `WHERE AM I` / `WHAT DAY IS IT`. |
| SAF-1 | 1, 3, 4, 6, 7 | Extended | `CALL` and `CAN'T BREATHE` remain one selection away in every mode, clear of all new targets. |
| SAF-2 | 1, 6 | Extended | Confirm_Offer opens cleanly over any mode, hiding overlapping mode targets/prompts. |
| SAF-4, SAF-6, SAF-7 | 1, 3, 4, 6, 7 | Extended | Rest zone never charges; only patient selections are spoken; no pain score or `OK` placed in the head-drop zone below `REST`. |
| SAF-10 | 5, 7 | In scope (now full) | Demo entries marked `[Demo]` in log tab and excluded from printable handover. |
| ALR-1, ALR-3 | 6 | Extended | `Acknowledge` pinned in a non-scrolling top bar of the drawer during any Alert. |
| CAM-6 | 4 | Extended | Live camera preview never shows on the Orientation_Card; setup temporarily yields the card. |
| NEV-1, NEV-2, NEV-3, NEV-4, NEV-6 | 1, 3, 5, 6 | In scope | No medical advice, no inferred scores, no frames in storage, zero network calls. |
| NGT-1..4, LNG-1 multi, LNG-2, AI-1..4, NEV-5 | none | Out of scope | Slice 4. |

## Changes after the ICU nurse review

The read-only `icu-nurse` review (saved verbatim in `reviews/icu-nurse.md`) found 17 gaps: 8 blockers, 8 SHOULDs, and 1 NICE. All 8 blockers are applied, and all 8 SHOULDs plus the 1 NICE are applied under the user's standing delegation (`user-delegates-tune-decisions`):

- **Blocker 1 (duplicate `BACK` on step 2):** step-2 navigation renamed to `CHANGE NUMBER`; `BACK` belongs exclusively to the body region (Requirement 1.5, 1.6).
- **Blocker 2 (double-skip on nurse Pain re-check spoke `"I'm in pain."`):** double-skip speaks `"I'm in pain."` only when `source === 'patient'`; on `source === 'recheck'`, double-skip or `NOT NOW` speaks nothing and logs `"not answered"` (Requirement 1.7, 1.8).
- **Blocker 3 (Orientation_Card blocking camera setup/calibration):** Orientation_Card stays at start in all sessions (never skipped by URL), yields temporarily during `Start camera` / `Adjust camera` / `Calibrate`, and re-appears in Ward when calibration finishes or is skipped (Requirement 4.5).
- **Blocker 4 (`"Look at OK"` and drop-zone `OK`):** copy locked to `"Move your head to OK to start."`; `OK` placed beside `REST`, clear of the drop zone below `REST` (Requirement 4.2, 4.3).
- **Blocker 5 (tiny `0`–`10` targets):** `0`–`10` sized to `≥ 13×14` Board_Units so `10` renders at `≥ 6vmin`, `0` separated from `10`, no score directly below `REST` (Requirement 1.2, 6.2).
- **Blocker 6 (overlay collisions with `Camera on`, `Message_Strip`, `Confirm_Offer`):** all mode targets reserved outside `Camera on`, steady `Message_Strip`, and urgent rects; any mode target/prompt covered by `Confirm_Offer` hides and disables automatically (Requirement 6.2).
- **Blocker 7 (drawer overflow burying `Acknowledge`):** `Acknowledge` pinned in a non-scrolling top bar whenever any Alert is active; drawer organized into one-click `Board` / `Ask` / `Log` tabs with `Pain re-check` on `Board` (Requirement 2.1, 6.4, 6.5).
- **Blocker 8 (stranded on step 3 + strip overwriting score/site):** added one-click `"Close pain"` in the drawer; step-3 kind speaks only the kind sentence while displaying the full combined sentence in the Message_Strip (Requirement 1.10, 1.12).
- **SHOULDs 9–16 & NICE 17:** `0` completes immediately with `"My pain is 0 out of 10."` (1.3); `Pause for care` and confirmed Alerts close Pain_Flow and Ask_Session while brief pauses hold them (1.13, 3.4); added `OTHER PLACE`, `NOT SURE`, `NOT NOW` (1.2, 1.5, 1.9); inline two-click `"Clear log"` confirm + prior-log load notice (5.3, 5.4); re-orientation resets to Ward requiring a fresh Candlelight offer (4.6, 4.7); Ask strip shows `"<question> — <answer>"`, input caps + `"or"` warning, strictly nurse control (3.1, 3.5); `VISITOR_HINT` hidden when `Board_Mode !== 'board'` (6.3); `'pain-kind'` log kind + collapsed pause chatter in handover print (5.1); `≥ 6vmin` clock inside Orientation_Card, one-click place presets, all fixed strings in `src/copy/index.ts` (4.2, 6.6).
