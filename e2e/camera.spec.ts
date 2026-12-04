// The camera end-to-end paths (task 16; Requirement 13; CAM-7). They run on the `camera` project only, whose
// Chromium launches with the fake device and the auto-granting fake UI (13.1). The denied path lives in
// e2e/camera-denied.spec.ts, whose browser refuses the permission instead.
//
//   1. The permission path (2.1, 3.7, 5.1, 15.1): the nurse presses Start camera in the drawer, the fake UI grants,
//      and the "Camera on" sign shows in the doorway band once the drawer closes (the band's owner is the drawer
//      while it is open); Stop camera ends the track and the sign (5.2).
//   2. A calibration run without a clip (7.1, 7.6, 7.10, 6.1, 6.3): the fake device carries no face, so the session
//      is exercised up to its prompts — the neutral step's word, the budget line and the preview with its reason
//      line — and then Skip calibration lands on the Default_Range with the skip line (7.6).
//
// Not part of check:task (it needs the preview server).

import { expect, test, type Page } from '@playwright/test';

/** Opens the Nurse_Drawer by its handle. */
async function openDrawer(page: Page): Promise<void> {
  await page.getByRole('button', { name: /nurse/i }).first().click();
  await expect(page.locator('.planchette-nurse-drawer')).toBeVisible();
}

async function pressStartCamera(page: Page): Promise<void> {
  await openDrawer(page);
  await page.locator('.planchette-nurse-drawer button[data-control="start-camera"]').click();
  await page.keyboard.press('Escape');   // the drawer closes; the doorway band shows its own occupant again
  await expect(page.locator('.planchette-nurse-drawer')).toBeHidden();
}

test('13.1, 5.1: the permission path — Start camera, grant, the "Camera on" sign; Stop camera ends the sign', async ({ page }) => {
  await page.goto('/');
  // Session opens on the Ward Orientation_Card (SKN-5); Start camera yields it cleanly for setup (blocker 3).
  await expect(page.locator('[data-target="orientation-ok"]')).toBeVisible();
  // No sign before the camera is asked for (5.2: the sign shows only while the camera is on).
  await expect(page.locator('.planchette-camera-sign')).toBeHidden();

  // The nurse's press is the only thing that asks for the camera (2.1, CAM-1).
  await pressStartCamera(page);

  // The fake UI grants at once: the sign shows in the doorway band (5.1, blocker 2).
  await expect(page.locator('.planchette-camera-sign')).toBeVisible();
  await expect(page.locator('.planchette-camera-sign')).toHaveText('Camera on');

  // The drawer marks the camera on: Start camera disabled, Stop camera enabled (15.1).
  await openDrawer(page);
  await expect(page.locator('.planchette-nurse-drawer button[data-control="start-camera"]')).toBeDisabled();
  await expect(page.locator('.planchette-nurse-drawer button[data-control="stop-camera"]')).toBeEnabled();
  // The face stays while the nurse is at the drawer (6.1 as amended): the live preview, saying why — before this
  // date opening the drawer was exactly what put the patient's face away — and it closes with the drawer.
  await expect(page.locator('.planchette-preview')).toBeVisible();
  await expect(page.locator('.planchette-preview')).toContainText('Showing the patient while the nurse menu is open.');
  await page.keyboard.press('Escape');
  await expect(page.locator('.planchette-nurse-drawer')).toBeHidden();
  await expect(page.locator('.planchette-preview')).toBeHidden();

  // Stop camera ends the track and the sign with it (15.2, 5.2); Start camera is offered again (15.3).
  await openDrawer(page);
  await page.locator('.planchette-nurse-drawer button[data-control="stop-camera"]').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.planchette-camera-sign')).toBeHidden();
  await openDrawer(page);
  await expect(page.locator('.planchette-nurse-drawer button[data-control="start-camera"]')).toBeEnabled();
});

test('7.1, 6.1, 6.3, 7.6, 7.10: a calibration run without a clip — the pause owns the band, the session holds, Skip lands', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-target="orientation-ok"]')).toBeVisible();
  await pressStartCamera(page);
  await expect(page.locator('.planchette-camera-sign')).toBeVisible();

  // Calibrate starts the session. The fake camera carries no face, so the face-out-of-view Pause holds — and
  // the pause owns the doorway band: the calibration prompt yields to it outright instead of being painted
  // beneath it (the task-18 audit's defect 1), and comes back the moment a face is tracked.
  await openDrawer(page);
  await page.locator('.planchette-nurse-drawer button[data-control="calibrate"]').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.planchette-pause')).toBeVisible();
  await expect(page.locator('.planchette-calibration')).toBeHidden();
  // The session is running: Stop calibration is offered, Calibrate is not (7.10).
  await openDrawer(page);
  await expect(page.locator('.planchette-nurse-drawer button[data-control="stop-calibration"]')).toBeEnabled();
  await expect(page.locator('.planchette-nurse-drawer button[data-control="calibrate"]')).toBeDisabled();

  // The session's preview is up with its reason line (7.11, 6.1, 6.3) — the preview survives the pause.
  await page.keyboard.press('Escape');
  await expect(page.locator('.planchette-preview')).toBeVisible();
  await expect(page.locator('.planchette-preview')).toContainText('Showing the camera so it can be adjusted.');

  // Stop calibration (7.10): one click to the Default_Range and Level 1, the session's preview closed. The drawer is still open
  // and the camera is on, so the preview the drawer asks for (6.1 as amended) would stay — but stopping the session
  // brings the start card back, and CAM-6 refuses the live preview on the Orientation_Card: so it is closed, as before this day.
  // A running session stops here; Skip calibration is the idle control (7.6), tested in the unit suite.
  await openDrawer(page);
  await page.locator('.planchette-nurse-drawer button[data-control="stop-calibration"]').click();
  await expect(page.locator('.planchette-nurse-drawer')).toContainText(
    'The board is set for a wide range of head movement. The patient may reach only the middle targets.',
  );
  await expect(page.locator('[data-target="orientation-ok"]')).toBeVisible();
  await expect(page.locator('.planchette-preview')).toBeHidden();
  // The session is over: Calibrate is back (7.6's one-click answer).
  await expect(page.locator('.planchette-nurse-drawer button[data-control="calibrate"]')).toBeEnabled();
});

test('CND-37: on a simulated-patient link the card\'s own Start camera starts the camera session', async ({ page }) => {
  await page.goto('/?ghost=fatigue');
  const start = page.locator('.planchette-demo-entry button', { hasText: /^Start camera$/ });
  await expect(start).toBeVisible();
  // Before this change this click fell through the card to the board: the panel layer passes clicks through, and the
  // button had not opted back in. It was on screen and did nothing.
  await start.click();
  // One input source at a time (5.1): the simulated patient gives way to the camera — its mirror goes, the sign shows.
  await expect(page.locator('.planchette-camera-sign')).toBeVisible();
  await expect(page.locator('.planchette-camera-sign')).toHaveText('Camera on');
  await expect(page.locator('.planchette-candle-mirror')).toBeHidden();
  // The calibration starts by itself, as the nurse's Calibrate press would (7.1): a visitor never has to find it.
  await expect(page.locator('.planchette-board')).toHaveAttribute('data-calibrating', 'true');
});

test("finding 2: the drawer's Start camera takes a chosen pointer's place, and leaves the calibration to the nurse", async ({ page }) => {
  await page.goto('/?ghost=fatigue');
  await expect(page.locator('[data-target="orientation-ok"]')).toBeVisible();
  await openDrawer(page);
  await page.locator('.planchette-nurse-drawer button[data-control="start-camera"]').click();
  await page.keyboard.press('Escape');
  // One input source at a time (5.1): the simulated patient steps aside for the camera — its mirror goes — where before it
  // kept steering over the live camera (icu-nurse review of the one-skin board, finding 2).
  await expect(page.locator('.planchette-camera-sign')).toHaveText('Camera on');
  await expect(page.locator('.planchette-candle-mirror')).toBeHidden();
  // From the drawer the calibration does not start by itself: Calibrate, Adjust camera and Skip calibration are under the
  // nurse's hand (7.1), unlike the card's own Start camera (CND-41).
  await expect(page.locator('.planchette-board')).toHaveAttribute('data-calibrating', 'false');
});
