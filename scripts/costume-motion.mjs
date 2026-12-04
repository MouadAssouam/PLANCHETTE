// The costume's motion checks (spec candlelight-costume, CND-27 and CND-28), measured on the painted Candlelight board.
//
//   node scripts/costume-motion.mjs            (needs the dev server: npm run dev, or a preview on 4173 with BOARD_URL set)
//
// CND-27  Under prefers-reduced-motion: reduce, every decorative motion stops. The page's own list of running animations and
//         transitions, inside the board, must be empty while the board is awake and while a Target charges.
//         Without the setting, the same list must be non-empty, so the check is not vacuous.
// CND-28  Nothing changes luminance by more than 10% in under 3 s. The board is screenshotted every 250 ms for 9 s with the
//         pointer parked, and every pixel's largest relative luminance change within any 3 s window is taken. The Clock_Line's
//         box is left out of the count, because its digits change when the minute does and the day and time are required on
//         every screen (ATT-4): that is text, not the candlelight. The clock's box must itself be still between ticks.
//
// Exit code 1 on a failure. The same two measurements run as vitest tests (src/board/costume-motion.cnd.test.ts), which import
// this file's functions; the tests are skipped when no server is up, so check:task never depends on one.

import { chromium } from '@playwright/test';
import zlib from 'node:zlib';

const BASE = process.env.BOARD_URL ?? 'http://127.0.0.1:5173';
export const CND28_WINDOW_MS = 3000;
export const CND28_LIMIT = 0.10;

/** True when the board server answers. */
export async function boardServerUp() {
  try { return (await fetch(`${BASE}/`)).ok; } catch { return false; }
}

/** Opens the board on a query, dismisses the orientation card the way the nurse does, and parks the pointer. */
export async function openBoard(browser, query, options = {}) {
  const ctx = await browser.newContext({
    viewport: { width: 1366, height: 768 },
    deviceScaleFactor: 1,
    reducedMotion: options.reducedMotion ? 'reduce' : 'no-preference',
  });
  const page = await ctx.newPage();
  // The board tells the time with Date.now(). A minute tick during a capture would change the clock's digits, which is text
  // the rules require (ATT-4), not the candlelight drifting. So the time is pinned: the page's Date is fixed at ten seconds
  // past a minute, and no tick can occur while the capture runs. Animation frames are still the browser's own.
  await page.addInitScript(() => {
    const fixed = new Date(2026, 11, 1, 21, 30, 10).getTime();
    const RealDate = Date;
    class FixedDate extends RealDate {
      constructor(...args) { if (args.length === 0) super(fixed); else super(...args); }
      static now() { return fixed; }
    }
    window.Date = FixedDate;
  });
  await page.goto(`${BASE}/?${query}`);
  await page.locator('[data-target="orientation-ok"]').waitFor({ timeout: 15000 });
  await page.getByRole('button', { name: /nurse/i }).first().click();
  await page.locator('.planchette-nurse-drawer button[data-control="close-orientation"]').click();
  await page.locator('[data-target="yes"]').waitFor();
  // The costume fades its pieces in at load (the moon glow: filter none -> drop-shadow over the 3 s moon transition),
  // so the luminance sampling waits until every load-time transition has settled before its first frame.
  await page.waitForTimeout(3600);
  return { ctx, page };
}

/** The decorative motions running inside the board right now, by name and element. */
export async function runningMotions(page) {
  return page.evaluate(() => document.getAnimations({ subtree: true })
    .filter((a) => a.playState === 'running')
    .filter((a) => { const t = a.effect?.target; return t instanceof Element && t.closest('.planchette-board') !== null; })
    .map((a) => {
      const t = a.effect.target;
      const name = a.animationName ?? `transition:${a.transitionProperty}`;
      const own = t.className?.baseVal ?? t.className ?? t.tagName;
      const pseudo = a.effect.pseudoElement ? `::${a.effect.pseudoElement.replace(/^::/, '')}` : '';
      return `${name} on .${String(own).split(' ')[0]}${pseudo}`;
    }));
}

/**
 * CND-27: every decorative motion stops under reduced motion. Returns the motions running with and without the setting,
 * while awake and while a Target charges.
 */
export async function measureReducedMotion(query = 'skin=candlelight&mouse=1&level=3', dwellTarget = 'letter-h') {
  const browser = await chromium.launch();
  const out = { normal: [], reduced: [], normalCharging: [], reducedCharging: [] };
  try {
    for (const reducedMotion of [false, true]) {
      const { ctx, page } = await openBoard(browser, query, { reducedMotion });
      // The pointer away from every Target first.
      const yes = await page.locator('[data-target="yes"]').boundingBox();
      await page.mouse.move(yes.x + yes.width / 2 - 60, yes.y + yes.height / 2 - 60, { steps: 3 });
      await page.mouse.move(4, 760, { steps: 3 });
      await page.waitForTimeout(900);
      const key = reducedMotion ? 'reduced' : 'normal';
      out[key] = await runningMotions(page);
      // Then hold a Target part-way, so the charge, the pool, the lens and the flame are all live.
      const box = await page.locator(`[data-target="${dwellTarget}"]`).boundingBox();
      if (box !== null) {
        await page.mouse.move(box.x + box.width / 2 - 40, box.y + box.height / 2 - 40, { steps: 3 });
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 6 });
        await page.waitForTimeout(650);
      }
      out[`${key}Charging`] = await runningMotions(page);
      await ctx.close();
    }
    return out;
  } finally {
    await browser.close();
  }
}

/** True when CND-27 holds: nothing runs under reduced motion, and something runs without it. */
export function passesCnd27(result) {
  return result.reduced.length === 0
    && result.reducedCharging.length === 0
    && (result.normal.length > 0 || result.normalCharging.length > 0);
}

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
function luminance(img, x, y) {
  const i = (y * img.w + x) * img.bpp; const d = img.data;
  return 0.2126 * LIN(d[i]) + 0.7152 * LIN(d[i + 1]) + 0.0722 * LIN(d[i + 2]);
}
/** The relative change between two luminances, against the larger of the two, with a floor so black never divides by zero. */
const relativeChange = (a, b) => Math.abs(a - b) / Math.max(a, b, 0.005);

/**
 * CND-28: the worst relative luminance change within any 3 s window, over every pixel outside the Clock_Line's box, and the
 * clock's own worst change. Every pixel is read once per frame into a Float32Array, so the window search is a scan over
 * numbers and not over PNG buffers.
 */
export async function measureLuminanceDrift(query = 'skin=candlelight&mouse=1&level=1', sampleMs = 250, samples = 37) {
  const browser = await chromium.launch();
  try {
    const { ctx, page } = await openBoard(browser, query);
    // The pointer over the far corner, on no Target, so nothing charges and the lens is idle. Every fade settled.
    await page.mouse.move(4, 760, { steps: 3 });
    await page.waitForTimeout(1200);
    const clock = await page.locator('.planchette-clock').boundingBox();
    const frames = []; const times = [];
    for (let i = 0; i < samples; i += 1) {
      times.push(Date.now());
      const img = decodePng(await page.screenshot());
      const l = new Float32Array(img.w * img.h);
      for (let k = 0, p = 0; k < l.length; k += 1, p += img.bpp) {
        l[k] = 0.2126 * LIN(img.data[p]) + 0.7152 * LIN(img.data[p + 1]) + 0.0722 * LIN(img.data[p + 2]);
      }
      frames.push({ w: img.w, h: img.h, l });
      await page.waitForTimeout(sampleMs);
    }
    await ctx.close();
    const { w, h } = frames[0];
    const inClock = (x, y) => clock !== null && x >= clock.x && x < clock.x + clock.width && y >= clock.y && y < clock.y + clock.height;
    let worst = { ratio: 0, x: 0, y: 0 };
    // The clock is pinned (see openBoard), so its box is measured exactly like every other pixel: it must be as still as the rest.
    const clockBox = clock === null ? null : { x0: Math.max(0, Math.floor(clock.x)), y0: Math.max(0, Math.floor(clock.y)), x1: Math.min(w, Math.ceil(clock.x + clock.width)), y1: Math.min(h, Math.ceil(clock.y + clock.height)) };
    let worstClock = 0;
    for (let y = 0; y < h; y += 1) {
      const isClockRow = clockBox !== null && y >= clockBox.y0 && y < clockBox.y1;
      for (let x = 0; x < w; x += 1) {
        const k = y * w + x;
        const isClock = isClockRow && x >= clockBox.x0 && x < clockBox.x1;
        let local = 0;
        for (let i = 0; i < frames.length; i += 1) {
          const li = frames[i].l[k];
          for (let j = i + 1; j < frames.length; j += 1) {
            if (times[j] - times[i] > CND28_WINDOW_MS) break;
            const r = relativeChange(li, frames[j].l[k]);
            if (r > local) local = r;
          }
        }
        if (isClock) { if (local > worstClock) worstClock = local; continue; }
        if (local > worst.ratio) worst = { ratio: local, x, y };
      }
    }
    const clockTick = false;
    return { worst, worstClock, clockTick, spanMs: times[times.length - 1] - times[0], frames: frames.length };
  } finally {
    await browser.close();
  }
}

/** True when CND-28 holds: no pixel over the limit, and the clock still between ticks. */
export function passesCnd28(result) {
  return result.worst.ratio <= CND28_LIMIT && result.worstClock <= CND28_LIMIT;
}

// ---- Run directly ----
const thisFile = new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith(thisFile.split('/').pop() ?? '___')) {
  if (!(await boardServerUp())) {
    console.error(`The board is not running at ${BASE}. Start it with npm run dev, or set BOARD_URL.`);
    process.exit(2);
  }
  let failed = false;
  const motion = await measureReducedMotion();
  const motionOk = passesCnd27(motion);
  console.log(`CND-27 reduced motion: ${motionOk ? 'PASS' : 'FAIL'}`);
  console.log(`  without the setting, while awake: ${motion.normal.join(', ') || 'nothing'}`);
  console.log(`  without the setting, while charging: ${motion.normalCharging.join(', ') || 'nothing'}`);
  console.log(`  with reduce, while awake: ${motion.reduced.join(', ') || 'nothing'}`);
  console.log(`  with reduce, while charging: ${motion.reducedCharging.join(', ') || 'nothing'}`);
  if (!motionOk) failed = true;
  for (const level of [1, 2, 3]) {
    const r = await measureLuminanceDrift(`skin=candlelight&mouse=1&level=${level}`);
    const ok = passesCnd28(r);
    console.log(`CND-28 level ${level}: ${ok ? 'PASS' : 'FAIL'}  worst ${(r.worst.ratio * 100).toFixed(2)}% at ${r.worst.x},${r.worst.y}; clock ${(r.worstClock * 100).toFixed(2)}%; ${r.frames} frames over ${r.spanMs} ms`);
    if (!ok) failed = true;
  }
  process.exit(failed ? 1 : 0);
}
