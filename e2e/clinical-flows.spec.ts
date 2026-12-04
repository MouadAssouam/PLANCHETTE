// Spec 3 end-to-end verification (pain-ask-orientation-log; Requirements 1 to 7).
// Verifies in a real browser:
//   1. Wake-up Orientation_Card wears the window (SKN-1 as amended), keeps CALL/CAN'T BREATHE reachable,
//      dismisses via dwell on OK, and WHERE AM I on Level 2 page 2 re-opens it in the window and keeps it after closing;
//   2. Pain flow: "PAIN 7, CHEST" in 3 selections -> "My pain is 7 out of 10. It's in my chest." -> step 3 PRESSURE
//      combines in strip; CHANGE NUMBER returns before speaking; score 0 finishes immediately;
//   3. Ask mode: nurse checks live "or" warning, sends preset -> patient sees question + YES/NO/NOT SURE/NOT NOW ->
//      dwells YES -> strip displays "<question> — Yes.";
//   4. Bedside log: persists across reload, Log tab shows Demo entries, Print handover leaves out Demo entries (SAF-10),
//      two-click Clear log empties localStorage.

import { expect, test, type Page } from '@playwright/test';

const DWELL_MS = 1500;

async function dwellOn(page: Page, targetId: string, extraHoldMs = 400): Promise<void> {
  const box = await page.locator(`[data-target="${targetId}"]`).boundingBox();
  if (box === null) throw new Error(`no bounding box for ${targetId}`);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x - 45, y - 45);
  await page.mouse.move(x, y, { steps: 5 });
  await page.waitForTimeout(DWELL_MS + extraHoldMs);
}

async function closeOrientationByNurse(page: Page): Promise<void> {
  await expect(page.locator('[data-target="orientation-ok"]')).toBeVisible();
  await page.getByRole('button', { name: /nurse/i }).first().click();
  await page.locator('.planchette-nurse-drawer button[data-control="close-orientation"]').click();
  await expect(page.locator('[data-target="yes"]')).toBeVisible();
}

test('SKN-1 (amended), SKN-2, SKN-5: Orientation_Card wears the window at start, dwells OK to enter board, and WHERE AM I re-opens it in the window', async ({ page }) => {
  await page.goto('/?mouse=1&level=2');

  // SKN-1 as amended: the window while the Orientation_Card is open.
  await expect(page.locator('.planchette-board')).toHaveAttribute('data-skin', 'candlelight');
  await expect(page.locator('.planchette-orientation-body')).toContainText('You are in the hospital.');
  await expect(page.locator('.planchette-orientation-body')).toContainText('You have a breathing tube. That is why you cannot speak.');
  await expect(page.locator('.planchette-orientation-body')).toContainText('Hold the mouse still on OK to start.');
  await expect(page.locator('[data-target="call"]')).toBeVisible();
  await expect(page.locator('[data-target="cant-breathe"]')).toBeVisible();
  await expect(page.locator('.planchette-visitor-hint')).toBeHidden();

  // Dwelling OK enters the board, still in the window.
  await dwellOn(page, 'orientation-ok');
  await expect(page.locator('[data-target="pain"]')).toBeVisible();
  await expect(page.locator('.planchette-board')).toHaveAttribute('data-skin', 'candlelight');

  // Level 2 page 2 -> WHERE AM I re-opens the Orientation_Card in the window and keeps it after closing (nurse item 13).
  await dwellOn(page, 'more');
  await expect(page.locator('[data-target="where-am-i"]')).toBeVisible();
  // The page-turn sentence holds the strip swollen for STRIP_SWELL_MS (8 s), and the swollen strip covers the lower part of the
  // two orientation triggers on this page: a covered Target is not chargeable (1.11). A patient waits those seconds; so does this.
  await expect(page.locator('[data-target="where-am-i"]')).toHaveAttribute('data-chargeable', 'true', { timeout: 15000 });
  await dwellOn(page, 'where-am-i');
  await expect(page.locator('.planchette-board')).toHaveAttribute('data-skin', 'candlelight');
  await expect(page.locator('[data-target="orientation-ok"]')).toBeVisible();

  await dwellOn(page, 'orientation-ok');
  await expect(page.locator('.planchette-board')).toHaveAttribute('data-skin', 'candlelight');
});

test('PAIN-1, PAIN-2, PAIN-3: PAIN 7 CHEST in 3 selections, step-3 PRESSURE combines in strip, CHANGE NUMBER and 0 work', async ({ page }) => {
  // Seven dwells and two trips to the drawer: about 20 s on a quiet machine, past the 30 s default under load.
  test.setTimeout(60_000);
  await page.goto('/?mouse=1&level=2');
  await closeOrientationByNurse(page);

  // Selection 1: PAIN opens step 1 with nothing spoken yet.
  await dwellOn(page, 'pain');
  await expect(page.locator('[data-target="pain-7"]')).toBeVisible();
  await expect(page.locator('.planchette-strip')).toBeHidden();
  await expect(page.locator('.planchette-visitor-hint')).toBeHidden();

  // Selection 2: 7 -> step 2 location (verify CHANGE NUMBER exists and only one BACK exists, blocker 1).
  await dwellOn(page, 'pain-7');
  await expect(page.locator('[data-target="pain-loc-chest"]')).toBeVisible();
  await expect(page.locator('[data-target="pain-change-number"]')).toHaveText('CHANGE\nNUMBER');

  // Test CHANGE NUMBER returns cleanly to amount before anything is spoken or logged.
  await dwellOn(page, 'pain-change-number');
  await expect(page.locator('[data-target="pain-7"]')).toBeVisible();
  await expect(page.locator('.planchette-strip')).toBeHidden();

  // Now complete PAIN 7, CHEST -> spoken/shown immediately after CHEST.
  await dwellOn(page, 'pain-7');
  await dwellOn(page, 'pain-loc-chest');
  await expect(page.locator('.planchette-strip')).toContainText("My pain is 7 out of 10. It's in my chest.");

  // Optional step 3: PRESSURE keeps score + site + kind combined in the strip (blocker 8).
  await expect(page.locator('[data-target="pain-kind-pressure"]')).toBeVisible();
  await dwellOn(page, 'pain-kind-pressure');
  await expect(page.locator('.planchette-strip')).toContainText("My pain is 7 out of 10. It's in my chest. It feels like pressure.");
  await expect(page.locator('[data-target="pain"]')).toBeVisible();

  // Nurse Pain recheck -> selecting 0 finishes immediately with "My pain is 0 out of 10." (nurse item 9).
  await page.getByRole('button', { name: /nurse/i }).first().click();
  await page.locator('.planchette-nurse-drawer button[data-control="pain-recheck"]').click();
  await expect(page.locator('.planchette-mode-prompt')).toContainText('How is your pain now?');
  await dwellOn(page, 'pain-0');
  await expect(page.locator('.planchette-strip')).toContainText('My pain is 0 out of 10.');
  await expect(page.locator('[data-target="pain"]')).toBeVisible();
});

test('ATT-1, ATT-3, SAF-10: Ask mode Q&A, live "or" warning, Log persistence, zero-Demo handover print, two-click Clear', async ({ page }) => {
  await page.goto('/?mouse=1');
  await closeOrientationByNurse(page);

  // Open Nurse_Drawer -> Ask tab -> check live "or" warning on custom yes/no question.
  await page.getByRole('button', { name: /nurse/i }).first().click();
  await page.locator('.planchette-nurse-drawer button[data-drawer-tab="ask"]').click();
  await page.locator('.planchette-ask-input').fill('Are you hot or cold?');
  await expect(page.locator('.planchette-ask-warning')).toBeVisible();

  // Send built-in preset "Are you ready to sit up?".
  await page.locator('.planchette-nurse-drawer button[data-control="ask-preset-sit-up"]').click();
  await expect(page.locator('.planchette-mode-prompt')).toContainText('Are you ready to sit up?');
  await expect(page.locator('[data-target="ask-choice-0"]')).toHaveText('YES');
  await expect(page.locator('[data-target="ask-choice-2"]')).toHaveText('NOT\nSURE');
  await expect(page.locator('[data-target="ask-choice-3"]')).toHaveText('NOT\nNOW');

  // Patient dwells YES -> strip shows question and answer together (nurse item 14).
  await dwellOn(page, 'ask-choice-0');
  await expect(page.locator('.planchette-strip')).toContainText('Are you ready to sit up? Yes.');

  // Stub window.print so clicking Print handover populates .planchette-print-handover without opening a OS dialog.
  await page.evaluate(() => { window.print = () => {}; });

  // Open Log tab: demo entries are visible with "Demo:", handover print excludes them (SAF-10), Clear takes 2 clicks.
  await page.getByRole('button', { name: /nurse/i }).first().click();
  await page.locator('.planchette-nurse-drawer button[data-drawer-tab="log"]').click();
  await expect(page.locator('.planchette-drawer-log-list')).toContainText('Demo:');

  await page.locator('.planchette-nurse-drawer button[data-control="print-handover"]').click();
  await expect(page.locator('.planchette-print-handover')).toContainText('No patient entries in the last 24 hours.');
  await expect(page.locator('.planchette-print-handover')).not.toContainText('Are you ready to sit up?');

  // Two-click Clear log (nurse item 12).
  const clearBtn = page.locator('.planchette-nurse-drawer button[data-control="clear-log"]');
  await expect(clearBtn).toHaveText('Clear log');
  await clearBtn.click();
  await expect(clearBtn).toHaveText('Press again to clear');
  await clearBtn.click();
  const storedAfterClear = await page.evaluate(() => window.localStorage.getItem('planchette.log.v1'));
  expect(storedAfterClear).toBeNull();
});

// Requirement 7.13 (amended): a Target that is new under the pointer waits for the pointer to leave it. Found
// by the test above on a loaded machine: the mouse rested on "7" while the location grid appeared under it, and BACK, then
// "aching" on the kind grid under the same spot, were selected with no movement — the board said "My pain is 7 out of 10.
// It's in my back. It feels aching." The hold is in src/board/model.ts (arrivedHold) and proven over the real screen model
// and engine in src/board/arrival-hold.test.ts; this is the same rule in the browser.
test('7.13: a Target that appears under a resting pointer waits for the pointer to leave it, so the pain flow says nothing by itself', async ({ page }) => {
  // Five dwells and two still waits of two dwells each: about 20 s on a quiet machine, past the 30 s default under load.
  test.setTimeout(60_000);
  await page.goto('/?mouse=1&level=2');
  await closeOrientationByNurse(page);
  await dwellOn(page, 'pain');
  await expect(page.locator('[data-target="pain-7"]')).toBeVisible();

  // Come to "7" as every other aim does, then leave the mouse exactly there.
  const box = (await page.locator('[data-target="pain-7"]').boundingBox())!;
  const spot = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const under = (): Promise<string | null> => page.evaluate(({ x, y }) => {
    for (const el of document.querySelectorAll('[data-target]')) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return el.getAttribute('data-target');
    }
    return null;
  }, spot);
  await page.mouse.move(spot.x - 45, spot.y - 45);
  await page.mouse.move(spot.x, spot.y, { steps: 5 });
  await expect(page.locator('[data-target="pain-loc-chest"]')).toBeVisible();

  // The hazard is real at this layout: a location Target sits where "7" was.
  const resting = await under();
  expect(resting, 'a Target sits under the resting pointer on the location step').toBeTruthy();
  // Two dwells and more, with the mouse still: the location step holds, nothing is selected, nothing is said.
  await page.waitForTimeout(DWELL_MS * 2 + 600);
  expect(await under()).toBe(resting);
  await expect(page.locator('[data-target="pain-loc-chest"]')).toBeVisible();
  await expect(page.locator('.planchette-strip')).toBeHidden();

  // A real aim still works: CHEST is chosen by moving to it, and the kind grid that appears under the pointer waits too.
  const chest = (await page.locator('[data-target="pain-loc-chest"]').boundingBox())!;   // read before the step leaves
  await dwellOn(page, 'pain-loc-chest');
  await expect(page.locator('.planchette-strip')).toContainText("My pain is 7 out of 10. It's in my chest.");
  await expect(page.locator('[data-target="pain-kind-pressure"]')).toBeVisible();
  const restingKind = await page.evaluate(({ x, y }) => {
    for (const el of document.querySelectorAll('[data-target^="pain-kind-"]')) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return el.getAttribute('data-target');
    }
    return null;
  }, { x: chest.x + chest.width / 2, y: chest.y + chest.height / 2 });
  if (restingKind !== null) {
    await page.waitForTimeout(DWELL_MS * 2 + 600);
    await expect(page.locator('[data-target="pain-kind-pressure"]')).toBeVisible();
    await expect(page.locator('.planchette-strip')).not.toContainText('It feels like');
  }
  await dwellOn(page, 'pain-kind-pressure');
  await expect(page.locator('.planchette-strip')).toContainText("My pain is 7 out of 10. It's in my chest. It feels like pressure.");
  await expect(page.locator('[data-target="pain"]')).toBeVisible();
});
