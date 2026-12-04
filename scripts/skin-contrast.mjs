// Measures WCAG contrast of a skin on the PAINTED pixels, not the token table: what accessibility.md asks of the
// auditor, as a script anyone can re-run. The token test (src/skins/tokens.test.ts) compares each token with the flat
// board colour; the board is not flat. Its grain reaches a relative luminance of about 0.13 next to a plaque, and the
// first dress put an ivory border at 3.2:1 there while the token table said 10.5:1.
//
//   node scripts/skin-contrast.mjs [outDir]      (default: docs/evidence/contrast)
//
// Needs `npm run build` first: it reads http://localhost:4173, starting `vite preview` there if nothing is listening.
// Writes contrast.md (the table) and contrast.json into outDir, and the frames it measured, and prints every
// measurement below its floor. Exit code 1 if any is below.
//
// The wake-up card, the alarm and the night too, since the window is the one skin.
// Two frames per level. REST: the pointer parked in a corner, every Target at rest, so every label is uncovered.
// CHARGING: the pointer holding a Target at about a third of the dwell, for the arc, the ember and the warmed plaque.
// For each frame, screenshot A is the page as rendered; B is the same frame with the measured ink made transparent
// (backgrounds, borders and glows stay); D hides the ink, the ring, the pointer and the caret. Ink = the brightest
// pixel of the ink in A over a box that holds only the ink. Background = the 95th percentile of B over the same box:
// the lightest background the ink could sit on. Both choices err against the skin, so a pass here is a pass.
import { spawn } from 'node:child_process';
import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = process.argv[2] ?? path.join(ROOT, 'docs', 'evidence', 'contrast');
const BASE = 'http://127.0.0.1:4173';
const VIEWPORT = { width: 1366, height: 768 };
fs.mkdirSync(OUT, { recursive: true });

// ---- A minimal PNG reader (8-bit RGB or RGBA, non-interlaced): what Playwright writes. ----
function decodePng(buf) {
  let off = 8; let w = 0; let h = 0; let bpp = 4; const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('latin1', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); bpp = data[9] === 6 ? 4 : data[9] === 2 ? 3 : 0; if (data[12] !== 0 || bpp === 0) throw new Error('unsupported PNG'); }
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * bpp;
  const out = Buffer.alloc(h * stride);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y += 1) {
    const f = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const cur = out.subarray(y * stride, (y + 1) * stride);
    for (let i = 0; i < stride; i += 1) {
      const a = i >= bpp ? cur[i - bpp] : 0; const b = prev[i]; const c = i >= bpp ? prev[i - bpp] : 0;
      let v = line[i];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c; const pa = Math.abs(p - a); const pb = Math.abs(p - b); const pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      cur[i] = v & 255;
    }
    prev = cur;
  }
  return { w, h, bpp, data: out };
}
const LIN = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
function lum(img, x, y) { const i = (y * img.w + x) * img.bpp; const d = img.data; return 0.2126 * LIN(d[i]) + 0.7152 * LIN(d[i + 1]) + 0.0722 * LIN(d[i + 2]); }
function rgb(img, x, y) { const i = (y * img.w + x) * img.bpp; return [img.data[i], img.data[i + 1], img.data[i + 2]]; }
const contrast = (l1, l2) => (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
const maxOf = (arr) => arr.reduce((m, v) => (v > m ? v : m), -Infinity);
const quantile = (arr, q) => { if (arr.length === 0) return NaN; const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
const f2 = (v) => (Number.isFinite(v) ? v.toFixed(3) : String(v));

/** The pixels of a box in CSS px, each edge brought in by `clip` (a number of px, or a fraction of the short side if < 1). */
function box(img, r, clip = 0) {
  const c = clip < 1 ? clip * Math.min(r.width, r.height) : clip;
  const x0 = Math.max(0, Math.ceil(r.x + c)); const y0 = Math.max(0, Math.ceil(r.y + c));
  const x1 = Math.min(img.w, Math.floor(r.x + r.width - c)); const y1 = Math.min(img.h, Math.floor(r.y + r.height - c));
  const px = [];
  for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) px.push([x, y]);
  return px;
}
/** A frame of thickness t along the inside of a box, starting `from` px inside the box's edge. */
function frame(img, r, from, t) {
  const px = [];
  const x0 = Math.ceil(r.x + from); const y0 = Math.ceil(r.y + from);
  const x1 = Math.floor(r.x + r.width - from) - 1; const y1 = Math.floor(r.y + r.height - from) - 1;
  for (let X = x0; X <= x1; X += 1) for (let k = 0; k < t; k += 1) { px.push([X, y0 + k]); px.push([X, y1 - k]); }
  for (let Y = y0 + t; Y <= y1 - t; Y += 1) for (let k = 0; k < t; k += 1) { px.push([x0 + k, Y]); px.push([x1 - k, Y]); }
  return px;
}
/** A band just outside a box: from `from` to from + t px beyond each edge. */
function outside(img, r, from, t) {
  const px = [];
  const x0 = Math.floor(r.x - from - t); const x1 = Math.ceil(r.x + r.width + from + t);
  const y0 = Math.floor(r.y - from - t); const y1 = Math.ceil(r.y + r.height + from + t);
  const push = (X, Y) => { if (X >= 0 && Y >= 0 && X < img.w && Y < img.h) px.push([X, Y]); };
  for (let X = x0; X <= x1; X += 1) for (let k = 0; k < t; k += 1) { push(X, Math.floor(r.y - from - k)); push(X, Math.floor(r.y + r.height + from + k)); }
  for (let Y = y0; Y <= y1; Y += 1) for (let k = 0; k < t; k += 1) { push(Math.floor(r.x - from - k), Y); push(Math.floor(r.x + r.width + from + k), Y); }
  return px;
}

/** Ink against its background: the brightest ink pixel of A against the lightest background of B, over one box. */
function inkVsBackground(A, B, r, clip) {
  const ink = maxOf(box(A, r, clip).map(([x, y]) => lum(A, x, y)));
  const bg = quantile(box(B, r, clip).map(([x, y]) => lum(B, x, y)), 0.95);
  return { ink, bg, ratio: contrast(ink, bg) };
}
/** A border line against what is behind it on both sides: the weaker side is the ratio. */
function borderLine(A, B, r, from, thick) {
  const line = maxOf(frame(A, r, 0, from + thick + 2).map(([x, y]) => lum(A, x, y)));
  const inside = quantile(frame(B, r, from + thick + 2, 3).map(([x, y]) => lum(B, x, y)), 0.95);
  const beyond = quantile(outside(B, r, 3, 4).map(([x, y]) => lum(B, x, y)), 0.95);
  return { line, inside, beyond, ratioInside: contrast(line, inside), ratioBeyond: contrast(line, beyond), ratio: Math.min(contrast(line, inside), contrast(line, beyond)) };
}

const INK = '.planchette-nurse-drawer button, .planchette-target, .planchette-rest, .planchette-clock, .planchette-visitor-hint, .planchette-demo-banner, .planchette-strip, .planchette-pause, .planchette-camera-sign, .planchette-nurse-drawer, .planchette-spelling-text, .planchette-nurse-handle, .planchette-care-control, .planchette-calibration, .planchette-orientation-clock, .planchette-demo-entry button, .planchette-orientation-place, .planchette-orientation-tube, .planchette-orientation-hint, .planchette-alert-name, .planchette-alert .planchette-detail, .planchette-mode-prompt, .planchette-preview-reason, .planchette-cannot-call, .planchette-notices, .planchette-candle-slip-letter, .planchette-candle-mirror-label, .planchette-candle-mirror-cloud, .planchette-demo-entry-privacy, .planchette-orientation-nurse-line, .planchette-handle-notice-text, .planchette-pause-camera button, .planchette-candle-mirror-label, .planchette-candle-mirror-cloud';
const HIDE_INK = INK.split(',').map((s) => `${s} { color: transparent !important; text-shadow: none !important; }`).join('\n');

// ---- Page helpers (each takes its page, so a second context can share them) ----
const PARK = { x: VIEWPORT.width - 12, y: VIEWPORT.height - 12 };     // the corner: over the sun, over no word
const parkOn = async (page) => { await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height / 2); await page.mouse.move(PARK.x, PARK.y, { steps: 4 }); };
const centreOn = async (page, id) => { const b = await page.locator(`[data-target="${id}"]`).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
/** Moves the pointer onto a Target's centre and holds it there for `ms`, counted from its arrival. It comes from the
 * Rest_Zone in one step: a stepped approach begins inside the Target (the charge runs from the first step, and nine
 * steps took over a second on a loaded machine), so the frame was taken past the selection and the arc was gone. */
const holdOn = async (page, id, ms) => { const c = await centreOn(page, id); await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height / 2); await page.mouse.move(c.x, c.y); await page.waitForTimeout(ms); };
/** Dwell-selects a Target in mouse mode: hold past one dwell, then rest the pointer in the middle of the board. */
const dwellOn = async (page, id, extraMs = 400) => { await holdOn(page, id, 1900 + extraMs); await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height / 2, { steps: 3 }); await page.waitForTimeout(350); };
const targetsOf = (page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.planchette-target')]
  .filter((el) => el.getBoundingClientRect().width > 0)
  .map((el) => { const r = el.getBoundingClientRect(); return [el.dataset.target, { x: r.x, y: r.y, width: r.width, height: r.height, border: parseFloat(getComputedStyle(el).borderTopWidth) }]; })));
const shownOn = (page, ids) => page.evaluate((list) => Object.fromEntries(list.map((s) => { const el = document.querySelector(s); if (!el) return [s, null]; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return [s, r.width > 1 && r.height > 1 && cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0' ? { x: r.x, y: r.y, width: r.width, height: r.height } : null]; })), ids);
/** Dismisses the wake-up orientation card the way the nurse does: the drawer's one-click control. */
const dismissOrientationOn = async (page) => {
  await page.locator('[data-target="orientation-ok"], [data-target="yes"]').first().waitFor();
  // A simulated patient's card lifts by itself (src/board/demo-card.ts): by the time this runs, there may be nothing to dismiss.
  if (await page.locator('[data-target="orientation-ok"]').count() === 0) return;
  await page.getByRole('button', { name: /nurse/i }).first().click();
  await page.locator('.planchette-nurse-drawer button[data-control="close-orientation"]').click();
  await page.locator('[data-target="yes"]').waitFor();
};
/** Opens the nurse drawer and moves the pointer off it. */
const openDrawerOn = async (page) => { await page.getByRole('button', { name: /nurse/i }).first().click(); await page.locator('.planchette-nurse-drawer').waitFor(); await page.mouse.move(VIEWPORT.width / 2, 40, { steps: 3 }); };

async function frames(page) {
  await page.waitForTimeout(120);
  const A = decodePng(await page.screenshot());
  const h1 = await page.addStyleTag({ content: HIDE_INK });
  const B = decodePng(await page.screenshot());
  // D hides everything that sits OVER a Target while it charges: the ring, the pointer with its dot and the planchette's
  // shape, the caret, and the costume's light over the tile (the pool that follows the planchette, the halo a charged Target
  // casts). The costume fades by transition, and a visibility change under a transition takes effect only at the
  // transition's end, so what is hidden here is also taken out of transition, or D would still show it.
  const h2 = await page.addStyleTag({ content: [
    '.planchette-charge-ring, .planchette-pointer, .planchette-pointer *, .planchette-caret, .planchette-candle-pool { visibility: hidden !important; transition: none !important; animation: none !important; }',
    '.planchette-target { box-shadow: none !important; transition: none !important; }',
    '.planchette-target[data-aimed]::after { content: none !important; }',
  ].join('\n') });
  await page.waitForTimeout(80);
  const D = decodePng(await page.screenshot());
  for (const h of [h2, h1]) await h.evaluate((el) => el.remove());
  return { A, B, D };
}

const rows = [];
function record(state, what, floor, m, note) {
  rows.push({ state, what, floor, ratio: m.ratio, ink: m.ink ?? m.line, bg: m.bg ?? Math.max(m.inside ?? 0, m.beyond ?? 0), note: note ?? '' });
}

(async () => {
  let up = false;
  try { up = (await fetch(BASE + '/')).ok; } catch { up = false; }
  let srv = null;
  if (!up) {
    srv = spawn(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', '4173', '--strictPort', '--bypass-lock'], { cwd: ROOT, stdio: 'ignore', windowsHide: true });
    for (let i = 0; i < 40 && !up; i += 1) { await new Promise((r) => setTimeout(r, 250)); try { up = (await fetch(BASE + '/')).ok; } catch { up = false; } }
  }
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });
  const page = await context.newPage();
  // A preview that has just started answers the HTML but can stall the first asset chain while it warms. Warm it with a
  // throwaway page, then close that page: the measured page must never have held a running board (its wake lock and frame
  // loop slow the next navigation of the same page), so it starts clean.
  {
    const warm = await context.newPage();
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try { await warm.goto(`${BASE}/?mouse=1&level=1`, { waitUntil: 'load', timeout: 20000 }); break; } catch { await new Promise((r) => setTimeout(r, 1000)); }
    }
    await warm.close();
  }
  const park = () => parkOn(page);
  const centre = (id) => centreOn(page, id);
  const hold = (id, ms) => holdOn(page, id, ms);
  const targets = () => targetsOf(page);
  const shown = (ids) => shownOn(page, ids);

  const PANEL = /strip|pause|camera-sign|cannot-call|calibration|preview|nurse-handle|care-control|orientation|alert/;
  // The nurse's own lines, 16 px: held to 4.5:1 (22.1), not to the doorway text's 7:1.
  const SMALL = /demo-entry-privacy|orientation-nurse-line|handle-notice-text/;
  async function lines(state, F, skip) {
    const ids = ['.planchette-rest', '.planchette-clock', '.planchette-visitor-hint', '.planchette-demo-banner', '.planchette-strip', '.planchette-pause', '.planchette-camera-sign', '.planchette-cannot-call', '.planchette-calibration', '.planchette-preview-reason', '.planchette-spelling-text', '.planchette-nurse-handle', '.planchette-care-control', '.planchette-notices', '.planchette-orientation-clock', '.planchette-orientation-place', '.planchette-orientation-tube', '.planchette-orientation-hint', '.planchette-alert-name', '.planchette-alert .planchette-detail', '.planchette-mode-prompt',
      '.planchette-demo-entry .planchette-demo-entry-privacy', '.planchette-orientation-nurse-line', '.planchette-handle-notice-text', '.planchette-pause-camera .planchette-demo-entry-privacy'];
    for (const [s, r] of Object.entries(await shown(ids))) {
      if (r === null || (skip ?? []).includes(s)) continue;
      // In Candlelight the Spelling_Line's own text is hidden under the ivory slip, which carries the same words (spec
      // candlelight-costume, CND-13): the slip's letters are the text, and the costume section measures them.
      if (s === '.planchette-spelling-text' && await page.evaluate(() => document.querySelector('.planchette-board').dataset.skin === 'candlelight')) continue;
      { // The Visitor_Hint's rectangle starts over the Care plate by design (11.4): its words begin at the padding.
        const words = s === '.planchette-visitor-hint' ? { ...r, width: r.width * 0.7, x: r.x + r.width * 0.3 } : r;
        record(state, s.replace('.planchette-', ''), PANEL.test(s) && !SMALL.test(s) ? 7 : 4.5, inkVsBackground(F.A, F.B, words, 0.16)); }
    }
  }
  async function labels(state, F) {
    const tg = await targets();
    const ink = {};
    for (const [id, r] of Object.entries(tg)) {
      const m = inkVsBackground(F.A, F.B, r, 0.2);
      ink[id] = m.ink;
      record(state, `label ${id}`, 7, m);
      // The inlaid letters have no border by design (spec candlelight-costume, CND-8: aged ivory in the wood, no box): there
      // is no line to hold to 3:1. What marks them is the recess, and their contrast is the label measurement above.
      if (!id.startsWith('letter-')) record(state, `border ${id}`, 3, borderLine(F.A, F.B, r, 1, 3));
    }
    return { tg, ink };
  }
  function charged(state, F, tg, ink, id) {
    const r = tg[id];
    // The arc and its ember: the amber pixels of A that D (ring and pointer hidden) does not have.
    const arc = []; const under = [];
    for (const [x, y] of box(F.A, r, 2)) {
      const [cr, cg, cb] = rgb(F.A, x, y); const [dr, dg, db] = rgb(F.D, x, y);
      if (Math.abs(cr - dr) + Math.abs(cg - dg) + Math.abs(cb - db) > 60 && cr > cb + 80 && cg > cb + 30) { arc.push(lum(F.A, x, y)); under.push(lum(F.D, x, y)); }
    }
    const arcLum = maxOf(arc); const arcBg = quantile(under, 0.95);
    record(state, 'Charge_Ring arc vs the plaque it runs on', 3, { ratio: contrast(arcLum, arcBg), ink: arcLum, bg: arcBg }, `${arc.length} amber pixels`);
    // The warmed plaque: the label's ink (from the rest frame) against the plaque's own background while it charges.
    const warm = inkVsBackground(F.D, F.D, r, 0.2).bg;      // D over D: only the background percentile is used
    record(state, `label ${id} on its plaque while the plaque charges`, 7, { ratio: contrast(ink[id], warm), ink: ink[id], bg: warm }, 'warmed background');
  }
  async function ember(state, F) {
    const d = await page.evaluate(() => { const r = document.querySelector('.planchette-pointer-dot').getBoundingClientRect(); return { x: r.x - 3, y: r.y - 3, width: r.width + 6, height: r.height + 6 }; });
    record(state, 'pointer ember vs what is under the glass', 3, inkVsBackground(F.A, F.D, d, 0));
  }

  const dismissOrientation = () => dismissOrientationOn(page);

  // ---- The wake-up card, the first screen, inside the window (SKN-1 as amended) ----
  {
    await page.goto(`${BASE}/?mouse=1`);
    await page.locator('[data-target="orientation-ok"]').waitFor();
    await park();
    await page.waitForTimeout(3600);                                              // the window fades its pieces in over about 3 s
    const F = await frames(page);
    await labels('wake-up card', F);
    await lines('wake-up card', F);
    await page.screenshot({ path: path.join(OUT, 'contrast-orientation.png') });
  }

  // ---- The way in, on the simulated patient's card: the four buttons alone. That patient's pointer is on the move, so the
  // card's own words are read on the mouse card above, and the card lifts by itself after 4.5 s: be done before. ----
  {
    await page.goto(`${BASE}/?ghost=fatigue`);
    await page.locator('.planchette-demo-entry button').first().waitFor();
    await page.waitForTimeout(500);
    // The camera's sentence beside Start camera (CAM-1; the ICU nurse's review of the one-skin board, finding 5), taken with
    // the buttons: the card lifts by itself 4.5 s after load, and the row goes with it.
    const privacyBox = await page.evaluate(() => { const n = document.querySelector('.planchette-demo-entry .planchette-demo-entry-privacy'); const r = n.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
    const F = await frames(page);
    const entry = await page.evaluate(() => [...document.querySelectorAll('.planchette-demo-entry button')]
      .filter((b) => b.getBoundingClientRect().width > 1)
      .map((b) => { const r = b.getBoundingClientRect(); return { text: (b.textContent || '').trim(), x: r.x, y: r.y, width: r.width, height: r.height }; }));
    for (const b of entry) {
      record('wake-up card', `button "${b.text}"`, 7, inkVsBackground(F.A, F.B, b, 0));
      record('wake-up card', `border "${b.text}"`, 3, borderLine(F.A, F.B, b, 1, 2));
    }
    record('wake-up card', 'the camera\'s sentence', 4.5, inkVsBackground(F.A, F.B, privacyBox, 0.16));
    await page.screenshot({ path: path.join(OUT, 'contrast-orientation-demo.png') });
  }

  // ---- The bare address (the ICU nurse's review of the one-skin board, findings 4, 5 and 7): the card keeps its
  // words and shows the way in, the camera's sentence and the camera's message in a line under it; the handle's notice is
  // written out; and with the card closed and nothing steering, the pause panel offers Start camera with the same sentence. ----
  {
    await page.goto(`${BASE}/`);
    await page.locator('[data-target="orientation-ok"]').waitFor();
    await park();
    await page.waitForTimeout(3600);
    const F = await frames(page);
    await lines('first screen', F);
    const entry = await page.evaluate(() => [...document.querySelectorAll('.planchette-demo-entry button')]
      .filter((b) => b.getBoundingClientRect().width > 1)
      .map((b) => { const r = b.getBoundingClientRect(); return { text: (b.textContent || '').trim(), x: r.x, y: r.y, width: r.width, height: r.height }; }));
    for (const b of entry) {
      record('first screen', `button "${b.text}"`, 7, inkVsBackground(F.A, F.B, b, 0));
      record('first screen', `border "${b.text}"`, 3, borderLine(F.A, F.B, b, 1, 2));
    }
    await page.screenshot({ path: path.join(OUT, 'contrast-first-screen.png') });
    await page.getByRole('button', { name: /nurse/i }).first().click();
    await page.locator('.planchette-nurse-drawer button[data-control="close-orientation"]').click();
    await park();
    await page.waitForTimeout(3600);
    const G = await frames(page);
    await lines('camera off, nothing steering', G);
    const row = await page.evaluate(() => { const b = document.querySelector('.planchette-pause-camera button'); const r = b.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
    record('camera off, nothing steering', 'button "Start camera"', 7, inkVsBackground(G.A, G.B, row, 0));
    record('camera off, nothing steering', 'border "Start camera"', 3, borderLine(G.A, G.B, row, 1, 2));
    await page.screenshot({ path: path.join(OUT, 'contrast-camera-off.png') });
  }

  // ---- Levels 1 to 3: a rest frame for every label, then a charging frame for the arc, the ember and the wash ----
  for (const [level, id] of [[1, 'no'], [2, 'mouth-dry'], [3, 'letter-i']]) {
    await page.goto(`${BASE}/?mouse=1&level=${level}`);
    await dismissOrientation();
    await page.waitForTimeout(450);
    await park();
    if (level === 3) { await hold('letter-h', 1900); await park(); }
    await page.waitForTimeout(500);
    const R = await frames(page);
    const L = await labels(`level ${level}, at rest`, R);
    await lines(`level ${level}, at rest`, R);
    await page.screenshot({ path: path.join(OUT, `contrast-L${level}-rest.png`) });
    await hold(id, 480);
    const C = await frames(page);
    await charged(`level ${level}, charging ${id.toUpperCase()}`, C, L.tg, L.ink, id);
    await ember(`level ${level}, charging ${id.toUpperCase()}`, C);
  }

  // ---- The confirm cue: YES, CALL selected, the pointer off it ----
  await page.goto(`${BASE}/?mouse=1`);
  await dismissOrientation();
  await page.waitForTimeout(450);
  // Hold CALL until its Confirm_Target is actually on the page, then leave it for a near-by point that is NOT the Rest_Zone:
  // a head that comes back to rest closes an open offer as not confirmed (GT-7g), and the cue is what an open offer shows.
  await hold('call', 1900);
  await page.locator('[data-target="confirm-call"]').waitFor({ timeout: 4000 });
  await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height - 30, { steps: 3 });
  await page.waitForTimeout(400);
  {
    const R = await frames(page);
    const r = (await targets())['confirm-call'];
    const cue = maxOf(outside(R.A, r, 7, 4).map(([x, y]) => lum(R.A, x, y)));     // the 6 px outline, 1 px in
    const wood = quantile(outside(R.B, r, 16, 6).map(([x, y]) => lum(R.B, x, y)), 0.95);
    record('confirm cue', 'selected-cue outline vs the wood around it', 3, { ratio: contrast(cue, wood), ink: cue, bg: wood });
    record('confirm cue', 'label confirm-call', 7, inkVsBackground(R.A, R.B, r, 0.2));
    { const b = borderLine(R.A, R.B, r, 1, 3); record('confirm cue', 'border confirm-call vs the plaque inside it', 3, { ratio: b.ratioInside, ink: b.line, bg: b.inside }, 'its outside is the selected outline, the same ivory'); }
    await page.screenshot({ path: path.join(OUT, 'contrast-confirm.png') });
  }

  // ---- The strip with a sentence; then paused for care ----
  await park();
  await hold('yes', 1900);
  await park();
  await page.waitForTimeout(450);
  await lines('strip', await frames(page));
  await page.getByRole('button', { name: /^care$/i }).click();
  await page.mouse.move(PARK.x, PARK.y, { steps: 3 });
  await page.waitForTimeout(450);
  await lines('paused for care', await frames(page));
  await page.screenshot({ path: path.join(OUT, 'contrast-paused.png') });

  // ---- The Alert_Panel inside the window (11.7 and CND-17 as amended: the costume stays on an alert).
  // Its one static accent is the heavier rim (board.css), so the rim is measured against the glass and its own face. ----
  {
    await page.goto(`${BASE}/?mouse=1`);
    await dismissOrientation();
    await page.waitForTimeout(450);
    await hold('call', 1900);
    await page.locator('[data-target="confirm-call"]').waitFor({ timeout: 4000 });
    await hold('confirm-call', 1900);
    await page.locator('.planchette-alert').waitFor({ timeout: 8000 });
    await park();
    await page.waitForTimeout(2600);
    const F = await frames(page);
    await labels('alert', F);
    await lines('alert', F);
    const panel = (await shown(['.planchette-alert']))['.planchette-alert'];
    record('alert', 'border Alert_Panel vs the glass around it', 3, borderLine(F.A, F.B, panel, 9, 3));   // its amber frame is 7 px thick
    await page.screenshot({ path: path.join(OUT, 'contrast-alert.png') });
  }

  // ---- Night_Mode asleep inside the window (SKN-5 as amended): WAKE is the only Target. ----
  {
    await page.goto(`${BASE}/?mouse=1&night=1`);
    await page.locator('[data-target="wake"]').waitFor({ timeout: 8000 });
    await park();
    await page.waitForTimeout(3600);
    const F = await frames(page);
    await labels('night, asleep', F);
    await lines('night, asleep', F);
    await page.screenshot({ path: path.join(OUT, 'contrast-night.png') });
  }
  // ---- With the camera on (the sign, the pause), then the drawer ----
  await page.goto(`${BASE}/?mouse=1`);
  await dismissOrientation();
  const openDrawer = () => openDrawerOn(page);
  await openDrawer();
  await page.locator('.planchette-nurse-drawer button[data-control="start-camera"]').click();
  await page.keyboard.press('Escape');
  await page.locator('.planchette-camera-sign').waitFor();
  await page.mouse.move(PARK.x, PARK.y, { steps: 3 });
  await page.waitForTimeout(500);
  {
    const F = await frames(page);
    await lines('camera on', F);
    await labels('camera on', F);
    await page.screenshot({ path: path.join(OUT, 'contrast-camera-on.png') });
  }
  await openDrawer();
  await page.waitForTimeout(300);
  {
    const F = await frames(page);
    const els = await page.evaluate(() => [...document.querySelectorAll('.planchette-nurse-drawer p, .planchette-nurse-drawer button:not([disabled]), .planchette-nurse-drawer .drawer-profile-description')]
      .filter((el) => el.getBoundingClientRect().width > 1)
      .map((el) => { const range = document.createRange(); range.selectNodeContents(el); const q = range.getClientRects()[0]; const r = el.getBoundingClientRect();
        const button = el.tagName === 'BUTTON'; const b = parseFloat(getComputedStyle(el).borderTopWidth) || 0;
        return { text: (el.textContent || '').trim().slice(0, 44), button, x: r.x + (button ? b + 3 : 0), y: (q ? q.top : r.y) - 1, width: r.width - (button ? 2 * b + 6 : 0), height: (q ? q.bottom - q.top : r.height) + 2 }; }));
    const drawerBox = await page.evaluate(() => { const r = (document.querySelector('.planchette-drawer-body') ?? document.querySelector('.planchette-nurse-drawer')).getBoundingClientRect(); return { top: r.top + 4, bottom: r.bottom - 4, left: r.left, right: r.right }; });
    const seen = new Set();
    const drawerRows = (FF, list) => { for (const l of list) { if (seen.has(l.text) || l.y < drawerBox.top || l.y + l.height > drawerBox.bottom || l.x < drawerBox.left || l.x + l.width > drawerBox.right) continue; seen.add(l.text); record('nurse drawer', `${l.button ? 'button' : 'line'} "${l.text}"`, l.button ? 7 : 4.5, inkVsBackground(FF.A, FF.B, l, 0)); } };
    const drawerEls = () => page.evaluate(() => [...document.querySelectorAll('.planchette-nurse-drawer p, .planchette-nurse-drawer button:not([disabled]), .planchette-nurse-drawer .drawer-profile-description')]
      .filter((el) => el.getBoundingClientRect().width > 1)
      .map((el) => { const range = document.createRange(); range.selectNodeContents(el); const q = range.getClientRects()[0]; const r = el.getBoundingClientRect();
        const button = el.tagName === 'BUTTON'; const b = parseFloat(getComputedStyle(el).borderTopWidth) || 0;
        return { text: (el.textContent || '').trim().slice(0, 44), button, x: r.x + (button ? b + 3 : 0), y: (q ? q.top : r.y) - 1, width: r.width - (button ? 2 * b + 6 : 0), height: (q ? q.bottom - q.top : r.height) + 2 }; }));
    const first = await drawerEls(); drawerRows(F, first);
    await page.evaluate(() => { const d = document.querySelector('.planchette-drawer-body') ?? document.querySelector('.planchette-nurse-drawer'); d.scrollTop = d.scrollHeight; });
    await page.waitForTimeout(200);
    drawerRows(await frames(page), await drawerEls());
    await page.screenshot({ path: path.join(OUT, 'contrast-drawer.png') });
  }
  // The first page has done its work: it still holds a live camera and its tracker, and with those behind it the mist
  // session's screenshots stalled past 30 s (in QA, three runs in a row after the alarm and night joined the run).
  // Nothing after this reads it, so it goes, and the costume sessions get a browser of their own.
  await context.close();
  await browser.close();
  const costumeBrowser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });

  // ---- The costume's own pieces (spec candlelight-costume, CND-26): the light pool, the mist and the mirror, painted ----
  // The pool follows the pointer, so every charging frame above already measured it. The mist shows only during a
  // recalibration and the mirror only on a demo link, so each gets its own session here.
  {
    const ctx = await costumeBrowser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const shown = (ids) => shownOn(page, ids);
    const costumeLines = async (state, F) => {
      for (const [s, r] of Object.entries(await shown(['.planchette-demo-banner', '.planchette-visitor-hint', '.planchette-candle-slip-letter', '.planchette-candle-mirror-label', '.planchette-candle-mirror-cloud']))) {
        if (r === null) continue;
        record(state, s.replace('.planchette-', ''), /slip-letter|mirror-cloud/.test(s) ? 7 : 4.5, inkVsBackground(F.A, F.B, r, 0));
      }
    };

    // 1) The locket: the simulated patient's face in the Rest_Zone on Levels 2 and 3 (CND-19 as amended), with
    //    the word REST over the top of its glass and the light pool on it, the pointer resting in the zone. A demo link, and
    //    the simulated patient steers: the frames are taken while it rests, so the head is still between them.
    await page.goto(`${BASE}/?ghost=fatigue&level=2`);
    await page.waitForFunction(() => document.querySelector('.planchette-board')?.dataset.calibrating === 'false', null, { timeout: 90000 });
    await page.waitForFunction(() => document.querySelector('.planchette-pointer')?.dataset.resting === 'true'
      && document.querySelector('.planchette-target[data-aimed="true"]') === null, null, { timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(300);
    const L = await frames(page);
    for (const [s, r] of Object.entries(await shown(['.planchette-demo-banner', '.planchette-rest', '.planchette-candle-mirror-label']))) {
      if (r === null) continue;
      record('costume: locket', s.replace('.planchette-', ''), 4.5, inkVsBackground(L.A, L.B, r, 0));
    }
    await page.screenshot({ path: path.join(OUT, 'contrast-costume-locket.png') });

    // The locket clouded — the face out of view — with the word still over the glass's top. The cloud is forced on through
    // the stylesheet for a moment, as below.
    const locketCloud = await page.addStyleTag({ content: '.planchette-candle-mirror-cloud { opacity: 1 !important; transition: none !important; }' });
    await page.waitForTimeout(200);
    const LC = await frames(page);
    for (const [s, r] of Object.entries(await shown(['.planchette-rest', '.planchette-candle-mirror-label', '.planchette-candle-mirror-cloud']))) {
      if (r === null) continue;
      record('costume: locket, clouded', s.replace('.planchette-', ''), /mirror-cloud/.test(s) ? 7 : 4.5, inkVsBackground(LC.A, LC.B, r, 0));
    }
    await page.screenshot({ path: path.join(OUT, 'contrast-costume-locket-clouded.png') });
    await locketCloud.evaluate((el) => el.remove());

    // The mirror's own words on Level 1, and the glass clouded — the face out of view — held to the slip's 7:1. On Level 1
    // the mirror stands in the locket for the whole session, as on Levels 2 and 3 (CND-19 as amended; it stood in
    // the top band until then, which the simulated nurse's questions take). The cloud is forced on through
    // the stylesheet for a moment (the renderer sets its attribute on every frame it draws): on a page with a drawn face
    // the cloud is present and transparent, and a transparent element is not measured (in QA: it was, and the face was
    // read as its own background, 2.5:1).
    await page.goto(`${BASE}/?ghost=tremor&level=1`);
    await page.waitForFunction(() => document.querySelector('.planchette-board')?.dataset.calibrating === 'true', null, { timeout: 30000 });
    await page.waitForFunction(() => document.querySelector('.planchette-board')?.dataset.calibrating === 'false', null, { timeout: 60000 });
    await page.waitForTimeout(2500);   // the sweep's last pause message passes
    // The family's hint is measured here too, and it shows on the board, not under a question: the simulated nurse asks one
    // after every answer, so wait for the board between two of them.
    await page.waitForFunction(() => {
      const hint = document.querySelector('.planchette-visitor-hint');
      return hint !== null && hint.getBoundingClientRect().width > 0 && getComputedStyle(hint).visibility !== 'hidden';
    }, null, { timeout: 60000 }).catch(() => {});
    const cloudStyle = await page.addStyleTag({ content: '.planchette-candle-mirror-cloud { opacity: 1 !important; transition: none !important; }' });
    await page.waitForTimeout(200);
    const C = await frames(page);
    await costumeLines('costume: mirror, clouded', C);
    await page.screenshot({ path: path.join(OUT, 'contrast-costume-mirror-clouded.png') });
    await cloudStyle.evaluate((el) => el.remove());

    // 2) The mist, with the pool on a label. The mist used to be reached by starting the camera from the drawer and
    //    recalibrating while the mouse kept steering. Since the drawer's Start camera hands the pointer to the camera
    //    (icu-nurse review of the one-skin board, finding 2), no pointer steers beside a calibration, and the
    //    fake camera shows no face for one: the pause owns the band, and the calibration view, mist included, yields to it.
    //    So the mist is forced on here through the stylesheet — the pixels a recalibration paints at its start — on the
    //    mouse page, with the pool on CALL. The reached state is e2e/camera.spec.ts's (the pause owns the band).
    // The wait: leaving a simulated-patient page (?ghost=) holds the next navigation for seconds (measured:
    // about 3 s, 17 s once speech has played), on every build; a mouse page lets go at once.
    await page.goto(`${BASE}/?mouse=1`, { timeout: 90000 });
    await dismissOrientationOn(page);
    await page.addStyleTag({ content: '.planchette-board[data-skin="candlelight"] .planchette-candle-mist { opacity: 1 !important; transition: none !important; }' });
    const mistOn = 'true (forced)';
    // The pointer is held just beside CALL, on no Target: the pool of light is on the board and so is the mist, and the
    // label's background in frame B is CALL's own plate. (With the pointer ON CALL, B's background would be the amber
    // aiming dot, which is the cursor and not the label's background; the pointer is measured on its own below.)
    const callBox = await page.locator('[data-target="call"]').boundingBox();
    await page.mouse.move(callBox.x + callBox.width / 2, callBox.y + callBox.height / 2, { steps: 3 });
    await page.waitForTimeout(300);                                              // the pool settles on CALL
    const T = await frames(page);
    const tgT = await targetsOf(page);
    for (const [id, r] of Object.entries(tgT)) {
      if (!['call', 'cant-breathe', 'yes', 'no'].includes(id)) continue;
      // A is what the patient sees; D is the same frame with the pointer, the ring and the pool hidden: the plate's own face.
      record(`costume: mist on (calibrating=${mistOn}), pool on CALL`, `label ${id}`, 7, inkVsBackground(T.A, T.D, r, 0.2));
    }
    await costumeLines(`costume: mist on (calibrating=${mistOn})`, T);
    await page.screenshot({ path: path.join(OUT, 'contrast-costume-mist.png') });
    await ctx.close();
  }
  await costumeBrowser.close();
  if (srv) srv.kill();

  // ---- The report ----
  const failed = rows.filter((r) => !(r.ratio >= r.floor));
  const low = rows.filter((r) => r.ratio >= r.floor && r.ratio < r.floor * 1.15);
  const md = ['| state | what | floor | measured | ink L | background L |', '|---|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.state} | ${r.what} | ${r.floor}:1 | ${f2(r.ratio)}:1 | ${f2(r.ink)} | ${f2(r.bg)}${r.note ? ` (${r.note})` : ''} |`)];
  fs.writeFileSync(path.join(OUT, 'contrast.md'), md.join('\n') + '\n');
  fs.writeFileSync(path.join(OUT, 'contrast.json'), JSON.stringify(rows, null, 1));
  console.log(`MEASURED ${rows.length}; BELOW FLOOR ${failed.length}; within 15% of the floor ${low.length}`);
  for (const r of failed) console.log('  BELOW', r.state, '|', r.what, '| floor', r.floor, '|', f2(r.ratio), '| ink', f2(r.ink), 'bg', f2(r.bg), r.note);
  for (const r of low) console.log('  LOW  ', r.state, '|', r.what, '| floor', r.floor, '|', f2(r.ratio), r.note);
  for (const fl of [7, 4.5, 3]) { const rs = rows.filter((r) => r.floor === fl); console.log(`floor ${fl}: min ${f2(Math.min(...rs.map((r) => r.ratio)))} over ${rs.length} measurements`); }
  process.exitCode = failed.length > 0 ? 1 : 0;
})().catch((e) => { console.error('CONTRAST ERROR:', e.stack || e.message); process.exit(1); });
