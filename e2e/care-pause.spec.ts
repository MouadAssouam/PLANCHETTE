// Pause for care, end to end (Requirement 18; found by the QA sweep).
//
// No test ended a care pause before this fix. On the frame a care pause ended — Resume in the drawer, the Care
// control, or the end by itself — the board threw out of its frame loop ("model: paused for care with no resume time")
// and froze for good: nothing rendered, nothing could be selected, CALL included.
//
// Against the preview build (playwright.config.ts starts it), in Mouse_Mode:
//   1. Pause for care shows the message and charges nothing; Resume from the drawer ends it and the board selects again;
//   2. the Care control does the same from the top bar;
//   3. the drawer's ways of closing: the handle again, Escape while it is open, and Escape while it is closed leaves it
//      closed (17.2 says Escape closes; it used to open a closed drawer).
// Not part of check:task (it needs the preview server).

import { expect, test, type Page } from '@playwright/test';

async function openDrawer(page: Page): Promise<void> {
  await page.locator('.planchette-nurse-handle').click();
  await expect(page.locator('.planchette-nurse-drawer')).toBeVisible();
}

async function closeDrawerByHandle(page: Page): Promise<void> {
  await page.locator('.planchette-nurse-handle').click();
  await expect(page.locator('.planchette-nurse-drawer')).toBeHidden();
}

/** Rests in the Rest_Zone (Re_Arm), then dwell-selects a Target. */
async function restAndSelect(page: Page, targetId: string): Promise<void> {
  const board = await page.locator('.planchette-board').boundingBox();
  if (board === null) throw new Error('no board');
  await page.mouse.move(board.x + board.width / 2, board.y + board.height / 2, { steps: 6 });
  await page.waitForTimeout(900);
  const box = await page.locator(`[data-target="${targetId}"]`).boundingBox();
  if (box === null) throw new Error(`no bounding box for ${targetId}`);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x - 45, y - 45);
  await page.mouse.move(x, y, { steps: 5 });
  await page.waitForTimeout(2300);
}

async function startInMouseMode(page: Page): Promise<void> {
  await page.goto('/?mouse=1');
  await expect(page.locator('[data-target="orientation-ok"]')).toBeVisible();
  await openDrawer(page);
  await page.locator('.planchette-nurse-drawer button[data-control="close-orientation"]').click();
  await expect(page.locator('[data-target="yes"]')).toBeVisible();
  await expect(page.locator('.planchette-nurse-drawer')).toBeHidden();
}

test('18.1 to 18.4: Pause for care holds the board, and Resume from the drawer ends it without taking the board down', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await startInMouseMode(page);

  await openDrawer(page);
  await page.locator('.planchette-nurse-drawer button[data-control="pause-for-care"]').click();
  await closeDrawerByHandle(page);
  await expect(page.locator('.planchette-pause .planchette-reason')).toHaveText('Paused for care.');
  await expect(page.locator('[data-target="yes"]')).toHaveAttribute('data-chargeable', 'false');

  await openDrawer(page);
  await page.locator('.planchette-nurse-drawer button[data-control="resume"]').click();
  // The control that ended the pause becomes the one that starts it.
  await expect(page.locator('.planchette-nurse-drawer button[data-control="pause-for-care"]')).toBeVisible();
  await closeDrawerByHandle(page);

  // The board is alive: the pointer still follows the mouse, and a Target charges and selects.
  await expect(page.locator('.planchette-pause')).toBeHidden({ timeout: 6000 });   // the message holds two seconds
  await restAndSelect(page, 'yes');
  await expect(page.locator('.planchette-strip')).toContainText('Yes.');
  expect(errors).toEqual([]);
});

test('18.4: the Care control ends the pause from the top bar, and the board selects again', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await startInMouseMode(page);

  await openDrawer(page);
  await page.locator('.planchette-nurse-drawer button[data-control="pause-for-care"]').click();
  await closeDrawerByHandle(page);
  await expect(page.locator('.planchette-pause .planchette-reason')).toHaveText('Paused for care.');

  await page.locator('.planchette-care-control').click();
  await expect(page.locator('.planchette-care-control')).toHaveText('Care');
  await expect(page.locator('.planchette-pause')).toBeHidden({ timeout: 6000 });
  await restAndSelect(page, 'no');
  await expect(page.locator('.planchette-strip')).toContainText('No.');
  expect(errors).toEqual([]);
});

test('17.2 as amended: the drawer closes by the handle again, by Escape, by its Close control and by a click outside; Escape on a closed drawer leaves it closed', async ({ page }) => {
  await page.goto('/?mouse=1');
  await expect(page.locator('[data-target="orientation-ok"]')).toBeVisible();
  await expect(page.locator('.planchette-nurse-drawer')).toBeHidden();
  await expect(page.locator('.planchette-nurse-handle')).toHaveAttribute('aria-expanded', 'false');
  // Escape on a closed drawer is nobody's "open".
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await expect(page.locator('.planchette-nurse-drawer')).toBeHidden();
  // Escape while it is open.
  await openDrawer(page);
  await expect(page.locator('.planchette-nurse-handle')).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(page.locator('.planchette-nurse-drawer')).toBeHidden();
  // Its own Close control, at the right of its tabs: a control of at least 44 x 44 CSS px (3.7), named for a screen reader.
  await openDrawer(page);
  const close = page.locator('.planchette-nurse-drawer button[data-control="close-drawer"]');
  await expect(close).toBeVisible();
  await expect(close).toHaveAccessibleName('Close nurse menu');
  const box = await close.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(box!.height).toBeGreaterThanOrEqual(44);
  await close.click();
  await expect(page.locator('.planchette-nurse-drawer')).toBeHidden();
  // A click on the board outside the drawer.
  await openDrawer(page);
  await page.mouse.click(683, 300);
  await expect(page.locator('.planchette-nurse-drawer')).toBeHidden();
  // The handle still toggles.
  await openDrawer(page);
  await closeDrawerByHandle(page);
});
