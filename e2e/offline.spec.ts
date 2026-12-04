// The offline end-to-end run (task 16.1; Requirements 24.2, 24.3; design.md, "End-to-end (Playwright)").
//
// NEV-6a: open the board in mouse mode, go offline once the page has loaded, dwell on YES, and expect "Yes." in the
// Message_Strip. The board must carry every requirement with the network disconnected. Not part of check:task.

import { expect, test, type Page } from '@playwright/test';

/** Drives the pointer onto the middle of a Target and holds it there for the dwell time. */
async function dwellOn(page: Page, targetId: string, dwellMs: number): Promise<void> {
  const box = await page.locator(`[data-target="${targetId}"]`).boundingBox();
  if (box === null) throw new Error(`no bounding box for ${targetId}`);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x - 40, y - 40);
  await page.mouse.move(x, y, { steps: 5 });
  await page.waitForTimeout(dwellMs + 400);
}

test('NEV-6a: offline after load, the board still selects YES and speaks for it', async ({ page }) => {
  await page.goto('/?mouse=1');
  // The board opens on the Ward Orientation_Card (SKN-5); dismiss it via the nurse's one-click control.
  await expect(page.locator('[data-target="orientation-ok"]')).toBeVisible();
  await page.getByRole('button', { name: /nurse/i }).first().click();
  await page.locator('.planchette-nurse-drawer button[data-control="close-orientation"]').click();
  await expect(page.locator('[data-target="yes"]')).toBeVisible();

  // Disconnect once the page has loaded (Requirement 24.3).
  await page.context().setOffline(true);

  // One dwell is 1500 ms (the sweep kept the default); hold a little longer, then expect the sentence.
  await dwellOn(page, 'yes', 1500);
  await expect(page.locator('.planchette-strip')).toContainText('Yes.');
});
