// The Breathing Window's frost (spec candlelight-costume, CND-32, CND-33), measured in pixels against the preview build.
//
// The frost's mask is rebuilt by DOM code from the screen's rectangles, and the unit tests prove only the rectangles
// (they are pure). So two defects stayed green while every pixel of frost was wrong: a rebuild emptied the
// whole mask, base included, and hid the frost on every screen; and the mask was built from the Level alone, while the
// Orientation_Card was up, so on Level 3 it never learned where the letters are. This spec looks at the page instead.
//
// With the frost layer shown and hidden, back to back:
//   1. the open pane differs: the frost is there;
//   2. a ring just outside every letter tile, the slip and the moon does not: the frost stops before them (CND-32);
//   3. the control: with the mask's white base removed — the first defect, remade in the page — nothing differs anywhere.
// Not part of check:task (it needs the preview server): `npx playwright test e2e/costume-frost.spec.ts`.

import { expect, test, type Page } from '@playwright/test';

/** Where the pointer is parked: the bottom-right margin, clear of every sampled region. */
const PARK = { x: 1330, y: 720 };
/** The levels walked: the plain board, and the one with the letters. */
const LEVELS = [1, 3] as const;
/** How far (px) outside a rect its clear ring is sampled: past the rect's own border, inside its grown patch. */
const RING_PX = 6;
/** A pixel counts as changed when any channel moves more than this. */
const CHANGED = 6;

type Box = { x: number; y: number; width: number; height: number };
type ClearRect = { name: string; box: Box; margin: number };
type Measure = {
  open: { pixels: number; changed: number; meanDiff: number };
  clear: { name: string; pixels: number; maxDiff: number }[];
};

async function openWindow(page: Page, level: number): Promise<void> {
  await page.goto(`/?mouse=1&level=${level}`);
  await page.locator('[data-target="orientation-ok"]').waitFor({ timeout: 15000 });
  // The card closes the way a nurse closes it; the letters then arrive with it closed, as they do for a patient.
  await page.getByRole('button', { name: /nurse/i }).first().click();
  await page.locator('.planchette-nurse-drawer button[data-control="close-orientation"]').click();
  await page.locator('[data-target="yes"]').waitFor({ timeout: 10000 });
  await page.mouse.move(PARK.x - 40, PARK.y - 40, { steps: 3 });
  await page.mouse.move(PARK.x, PARK.y, { steps: 3 });
  // The window fades its pieces in over about 3 s at load.
  await page.waitForTimeout(3600);
}

/** The frost layer shown, then hidden, as two PNGs of the board; the page is left as it was. */
async function pair(page: Page, board: Box): Promise<{ shown: Buffer; hidden: Buffer }> {
  const clip = { x: board.x, y: board.y, width: board.width, height: board.height };
  const setFrost = (shown: boolean): Promise<void> => page.evaluate(
    (on) => { (document.querySelector('.planchette-candle-frost') as SVGSVGElement).style.display = on ? '' : 'none'; }, shown,
  );
  const shown = await page.screenshot({ clip });
  await setFrost(false);
  await page.waitForTimeout(120);
  const hidden = await page.screenshot({ clip });
  await setFrost(true);
  return { shown, hidden };
}

/** Compares the two PNGs in the page's own canvas: the open pane, and every rect that must stay clear of frost. */
async function measure(
  page: Page,
  shown: Buffer,
  hidden: Buffer,
  clearRects: readonly ClearRect[],
  openTop: number,
  excluded: readonly Box[],
): Promise<Measure> {
  return page.evaluate(async ({ a, b, clearRects, openTop, excluded, ring, changed }) => {
    const load = async (src: string): Promise<ImageData> => {
      const image = await new Promise<HTMLImageElement>((resolve) => { const i = new Image(); i.onload = () => resolve(i); i.src = src; });
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height);
    };
    const [p, q] = await Promise.all([load(a), load(b)]);
    const inside = (x: number, y: number, box: Box, margin: number): boolean =>
      x >= box.x - margin && x < box.x + box.width + margin && y >= box.y - margin && y < box.y + box.height + margin;
    const diffAt = (x: number, y: number): number => {
      const i = (y * p.width + x) * 4;
      return Math.max(Math.abs(p.data[i]! - q.data[i]!), Math.abs(p.data[i + 1]! - q.data[i + 1]!), Math.abs(p.data[i + 2]! - q.data[i + 2]!));
    };
    const open = { pixels: 0, changed: 0, meanDiff: 0 };
    for (let y = Math.floor(openTop); y < p.height; y += 1) {
      for (let x = 0; x < p.width; x += 1) {
        if (clearRects.some((r) => inside(x, y, r.box, r.margin))) continue;
        if (excluded.some((box) => inside(x, y, box, 0))) continue;
        const d = diffAt(x, y);
        open.pixels += 1;
        open.meanDiff += d;
        if (d > changed) open.changed += 1;
      }
    }
    open.meanDiff /= Math.max(1, open.pixels);
    const clear = clearRects.map((r) => {
      let pixels = 0;
      let maxDiff = 0;
      for (let y = Math.max(0, Math.floor(r.box.y - ring)); y < Math.min(p.height, Math.ceil(r.box.y + r.box.height + ring)); y += 1) {
        for (let x = Math.max(0, Math.floor(r.box.x - ring)); x < Math.min(p.width, Math.ceil(r.box.x + r.box.width + ring)); x += 1) {
          // Only the ring outside the rect: from 2 px out (past its own border) to the ring's width.
          const out = Math.max(r.box.x - x, x - (r.box.x + r.box.width - 1), r.box.y - y, y - (r.box.y + r.box.height - 1));
          if (out < 2 || out > ring) continue;
          pixels += 1;
          maxDiff = Math.max(maxDiff, diffAt(x, y));
        }
      }
      return { name: r.name, pixels, maxDiff };
    });
    return { open, clear };
  }, {
    a: `data:image/png;base64,${shown.toString('base64')}`,
    b: `data:image/png;base64,${hidden.toString('base64')}`,
    clearRects,
    openTop,
    excluded,
    ring: RING_PX,
    changed: CHANGED,
  });
}

for (const level of LEVELS) {
  test(`CND-32: on Level ${level} the frost is on the open pane, and off every letter, the slip and the moon`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openWindow(page, level);
    const board = (await page.locator('.planchette-board').boundingBox())!;
    const relative = (box: Box): Box => ({ x: box.x - board.x, y: box.y - board.y, width: box.width, height: box.height });
    const seen = async (selector: string): Promise<Box | null> => {
      const locator = page.locator(selector).first();
      return (await locator.count()) > 0 ? await locator.boundingBox() : null;
    };

    // What must stay clear: every letter tile, the spelled line, and the moon's crescent. Their rings lie inside the
    // patches the mask grows round them (2.5 Board_Units, about 19 px here), so no frost may show there. The moon's
    // corner stars reach past the Rest_Zone's patch into the frost, so the crescent path is what is measured.
    const clear: ClearRect[] = [];
    for (const node of await page.locator('[data-target^="letter-"]').all()) {
      const box = await node.boundingBox();
      if (box !== null) clear.push({ name: `letter ${(await node.getAttribute('data-target'))!.slice(7)}`, box: relative(box), margin: 44 });
    }
    const slip = await seen('.planchette-spelling');
    if (slip !== null) clear.push({ name: 'the spelled line', box: relative(slip), margin: 44 });
    const moon = await seen('.planchette-candle-emblem-moon .planchette-emblem-wash');
    if (moon !== null) clear.push({ name: 'the moon', box: relative(moon), margin: 10 });
    const letters = clear.filter((c) => c.name.startsWith('letter ')).length;

    // The mask learned the screen it is drawing: one patch per letter, and the Rest_Zone.
    const patches = await page.locator('[data-frost-patch]').count();
    expect(patches, 'patches in the frost mask').toBeGreaterThanOrEqual(letters + 1);

    // The open pane: below the top bar, without the opaque word plates, the parked planchette and the two candles.
    const call = (await page.locator('[data-target="call"]').boundingBox())!;
    const excluded: Box[] = [
      { x: 0, y: 0, width: board.width, height: call.y - board.y - 4 },
      { x: PARK.x - 90 - board.x, y: PARK.y - 110 - board.y, width: 180, height: 130 },
      { x: 0, y: board.height - 130, width: 75, height: 130 },
      { x: board.width - 75, y: board.height - 130, width: 75, height: 130 },
    ];
    for (const id of ['call', 'cant-breathe', 'yes', 'no', 'speak', 'delete', 'space']) {
      const box = await seen(`[data-target="${id}"]`);
      if (box !== null) excluded.push(relative(box));
    }
    const openTop = call.y - board.y - 4;

    const { shown, hidden } = await pair(page, board);
    const result = await measure(page, shown, hidden, clear, openTop, excluded);
    const share = result.open.changed / Math.max(1, result.open.pixels);
    console.log(`Level ${level}: open pane ${result.open.pixels} px, ${(100 * share).toFixed(1)}% changed by the frost, mean change ${result.open.meanDiff.toFixed(2)}; `
      + `${result.clear.length} clear rects, worst ring change ${Math.max(0, ...result.clear.map((c) => c.maxDiff))}`);

    // 1. The frost is there.
    expect(share, 'share of the open pane the frost changes').toBeGreaterThan(0.08);
    expect(result.open.meanDiff, 'mean change over the open pane').toBeGreaterThan(0.8);
    // 2. And it stops before every letter, the spelled line and the moon (CND-32).
    for (const c of result.clear) {
      expect(c.pixels, `${c.name}: pixels sampled in its ring`).toBeGreaterThan(40);
      expect(c.maxDiff, `${c.name}: frost inside the ring round it`).toBeLessThanOrEqual(4);
    }

    // 3. The control: the first defect, remade. Without the mask's white base the mask is black and hides the frost;
    //    the same measurement must then see nothing, or it could not have seen the defect.
    await page.evaluate(() => { document.querySelector('#pl-frost-mask [data-frost-span]')?.remove(); });
    await page.waitForTimeout(120);
    const defect = await pair(page, board);
    const control = await measure(page, defect.shown, defect.hidden, [], openTop, excluded);
    const controlShare = control.open.changed / Math.max(1, control.open.pixels);
    console.log(`Level ${level}, control (mask base removed): ${(100 * controlShare).toFixed(2)}% changed`);
    expect(controlShare, 'with the base removed nothing may differ').toBeLessThan(0.005);
  });
}

// The thaw the pointer's light makes (CND-50, the owner's audit): one soft circle in the frost's mask, under
// the planchette's pool. With the pointer moved from the margin to the ferns on the left frame, the pixels that change lie
// inside the thaw's reach of one position or the other — nowhere else: the ferns themselves never move (CND-33).
test('CND-50: the planchette\'s light thaws the frost where it is, and nowhere else', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });                 // the thaw is simply where the pointer is
  await openWindow(page, 1);
  // What moves with the pointer is hidden, and what changes with time — the clock's minute, a notice arriving at the
  // handle — so only the frost can differ between the two frames (a minute flip between them failed it once).
  await page.addStyleTag({ content: '.planchette-pointer, .planchette-pointer *, .planchette-candle-pool, .planchette-clock, .planchette-nurse-handle, .planchette-handle-notice, .planchette-care-control, .planchette-demo-banner, .planchette-visitor-hint { visibility: hidden !important; transition: none !important; }' });
  const board = (await page.locator('.planchette-board').boundingBox())!;
  const clip = { x: board.x, y: board.y, width: board.width, height: board.height };
  const second = { x: 34, y: 400 };                                      // the left frame, among the ferns
  const before = await page.screenshot({ clip });
  await page.mouse.move(second.x - 30, second.y, { steps: 4 });
  await page.mouse.move(second.x, second.y, { steps: 6 });
  await page.waitForTimeout(500);
  const after = await page.screenshot({ clip });
  const unit = board.height / 100;                                       // one Board_Unit in px
  const reach = 9 * unit + 14;                                           // the thaw, its feather, and the screenshot's rounding
  const result = await page.evaluate(async ({ a, b, first, second, reach, changed }) => {
    const load = async (src: string): Promise<ImageData> => {
      const image = await new Promise<HTMLImageElement>((resolve) => { const i = new Image(); i.onload = () => resolve(i); i.src = src; });
      const canvas = document.createElement('canvas');
      canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height);
    };
    const [p, q] = await Promise.all([load(a), load(b)]);
    let changedPixels = 0; let outside = 0;
    for (let y = 0; y < p.height; y += 1) {
      for (let x = 0; x < p.width; x += 1) {
        const i = (y * p.width + x) * 4;
        const d = Math.max(Math.abs(p.data[i]! - q.data[i]!), Math.abs(p.data[i + 1]! - q.data[i + 1]!), Math.abs(p.data[i + 2]! - q.data[i + 2]!));
        if (d <= changed) continue;
        changedPixels += 1;
        const near = (c: { x: number; y: number }): boolean => Math.hypot(x - c.x, y - c.y) <= reach;
        if (!near(first) && !near(second)) outside += 1;
      }
    }
    return { changedPixels, outside };
  }, {
    a: `data:image/png;base64,${before.toString('base64')}`,
    b: `data:image/png;base64,${after.toString('base64')}`,
    first: { x: PARK.x - board.x, y: PARK.y - board.y },
    second: { x: second.x - board.x, y: second.y - board.y },
    reach,
    changed: CHANGED,
  });
  expect(result.changedPixels, 'the thaw moved').toBeGreaterThan(50);
  expect(result.outside, 'pixels changed beyond the thaw\'s reach').toBe(0);
});
