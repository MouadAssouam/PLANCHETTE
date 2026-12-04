// The judge path (task 16.2; Requirements 1.4, 5.6, 7.1, 7.2, 10.1, 11.1, 11.8, 11.9, 13.1, 16.2, 25.2).
//
// Mouse mode, no camera, against the preview build (playwright.config.ts starts it):
//   1. open ?mouse=1, dwell on YES, expect "Yes." in the Message_Strip;
//   2. dwell CALL, then "YES, CALL": the Alert_Panel names CALL; open the nurse menu, press Acknowledge, and the
//      panel fades out with data-chime reading "stopped";
//   3. expect every [data-target] rectangle to be the same whatever the address says about a skin (25.2 as amended:
//      the Breathing Window is the one skin, and skin= changes nothing);
//   4. expect the window's drawn pieces on the first screen, the wake-up card included (SKN-1 as amended), on the board
//      and on an alert (11.7 as amended), and the planchette's glass to sit on the aiming point (16.5).
// Not part of check:task (it needs the preview server).

import { expect, test, type Page } from '@playwright/test';

const DWELL_MS = 1500;

/** Drives the pointer onto the middle of a Target and holds it there past one dwell time. */
async function dwellOn(page: Page, targetId: string, extraHoldMs = 400): Promise<void> {
  const box = await page.locator(`[data-target="${targetId}"]`).boundingBox();
  if (box === null) throw new Error(`no bounding box for ${targetId}`);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x - 60, y - 60);
  await page.mouse.move(x, y, { steps: 5 });
  await page.waitForTimeout(DWELL_MS + extraHoldMs);
}

type Rect = { x: number; y: number; width: number; height: number };

async function targetRects(page: Page): Promise<Record<string, Rect>> {
  return page.evaluate(() => {
    const out: Record<string, { x: number; y: number; width: number; height: number }> = {};
    for (const el of document.querySelectorAll<HTMLElement>('[data-target]')) {
      const id = el.dataset.target ?? '';
      const r = el.getBoundingClientRect();
      out[id] = { x: r.x, y: r.y, width: r.width, height: r.height };
    }
    return out;
  });
}

/** Clicks the middle of the board — the Rest_Zone — to unlock sound. That click selects nothing (21.3). */
async function unlockSound(page: Page): Promise<void> {
  const viewport = page.viewportSize();
  if (viewport === null) throw new Error('no viewport');
  await page.mouse.click(viewport.width / 2, viewport.height / 2);
}

/**
 * Dismisses the wake-up Orientation_Card via the nurse's one-click control. The card wears the window like every other
 * screen (SKN-1 as amended; before, it was always Ward).
 */
async function dismissOrientation(page: Page): Promise<void> {
  await expect(page.locator('[data-target="orientation-ok"]')).toBeVisible();
  await expect(page.locator('.planchette-board')).toHaveAttribute('data-skin', 'candlelight');
  await page.getByRole('button', { name: /nurse/i }).first().click();
  await page.locator('.planchette-nurse-drawer button[data-control="close-orientation"]').click();
  await expect(page.locator('[data-target="yes"]')).toBeVisible();
}

test('SAF-2, 13.1: mouse mode dwells on YES and the strip says "Yes."', async ({ page }) => {
  await page.goto('/?mouse=1');
  await dismissOrientation(page);
  // The unlock click also selects nothing (21.3); it lands in the Rest_Zone, on no control.
  await unlockSound(page);
  // Mouse_Mode draws the pointer too, at the same aiming point the demo pointer uses (16.5): without it the
  // Charge_Ring would fill on a target with nothing visibly pointing at it. The wrapper is a zero-size anchor, so
  // the visible assertion is on the dot itself.
  const yes = await page.locator('[data-target="yes"]').boundingBox();
  if (yes === null) throw new Error('no box for yes');
  await page.mouse.move(yes.x + yes.width / 2, yes.y + yes.height / 2, { steps: 4 });
  await expect(page.locator('.planchette-pointer-dot')).toBeVisible();
  await dwellOn(page, 'yes');
  await expect(page.locator('.planchette-strip')).toContainText('Yes.');
});

test('ALR-1, ALR-3: CALL then its confirm names the alert, and Acknowledge in the nurse menu stops the chime', async ({ page }) => {
  await page.goto('/?mouse=1');
  await dismissOrientation(page);
  await unlockSound(page);   // the sound-unlock gesture, in the Rest_Zone

  // CALL opens its Confirm_Offer (10.1); nothing is spoken or alerted yet (SAF-2), and the strip says nothing
  // either: the sentence belongs to the confirm (13.2).
  await dwellOn(page, 'call');
  await expect(page.locator('[data-target="confirm-call"]')).toBeVisible();
  await expect(page.locator('.planchette-strip')).not.toContainText('I need the nurse');
  await expect(page.locator('.planchette-alert')).toBeHidden();

  // The confirm starts the Alert; the panel names CALL (11.1) and the chime state flips to playing.
  await dwellOn(page, 'confirm-call');
  await expect(page.locator('.planchette-alert')).toContainText('CALL');
  await expect(page.locator('.planchette-alert')).toContainText("This board does not replace the hospital's call system.");
  await expect(page.locator('.planchette-board')).toHaveAttribute('data-chime', 'playing');

  // Acknowledge lives only in the nurse drawer (ALR-3, 11.8): open it, press the pinned control, and the alert ends.
  await page.getByRole('button', { name: /nurse/i }).first().click();
  await expect(page.locator('.planchette-nurse-drawer button[data-control="acknowledge"]')).toBeEnabled();
  await page.locator('.planchette-nurse-drawer button[data-control="acknowledge"]').click();
  await expect(page.locator('.planchette-board')).toHaveAttribute('data-chime', 'stopped');
  await expect(page.locator('.planchette-alert')).toBeHidden();
});

test('LAY-1, 25.2 (amended): every [data-target] rectangle is the same whatever the address says about a skin', async ({ page }) => {
  await page.goto('/?mouse=1');
  await dismissOrientation(page);
  const plain = await targetRects(page);

  // skin=ward and skin=candlelight are still accepted, and change nothing: there is one skin.
  await page.goto('/?skin=ward&mouse=1');
  await dismissOrientation(page);
  const askedWard = await targetRects(page);
  await page.goto('/?skin=candlelight&mouse=1');
  await dismissOrientation(page);
  const askedCandlelight = await targetRects(page);

  const others: ReadonlyArray<readonly [string, Record<string, Rect>]> = [['skin=ward', askedWard], ['skin=candlelight', askedCandlelight]];
  for (const [name, other] of others) {
    expect(Object.keys(other).sort(), name).toEqual(Object.keys(plain).sort());
    for (const [id, rect] of Object.entries(plain)) {
      const r = other[id];
      expect(r, `${name}: ${id}`).toBeDefined();
      expect(Math.abs((r?.x ?? 0) - rect.x), `${name}: ${id} x`).toBeLessThanOrEqual(1);
      expect(Math.abs((r?.y ?? 0) - rect.y), `${name}: ${id} y`).toBeLessThanOrEqual(1);
      expect(Math.abs((r?.width ?? 0) - rect.width), `${name}: ${id} width`).toBeLessThanOrEqual(1);
      expect(Math.abs((r?.height ?? 0) - rect.height), `${name}: ${id} height`).toBeLessThanOrEqual(1);
    }
  }
});

// The window's drawn pieces (src/skins/candlelight.dom.ts): the backdrop with the grain, the moon and the sun, the dark
// edge, and the planchette. The frost is its own layer (spec candlelight-costume, CND-32).
const CANDLELIGHT_PIECES = ['.planchette-candle-backdrop', '.planchette-candle-vignette', '.planchette-planchette-shape'];

test('16.1 (amended), SKN-1, 11.7, 16.5: the window is on the first screen, on the board and on an alert, and its glass sits on the aiming point', async ({ page }) => {
  // The first screen, the bare address: no switch names a skin, and the wake-up card already wears the window.
  await page.goto('/');
  await expect(page.locator('[data-target="orientation-ok"]')).toBeVisible();
  await expect(page.locator('.planchette-board')).toHaveAttribute('data-skin', 'candlelight');
  for (const selector of ['.planchette-candle-backdrop', '.planchette-candle-vignette', '.planchette-candle-frost']) {
    await expect(page.locator(selector), selector).toBeVisible();
  }

  await page.goto('/?mouse=1');
  await dismissOrientation(page);
  await unlockSound(page);
  // The pointer appears with the first mouse position, and the planchette with it.
  const no = await page.locator('[data-target="no"]').boundingBox();
  if (no === null) throw new Error('no box for no');
  await page.mouse.move(no.x + no.width / 2, no.y + no.height / 2, { steps: 4 });
  await expect(page.locator('.planchette-pointer-dot')).toBeVisible();
  for (const selector of CANDLELIGHT_PIECES) await expect(page.locator(selector), selector).toBeVisible();

  // The aiming point (16.5): the glass is the centre of the planchette's drawing, and the drawing is centred on the
  // pointer, so the two centres are one point wherever the pointer is.
  const centres = await page.evaluate(() => {
    const centre = (selector: string) => {
      const rect = (document.querySelector(selector) as HTMLElement).getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    };
    return { glass: centre('.planchette-planchette-shape'), dot: centre('.planchette-pointer-dot') };
  });
  // The planchette rises from its kneel as the pointer leaves the Rest_Zone (CND-42), over the skin's fade time: waited for.
  const centresNow = (): Promise<{ glass: { x: number; y: number }; dot: { x: number; y: number } }> => page.evaluate(() => {
    const centre = (selector: string) => {
      const rect = (document.querySelector(selector) as HTMLElement).getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    };
    return { glass: centre('.planchette-planchette-shape'), dot: centre('.planchette-pointer-dot') };
  });
  await expect.poll(async () => {
    const c = await centresNow();
    return Math.max(Math.abs(c.glass.x - c.dot.x), Math.abs(c.glass.y - c.dot.y));
  }, { message: 'the glass sits on the aiming point' }).toBeLessThanOrEqual(1);
  const settled = await centresNow();
  expect(Math.abs(settled.glass.x - settled.dot.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(settled.glass.y - settled.dot.y)).toBeLessThanOrEqual(1);

  // An alert keeps the window on (11.7 and CND-17 as amended): the costume no longer fades to a plain
  // board, and its accent is the panel's heavier rim alone.
  await dwellOn(page, 'call');
  await expect(page.locator('[data-target="confirm-call"]')).toBeVisible();
  await dwellOn(page, 'confirm-call');
  await expect(page.locator('.planchette-alert')).toBeVisible();
  await expect(page.locator('.planchette-board')).toHaveAttribute('data-skin', 'candlelight');
  for (const selector of CANDLELIGHT_PIECES) await expect(page.locator(selector), selector).toBeVisible();
});

// The simulated-patient link is the judge's way in (the owner's decision): before, its wake-up card never
// lifted, because a simulated patient never presses OK, and the face was hidden behind the card.
test('CND-19 (amended): on a simulated-patient link the face is on the wake-up card, the way in is under its words, and the card lifts by itself', async ({ page }) => {
  await page.goto('/?ghost=fatigue');
  await expect(page.locator('[data-target="orientation-ok"]')).toBeVisible();
  // The mirror takes the clock's plate: its frame stands where the plate is, and the clock's words are gone.
  await expect(page.locator('.planchette-candle-mirror')).toBeVisible();
  await expect(page.locator('.planchette-candle-mirror-label')).toHaveText(/Simulated patient \d+\. No camera\./);
  await expect(page.locator('.planchette-orientation-clock')).toBeHidden();
  for (const name of ['Start camera', 'English', 'Français', 'Español']) {
    await expect(page.locator('.planchette-demo-entry button', { hasText: new RegExp(`^${name}$`) })).toBeVisible();
  }
  // Nobody touches anything: once the face has been seen the card lifts (src/board/demo-card.ts), the Board is up with the
  // face still steering it, and the way in goes with the card.
  await expect(page.locator('[data-target="yes"]')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.planchette-candle-mirror')).toBeVisible();
  await expect(page.locator('.planchette-demo-entry')).toBeHidden();

  // The simulated patient moves (found in QA: it never did; the pointer read the wall clock, and the ghost's fatigue
  // counted 1.7 trillion milliseconds, which leaves no range to move in). Since the same day it is put through the sweep
  // first (CND-62; e2e/simulated-session.spec.ts has the whole session): a beat after the lift the board calibrates, and
  // the planchette leaves the middle of the board as the head turns to the RIGHT prompt — within the beat, the rest step
  // and the turn.
  const dot = page.locator('.planchette-pointer-dot');
  await expect(dot).toBeVisible();
  await expect.poll(async () => {
    const box = await dot.boundingBox();
    return box === null ? Infinity : Math.abs(box.x + box.width / 2 - (page.viewportSize()?.width ?? 0) / 2);
  }, { timeout: 8000, message: 'the planchette leaves the middle of the board' }).toBeGreaterThan(120);
});

// The arrival hold, second defect (found in QA): the nurse's control leaves the mouse where the control was, over a
// letter on Level 3. The hold was judged on the closing frame against the card's Targets, found none under the spot, and
// dropped — and the letter charged while the pointer only rested there.
test('Spec 3 (amended): the card closed by the nurse leaves the letter under the pointer alone, until the pointer leaves it', async ({ page }) => {
  await page.goto('/?mouse=1&level=3');
  await dismissOrientation(page);
  await page.waitForTimeout(3200);
  await expect(page.locator('.planchette-spelling-text')).toHaveText('');
  // It is a hold, not a lock: once the pointer has left the spot, the letter charges like any other.
  await page.mouse.move(683, 385, { steps: 4 });
  await page.waitForTimeout(400);
  await dwellOn(page, 'letter-g');
  await expect(page.locator('.planchette-spelling-text')).toHaveText('G');
});
