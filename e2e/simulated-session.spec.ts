// The simulated patient's session (spec candlelight-costume, CND-62; e2e/judge-path.spec.ts has its wake-up card).
//
// Mouse-free, camera-free, against the preview build (playwright.config.ts starts it): on a ?ghost= link nobody touches
// anything. The card lifts by itself (CND-37), a beat later the board calibrates on the simulated patient — its prompts,
// its arrow, its degrees, its hold on selection — and the head follows them right, left, up and down; then the patient
// chooses on the Level the address set, and speaks.
//   1. Level 1: the sweep runs through its five prompts in order, never held at "Continue calibration?" (the DOWN step
//      measures the very reach the below-range pause watches), with nothing chargeable under it; then the simulated nurse's questions, each with its answer;
//   2. Level 2: a need, the round of pain, another need;
//   3. Level 3: a word spelled letter by letter, then SPEAK, and the word on the strip; a word that cannot be finished
//      is cleared from the line before the next one.
// Not part of check:task (it needs the preview server).

import { expect, test, type Page } from '@playwright/test';

// The face is drawn with WebGL, which headless Chromium renders in software: about four frames a second here, and one
// readback of several seconds whenever the mirror's canvas is sized again (on the wake-up card, when the face takes the
// clock's plate; now the mirror no longer changes size at the sweep's end). This spec is about the session,
// not the face — judge-path.spec.ts and costume-frost.spec.ts have the face. Without the 3D APIs the mirror stays clouded
// and says why, and the board runs at its own pace.
test.use({ launchOptions: { args: ['--disable-3d-apis'] } });

const SWEEP_MS = 30_000;   // the sweep is about twenty-five seconds
// The pace is a sick person's now (demo-session.ts, TUNE): an answer about every eight seconds, a letter of a
// word about six. These are the waits that changed with it.
const SENTENCE_MS = 45_000;

/**
 * The face in its one place (CND-19 as amended): on every Level the locket in the Rest_Zone, over no Target
 * and two units from every one, with the word REST at the top of its glass. Called during the sweep and after it: the face
 * does not move and does not leave.
 */
async function expectLocket(page: Page): Promise<void> {
  const slot = page.locator('.planchette-candle-mirror-slot');
  await expect(slot).toBeVisible();
  await expect(slot).toHaveAttribute('data-place', 'rest');
  await expect(page.locator('.planchette-candle-mirror-label')).toHaveText(/Simulated patient \d+\. No camera\./);
  const read = await page.evaluate(() => {
    const box = (el: Element) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; };
    const s = box(document.querySelector('.planchette-candle-mirror-slot') as Element);
    const rest = box(document.querySelector('.planchette-rest') as Element);
    const over = (a: typeof s, b: typeof s) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    const targets = [...document.querySelectorAll('.planchette-target')].map(box).filter((b) => b.w > 0);
    const gaps = targets.map((b) => Math.max(b.x - (s.x + s.w), s.x - (b.x + b.w), b.y - (s.y + s.h), s.y - (b.y + b.h)));
    return {
      covers: targets.filter((b) => over(s, b)).length,
      gap: Math.min(...gaps),
      restAtTop: rest.x >= s.x && rest.x + rest.w <= s.x + s.w && rest.y >= s.y && rest.y + rest.h <= s.y + s.h * 0.22,
    };
  });
  expect(read.covers, 'the locket covers no Target').toBe(0);
  expect(read.gap, 'two Board_Units (15.36 CSS px at 768) from every Target').toBeGreaterThanOrEqual(15.3);
  expect(read.restAtTop, 'the word REST at the top of the locket').toBe(true);
}

test('CND-62, 7.9 (amended): the simulated patient is put through the sweep, every step in order and none held, then answers', async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto('/?ghost=fatigue&level=1');
  await expect(page.locator('[data-target="orientation-ok"]')).toBeVisible();
  // Nobody presses Calibrate: the sweep starts by itself once the card has lifted.
  await expect(page.locator('[data-target="yes"]')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.planchette-board')).toHaveAttribute('data-calibrating', 'true', { timeout: 10_000 });
  // The face keeps its locket through the sweep (CND-19 as amended): it no longer stands at the live preview's
  // place. On Level 1 too now: its band was the one the simulated nurse's questions take.
  await expectLocket(page);

  // Every prompt in order. Selection is off under the whole flow, and nothing on the board may charge while it runs.
  const view = page.locator('.planchette-calibration');
  for (const word of ['STILL', 'RIGHT', 'LEFT', 'UP', 'DOWN']) {
    await expect(view).toContainText(word, { timeout: SWEEP_MS });
    await expect(view).toContainText('Selection is off.');
    await expect(page.locator('[data-target="yes"]')).toHaveAttribute('data-chargeable', 'false');
    await expect(page.locator('[data-target="call"]')).toHaveAttribute('data-chargeable', 'false');
  }
  // A reach of 12° down is 4° past the range in force: before  the below-range pause held the DOWN step at
  // "Continue calibration?", and the simulated patient's sweep looped on it.
  await expect(page.locator('.planchette-board')).toHaveAttribute('data-calibrating', 'false', { timeout: SWEEP_MS });
  await expect(view).not.toContainText('Continue calibration?');
  await expect(view).not.toContainText('too small');
  // ...and still in its locket once the sweep is over.
  await expectLocket(page);

  // Then Level 1 with the simulated nurse: each answer has its question. The nurse asks, the patient reads the
  // question and answers it on the Ask's own Targets, and the strip says both.
  const strip = page.locator('.planchette-strip');
  await expect(page.locator('[data-target="ask-choice-1"]')).toBeVisible({ timeout: 20_000 });
  // The question takes the top band, and the face stays where it was (on every Level; before, it was gone while a question was up).
  await expectLocket(page);
  await expect(strip).toHaveText('Are you comfortable? No.', { timeout: 20_000 });
  await expect(strip).toHaveText('Is something bothering you? Yes.', { timeout: SENTENCE_MS });
  await expect(strip).toContainText('My pain is 6 out of 10.', { timeout: SENTENCE_MS });
  await expect(page.locator('[data-target="confirm-call"]')).toHaveCount(0);
});

test('CND-62: on Level 2 the simulated patient asks for a need, goes through the round of pain, and asks for another', async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto('/?ghost=fatigue&level=2');
  await expect(page.locator('.planchette-board')).toHaveAttribute('data-calibrating', 'true', { timeout: 15_000 });
  await expectLocket(page);
  await expect(page.locator('.planchette-board')).toHaveAttribute('data-calibrating', 'false', { timeout: SWEEP_MS });
  const strip = page.locator('.planchette-strip');
  await expect(strip).toHaveText('My mouth is dry.', { timeout: 20_000 });
  // The face stays while the patient chooses and speaks (CND-19 as amended): before, it left the board here.
  await expectLocket(page);
  await expect(strip).toContainText('7 out of 10', { timeout: SENTENCE_MS });
  await expect(strip).toHaveText('I need suction.', { timeout: SENTENCE_MS });
  await expect(strip).toHaveText('Please move me.', { timeout: SENTENCE_MS });
});

test('CND-62: on Level 3 the simulated patient spells a word letter by letter and presses SPEAK', async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto('/?ghost=fatigue&level=3');
  await expect(page.locator('.planchette-board')).toHaveAttribute('data-calibrating', 'true', { timeout: 15_000 });
  await expectLocket(page);
  await expect(page.locator('.planchette-board')).toHaveAttribute('data-calibrating', 'false', { timeout: SWEEP_MS });
  // One letter at a time on the Spelling_Line...
  await expect(page.locator('.planchette-spelling-text')).toHaveText('H', { timeout: 20_000 });
  await expectLocket(page);
  await expect(page.locator('.planchette-spelling-text')).toHaveText('HELLO', { timeout: SENTENCE_MS });
  // ...and SPEAK: the line empties into the strip, as it does for a patient.
  await expect(page.locator('.planchette-strip')).toHaveText('HELLO', { timeout: 20_000 });
  await expect(page.locator('.planchette-spelling-text')).toHaveText('');
  await expectLocket(page);
});

test('CND-62: on Level 3 a word that cannot be finished is cleared from the line before the next one', async ({ page }) => {
  test.setTimeout(220_000);
  await page.goto('/?ghost=fatigue&level=3');
  const strip = page.locator('.planchette-strip');
  await expect(strip).toHaveText('HELLO', { timeout: 90_000 });
  // The next word is THANKS. With voices the strip has shrunk by now and its A is there to be taken. This headless browser has
  // none: the strip stays swollen over A, B and C, the word is given up with TH still on the line, and — before this change —
  // the next word's letters ran on after them, and the board said "THHOME". Now the line is cleared first (DELETE, DELETE),
  // and the word after it is said whole.
  await expect(strip).toHaveText(/^(THANKS|HOME)$/, { timeout: 120_000 });
});
