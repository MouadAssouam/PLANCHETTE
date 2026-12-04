# Design Document — Spec 3: pain flow, Ask mode, orientation card, and bedside log

## Overview

Spec 3 builds the four clinical communication workflows on top of the slice-1/slice-2 architecture without changing the one-way dependency chain (`tracking → pointer → selection → board → speech, log, alert`, with `copy/`, `skins/`, `pain/`, `ask/` as pure modules that never touch the DOM):

```text
src/copy/index.ts            Fixed labels, sentences, prompts, presets, handover notices (all in copyCatalogue)
src/pain/pain.ts             Pure 3-step Pain_Flow state machine (amount -> location -> kind)
src/ask/ask.ts               Pure Ask_Session state machine (presets, custom validation, immutable choices, ATT-3)
src/skins/skin.ts            Extended with orientationActive + orientation-open/close (SKN-1, SKN-2)
src/log/log.ts               Extended with pain/ask/orientation kinds, 24h prune, handover filter & formatter
src/log/storage.dom.ts       24-hour localStorage persistence + hourly prune timer + Clear
src/board/layout.ts          Level 2 page 2 orientation triggers + mode layouts (Pain, Ask, Orientation)
src/board/model.ts           Board_Mode rendering (targets, prompts, orientation card, tabbed drawer, pinned Acknowledge)
src/board/board.dom.ts       DOM rendering for mode prompts, orientation card, drawer tabs, Ask form, log viewer, print DOM
src/board/board.css          Layout, pinned alert acknowledge bar, drawer tabs, orientation card, @media print handover
src/skins/candlelight.css    Candlelight styling for mode prompts and Ask/Pain tiles (Orientation card is always Ward)
src/main.ts                  Wiring: Board_Mode transitions, storage load/save/hourly prune, setup yield for Orientation_Card
```

## Key Design Decisions

### 1. Pure Mode State Machines (`src/pain/pain.ts`, `src/ask/ask.ts`)

Both flows are pure reducers taking `(state, action)` and returning `{ state, effect }`:

- **`src/pain/pain.ts`**:
  - `PainState`: `null` (inactive) or `{ step: 'amount' | 'location' | 'kind'; source: 'patient' | 'recheck'; amount: number | null; location: BodyRegionId | null; baseSentence: string | null }`.
  - `PainEffect`:
    - `{ kind: 'none' }`
    - `{ kind: 'speak-and-log'; spokenText: string; stripText: string; logKind: 'pain' | 'pain-recheck' | 'pain-kind'; logAbout: string }`
    - `{ kind: 'log-unanswered' }` (re-check double-skip or `NOT NOW`: speaks nothing, logs `'pain-recheck'` with `'not answered'`)
  - Selecting `pain-0` finishes immediately (`state: null`, speaks `"My pain is 0 out of 10."`, logs `pain`/`pain-recheck` with `0`).
  - Selecting `pain-change-number` on step 2 resets `amount: null` and returns to `'amount'` with `effect: { kind: 'none' }` (`PAIN-2`).
  - Selecting a region or `pain-skip-location` on step 2 builds `baseSentence`, emits `speak-and-log`, and moves to step 3 (`kind`) — except on `source === 'recheck'` with `amount === null` and skipped location, which returns `state: null` and `log-unanswered` (nurse blocker 2).
  - Selecting a kind on step 3 speaks ONLY the kind sentence (`"It feels like pressure."`), displays `${baseSentence} ${kindSentence}` in the Message_Strip (nurse blocker 8), logs `'pain-kind'`, and returns `state: null`.

- **`src/ask/ask.ts`**:
  - `AskChoice`: `{ id: string; label: string; spoken: string }`.
  - `AskSession`: `{ id: number; question: string; choices: readonly AskChoice[]; sentAtMs: number }` (frozen once created, `ATT-1`, `product.md` item 8).
  - `createAskSession(id, rawQuestion, rawChoices, sentAtMs)`:
    - Trims and caps question to 60 chars and each custom choice to 18 chars (nurse review item 14).
    - Defaults empty custom choices to `[YES, NO]`.
    - Ensures at least one of `NOT SURE` or `SOMETHING ELSE` is present AND `NOT NOW` is present (`ATT-3`).
    - Returns immutable `AskSession` (never mutated after creation).
  - `askQuestionWarning(question, isYesNo)`: pure helper returning a calm nurse warning string if a yes/no question contains whole-word `"or"` (`tone.md`).

### 2. Orientation Card & Setup Yield (`SKN-1`, `SKN-5`, Nurse Blocker 3)

- `OrientationState`: `{ open: boolean; reason: 'start' | 'reorient'; yieldedForSetup: boolean; placeId: OrientationPlaceId }`.
- Session opens with `open: true, reason: 'start', yieldedForSetup: false, placeId: 'hospital'`.
- `orientationShown(o)` is `o.open && !o.yieldedForSetup`.
- When the nurse presses `Start camera`, `Adjust camera`, or `Calibrate` while `open && reason === 'start'`, `yieldedForSetup` becomes `true` so setup/preview/calibration run cleanly without violating `CAM-6` (never show preview on orientation card!). When calibration finishes or is skipped (or `Adjust camera` closes), `yieldedForSetup` clears back to `false` so the patient sees the Ward Orientation_Card first (`SKN-5`).
- `Skin_Manager` (`src/skins/skin.ts`) gets `orientationActive: boolean` (default `false` in `startSkins` so all existing pure skin tests stay 100% compatible, with `orientation-open` / `orientation-close` inputs). When `orientationActive` is true, `shownSkin()` returns `'ward'`. Opening with `reason: 'reorient'` also sets `chosen: 'ward', chosenFromAddress: false, awaitingOffer: true, offerOpen: false` (nurse review item 13).

### 3. Mode Target Layout (`src/board/layout.ts`)

All mode rectangles are anchored via `atWidth(..., widthUnits)` at `REFERENCE_WIDTH_UNITS = 160`, keeping `CALL` (`x: 2..46, y: 9..34`), `CAN'T BREATHE` (`x: 114..158, y: 9..34`), `REST` (`x: 66..94, y: 37..63`), the drop zone below `REST` (`x: 66..94, y: 63..100`), `Confirm_Offer` (`x: 48..112, y: 9..35`), `Camera on` (`y: 64..78`, centered), and steady `Message_Strip` (`x: 48.11..111.89, y: 80.08..100`) completely clear:

- **Level 2 Page 2 additions** (no existing target moves, `LAY-1`):
  - `where-am-i` (`WHERE\nAM I`): `{ x: 86.71, y: 9, w: 25.29, h: 19.42 }` (gap 2.0 from `glasses`, gap 2.0 from `CAN'T BREATHE`, gap 8.58 above `NO`).
  - `what-day` (`WHAT DAY\nIS IT`): `{ x: 123, y: 84.5, w: 37, h: 15.5 }` (gap 2.08 below `the-tube`, clear of strip & camera sign).
- **Orientation Card**:
  - `orientation-ok` (`OK`): `{ x: 96, y: 37, w: 28, h: 26 }` (beside `REST`, clear of drop zone).
  - Card clock box: `{ x: 48, y: 9, w: 64, h: 25 }` (yields to `Confirm_Offer`).
  - Card message box: `{ x: 10, y: 66, w: 140, h: 32 }` (yields to Alert / Pause / Drawer).
- **Pain Step 1 (`amount`)**:
  - Left: `pain-0` (`2,36,19,13`), `pain-1` (`23,36,19,13`), `pain-2` (`44,36,19,13`), `pain-3` (`2,51,19,13`), `pain-4` (`23,51,19,13`), `pain-5` (`44,51,19,13`), `pain-skip-amount` (`2,68,44,14`), `pain-not-now` (`2,84,44,14`).
  - Right: `pain-6` (`97,36,19,13`), `pain-7` (`118,36,19,13`), `pain-8` (`139,36,19,13`), `pain-9` (`97,51,28,13`), `pain-10` (`127,51,31,13`).
- **Pain Step 2 (`location`)**:
  - Left: `pain-loc-head` (`2,36,29,13`), `pain-loc-throat` (`33,36,30,13`), `pain-loc-chest` (`2,51,29,13`), `pain-loc-stomach` (`33,51,30,13`), `pain-loc-arms` (`2,66,21,14`), `pain-loc-legs` (`25,66,21,14`), `pain-change-number` (`2,82,21,16`), `pain-not-now` (`25,82,21,16`).
  - Right: `pain-loc-back` (`97,36,61,13`), `pain-loc-other` (`97,51,61,13`), `pain-loc-everywhere` (`114,66,44,14`), `pain-skip-location` (`114,82,44,16`).
- **Pain Step 3 (`kind`)**:
  - Left: `pain-kind-sharp` (`2,37,60,15`), `pain-kind-burning` (`2,54,44,15`), `pain-kind-not-sure` (`2,71,44,15`).
  - Right: `pain-kind-aching` (`98,37,60,15`), `pain-kind-pressure` (`114,54,44,15`), `pain-done` (`114,71,44,15`).
- **Ask Mode** (up to 5 slots):
  - Choice 0 (`2,37,60,25`), Choice 1 (`98,37,60,25`), optional Choice 2 (`2,65,44,15`), `NOT SURE` / `SOMETHING ELSE` (`2,82,44,15`), `NOT NOW` (`114,82,44,15`).
  - Prompt box: `TOP_CENTRE_BAND_REF` (`48,9,64,25`), hidden whenever `Confirm_Offer` is open.

### 4. Nurse Drawer Tabs & Pinned Acknowledge (Nurse Blocker 7)

- `.planchette-nurse-drawer` becomes a flex column with:
  1. **Pinned non-scrolling alert bar** (shown only when `alertActive === true`): full-width high-contrast `Acknowledge` button (`data-control="acknowledge"`).
  2. **Non-scrolling tab bar**: `Board` (default), `Ask`, `Log` (`data-drawer-tab="board|ask|log"`).
  3. **Scrolling tab body**:
     - `Board`: all existing board + camera controls (so every existing e2e test finds `start-camera`, `stop-camera`, `calibrate`, `stop-calibration`, `offer-candlelight`, `acknowledge` with zero extra clicks!), PLUS `"Pain re-check"`, `"Close pain"` (enabled while in Pain_Flow), `"Show orientation card"` / `"Close orientation"`, and orientation place presets.
     - `Ask`: 6 one-click preset buttons, custom question input (60 char max) + live `"or"` warning, 3 optional custom choice inputs (18 char max), `"Send question"`, `"Close question"`.
     - `Log`: recent entries with clock times & `[Demo]` tags, `"Print handover"`, inline two-click `"Clear log"` (`"Clear log"` → `"Press again to clear"`), and the not-a-medical-record notice.

### 5. 24-Hour Persistence & Handover Print (`src/log/log.ts`, `src/log/storage.dom.ts`)

- `MAX_LOG_AGE_MS = 24 * 60 * 60 * 1000` (86,400,000 ms).
- `storage.dom.ts` wraps a structural `StorageLike` (`getItem`, `setItem`, `removeItem`) so unit tests run in plain Node without a browser.
- `formatHandover(entries, utcOffsetMin)`:
  - Filters strictly through `handoverEntries` (`demo === false`, `SAF-10`).
  - Builds a clean chronological list of patient communications (selections, spelled words, pain reports/re-checks/kinds, Ask Q&A, orientation checks) and alerts (start + ack paired or listed), and summarizes routine `pause-start` / `pause-end` events as a single footer count (`"Brief pauses during session: N"`) so a 24-hour shift handover fits on 1–2 printed pages.
- Print view: a hidden `.planchette-print-handover` node in the DOM (`display: none` on screen; `@media print` hides `.planchette-board` and shows `.planchette-print-handover` cleanly in black on white).
