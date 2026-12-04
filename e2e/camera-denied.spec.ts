// The denied end-to-end path (task 16; Requirements 3.1, 3.2, 3.4, 3.5, 3.8, 13.1). Runs on the `camera` project.
//
// Chromium's fake UI only ever GRANTS a permission (13.1) — there is no flag that makes a headless browser refuse
// with a real NotAllowedError (a suppressed prompt surfaces as NotSupportedError, a different Requirement 3.1 row).
// This spec therefore simulates the refusal at the one boundary the app observes: navigator.mediaDevices.getUserMedia
// rejects with DOMException('NotAllowedError'), exactly what a browser's blocked-permission flow throws. Everything
// downstream of that rejection is the real app: the name→state mapping, the machine (a denial never retries, 3.8),
// the messages (3.2, 3.4), the cannot-call line (3.5) and Mouse mode's usability (13.1).

import { expect, test, type Page } from '@playwright/test';

test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream'] } });

const DWELL_MS = 1500;

/** The fake blocked permission: every getUserMedia rejects with the refusal of a denied prompt (3.1). */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const media = navigator.mediaDevices;
    Object.defineProperty(media, 'getUserMedia', {
      value: () => Promise.reject(new DOMException('Permission denied by the fake blocked UI', 'NotAllowedError')),
    });
  });
});

/** Drives the pointer onto the middle of a Target and holds it there past one dwell time. */
async function dwellOn(page: Page, targetId: string, extraHoldMs = 400): Promise<void> {
  const box = await page.locator(`[data-target="${targetId}"]`).boundingBox();
  if (box === null) throw new Error(`no bounding box for ${targetId}`);
  await page.mouse.move(box.x + box.width / 2 - 60, box.y + box.height / 2 - 60);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
  await page.waitForTimeout(DWELL_MS + extraHoldMs);
}

async function openDrawer(page: Page): Promise<void> {
  await page.getByRole('button', { name: /nurse/i }).first().click();
  await expect(page.locator('.planchette-nurse-drawer')).toBeVisible();
}

test('3.1, 3.5, 3.8, 13.1: the message, the cannot-call line, and mouse mode still works', async ({ page }) => {
  // The no-retry proof waits 6 s on purpose, past the 5 s backoff step a retrying state would have fired at (3.8).
  test.setTimeout(60_000);
  await page.goto('/');
  await expect(page.locator('[data-target="orientation-ok"]')).toBeVisible();
  // The nurse's press asks; the browser refuses (3.1): NotAllowedError → denied.
  await openDrawer(page);
  await page.locator('.planchette-nurse-drawer button[data-control="start-camera"]').click();

  // The state's message names the fix in the drawer (3.2), and holds it past the first backoff step: a denial
  // never retries (3.8), so 6 s later the drawer says exactly what it said.
  await expect(page.locator('.planchette-nurse-drawer')).toContainText('Click the camera icon in the address bar');
  await page.waitForTimeout(6000);
  await expect(page.locator('.planchette-nurse-drawer')).toContainText('Click the camera icon in the address bar');

  // The board is still usable: Mouse mode drives it to a selection (13.1's "board still usable in mouse mode"). The start
  // card that yielded for the setup came back when the setup failed, so the nurse closes it with its control.
  await page.locator('.planchette-nurse-drawer button[data-control="mouse-mode"]').click();
  await page.locator('.planchette-nurse-drawer button[data-control="close-orientation"]').click();
  // The control closes the drawer with the card.
  await expect(page.locator('.planchette-nurse-drawer')).toBeHidden();

  // With the mouse as the input the session is the nurse's again, so the doorway's cannot-call line gives way.
  await expect(page.locator('.planchette-cannot-call')).toBeHidden();

  // Re_Arm (9.6): after the pause, nothing charges until the pointer has rested in the Rest_Zone — 400 ms of it.
  // The mouse starts on the drawer, so the run rests at the board's centre before aiming at YES.
  const viewport = page.viewportSize();
  if (viewport === null) throw new Error('no viewport');
  await page.mouse.move(viewport.width / 2, viewport.height / 2);
  await page.waitForTimeout(600);
  await dwellOn(page, 'yes');
  await expect(page.locator('.planchette-strip')).toContainText('Yes.');
});

test('CND-37: on a simulated-patient link a refused camera gives the simulated patient back, and the handle says what happened', async ({ page }) => {
  await page.goto('/?ghost=fatigue');
  const start = page.locator('.planchette-demo-entry button', { hasText: /^Start camera$/ });
  await expect(start).toBeVisible();
  await start.click();
  // The refusal lands: the pointer that steered before comes back with its mirror (the board is never left without a
  // hand). The notice beside the nurse handle is in the words of the state it ended in, and it is written out without a
  // hover (17.9; icu-nurse review of the one-skin board, finding 7: it was a bare dot on a tablet, and one wording had
  // covered a blocked, a missing and a busy camera alike). The card comes back with its way in, so "again" has a button.
  const notice = page.locator('.planchette-handle-notice-text');
  await expect(notice).toContainText('Camera blocked');
  await expect(notice).toBeVisible();
  await expect(notice).toHaveCSS('opacity', '1');
  // The card is back with its way in, so "again" has a button — unless, on a slow machine, the refusal landed within a
  // frame (the card never left, and its own 4.5 s, CND-37, ran out while the notice was being read): then it has lifted
  // by itself, as it would have without the click. Either way the board is not left mid-calibration.
  await expect.poll(async () => {
    const cardUp = await page.locator('[data-target="orientation-ok"]').isVisible();
    const wayIn = await start.isVisible();
    const mirror = await page.locator('.planchette-candle-mirror').isVisible();
    const lifted = await page.locator('[data-target="yes"]').isVisible();
    return cardUp ? wayIn && mirror : lifted;
  }, { message: 'the card is back with its way in, or has lifted by itself' }).toBe(true);
  await expect(page.locator('.planchette-board')).toHaveAttribute('data-calibrating', 'false');
  const dot = page.locator('.planchette-pointer-dot');
  await expect.poll(async () => {
    const box = await dot.boundingBox();
    return box === null ? Infinity : Math.abs(box.x + box.width / 2 - (page.viewportSize()?.width ?? 0) / 2);
  }, { timeout: 8000, message: 'the simulated patient moves again' }).toBeGreaterThan(120);

  // The card lifts by itself. On the board the camera fault keeps the place beside Care, written out, and the family's hint
  // waits behind it (finding 7): while the camera is down, what the nurse must read comes first.
  await expect(page.locator('[data-target="yes"]')).toBeVisible({ timeout: 15000 });
  await expect(notice).toContainText('Camera blocked');
  await expect(notice).toBeVisible();
  await expect(page.locator('.planchette-visitor-hint')).toBeHidden();
  // The drawer says the state's own fix, and never a word about a simulated patient to whoever is steering now.
  await openDrawer(page);
  await expect(page.locator('.planchette-nurse-drawer')).toContainText('Camera access is blocked. Click the camera icon in the address bar, choose Allow, then press Start camera again.');
  await expect(page.locator('.planchette-nurse-drawer')).not.toContainText('keep watching the simulated patient');
});

test('finding 2: the drawer\'s Start camera ends the simulated patient, and says so at the handle in the state\'s words', async ({ page }) => {
  await page.goto('/?ghost=fatigue');
  await expect(page.locator('[data-target="orientation-ok"]')).toBeVisible();
  // Before this change the drawer's press left a chosen pointer steering over the live camera; now the camera takes its
  // place, and a refusal gives it back with the notice written out.
  await openDrawer(page);
  await page.locator('.planchette-nurse-drawer button[data-control="start-camera"]').click();
  await page.keyboard.press('Escape');
  const notice = page.locator('.planchette-handle-notice-text');
  await expect(notice).toContainText('Camera blocked');
  await expect(notice).toHaveCSS('opacity', '1');
  await expect(page.locator('.planchette-candle-mirror')).toBeVisible();
});
