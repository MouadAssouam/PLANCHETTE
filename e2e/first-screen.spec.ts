// The first screen on a bare address, and the nurse's way to the camera: the ICU nurse's review of the one-skin board,
// findings 4, 5 and 7.
//
// No camera, against the preview build (playwright.config.ts starts it):
//   1. the bare address opens on the wake-up card with its words, Start camera, the three languages, the camera's sentence
//      and the camera's message — not on "The camera is off." standing where its words should be;
//   2. the same card at 1280x800, the narrowest viewport the Board supports: everything it now holds stays inside it;
//   3. the drawer's first controls are Start camera and Stop camera, with the camera's sentence under them;
//   4. with the card closed and nothing steering, the pause panel offers Start camera with the same sentence;
//   5. on the board, a notice that is not a camera fault leaves the family's hint in place.
// Not part of check:task (it needs the preview server).

import { expect, test, type Page } from '@playwright/test';

const PRIVACY = 'The camera only follows head movement. Nothing is recorded or sent anywhere.';
const WAY_IN = ['Start camera', 'English', 'Français', 'Español'];

async function expectWayIn(page: Page): Promise<void> {
  for (const name of WAY_IN) {
    await expect(page.locator('.planchette-demo-entry button', { hasText: new RegExp(`^${name}$`) })).toBeVisible();
  }
  await expect(page.locator('.planchette-demo-entry .planchette-demo-entry-privacy')).toHaveText(PRIVACY);
}

/** Whether an element's content fits inside its own box, with a pixel to spare for rounding. */
function fitsItself(selector: string): (page: Page) => Promise<boolean> {
  return (page: Page) => page.evaluate((sel) => {
    const node = document.querySelector(sel);
    return node !== null && node.scrollHeight <= node.clientHeight + 1;
  }, selector);
}

test.describe('the bare address', () => {
  test.use({ viewport: { width: 1366, height: 768 } });

  test('finding 4 and 5: the wake-up card keeps its words, shows the way in with the camera\'s sentence, and says the camera is off under it', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('[data-target="orientation-ok"]')).toBeVisible();
    // Before this change the camera's message took the card's band: "The camera is off." at doorway size stood where
    // "You are in the hospital." should be, and nothing on screen said selection was off.
    await expect(page.locator('.planchette-orientation-place')).toHaveText('You are in the hospital.');
    await expect(page.locator('.planchette-orientation-tube')).toHaveText('You have a breathing tube. That is why you cannot speak.');
    // And since the second pass (finding 4) the card never tells a resting patient to aim: with nothing
    // steering, the camera's own words take the hint's place, at the doorway size (Req 8.6: at least 6vmin).
    const hint = page.locator('.planchette-orientation-hint');
    await expect(hint).toHaveText('The camera is off. Selection is off.');
    await expect(hint).toHaveAttribute('data-status', 'true');
    const hintPx = await hint.evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
    expect(hintPx).toBeGreaterThanOrEqual(6 * 7.68 - 0.5);   // 1vmin = 7.68 px at 768 high
    // The click-only row says it takes a click (finding 4, CND-50): never read as head-tracking Targets.
    await expect(page.locator('.planchette-demo-entry-label')).toHaveText('Nurse setup (click):');
    await expect(page.locator('.planchette-pause')).toBeHidden();
    await expectWayIn(page);
    const line = page.locator('.planchette-orientation-nurse-line');
    await expect(line).toHaveText('The camera is off. Selection is off. Press Start camera when the patient is ready.');
    // Nothing steers, so nothing can be selected: OK is on screen and not chargeable.
    await expect(page.locator('[data-target="orientation-ok"]')).toHaveAttribute('data-chargeable', 'false');
    // The card's words, the way in and the line all stay inside the card.
    expect(await fitsItself('.planchette-orientation-body')(page)).toBe(true);
  });

  test('the same card at 1280x800, the narrowest viewport the Board supports', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await expect(page.locator('[data-target="orientation-ok"]')).toBeVisible();
    await expectWayIn(page);
    await expect(page.locator('.planchette-orientation-nurse-line')).toBeVisible();
    expect(await fitsItself('.planchette-orientation-body')(page)).toBe(true);
  });

  test('findings 4 and 5: the drawer offers Start camera first, with the camera\'s sentence under its two controls', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('[data-target="orientation-ok"]')).toBeVisible();
    await page.getByRole('button', { name: /nurse/i }).first().click();
    const controls = page.locator('.planchette-drawer-controls > button');
    // Before, Start camera came after the clinical controls and the languages: seventeenth in a scrolling row.
    await expect(controls.nth(0)).toHaveText('Start camera');
    await expect(controls.nth(1)).toHaveText('Stop camera');
    const explanation = page.locator('.planchette-drawer-controls .planchette-camera-explanation');
    await expect(explanation).toHaveText(PRIVACY);
    // It is a drawer line: 16 CSS px or more (17.8).
    const size = await explanation.evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
    expect(size).toBeGreaterThanOrEqual(16);
  });

  test('finding 4: with the card closed and nothing steering, the pause panel offers Start camera with the camera\'s sentence', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('[data-target="orientation-ok"]')).toBeVisible();
    await page.getByRole('button', { name: /nurse/i }).first().click();
    await page.locator('.planchette-nurse-drawer button[data-control="close-orientation"]').click();
    // The control closes the drawer with the card.
    await expect(page.locator('.planchette-nurse-drawer')).toBeHidden();
    await expect(page.locator('.planchette-pause')).toBeVisible();
    await expect(page.locator('.planchette-pause .planchette-reason')).toHaveText('The camera is off.');
    await expect(page.locator('.planchette-pause .planchette-detail')).toHaveText('Selection is off. Press Start camera when the patient is ready.');
    // The fix names a button, and the button is right there (before, only in the drawer), with the camera's sentence.
    await expect(page.locator('.planchette-pause-camera button')).toHaveText('Start camera');
    await expect(page.locator('.planchette-pause-camera .planchette-demo-entry-privacy')).toHaveText(PRIVACY);
    expect(await fitsItself('.planchette-pause')(page)).toBe(true);
  });

  test('finding 7: on the board, a notice that is not a camera fault leaves the family\'s hint in place', async ({ page }) => {
    await page.goto('/?ghost=fatigue');
    await expect(page.locator('[data-target="yes"]')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('.planchette-visitor-hint')).toContainText('Ask a yes or no question.');
    // Sound waits for the first click, so a notice does wait here; it keeps to the handle's mark and its hover panel.
    await expect(page.locator('.planchette-handle-notice')).toBeVisible();
    await expect(page.locator('.planchette-handle-notice-text')).toBeHidden();
    // On a hover the panel opens, and it has the notice in it.
    await expect(page.locator('.planchette-nurse-handle')).toHaveAttribute('data-notice', 'waiting');
    await page.locator('.planchette-nurse-handle').hover();
    await expect(page.locator('.planchette-handle-notice-text')).toBeVisible();
    await expect(page.locator('.planchette-handle-notice-text')).not.toBeEmpty();
  });

  test('with nothing waiting, a hover on the nurse handle opens no empty panel over the family\'s hint', async ({ page }) => {
    // A screen lock that is granted, so that no wake-lock notice waits (headless Chromium refuses the lock).
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'wakeLock', { value: { request: () => Promise.resolve({ addEventListener() {} }) }, configurable: true });
    });
    await page.goto('/?mouse=1');
    await expect(page.locator('[data-target="orientation-ok"]')).toBeVisible();
    // The first click unlocks the sound, so its notice goes too.
    await page.getByRole('button', { name: /nurse/i }).first().click();
    await page.locator('.planchette-nurse-drawer button[data-control="close-orientation"]').click();
    await expect(page.locator('[data-target="yes"]')).toBeVisible();
    await expect(page.locator('.planchette-handle-notice')).toBeHidden();
    await expect(page.locator('.planchette-nurse-handle')).toHaveAttribute('data-notice', 'none');
    // The pointer stays on the handle, as it does when the drawer is opened: no mark, and no empty box over the hint.
    await page.locator('.planchette-nurse-handle').hover();
    await expect(page.locator('.planchette-handle-notice-text')).toBeHidden();
    await expect(page.locator('.planchette-visitor-hint')).toContainText('Ask a yes or no question.');
  });
});

test.describe('the one-click way in', () => {
  test.use({ viewport: { width: 1366, height: 768 } });

  /** Holds the mouse still on a Target's middle. */
  async function holdOn(page: Page, id: string): Promise<void> {
    const box = await page.locator(`[data-target="${id}"]`).boundingBox();
    if (box === null) throw new Error(`no ${id} on screen`);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 8 });
  }

  test('Try it with your mouse: straight to OK and the card closes, then YES says "Yes." — no rest on REST first, no click', async ({ page }) => {
    // Before: the switch ended the no-input pause, Re_Arm held every Target until the pointer had rested on REST, and a
    // visitor who took the mouse straight to OK held it there and nothing happened (the drawer's Mouse mode too).
    await page.goto('/');
    await page.getByRole('button', { name: 'Try it with your mouse' }).click();
    await expect(page.locator('.planchette-orientation-hint')).toHaveText('Hold the mouse still on OK to start.');
    await holdOn(page, 'orientation-ok');
    await expect(page.locator('[data-target="yes"]')).toBeVisible({ timeout: 6000 });
    await holdOn(page, 'yes');
    await expect(page.locator('.planchette-strip')).toHaveText('Yes.', { timeout: 6000 });
  });

  test('after a pause the board says the way in: REST lights with "Come here first." until the pointer has rested there', async ({ page }) => {
    // Before: Re_Arm held every Target after a pause until the pointer had rested on REST, and nothing on screen said so —
    // "the camera using my face didn't click on anything" (the owner).
    await page.goto('/?mouse=1');
    await expect(page.locator('[data-target="orientation-ok"]')).toBeVisible();
    const care = page.getByRole('button', { name: 'Care' });
    await care.click();
    await expect(page.locator('.planchette-pause .planchette-reason')).toHaveText('Paused for care.');
    await care.click();
    await holdOn(page, 'orientation-ok');
    await expect(page.locator('.planchette-rest')).toHaveAttribute('data-calling', 'true');
    await expect(page.locator('.planchette-rest-line')).toHaveText('Come here first.');
    await expect(page.locator('.planchette-orientation-hint')).toHaveText('Come to REST first, then OK.');
    // Resting on REST lets it go, and the card's own hint is back.
    const rest = await page.locator('.planchette-rest').boundingBox();
    if (rest === null) throw new Error('no REST on screen');
    await page.mouse.move(rest.x + rest.width / 2, rest.y + rest.height / 2, { steps: 8 });
    await expect(page.locator('.planchette-rest-line')).toBeHidden();
    await expect(page.locator('.planchette-rest')).not.toHaveAttribute('data-calling', 'true');
    await expect(page.locator('.planchette-orientation-hint')).toHaveText('Hold the mouse still on OK to start.');
    await holdOn(page, 'orientation-ok');
    await expect(page.locator('[data-target="yes"]')).toBeVisible({ timeout: 6000 });
  });

  test('a window narrower than 16:10 holds the whole Board, letterboxed, and never says "Screen too narrow."', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto('/');
    await expect(page.locator('[data-target="orientation-ok"]')).toBeVisible();
    const board = await page.locator('.planchette-board').boundingBox();
    expect(board?.width).toBe(1024);
    expect(board?.height).toBe(640);
    expect(board?.y).toBe(64);
    await expect(page.getByText('Screen too narrow.')).toHaveCount(0);
    expect(await fitsItself('.planchette-orientation-body')(page)).toBe(true);
  });
});
