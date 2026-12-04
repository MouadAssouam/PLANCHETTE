// Geometry property tests for Spec 3 layouts (Pain_Flow, Ask_Mode, Orientation_Card, Level 2 page 2 triggers).
// Verifies SAF-1 (CALL/CAN'T BREATHE uncovered), SAF-4 (REST gap >= 2), SAF-7 (no pain score or OK in head-drop zone),
// Camera-on & steady Message_Strip clearance, pairwise >= 2 gaps, and in-bounds across landscape viewports.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Rect } from '../selection/types.ts';
import { createAskSession } from '../ask/ask.ts';
import {
  askModeTargets,
  cameraSignRect,
  confirmRect,
  messageStripRect,
  orientationCardLayout,
  orientationTriggerTargets,
  painModeTargets,
  rectsForLevel,
  restZone,
  targetRect,
} from './layout.ts';

function rectGap(a: Rect, b: Rect): number {
  const dx = Math.max(0, b.x - (a.x + a.w), a.x - (b.x + b.w));
  const dy = Math.max(0, b.y - (a.y + a.h), a.y - (b.y + b.h));
  return Math.max(dx, dy);
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

const widthArb = fc.double({ min: 160, max: 240, noNaN: true });

describe('Spec 3 layout invariants (SAF-1, SAF-4, SAF-7, LAY-1, blocker 5, blocker 6)', () => {
  it('SAF-1, SAF-4, SAF-7: Pain_Flow steps 1, 2, 3 keep >= 2 gaps, clear CALL/CAN\'T BREATHE/REST/drop-zone/Camera-on/strip', () => {
    fc.assert(
      fc.property(widthArb, fc.constantFrom<'amount' | 'location' | 'kind'>('amount', 'location', 'kind'), (W, step) => {
        const call = targetRect('call', W);
        const breathe = targetRect('cant-breathe', W);
        const rest = restZone(W);
        const dropZone: Rect = { x: rest.x, y: rest.y + rest.h, w: rest.w, h: 100 - (rest.y + rest.h) };
        const sign = cameraSignRect(W);
        const strip = messageStripRect(W, 'steady');
        const cCall = confirmRect('call', W);
        const cBreathe = confirmRect('cant-breathe', W);

        const modeTargets = painModeTargets(step, W);
        const all = [{ id: 'call', rect: call }, { id: 'cant-breathe', rect: breathe }, ...modeTargets];

        // Pairwise >= 2 unit gap and inside viewport.
        for (let i = 0; i < all.length; i += 1) {
          const a = all[i]!;
          expect(a.rect.x).toBeGreaterThanOrEqual(0);
          expect(a.rect.y).toBeGreaterThanOrEqual(8.5);
          expect(a.rect.x + a.rect.w).toBeLessThanOrEqual(W + 1e-6);
          expect(a.rect.y + a.rect.h).toBeLessThanOrEqual(100 + 1e-6);
          expect(rectGap(a.rect, rest), `${step} ${a.id} vs rest`).toBeGreaterThanOrEqual(2 - 1e-6);
          for (let j = i + 1; j < all.length; j += 1) {
            const b = all[j]!;
            expect(rectGap(a.rect, b.rect), `${step} ${a.id} vs ${b.id}`).toBeGreaterThanOrEqual(2 - 1e-6);
          }
        }

        // Mode targets never overlap drop zone, Camera on, steady Message_Strip, or Confirm_Offers.
        for (const t of modeTargets) {
          expect(overlaps(t.rect, dropZone), `${step} ${t.id} in drop zone`).toBe(false);
          expect(overlaps(t.rect, sign), `${step} ${t.id} under Camera on`).toBe(false);
          expect(overlaps(t.rect, strip), `${step} ${t.id} under steady strip`).toBe(false);
          expect(overlaps(t.rect, cCall), `${step} ${t.id} under confirm-call`).toBe(false);
          expect(overlaps(t.rect, cBreathe), `${step} ${t.id} under confirm-cant-breathe`).toBe(false);
        }

        // Step 3 (kind) clears even the swollen 8 s Message_Strip so NOT SURE and DONE stay reachable right away.
        if (step === 'kind') {
          const swell = messageStripRect(W, 'swell');
          for (const t of modeTargets) {
            expect(overlaps(t.rect, swell), `kind ${t.id} under swollen strip`).toBe(false);
          }
        }

        // Step 2 never has two targets labelled BACK (blocker 1).
        if (step === 'location') {
          const backCount = modeTargets.filter((t) => t.lines.join(' ') === 'BACK').length;
          expect(backCount).toBe(1);
          expect(modeTargets.some((t) => t.id === 'pain-change-number' && t.lines.join(' ') === 'CHANGE NUMBER')).toBe(true);
        }
      }),
      { numRuns: 100 },
    );
  });

  it('SAF-1, SAF-4, SAF-7: Ask_Mode choices keep >= 2 gaps and clear CALL/CAN\'T BREATHE/REST/drop-zone/Camera-on/strip', () => {
    fc.assert(
      fc.property(widthArb, fc.integer({ min: 0, max: 3 }), (W, customCount) => {
        const rawChoices = Array.from({ length: customCount }, (_, i) => `OPT ${i + 1}`);
        const session = createAskSession(1, 'Are you comfortable?', rawChoices, 0)!;
        const call = targetRect('call', W);
        const breathe = targetRect('cant-breathe', W);
        const rest = restZone(W);
        const dropZone: Rect = { x: rest.x, y: rest.y + rest.h, w: rest.w, h: 100 - (rest.y + rest.h) };
        const sign = cameraSignRect(W);
        const strip = messageStripRect(W, 'steady');

        const targets = askModeTargets(session.choices, W);
        const all = [{ id: 'call', rect: call }, { id: 'cant-breathe', rect: breathe }, ...targets];
        for (let i = 0; i < all.length; i += 1) {
          const a = all[i]!;
          expect(rectGap(a.rect, rest)).toBeGreaterThanOrEqual(2 - 1e-6);
          for (let j = i + 1; j < all.length; j += 1) {
            expect(rectGap(a.rect, all[j]!.rect)).toBeGreaterThanOrEqual(2 - 1e-6);
          }
        }
        for (const t of targets) {
          expect(t.rect.h).toBeGreaterThanOrEqual(15);
          expect(overlaps(t.rect, dropZone)).toBe(false);
          expect(overlaps(t.rect, sign)).toBe(false);
          expect(overlaps(t.rect, strip)).toBe(false);
        }
      }),
      { numRuns: 100 },
    );
  });

  it('SAF-1, SAF-4, SAF-7: Orientation_Card OK target and Level 2 page 2 triggers keep >= 2 gaps and clear protected zones', () => {
    fc.assert(
      fc.property(widthArb, (W) => {
        const rest = restZone(W);
        const dropZone: Rect = { x: rest.x, y: rest.y + rest.h, w: rest.w, h: 100 - (rest.y + rest.h) };
        const { okTarget } = orientationCardLayout(W);
        expect(overlaps(okTarget.rect, dropZone)).toBe(false);
        expect(rectGap(okTarget.rect, rest)).toBeGreaterThanOrEqual(2 - 1e-6);
        expect(rectGap(okTarget.rect, targetRect('call', W))).toBeGreaterThanOrEqual(2 - 1e-6);
        expect(rectGap(okTarget.rect, targetRect('cant-breathe', W))).toBeGreaterThanOrEqual(2 - 1e-6);

        // Level 2 page 2 triggers keep >= 2 gaps against EVERY existing page 2 target.
        const page2Existing = rectsForLevel(2, W, 2);
        const triggers = orientationTriggerTargets(W);
        for (const trig of triggers) {
          expect(rectGap(trig.rect, rest), `${trig.id} vs rest`).toBeGreaterThanOrEqual(2 - 1e-6);
          expect(overlaps(trig.rect, dropZone), `${trig.id} in drop zone`).toBe(false);
          for (const { id, rect } of page2Existing) {
            expect(rectGap(trig.rect, rect), `${trig.id} vs ${id}`).toBeGreaterThanOrEqual(2 - 1e-6);
          }
        }
        expect(rectGap(triggers[0]!.rect, triggers[1]!.rect)).toBeGreaterThanOrEqual(2 - 1e-6);
        // And clear of the swollen Message_Strip: a sentence must never hold them (found in QA).
        for (const trig of triggers) {
          expect(overlaps(trig.rect, messageStripRect(W, 'swell')), `${trig.id} under a swollen strip`).toBe(false);
        }
      }),
      { numRuns: 100 },
    );
  });
});
