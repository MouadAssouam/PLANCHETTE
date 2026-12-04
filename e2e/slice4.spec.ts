// Spec 4 end-to-end verification (night-language-ai-offline; Requirements 1 to 7).
// Verifies in a real browser:
//   1. Night mode (?night=1&mouse=1): starts dim in the window showing ONLY WAKE (SKN-5 as amended),
//      2 s dwell wakes to the Orientation_Card with CALL immediately reachable (NGT-1, NGT-2, NGT-3, SKN-5, blocker 2);
//   2. Multi-language (LNG-1, LAY-1, blocker 4): Français switches labels & clock at identical geometry, dwelling OUI
//      shows bilingual "Oui. / Yes." in Message_Strip; Ask tab "Suggest options" fills editable inputs before send;
//   3. Level 3 instant local completion + 1-DELETE undo (AI-1, AI-2, SAF-6, item 10): W -> A -> WATER inserts into
//      Spelling_Line without speaking, and one DELETE restores WA;
//   4. Offline PWA reload (NEV-6, item 13): after Service Worker activates, going offline + reloading serves the full
//      board from cache, switches to Español, and selects SÍ -> "Sí. / Yes.".

import { expect, test, type Page } from '@playwright/test';

async function dwellOn(page: Page, targetId: string, dwellMs = 1500, extraMs = 400): Promise<void> {
  const box = await page.locator(`[data-target="${targetId}"]`).boundingBox();
  if (box === null) throw new Error(`no bounding box for ${targetId}`);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x - 40, y - 40);
  await page.mouse.move(x, y, { steps: 5 });
  await page.waitForTimeout(dwellMs + extraMs);
}

async function closeOrientation(page: Page): Promise<void> {
  await expect(page.locator('[data-target="orientation-ok"]')).toBeVisible();
  await page.getByRole('button', { name: /nurse/i }).first().click();
  await page.locator('.planchette-nurse-drawer button[data-control="close-orientation"]').click();
  await expect(page.locator('[data-target="yes"]')).toBeVisible();
}

test('NGT-1, NGT-2, NGT-3, SKN-5: ?night=1 starts dim in the window with WAKE only, 2 s dwell wakes straight to the Orientation_Card with CALL ready', async ({ page }) => {
  await page.goto('/?night=1&mouse=1');
  await expect(page.locator('.planchette-board')).toHaveAttribute('data-night', 'asleep');
  await expect(page.locator('.planchette-board')).toHaveAttribute('data-skin', 'candlelight');
  await expect(page.locator('[data-target="wake"]')).toBeVisible();
  await expect(page.locator('[data-target="yes"]')).toBeHidden();

  // 2000 ms dwell on WAKE wakes straight to the Orientation_Card, in the window (SKN-5 as amended).
  await dwellOn(page, 'wake', 2000, 450);
  await expect(page.locator('.planchette-board')).toHaveAttribute('data-night', 'awake');
  await expect(page.locator('.planchette-board')).toHaveAttribute('data-skin', 'candlelight');
  await expect(page.locator('[data-target="orientation-ok"]')).toBeVisible();
  await expect(page.locator('[data-target="call"]')).toBeVisible();
  await expect(page.locator('[data-target="cant-breathe"]')).toBeVisible();

  // Blocker 2 (NGT-3): CALL is immediately chargeable without returning to REST first.
  await dwellOn(page, 'call', 1500, 400);
  await expect(page.locator('[data-target="confirm-call"]')).toBeVisible();
});

test('LNG-1, LAY-1, AI-2: Français switches labels at identical geometry, shows bilingual strip, and Ask Suggest options previews before send', async ({ page }) => {
  await page.goto('/?mouse=1');
  await closeOrientation(page);
  const enYes = await page.locator('[data-target="yes"]').boundingBox();

  await page.getByRole('button', { name: /nurse/i }).first().click();
  await page.locator('.planchette-nurse-drawer button[data-control="lang-fr"]').click();
  await page.keyboard.press('Escape');

  await expect(page.locator('[data-target="yes"]')).toHaveText('OUI');
  await expect(page.locator('[data-target="no"]')).toHaveText('NON');
  const frYes = await page.locator('[data-target="yes"]').boundingBox();
  expect(Math.abs((frYes?.x ?? 0) - (enYes?.x ?? 0))).toBeLessThanOrEqual(1);
  expect(Math.abs((frYes?.width ?? 0) - (enYes?.width ?? 0))).toBeLessThanOrEqual(1);

  // Blocker 4: non-English selection shows bilingual patient + English staff text in strip.
  await dwellOn(page, 'yes');
  await expect(page.locator('.planchette-strip')).toContainText('Oui. / Yes.');

  // Blocker 7 (AI-2): Ask tab "Suggest options" fills editable nurse inputs without sending to the patient yet.
  await page.getByRole('button', { name: /nurse/i }).first().click();
  await page.locator('.planchette-nurse-drawer button[data-drawer-tab="ask"]').click();
  await page.locator('.planchette-ask-input').fill('Are you too hot?');
  await page.locator('.planchette-nurse-drawer button[data-control="suggest-options"]').click();
  await expect(page.locator('.planchette-ask-choice-input').first()).toHaveValue('TOO HOT');
  // Patient has NOT received the question yet (still on board).
  await expect(page.locator('[data-target="ask-choice-0"]')).toBeHidden();
});

test('AI-1, AI-2, SAF-6: Level 3 instant local completion inserts word without speaking, and one DELETE undoes it', async ({ page }) => {
  await page.goto('/?mouse=1&level=3');
  await closeOrientation(page);

  await dwellOn(page, 'letter-w');
  await dwellOn(page, 'letter-a');
  await expect(page.locator('.planchette-spelling-text')).toHaveText('WA');
  await expect(page.locator('[data-target="suggest-0"]')).toHaveText('WATER');

  // Selecting completion inserts "WATER " without speaking (strip stays hidden).
  await dwellOn(page, 'suggest-0');
  await expect(page.locator('.planchette-spelling-text')).toHaveText('WATER ');
  await expect(page.locator('.planchette-strip')).toBeHidden();

  // Nurse item 10: one DELETE right after completion undoes the entire inserted word back to "WA".
  await dwellOn(page, 'delete');
  await expect(page.locator('.planchette-spelling-text')).toHaveText('WA');
});

test('NEV-6: after Service Worker caches the build, full offline reload works and switches to Español offline', async ({ page }) => {
  await page.goto('/?mouse=1');
  await expect(page.locator('[data-target="orientation-ok"]')).toBeVisible();
  // Wait for the self-hosted Service Worker to activate and claim this page.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((resolve) => {
        navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true });
        setTimeout(resolve, 2000);
      });
    }
  });

  // Disconnect completely and RELOAD the page from the Service Worker cache (NEV-6).
  await page.context().setOffline(true);
  await page.reload();
  await closeOrientation(page);

  // Switch to Español completely offline and select SÍ -> "Sí. / Yes.".
  await page.getByRole('button', { name: /nurse/i }).first().click();
  await page.locator('.planchette-nurse-drawer button[data-control="lang-es"]').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-target="yes"]')).toHaveText('SÍ');
  await dwellOn(page, 'yes');
  await expect(page.locator('.planchette-strip')).toContainText('Sí. / Yes.');
});
