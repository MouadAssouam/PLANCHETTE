# Text metrics and fit checks for the board layout (task 5.1)

*Measured on the development laptop (Windows). Part of task 5.1 of the first-slice spec.*

This file records how the font numbers in `src/board/text-fit.ts` were measured, what every board text needs at its required size, and how the decisions approved (`.kiro/specs/1-first-slice/reviews/icu-nurse-layout.md`) fared when checked with those numbers. Several of the checks fail, so task 5.1 stopped before changing `src/board/layout.ts`; see "Fit checks".

## Method

**Tool.** Headless Chromium 159.0.8154.6, driven by the installed `playwright-core` 1.65.1. Nothing was installed. The two scripts that did the measuring are at the end of this file. They imported a package, so they ran from a temporary file in the workspace root and were deleted afterwards (structure.md keeps `scripts/` free of package imports).

**What was measured.**
1. **Per-em advance widths.** For each printable ASCII character, `measureText(ch).width / 1000` on a canvas with `font: 700 1000px <family>`, for `"Segoe UI"`, `Arial` and `system-ui`.
2. **Which font file Chromium draws.** `CSS.getPlatformFontsForNode` over the Chrome DevTools Protocol, on a laid-out paragraph in each family at weight 700.
3. **Cap height.** `sCapHeight / unitsPerEm` from the OS/2 table of `C:/Windows/Fonts/segoeuib.ttf` and `arialbd.ttf`, read with plain Node `fs`. This was cross-checked against the canvas ink height of "H" and "E" (`actualBoundingBoxAscent`).
4. **Kerning and rounding.** 243 strings were rendered as DOM spans with `white-space: pre`: every Copy_Module string, every weekday × month Clock_Line, the label halves and a few spelled words. Each was rendered at 1000 px and at 24 board sizes: cap heights of 2.5, 3, 4, 4.5, 5, 6, 7 and 8vmin, at 1vmin = 7.68, 8 and 10.8 px, the three required viewports. The worst rendered width per unit of cap height was compared with the per-character prediction below.

**From cap height to a box** (the rules of `reviews/layout-options.md` §1, now in `src/board/text-fit.ts`):
- 1 Board_Unit = 1vmin while the Board fills the screen, so a cap height in vmin is a length in Board_Units.
- Line width at cap height C = max over the two fonts of (Σ per-em advances ÷ cap ratio) × C × `WIDTH_MARGIN` (1.01).
- Line pitch = line-height 1.15 ÷ the smaller cap ratio (Segoe UI's 0.7002) × C = **1.6424 × C**.
- Padding per side: **1.5 units** inside anything with a border or a panel background, and **0.5 unit** inside a borderless line.

## Results

| | Segoe UI Bold | Arial Bold |
|---|---|---|
| Font file Chromium drew (CDP) | `SegoeUI-Bold` for `"Segoe UI"` and for `system-ui` | `Arial-BoldMT` |
| OS/2 sCapHeight / unitsPerEm | 1434 / 2048 = **0.7002** | 1466 / 2048 = **0.7158** |
| Canvas ink height of "H" and "E" | 0.7031 | 0.7188 |
| Worst rendered ÷ per-character sum (kerning) | 1.0103 ("February") | 1.00004 (no kerning seen) |

- `system-ui` advances equal `"Segoe UI"` advances for all 95 printable ASCII characters.
- **Worst case for a line, taking the wider font as text-fit.ts does:** rendered widths were at most **0.41%** wider than predicted ("Friday 30 February 23:59"). 31 of the 243 strings exceeded the prediction by more than 0.05%. The worst board label was "HEARING AID" at 0.22%. Widths at board sizes stayed within 0.15% of linear. `WIDTH_MARGIN = 1.01` covers the worst case with room to spare.
- The tables in text-fit.ts hold the 64 characters the board's strings use: ` ',.0123456789:`, A–Z and `abcdefghiklmnopqrstuvwy`. Any other character throws, so a new string can't pass a fit check without being measured.
- **Limit:** the numbers hold only for Segoe UI Bold and Arial Bold. On macOS, `system-ui` resolves to San Francisco, which was not measured. A font stack such as `"Segoe UI", Arial, sans-serif` keeps every Windows and macOS machine on a measured font.

## What each board text needs

These figures were computed with `src/board/text-fit.ts`. Each box is width × height in Board_Units and includes the padding.

**Board labels at 6vmin** (1.5 padding):

| Label (fixed line breaks) | Box needed |
|---|---|
| YES / NO / CALL | 19.94 / 16.40 / 25.57 × 12.85 |
| "CAN'T" / "BREATHE" | 43.92 × 22.71 |
| "CAN'T BREATHE" on one line | 71.80 × 12.85 |
| "YES, CALL" on one line | 47.21 × 12.85 |
| "YES, CAN'T" / "BREATHE" | 50.17 × 22.71 |
| "YES," / "CAN'T BREATHE" | 71.80 × 22.71 |
| SPEAK / SPACE / DELETE | 32.17 / 32.17 / 36.40 × 12.85 |
| Widest letter, W | 11.70 × 12.85 |

**Level 2 needs at 4.5vmin** (1.5 padding; one line is 10.39 tall and two lines are 17.78 tall; every need tile is at least 15 × 15):

| Need | One line | Two lines | | Need | One line | Two lines |
|---|---|---|---|---|---|---|
| MOUTH DRY | 42.36 | 27.60 | | TOILET | 25.57 | — |
| PAIN | 18.74 | — | | LIGHTS | 26.28 | — |
| SUCTION | 31.57 | — | | NOISE | 22.76 | — |
| MOVE ME | 33.38 | 21.92 | | GLASSES | 33.34 | — |
| TOO HOT | 32.14 | 16.76 | | HEARING AID | 45.23 | 32.28 |
| TOO COLD | 36.51 | 20.99 | | THE TUBE | 34.75 | 20.28 |

**Message_Strip at 8vmin** (1.5 padding, two lines 29.28 tall): "I can't breathe." / "Please come now." needs **100.24** wide (the wider line is "Please come now.", 97.24). Next come "I need the nurse." / "Please come." at 93.50 and "It's about my breathing tube." at 87.23. On one 8vmin line (16.14 tall), "Yes." needs 26.22, HELLO 41.25 and THANKS 50.03. At Level 3's 5vmin floor, the longest fixed sentence needs 63.78 × 19.42 on two lines.

**Top bar** (0.5 padding):

| Text | Size | Box needed |
|---|---|---|
| Clock_Line, widest: "Wednesday 30 September 23:59" | 4vmin | 88.26 × 7.57 |
| Visitor_Hint, one line | 2.5vmin | 73.71 × 5.11 |
| Visitor_Hint, two lines: "Ask a yes or no question." / "Watch the board." | 2.5vmin | 43.73 × 9.21 |
| Demo_Banner | 2.5vmin | 39.51 × 5.11 |
| "Nurse menu" at 16 px at 1366×768, with 1.5 padding | — | 15.3 wide |
| 44 CSS px at 1366×768 | — | 5.73 |

**Unconfirmed_Notice lines at 4vmin** (0.5 padding): "CAN'T BREATHE selected, not confirmed" needs 111.78 × 7.57, and "CALL selected, not confirmed" needs 80.96 × 7.57. Both stacked need 111.78 × 14.14. On its own, "CAN'T BREATHE" at 4vmin is 46.88 wide.

**Pause messages** (1.5 padding):
- Reason line at 8vmin on one line, 16.14 tall: "Paused for care." 90.83, "No pointer is on." 94.04, "Face out of view." 94.65, "Head below range." 105.04, "Screen too narrow." 105.79 and "Head tilted to one side." 129.80 wide.
- Detail at 5vmin:
  - "Selection is off." needs 55.14 × 11.21.
  - The care detail needs 147.28 wide on one line.
  - The no-input detail needs 144.90 × 19.42 on two lines.

**Alert_Panel text** (widths without padding):
- At 8vmin, "CAN'T BREATHE" + "CALL" on one line need 121.82 plus a gap.
- At 3vmin, each line is 4.93 tall: "Started at 03:14." 33.57, "Acknowledge in the nurse menu." 66.69, "This board does not replace the hospital's call system." 109.92 and "Demo, not the patient." 46.21.

## Fit checks against the approved decisions

The checks use the frame at W = 160 from `reviews/layout-options.md` §4, with decisions 2 and 3 applied:
- CALL {2, 9, 44, 25} and CAN'T BREATHE {114, 9, 44, 25};
- YES {39, 37, 25, 26}, NO {96, 37, 25, 26} and the Rest_Zone {66, 37, 28, 26};
- the confirms in the top centre;
- the measured Message_Strip at the bottom centre, {29.88, 70.72, 100.24, 29.28}.

| # | Decision | What was checked | Result |
|---|---|---|---|
| 1 | 2 | "CAN'T" / "BREATHE" in {114, 9, 44, 25} | **6.01vmin**: PASS |
| 2 | 2 | CALL in {2, 9, 44, 25}, drawn no larger than CAN'T BREATHE | holds 10.9; drawn ≤ 6.01: PASS |
| 3 | 3 | "YES, CALL" on one line | needs a box ≥ 47.21 wide. The frame's 46-wide box gives 5.9vmin (FAIL). {48, 9, 48, 25} gives **6.11**: PASS |
| 4 | 3 | "YES, CAN'T" / "BREATHE" in {48, 9, 64, 26} | **7.00vmin**: PASS |
| 5 | 10 | The Levels 1–2 strip on its own | 100.24 × 29.28 fits the bottom band: PASS |
| 6 | 4 | **Level 2: 12 needs, 15-unit tiles, one cap ≥ 4.5vmin, 1.9** | **FAIL: at most 8 needs fit** (see below) |
| 7 | 5 | **Level 3: 26 letters, SPACE, DELETE and SPEAK at ≥ 6vmin** | **FAIL: 22 letters and SPEAK fit; SPACE, DELETE and 4 letters do not** |
| 8 | 4 (fallback) | Page A at 6vmin (MOUTH DRY, PAIN, SUCTION, MOVE ME, TOO HOT, TOO COLD) | **FAIL: at most 5 of the 6 fit** |
| 9 | 11 | Top bar: Clock_Line at 4vmin, Visitor_Hint and Demo_Banner at about 2.5vmin, handle, Plain look | **FAIL**: the clock and the one-line hint alone need 161.96 of 160 units |
| 10 | 9 | Both Unconfirmed_Notices, one line each at ≥ 4vmin, outside every target | **FAIL**: no free rectangle of 111.78 × 14.14 exists |
| 11 | 6 | The Alert_Panel on its own in {0, 64, 160, 36}, worst case | rows take 27.92 of the 33 inner units: PASS |
| 12 | 7 | A sentence during an alert | the panel covers the strip. Inside the panel a sentence fits at **≤ 3.09vmin**; at the strip's 5vmin floor it needs 8.21 units, and only 5.08 are left |
| 13 | 8 | The pause message on its own in the bottom band | reason on one line at 8vmin, with 9.9–14.3vmin possible; detail ≥ 5.53vmin: PASS |
| 14 | 8 | A pause and an alert shown together | **FAIL**: 27.92 + an 8vmin reason (13.14) = 41.06 > 33, before any pause detail |
| 15 | 12 | The Nurse_Drawer while an alert shows | **FAIL**: the full-band Alert_Panel leaves no rectangle for the drawer that avoids it and the protected targets |
| 16 | 13 | Reach under the Default_Range | CALL and CAN'T BREATHE at (24, 21.5) and (136, 21.5): ∓7.0° of turn and 4.56° up. "YES, CALL" {48, 9, 48, 25} at (72, 21.5): −1.0° and 4.56°. "YES, CAN'T BREATHE" {48, 9, 64, 26} at (80, 22): 0° and 4.48°. Floors of 7.1° and 5.2° hold: PASS |

### Why Level 2 stops at 8 needs (check 6)

- **The top centre**, x 48–112 and y 9–35, holds one row 64 units wide. Two tier-2 needs fit there together, such as MOUTH DRY at 42.36 and PAIN at 18.74. A tier-3 need there would sit nearer the Rest_Zone than the tier-2 needs in the side columns (centres about 35–46 units away, against about 59), which breaks 1.9.
- **Each side column** holds three needs. Two 15-unit rows fit above the strip (x ≤ 37, y 36 to 68.7), and one fits beside it (x ≤ 27.88, 29.28 tall).
- That makes 2 + 3 + 3 = 8. Moving the strip up, or off centre, changes the widths of the slots but not their number.

**The best one-page fit found** (all rules hold: 15-unit tiles, 4.5vmin, gaps ≥ 2, 1.9):

| Need | Tier | Rect (W = 160) | Lines | Distance from the Rest_Zone centre |
|---|---|---|---|---|
| MOUTH DRY | 2 | {48, 9, 42.36, 15} | 1 | 35.2 |
| PAIN | 2 | {92.36, 9, 18.74, 15} | 1 | 39.9 |
| SUCTION | 2 | {5.43, 36, 31.57, 15} | 1 | 59.1 |
| MOVE ME | 2 | {123, 36, 33.38, 15} | 1 | 60.0 |
| TOO COLD | 3 | {0, 53, 36.51, 15} | 1 | 62.6 |
| LIGHTS | 3 | {133.72, 53, 26.28, 15} | 1 | 67.7 |
| TOO HOT | 3 | {0, 72, 16.76, 18} | 2 | 78.0 |
| TOILET | 3 | {134.43, 72, 25.57, 15} | 1 | 73.4 |

NOISE, GLASSES, HEARING AID and THE TUBE have no room. YES and NO sit at 28.5.

### Why page A fails at 6vmin (check 8)

- At 6vmin, SUCTION is 41.10 wide, so only the top centre can hold it, and PAIN (23.98) no longer fits beside it: the pair needs 67.08 of 64 units.
- MOUTH DRY (35.81 × 22.71) and MOVE ME (28.22 × 22.71) fit only in the upper side columns, one per column.
- That leaves PAIN, TOO HOT and TOO COLD for the two slots beside the strip.
- `layout-options.md` §7 also gave TOO COLD {134, 72, 28, 24}, which ends at x 162, outside the Board.

### Why Level 3 stops at 22 letters (check 7)

- At 6vmin, a letter tile needs 11.70 × 12.85.
- The Spelling_Line (11.21 tall at 5vmin) and the strip (63.78 × 19.42 at 5vmin) need a column about 64 wide at the bottom centre.
- **The side columns** then hold two letters per row above YES and NO's bottom edge (x ≤ 37) and three per row beside that column (x ≤ 46.1), over four rows: 10 per side.
- **The top centre** holds one row: SPEAK (32.17) and two letters.
- That makes 22 letters and SPEAK.
- **Smaller letters, as a count only:** at 5.5vmin the same count gives 26 letter slots, with SPACE and DELETE still left out. At 5vmin it gives about 31 letter-size slots, which looks like enough for all 29 keys, but no layout was built or checked.

### Why the notices have no place (check 10)

- **The top bar is 9 units tall,** because CALL starts at y 9. It could never pass 12: 25-unit urgent targets must end above the Rest_Zone's top edge at y 37 (SAF-7). Two 4vmin lines need 14.14.
- **The bottom band** (y 63–100, 37 units) holds the 29.28-unit strip and leaves at most 7.72 units, enough for one notice line with no gap at all.
- **The side columns** are 37 units wide or less, narrower than "CAN'T BREATHE" alone at 4vmin (46.88).

### The Alert_Panel in the full bottom band (checks 11, 12, 14, 15)

The inner box is 157 × 33. The rows are:
- the names on one 8vmin line (13.14);
- each start time under its name at 3vmin (4.93);
- "Acknowledge in the nurse menu." with "Demo, not the patient." on one 3vmin row (112.91 wide, 4.93);
- the call-system line (4.93).

The rows total 27.92, which leaves 5.08 units. Those hold one more line at 3.09vmin or less. That line is too small for a sentence at 5vmin, and far too small for a pause reason at 8vmin. The Nurse_Drawer also needs this band, because the free rectangles beside YES and NO are only about 37 × 28 units (284 × 215 px at 1366×768).

## The scripts, as run

<details>
<summary>Pass 1: advances, cap heights, kerning, linearity</summary>

```js
// Temporary measurement script for task 5.1 (deleted after the run; its source is kept in
// docs/experiments/text-metrics.md). Measures per-em advance widths and cap heights of Segoe UI Bold and
// Arial Bold in headless Chromium through the installed playwright-core, checks which font Chromium really
// uses, and checks that a string's rendered width never exceeds the sum of its characters' advances
// (kerning) and stays linear at the sizes the board uses.
import { chromium } from 'playwright-core';
import { readFileSync, writeFileSync } from 'node:fs';
import * as copy from './src/copy/index.ts';

// ---- OS/2 sCapHeight and unitsPerEm straight from the font files (plain Node, no package) ----
function fontTable(buf, tag) {
  const numTables = buf.readUInt16BE(4);
  for (let i = 0; i < numTables; i++) {
    const rec = 12 + i * 16;
    if (buf.toString('latin1', rec, rec + 4) === tag) return buf.readUInt32BE(rec + 8);
  }
  throw new Error(`no ${tag} table`);
}
function capInfo(path) {
  const buf = readFileSync(path);
  const head = fontTable(buf, 'head');
  const os2 = fontTable(buf, 'OS/2');
  const unitsPerEm = buf.readUInt16BE(head + 18);
  const version = buf.readUInt16BE(os2);
  const sCapHeight = version >= 2 ? buf.readInt16BE(os2 + 88) : null;
  return { path, unitsPerEm, os2Version: version, sCapHeight, capRatio: sCapHeight / unitsPerEm };
}
const fontFiles = {
  segoe: capInfo('C:/Windows/Fonts/segoeuib.ttf'),
  arial: capInfo('C:/Windows/Fonts/arialbd.ttf'),
};

// ---- Every string the board draws (from src/copy) plus clock samples and spelled text ----
const catalogue = copy.copyCatalogue('23:59');
const clockSamples = [];
for (const w of copy.WEEKDAY_NAMES) for (const m of copy.MONTH_NAMES) clockSamples.push(`${w} 30 ${m} 23:59`);
const strings = [
  ...catalogue.patientVoice,
  ...catalogue.system,
  ...clockSamples,
  'YES, CAN\'T', 'BREATHE', 'CAN\'T', 'MOUTH', 'DRY', 'HEARING', 'AID', 'THE', 'TUBE', 'TOO', 'HOT', 'COLD', 'MOVE', 'ME',
  'I can\'t breathe.', 'Please come now.', 'HELLO', 'THANKS', 'HOME', 'WWWWWWWW', 'MMMMMMMM', 'HELLO THERE',
];
const uniqueStrings = [...new Set(strings)];
const chars = [];
for (let c = 32; c <= 126; c++) chars.push(String.fromCharCode(c));

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
await page.setContent('<!doctype html><html><body style="margin:0"></body></html>');
const version = browser.version();

const families = { segoe: '"Segoe UI"', arial: 'Arial', systemUi: 'system-ui' };

// Which font file Chromium really renders for each family at weight 700.
const cdp = await page.context().newCDPSession(page);
await cdp.send('DOM.enable');
await cdp.send('CSS.enable');
const platformFonts = {};
for (const [key, family] of Object.entries(families)) {
  await page.evaluate(({ family }) => {
    document.body.innerHTML = `<span id="probe" style="font: 700 40px ${family}">CAN'T BREATHE Wednesday 30 September 23:59</span>`;
  }, { family });
  const { root } = await cdp.send('DOM.getDocument');
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#probe' });
  const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
  platformFonts[key] = fonts;
}

// Per-em advances (canvas measureText at 1000 px) and the ink cap height of "H".
const result = await page.evaluate(({ families, chars, uniqueStrings }) => {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const out = {};
  for (const [key, family] of Object.entries(families)) {
    ctx.font = `700 1000px ${family}`;
    const advance = {};
    for (const ch of chars) advance[ch] = ctx.measureText(ch).width / 1000;
    const capInk = ctx.measureText('H').actualBoundingBoxAscent / 1000;
    const capInkE = ctx.measureText('E').actualBoundingBoxAscent / 1000;
    // DOM widths of whole strings at 1000 px, kerning on (the CSS default), to compare with the per-char sum.
    const span = document.createElement('span');
    span.style.cssText = `font: 700 1000px ${family}; white-space: pre; position: absolute; left: 0; top: 0`;
    document.body.appendChild(span);
    const stringWidths = {};
    for (const s of uniqueStrings) {
      span.textContent = s;
      stringWidths[s] = span.getBoundingClientRect().width / 1000;
    }
    span.remove();
    out[key] = { advance, capInk, capInkE, stringWidths };
  }
  return out;
}, { families, chars, uniqueStrings });

// Linearity at the sizes the board uses: cap heights 2.5-8 vmin at 1 vmin = 7.68, 8 and 10.8 px.
const sizesPx = [];
for (const vminPx of [7.68, 8, 10.8]) for (const cap of [2.5, 3, 4, 4.5, 5, 6, 7, 8]) sizesPx.push({ vminPx, cap });
const linearity = await page.evaluate(({ families, uniqueStrings, sizesPx, caps }) => {
  const out = {};
  for (const [key, family] of Object.entries(families)) {
    if (key === 'systemUi') continue;
    const capRatio = caps[key];
    const span = document.createElement('span');
    document.body.appendChild(span);
    let worst = { ratio: 0 };
    let best = { ratio: Infinity };
    for (const { vminPx, cap } of sizesPx) {
      const px = (cap * vminPx) / capRatio;
      span.style.cssText = `font: 700 ${px}px ${family}; white-space: pre; position: absolute; left: 0; top: 0`;
      for (const s of uniqueStrings) {
        span.textContent = s;
        const w = span.getBoundingClientRect().width / px; // em
        span.style.fontSize = '1000px';
        const w1000 = span.getBoundingClientRect().width / 1000;
        span.style.fontSize = `${px}px`;
        const ratio = w / w1000;
        if (ratio > worst.ratio) worst = { ratio, s, px, vminPx, cap };
        if (ratio < best.ratio) best = { ratio, s, px, vminPx, cap };
      }
    }
    span.remove();
    out[key] = { worst, best };
  }
  return out;
}, { families, uniqueStrings, sizesPx, caps: { segoe: fontFiles.segoe.capRatio, arial: fontFiles.arial.capRatio } });

await browser.close();

// Kerning check: rendered string width (1000 px) / sum of per-char advances.
const kerning = {};
for (const key of ['segoe', 'arial']) {
  let worst = { ratio: 0 };
  for (const s of uniqueStrings) {
    const sum = [...s].reduce((acc, ch) => acc + result[key].advance[ch], 0);
    const ratio = result[key].stringWidths[s] / sum;
    if (ratio > worst.ratio) worst = { ratio, s, rendered: result[key].stringWidths[s], sum };
  }
  kerning[key] = worst;
}

const report = {
  chromium: version,
  playwrightCore: JSON.parse(readFileSync('node_modules/playwright-core/package.json', 'utf8')).version,
  fontFiles,
  platformFonts,
  capInk: Object.fromEntries(Object.entries(result).map(([k, v]) => [k, { H: v.capInk, E: v.capInkE }])),
  systemUiEqualsSegoe: chars.every((ch) => result.systemUi.advance[ch] === result.segoe.advance[ch]),
  advance: { segoe: result.segoe.advance, arial: result.arial.advance },
  kerning,
  linearity,
  stringCount: uniqueStrings.length,
};
writeFileSync('scratch-font-metrics.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify({ ...report, advance: '(written to scratch-font-metrics.json)' }, null, 2));
```

Output, shortened. The advance tables are in `src/board/text-fit.ts`. This pass's platform-font probe returned empty lists: for `"Segoe UI"` the double quotes in the inline style broke the attribute, and none of the three probes got a font back. Pass 2 repeats the probe on a laid-out paragraph.

```json
{
  "chromium": "159.0.8154.6",
  "playwrightCore": "1.65.1",
  "fontFiles": {
    "segoe": { "path": "C:/Windows/Fonts/segoeuib.ttf", "unitsPerEm": 2048, "os2Version": 3, "sCapHeight": 1434, "capRatio": 0.7001953125 },
    "arial": { "path": "C:/Windows/Fonts/arialbd.ttf", "unitsPerEm": 2048, "os2Version": 3, "sCapHeight": 1466, "capRatio": 0.7158203125 }
  },
  "platformFonts": { "segoe": [], "arial": [], "systemUi": [] },
  "capInk": { "segoe": { "H": 0.703125, "E": 0.703125 }, "arial": { "H": 0.71875, "E": 0.71875 }, "systemUi": { "H": 0.703125, "E": 0.703125 } },
  "systemUiEqualsSegoe": true,
  "kerning": {
    "segoe": { "ratio": 1.010333489901362, "s": "February", "rendered": 4.201171875, "sum": 4.158203125 },
    "arial": { "ratio": 1.000042179261863, "s": "I", "rendered": 0.27784375, "sum": 0.27783203125 }
  },
  "linearity": {
    "segoe": { "worst": { "ratio": 1.0015263664171126, "s": "I", "px": 27.42, "vminPx": 7.68, "cap": 2.5 }, "best": { "ratio": 0.9998176034588652, "s": "W", "px": 34.28, "vminPx": 8, "cap": 3 } },
    "arial": { "worst": { "ratio": 1.0013513819276516, "s": "I", "px": 33.53, "vminPx": 8, "cap": 3 }, "best": { "ratio": 0.9996414388005052, "s": "Acknowledge", "px": 27.94, "vminPx": 8, "cap": 2.5 } }
  },
  "stringCount": 242
}
```

</details>

<details>
<summary>Pass 2: the fonts Chromium draws, and the width margin over every board string</summary>

```js
// Temporary: second pass. (1) Which font file Chromium really uses (CDP getPlatformFontsForNode, after layout).
// (2) For every board string, the worst rendered width per unit of cap height (max over the two fonts) against
// the worst per-char-sum prediction, at 1000 px and at the board's real sizes, to size the width margin.
import { chromium } from 'playwright-core';
import { readFileSync, writeFileSync } from 'node:fs';
import * as copy from './src/copy/index.ts';

const m = JSON.parse(readFileSync('scratch-font-metrics.json', 'utf8'));
const caps = { segoe: m.fontFiles.segoe.capRatio, arial: m.fontFiles.arial.capRatio };

const catalogue = copy.copyCatalogue('23:59');
const clockSamples = [];
for (const w of copy.WEEKDAY_NAMES) for (const mo of copy.MONTH_NAMES) clockSamples.push(`${w} 30 ${mo} 23:59`);
const strings = [...new Set([
  ...catalogue.patientVoice, ...catalogue.system, ...clockSamples,
  "YES, CAN'T", 'BREATHE', "CAN'T", 'MOUTH', 'DRY', 'HEARING', 'AID', 'THE', 'TUBE', 'TOO', 'HOT', 'COLD', 'MOVE', 'ME',
  "I can't breathe.", 'Please come now.', 'HELLO', 'THANKS', 'HOME', 'WWWWWWWW', 'MMMMMMMM', 'HELLO THERE',
  'Started at 23:59.', 'Started at 00:00.',
])];

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
await page.setContent('<!doctype html><html><body style="margin:0"></body></html>');
const cdp = await page.context().newCDPSession(page);
await cdp.send('DOM.enable');
await cdp.send('CSS.enable');
const families = { segoe: '"Segoe UI"', arial: 'Arial', systemUi: 'system-ui' };
const platformFonts = {};
for (const [key, family] of Object.entries(families)) {
  await page.setContent(`<!doctype html><html><body><p id="probe" style='font: 700 40px ${family}'>CAN'T BREATHE Wednesday 30 September 23:59</p></body></html>`);
  await page.evaluate(() => document.getElementById('probe').getBoundingClientRect());
  const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#probe' });
  const res = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
  platformFonts[key] = res.fonts;
}

await page.setContent('<!doctype html><html><body style="margin:0"></body></html>');
const sizes = [];
for (const vminPx of [7.68, 8, 10.8]) for (const cap of [2.5, 3, 4, 4.5, 5, 6, 7, 8]) sizes.push({ vminPx, cap });
const rendered = await page.evaluate(({ strings, sizes, caps }) => {
  const span = document.createElement('span');
  document.body.appendChild(span);
  const out = {};
  for (const [key, family] of [['segoe', '"Segoe UI"'], ['arial', 'Arial']]) {
    out[key] = {};
    for (const s of strings) {
      span.textContent = s;
      let worstPerCap = 0;
      for (const { vminPx, cap } of [{ vminPx: 1000 * caps[key], cap: 1 }, ...sizes]) {
        const px = (cap * vminPx) / caps[key];
        span.style.cssText = `font: 700 ${px}px ${family}; white-space: pre; position: absolute; left: 0; top: 0`;
        const perCap = span.getBoundingClientRect().width / (cap * vminPx); // width per unit of cap height
        if (perCap > worstPerCap) worstPerCap = perCap;
      }
      out[key][s] = worstPerCap;
    }
  }
  span.remove();
  return out;
}, { strings, sizes, caps });
await browser.close();

function sumPerCap(font, s) {
  return [...s].reduce((acc, ch) => acc + m.advance[font][ch], 0) / caps[font];
}
let worst = { ratio: 0 };
const over = [];
for (const s of strings) {
  const predicted = Math.max(sumPerCap('segoe', s), sumPerCap('arial', s));
  const actual = Math.max(rendered.segoe[s], rendered.arial[s]);
  const ratio = actual / predicted;
  if (ratio > 1.0005) over.push({ s, ratio: Number(ratio.toFixed(5)) });
  if (ratio > worst.ratio) worst = { ratio, s, predicted, actual };
}
over.sort((a, b) => b.ratio - a.ratio);
const report = { platformFonts, worst, overCount: over.length, over: over.slice(0, 40), stringCount: strings.length };
writeFileSync('scratch-font-metrics2.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
```

Output, shortened:

```json
{
  "platformFonts": {
    "segoe": [{ "familyName": "Segoe UI", "postScriptName": "SegoeUI-Bold", "isCustomFont": false, "glyphCount": 42 }],
    "arial": [{ "familyName": "Arial", "postScriptName": "Arial-BoldMT", "isCustomFont": false, "glyphCount": 42 }],
    "systemUi": [{ "familyName": "Segoe UI", "postScriptName": "SegoeUI-Bold", "isCustomFont": false, "glyphCount": 42 }]
  },
  "worst": { "ratio": 1.0040523381109991, "s": "Friday 30 February 23:59", "predicted": 16.574616457461644, "actual": 16.64178240740741 },
  "overCount": 31,
  "over (first 10)": [
    { "s": "Friday 30 February 23:59", "ratio": 1.00405 }, { "s": "Thursday 30 February 23:59", "ratio": 1.00375 },
    { "s": "February", "ratio": 1.00368 }, { "s": "Sunday 30 February 23:59", "ratio": 1.00354 },
    { "s": "Monday 30 February 23:59", "ratio": 1.00342 }, { "s": "Friday 30 January 23:59", "ratio": 1.00309 },
    { "s": "Saturday 30 February 23:59", "ratio": 1.00304 }, { "s": "Monday 30 January 23:59", "ratio": 1.00251 },
    { "s": "HEARING AID", "ratio": 1.00221 }, { "s": "Saturday 30 January 23:59", "ratio": 1.00213 }
  ],
  "stringCount": 243
}
```

</details>

<details>
<summary>The fit checks (plain Node; it imports only src/board/text-fit.ts and src/copy/index.ts)</summary>

The Level 3 count is a rough row count, not a packer that places tiles. It counts rows in the side columns and the top centre, as described under "Why Level 3 stops at 22 letters".

```js
// Temporary fit checks against the approved decisions (task 5.1, step 3 and the walls found after it).
import * as tf from './src/board/text-fit.ts';
import * as copy from './src/copy/index.ts';

const P = tf.BORDERED_PADDING;
const BP = tf.BORDERLESS_PADDING;
const r2 = (n) => Math.round(n * 100) / 100;
const out = [];
const log = (...a) => out.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '));
const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const gap = (a, b) => {
  const dx = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), 0);
  const dy = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h), 0);
  return Math.max(dx, dy);
};
const centre = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
const dist = (r) => Math.hypot(centre(r).x - 80, centre(r).y - 50);

// ---- The approved frame at W = 160 (decisions 1-3, measured strip) ----
const CALL = { x: 2, y: 9, w: 44, h: 25 };
const CANT = { x: 114, y: 9, w: 44, h: 25 };
const YES = { x: 39, y: 37, w: 25, h: 26 };
const NO = { x: 96, y: 37, w: 25, h: 26 };
const REST = { x: 66, y: 37, w: 28, h: 26 };
const CONF_CALL = { x: 48, y: 9, w: 48, h: 25 };
const CONF_CANT = { x: 48, y: 9, w: 64, h: 26 };
log('--- fixed targets');
log("CAN'T BREATHE 2 lines", r2(tf.maxCapHeight(CANT, ["CAN'T", 'BREATHE'], P)));
log('CALL 1 line max', r2(tf.maxCapHeight(CALL, ['CALL'], P)));
log('YES max', r2(tf.maxCapHeight(YES, ['YES'], P)), 'NO max', r2(tf.maxCapHeight(NO, ['NO'], P)));
log('YES, CALL 1 line in', CONF_CALL, r2(tf.maxCapHeight(CONF_CALL, ['YES, CALL'], P)));
log("YES, CAN'T / BREATHE in", CONF_CANT, r2(tf.maxCapHeight(CONF_CANT, ["YES, CAN'T", 'BREATHE'], P)));
for (const [n, r] of [['CALL', CALL], ['CANT', CANT], ['CONF_CALL', CONF_CALL], ['CONF_CANT', CONF_CANT]]) {
  const c = centre(r);
  log(n, 'centre', c, 'yaw', r2(((c.x - 80) / 80) * 10), 'up', r2(((50 - c.y) / 50) * 8), 'bottom', r.y + r.h);
}
const STRIP_W = Math.max(...tf.balancedLines("I can't breathe. Please come now.", 2).map((l) => tf.lineWidth(l, 8))) + 2 * P;
log('strip lines', tf.balancedLines("I can't breathe. Please come now.", 2), "widths at 8", tf.balancedLines("I can't breathe. Please come now.", 2).map((l) => r2(tf.lineWidth(l, 8))));
// Page A at 6vmin (layout-options.md section 7): what each of its needs requires, and where it can go.
for (const id of ['mouth-dry', 'pain', 'suction', 'move-me', 'too-hot', 'too-cold']) {
  const one = tf.lineWidth(copy.LABELS[id], 6) + 2 * P;
  const two = copy.LABELS[id].includes(' ') ? Math.max(...tf.balancedLines(copy.LABELS[id], 2).map((l) => tf.lineWidth(l, 6))) + 2 * P : null;
  log('page A at 6vmin', id.padEnd(10), 'one line', r2(one), 'x', r2(tf.linesHeight(1, 6) + 2 * P), '| two lines', two === null ? '-' : r2(two), 'x', r2(tf.linesHeight(2, 6) + 2 * P));
}
const STRIP_H = tf.linesHeight(2, 8) + 2 * P;
log('strip needs', r2(STRIP_W), 'x', r2(STRIP_H));

// ---- Level 2: the best single page at 4.5vmin with 15-unit tiles ----
const STRIP = { x: 80 - STRIP_W / 2, y: 100 - STRIP_H, w: STRIP_W, h: STRIP_H };
log('strip rect (centred, bottom)', { x: r2(STRIP.x), y: r2(STRIP.y), w: r2(STRIP.w), h: r2(STRIP.h) });
const C = 4.5;
const oneLine = (id) => tf.lineWidth(copy.LABELS[id], C) + 2 * P;
const twoLine = (id) => Math.max(...tf.balancedLines(copy.LABELS[id], 2).map((l) => tf.lineWidth(l, C))) + 2 * P;
const page = [
  // id, rect, lines
  ['mouth-dry', { x: 48, y: 9, w: oneLine('mouth-dry'), h: 15 }, [copy.LABELS['mouth-dry']]],
  ['pain', null, [copy.LABELS.pain]],
  ['suction', { x: 37 - oneLine('suction'), y: 36, w: oneLine('suction'), h: 15 }, [copy.LABELS.suction]],
  ['move-me', { x: 123, y: 36, w: oneLine('move-me'), h: 15 }, [copy.LABELS['move-me']]],
  ['too-cold', { x: 0, y: 53, w: oneLine('too-cold'), h: 15 }, [copy.LABELS['too-cold']]],
  ['lights', { x: 160 - oneLine('lights'), y: 53, w: oneLine('lights'), h: 15 }, [copy.LABELS.lights]],
  ['too-hot', { x: 0, y: 72, w: twoLine('too-hot'), h: 18 }, tf.balancedLines(copy.LABELS['too-hot'], 2)],
  ['toilet', { x: 160 - oneLine('toilet'), y: 72, w: oneLine('toilet'), h: 15 }, [copy.LABELS.toilet]],
];
page[1][1] = { x: 48 + oneLine('mouth-dry') + 2, y: 9, w: oneLine('pain'), h: 15 };
const fixed = [CALL, CANT, YES, NO];
let ok = true;
for (const [id, r, lines] of page) {
  const cap = tf.maxCapHeight(r, lines, P);
  const problems = [];
  if (cap < 4.5) problems.push(`cap ${r2(cap)}`);
  if (Math.min(r.w, r.h) < 15) problems.push('min side');
  if (r.x < 0 || r.y < 9 || r.x + r.w > 160 || r.y + r.h > 100) problems.push('outside');
  for (const f of fixed) if (gap(r, f) < 2 || overlaps(r, f)) problems.push('fixed gap');
  if (gap(r, REST) < 2 || overlaps(r, REST)) problems.push('rest gap');
  if (overlaps(r, STRIP)) problems.push('strip');
  for (const [id2, r2b] of page) if (id2 !== id && (overlaps(r, r2b) || gap(r, r2b) < 2)) problems.push(`gap ${id2}`);
  if (problems.length) ok = false;
  log(id.padEnd(10), { x: r2(r.x), y: r.y, w: r2(r.w), h: r.h }, 'cap', r2(cap), 'dist', r2(dist(r)), problems.join(',') || 'ok');
}
const tierOf = (id) => (['mouth-dry', 'pain', 'suction', 'move-me'].includes(id) ? 2 : 3);
const maxT2 = Math.max(...page.filter(([id]) => tierOf(id) === 2).map(([, r]) => dist(r)));
const minT3 = Math.min(...page.filter(([id]) => tierOf(id) === 3).map(([, r]) => dist(r)));
log('tier check: YES/NO', r2(dist(YES)), '<= max tier2', r2(maxT2), '<= min tier3', r2(minT3), maxT2 <= minT3 && dist(YES) <= Math.min(...page.filter(([id]) => tierOf(id) === 2).map(([, r]) => dist(r))) ? 'ok' : 'FAIL');
log('page ok', ok);
for (const id of ['noise', 'glasses', 'hearing-aid', 'the-tube']) log('left over', id, 'one line', r2(oneLine(id)), 'two lines', copy.LABELS[id].includes(' ') ? r2(twoLine(id)) : '-');

// ---- Level 3 capacity: greedy rows in the free regions ----
function level3Capacity(cap, bottomCentreW) {
  const tileW = tf.lineWidth('W', cap) + 2 * P;
  const tileH = tf.linesHeight(1, cap) + 2 * P;
  const keyW = (s) => tf.lineWidth(s, cap) + 2 * P;
  // Regions: side columns from y 36; above y 63 they end at x 37 (YES at 39); below, at the bottom-centre column.
  const lowerEdge = 80 - bottomCentreW / 2 - 2; // left side lower region right edge (2-unit gap to the column)
  let letters = 0;
  const rows = [];
  for (let y = 36; y + tileH <= 100 + 1e-9; y += tileH + 2) {
    const bottom = y + tileH;
    const right = bottom <= 63 + 1e-9 ? 37 : y >= 65 - 1e-9 ? lowerEdge : 37; // a row crossing y 63-65 stays left of YES
    const perSide = Math.floor((right + 2) / (tileW + 2));
    rows.push({ y: r2(y), perSide });
    letters += 2 * perSide;
  }
  // Top centre x 48-112, one row (must end at y <= 35): SPEAK then letters.
  const topRows = Math.floor((35 - 9 + 2) / (tileH + 2));
  const speakW = keyW('SPEAK');
  const topLetters = Math.floor((64 - speakW - 2 + 2) / (tileW + 2)) + (topRows - 1) * Math.floor((64 + 2) / (tileW + 2));
  return { cap, tileW: r2(tileW), tileH: r2(tileH), rows, sideLetters: letters, topRows, topLetters, total: letters + topLetters, spaceW: r2(keyW('SPACE')), deleteW: r2(keyW('DELETE')), speakW: r2(speakW) };
}
const l3Strip = (cap) => ({
  w: Math.max(...tf.balancedLines("I can't breathe. Please come now.", 2).map((l) => tf.lineWidth(l, cap))) + 2 * P,
  h: tf.linesHeight(2, cap) + 2 * P,
});
const spell = tf.linesHeight(1, 5) + 2 * P;
log('--- Level 3: strip at 5vmin two lines', { w: r2(l3Strip(5).w), h: r2(l3Strip(5).h) }, 'spelling line h', r2(spell), 'column height', r2(l3Strip(5).h + spell + 2));
for (const cap of [6, 5.5, 5, 4.5]) log('L3 capacity', level3Capacity(cap, l3Strip(5).w));

// ---- Top bar ----
log('--- top bar (y 0-9)');
const clockW = tf.lineWidth('Wednesday 30 September 23:59', 4) + 2 * BP;
const hintW = tf.lineWidth(copy.VISITOR_HINT, 2.5) + 2 * BP;
const hint2 = tf.balancedLines(copy.VISITOR_HINT, 2);
log('clock 4vmin', r2(clockW), 'hint 2.5 one line', r2(hintW), 'sum', r2(clockW + hintW));
log('hint two lines', hint2, 'width at 2.5', r2(Math.max(...hint2.map((l) => tf.lineWidth(l, 2.5))) + 2 * BP), 'height at 2.5', r2(tf.linesHeight(2, 2.5) + 2 * BP), 'max cap in 9 tall', r2((9 - 2 * BP) / (2 * tf.LINE_PITCH_PER_CAP)));
log('banner 2.5', r2(tf.lineWidth(copy.DEMO_BANNER, 2.5) + 2 * BP));
log('Nurse menu at 16px font on 1366x768 (1 unit = 7.68 px):', r2(tf.lineWidthPerCap('Nurse menu') * (16 / 7.68) * 0.7158 + 2 * P), 'units wide with 1.5 padding');
log('44 px at 1366x768 =', r2(44 / 7.68), 'units');
log('top bar max height under SAF-7 with CALL 25 tall: CALL bottom < 37 => CALL top < 12');
log('two notice lines at 4vmin need', r2(tf.linesHeight(2, 4) + 2 * BP), 'tall;', 'widths', r2(tf.lineWidth(copy.UNCONFIRMED_HANDLE_TEXT['cant-breathe'], 4) + 2 * BP), r2(tf.lineWidth(copy.UNCONFIRMED_HANDLE_TEXT.call, 4) + 2 * BP));
log('bottom band y 63-100 = 37: strip', r2(STRIP_H), '+ notices', r2(tf.linesHeight(2, 4) + 2 * BP), '=', r2(STRIP_H + tf.linesHeight(2, 4) + 2 * BP));

// ---- Alert panel, full bottom band {0,64,160,36} ----
log('--- alert panel {0,64,160,36}, inner', 160 - 2 * P, 'x', 36 - 2 * P);
const names = tf.lineWidth("CAN'T BREATHE", 8) + tf.lineWidth('CALL', 8);
const nameRow = tf.linesHeight(1, 8);
const detail = tf.linesHeight(1, 3);
const row3 = tf.lineWidth(copy.ALERT_ACKNOWLEDGE_HINT, 3) + tf.lineWidth(copy.DEMO_BANNER, 3);
log('names one line', r2(names), '+ gap; start times under each name', r2(tf.lineWidth(copy.alertStartedAt('23:59'), 3)), 'each; ack+demo row', r2(row3), '; disclaimer', r2(tf.lineWidth(copy.CALL_SYSTEM_DISCLAIMER, 3)));
const alertH = nameRow + 3 * detail;
log('alert rows height', r2(alertH), 'spare', r2(33 - alertH), '=> sentence inside at most', r2((33 - alertH) / tf.LINE_PITCH_PER_CAP), 'vmin; at 5vmin it needs', r2(tf.linesHeight(1, 5)), '; one line of the urgent sentence at 5vmin is', r2(tf.lineWidth("I can't breathe. Please come now.", 5)), 'wide');
log('pause + alert: alert rows', r2(alertH), '+ pause reason 8vmin', r2(nameRow), '=', r2(alertH + nameRow), '> 33 before any pause detail');

// ---- Pause message, full bottom band ----
log('--- pause message {0,64,160,36}');
const pauses = [...Object.values(copy.PAUSE_MESSAGES), copy.pausedForCareMessage('23:59')];
for (const p of pauses) {
  const reasonCap = tf.maxWrappedCapHeight({ w: 160, h: 36 }, p.reason, 1, P).cap;
  const reserved = tf.linesHeight(1, 8);
  const det = tf.maxWrappedCapHeight({ w: 160, h: 36 }, p.detail, 3, P, reserved);
  log(p.reason.padEnd(26), 'reason 1 line max', r2(reasonCap), '| detail max with reason at 8:', r2(det.cap), det.lines);
}
const out2 = out.join('\n');
console.log(out2);
```

Output:

```text
--- fixed targets
CAN'T BREATHE 2 lines 6.01
CALL 1 line max 10.9
YES max 7.79 NO max 9.85
YES, CALL 1 line in {"x":48,"y":9,"w":48,"h":25} 6.11
YES, CAN'T / BREATHE in {"x":48,"y":9,"w":64,"h":26} 7
CALL centre {"x":24,"y":21.5} yaw -7 up 4.56 bottom 34
CANT centre {"x":136,"y":21.5} yaw 7 up 4.56 bottom 34
CONF_CALL centre {"x":72,"y":21.5} yaw -1 up 4.56 bottom 34
CONF_CANT centre {"x":80,"y":22} yaw 0 up 4.48 bottom 35
strip lines ["I can't breathe.","Please come now."] widths at 8 [81.63,97.24]
page A at 6vmin mouth-dry  one line 55.48 x 12.85 | two lines 35.81 x 22.71
page A at 6vmin pain       one line 23.98 x 12.85 | two lines - x 22.71
page A at 6vmin suction    one line 41.1 x 12.85 | two lines - x 22.71
page A at 6vmin move-me    one line 43.5 x 12.85 | two lines 28.22 x 22.71
page A at 6vmin too-hot    one line 41.85 x 12.85 | two lines 21.34 x 22.71
page A at 6vmin too-cold   one line 47.68 x 12.85 | two lines 26.98 x 22.71
strip needs 100.24 x 29.28
strip rect (centred, bottom) {"x":29.88,"y":70.72,"w":100.24,"h":29.28}
mouth-dry  {"x":48,"y":9,"w":42.36,"h":15} cap 4.5 dist 35.2 ok
pain       {"x":92.36,"y":9,"w":18.74,"h":15} cap 4.5 dist 39.93 ok
suction    {"x":5.43,"y":36,"w":31.57,"h":15} cap 4.5 dist 59.14 ok
move-me    {"x":123,"y":36,"w":33.38,"h":15} cap 4.5 dist 60.04 ok
too-cold   {"x":0,"y":53,"w":36.51,"h":15} cap 4.5 dist 62.63 ok
lights     {"x":133.72,"y":53,"w":26.28,"h":15} cap 4.5 dist 67.68 ok
too-hot    {"x":0,"y":72,"w":16.76,"h":18} cap 4.5 dist 78.04 ok
toilet     {"x":134.43,"y":72,"w":25.57,"h":15} cap 4.5 dist 73.4 ok
tier check: YES/NO 28.5 <= max tier2 60.04 <= min tier3 62.63 ok
page ok true
left over noise one line 22.76 two lines -
left over glasses one line 33.34 two lines -
left over hearing-aid one line 45.23 two lines 32.28
left over the-tube one line 34.75 two lines 20.28
--- Level 3: strip at 5vmin two lines {"w":63.78,"h":19.42} spelling line h 11.21 column height 32.64
L3 capacity {"cap":6,"tileW":11.7,"tileH":12.85,"rows":[{"y":36,"perSide":2},{"y":50.85,"perSide":2},{"y":65.71,"perSide":3},{"y":80.56,"perSide":3}],"sideLetters":20,"topRows":1,"topLetters":2,"total":22,"spaceW":32.17,"deleteW":36.4,"speakW":32.17}
L3 capacity {"cap":5.5,"tileW":10.97,"tileH":12.03,"rows":[{"y":36,"perSide":3},{"y":50.03,"perSide":3},{"y":64.07,"perSide":3},{"y":78.1,"perSide":3}],"sideLetters":24,"topRows":1,"topLetters":2,"total":26,"spaceW":29.74,"deleteW":33.61,"speakW":29.74}
L3 capacity {"cap":5,"tileW":10.25,"tileH":11.21,"rows":[{"y":36,"perSide":3},{"y":49.21,"perSide":3},{"y":62.42,"perSide":3},{"y":75.64,"perSide":3}],"sideLetters":24,"topRows":2,"topLetters":7,"total":31,"spaceW":27.31,"deleteW":30.83,"speakW":27.31}
L3 capacity {"cap":4.5,"tileW":9.52,"tileH":10.39,"rows":[{"y":36,"perSide":3},{"y":48.39,"perSide":3},{"y":60.78,"perSide":3},{"y":73.17,"perSide":4},{"y":85.56,"perSide":4}],"sideLetters":34,"topRows":2,"topLetters":8,"total":42,"spaceW":24.88,"deleteW":28.05,"speakW":24.88}
--- top bar (y 0-9)
clock 4vmin 88.26 hint 2.5 one line 73.71 sum 161.96
hint two lines ["Ask a yes or no question.","Watch the board."] width at 2.5 43.73 height at 2.5 9.21 max cap in 9 tall 2.44
banner 2.5 39.51
Nurse menu at 16px font on 1366x768 (1 unit = 7.68 px): 15.3 units wide with 1.5 padding
44 px at 1366x768 = 5.73 units
top bar max height under SAF-7 with CALL 25 tall: CALL bottom < 37 => CALL top < 12
two notice lines at 4vmin need 14.14 tall; widths 111.78 80.96
bottom band y 63-100 = 37: strip 29.28 + notices 14.14 = 43.42
--- alert panel {0,64,160,36}, inner 157 x 33
names one line 121.82 + gap; start times under each name 33.57 each; ack+demo row 112.91 ; disclaimer 109.92
alert rows height 27.92 spare 5.08 => sentence inside at most 3.09 vmin; at 5vmin it needs 8.21 ; one line of the urgent sentence at 5vmin is 113.18 wide
pause + alert: alert rows 27.92 + pause reason 8vmin 13.14 = 41.06 > 33 before any pause detail
--- pause message {0,64,160,36}
Screen too narrow.         reason 1 line max 12.22 | detail max with reason at 8: 6.05 ["Selection is off. Turn the screen","sideways or use a wider screen."]
No pointer is on.          reason 1 line max 13.8 | detail max with reason at 8: 5.53 ["Selection is off. Open the nurse menu and","choose Mouse mode or Demo pointer."]
Face out of view.          reason 1 line max 13.7 | detail max with reason at 8: 12.09 ["Selection is off."]
Head below range.          reason 1 line max 12.31 | detail max with reason at 8: 12.09 ["Selection is off."]
Head tilted to one side.   reason 1 line max 9.91 | detail max with reason at 8: 12.09 ["Selection is off."]
Paused for care.           reason 1 line max 14.3 | detail max with reason at 8: 6.05 ["Selection is off. Resumes","by itself at 23:59."]
```

</details>

The box tables and the fit checks can be recomputed in plain Node from `src/board/text-fit.ts` (`lineWidth`, `linesHeight`, `maxCapHeight`, `balancedLines`). Node 26 runs the `.ts` file directly.

## A later addition: parentheses

The wake-up card's click-only way in gained a plain label ("Nurse setup (click):", finding 4 of the icu-nurse
second pass), and the board's strings had never used `(` or `)`. Measured with the same method as the tables
above (canvas `measureText` at 1000 px, headless Chromium via playwright 1.65.1, weight 700):

| character | Segoe UI Bold | Arial Bold |
|-----------|---------------|------------|
| `(`       | 0.369140625   | 0.3330078125 |
| `)`       | 0.369140625   | 0.3330078125 |

Added to both `advancePerEm` tables in `src/board/text-fit.ts`.
