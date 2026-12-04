// Unit tests for the text-fit helpers (task 5.1). Task 5.2 uses these helpers to test every fit in the layout;
// this file checks the helpers themselves: the measured tables cover every board string, widths come from the wider
// font, and the box arithmetic follows layout-options.md section 1 (line-height 1.15, padding 1.5 or 0.5 a side).

import { describe, expect, it } from 'vitest';
import {
  ARIAL_BOLD,
  BORDERED_PADDING,
  BORDERLESS_PADDING,
  LINE_PITCH_PER_CAP,
  SEGOE_UI_BOLD,
  WIDTH_MARGIN,
  balancedLines,
  lineWidth,
  lineWidthPerCap,
  linesHeight,
  maxCapHeight,
  maxWrappedCapHeight,
  rowsFit,
  rowsHeight,
} from './text-fit.ts';
import { MONTH_NAMES, WEEKDAY_NAMES, copyCatalogue } from '../copy/index.ts';

const EPSILON = 1e-9;

describe('the measured tables', () => {
  it('cover every string in the Copy_Module, every Clock_Line and every spelled letter', () => {
    const { patientVoice, system } = copyCatalogue('23:59');
    const clockLines = WEEKDAY_NAMES.flatMap((day) => MONTH_NAMES.map((month) => `${day} 30 ${month} 23:59`));
    const spelled = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ 0123456789';
    for (const text of [...patientVoice, ...system, ...clockLines, spelled]) {
      expect(() => lineWidthPerCap(text), text).not.toThrow();
    }
  });

  it('throw on a character that was never measured, so a new string cannot pass unmeasured', () => {
    expect(() => lineWidthPerCap('日本語')).toThrow(/no measured width/);
    expect(() => lineWidthPerCap('Ready!')).toThrow(/no measured width/);
  });

  it('use the cap-height ratios from the fonts\' OS/2 tables', () => {
    expect(SEGOE_UI_BOLD.capHeightRatio).toBeCloseTo(0.7002, 4);
    expect(ARIAL_BOLD.capHeightRatio).toBeCloseTo(0.7158, 4);
    expect(LINE_PITCH_PER_CAP).toBeCloseTo(1.15 / (1434 / 2048), 12);
  });
});

describe('lineWidthPerCap', () => {
  it('takes the wider of the two fonts at the same cap height, times the margin', () => {
    // "NO": Segoe UI Bold (0.79004 + 0.75830) / 0.70020 = 2.2113; Arial Bold (0.72217 + 0.77783) / 0.71582 = 2.0955.
    const segoe = (0.7900390625 + 0.75830078125) / (1434 / 2048);
    const arial = (0.72216796875 + 0.77783203125) / (1466 / 2048);
    expect(segoe).toBeGreaterThan(arial);
    expect(lineWidthPerCap('NO')).toBeCloseTo(segoe * WIDTH_MARGIN, 12);
    // "GLASSES" is wider in Arial Bold.
    const glassesArial = [...'GLASSES'].reduce((sum, ch) => sum + (ARIAL_BOLD.advancePerEm[ch] ?? 0), 0) / ARIAL_BOLD.capHeightRatio;
    expect(lineWidthPerCap('GLASSES')).toBeCloseTo(glassesArial * WIDTH_MARGIN, 12);
  });

  it('scales linearly with the cap height', () => {
    expect(lineWidth("CAN'T BREATHE", 6)).toBeCloseTo(2 * lineWidth("CAN'T BREATHE", 3), 12);
    expect(lineWidth('', 8)).toBe(0);
  });
});

describe('maxCapHeight', () => {
  it('returns the cap height a box was sized for', () => {
    const lines = ["CAN'T", 'BREATHE'];
    const cap = 6;
    const box = {
      w: Math.max(...lines.map((line) => lineWidth(line, cap))) + 2 * BORDERED_PADDING,
      h: linesHeight(lines.length, cap) + 2 * BORDERED_PADDING,
    };
    expect(maxCapHeight(box, lines, BORDERED_PADDING)).toBeCloseTo(cap, 9);
  });

  it('is limited by the width or by the height, whichever binds', () => {
    const wide = { w: 1000, h: 20 };
    expect(maxCapHeight(wide, ['YES'], BORDERED_PADDING)).toBeCloseTo((20 - 3) / LINE_PITCH_PER_CAP, 9);
    const tall = { w: 20, h: 1000 };
    expect(maxCapHeight(tall, ['YES'], BORDERED_PADDING)).toBeCloseTo((20 - 3) / lineWidthPerCap('YES'), 9);
  });

  it('gives less room after a reserved row, and 0 when nothing fits', () => {
    const box = { w: 160, h: 36 };
    const free = maxCapHeight(box, ['Selection is off.'], BORDERED_PADDING);
    const afterReason = maxCapHeight(box, ['Selection is off.'], BORDERED_PADDING, linesHeight(1, 8));
    expect(afterReason).toBeLessThan(free);
    expect(maxCapHeight({ w: 2, h: 2 }, ['YES'], BORDERED_PADDING)).toBe(0);
    expect(maxCapHeight(box, [], BORDERED_PADDING)).toBe(0);
  });
});

describe('rowsFit', () => {
  it('fits stacked rows of two sizes exactly at their size and not just above it', () => {
    const rows = [
      { lines: ['Paused for care.'], cap: 8 },
      { lines: ['Selection is off. Resumes by itself at 03:22.'], cap: 5 },
    ];
    const w = Math.max(lineWidth('Paused for care.', 8), lineWidth('Selection is off. Resumes by itself at 03:22.', 5));
    const box = { w: w + 2 * BORDERLESS_PADDING + EPSILON, h: rowsHeight(rows) + 2 * BORDERLESS_PADDING + EPSILON };
    expect(rowsFit(box, rows, BORDERLESS_PADDING)).toBe(true);
    expect(rowsFit({ w: box.w, h: box.h - 0.001 }, rows, BORDERLESS_PADDING)).toBe(false);
    expect(rowsFit({ w: box.w - 0.001, h: box.h }, rows, BORDERLESS_PADDING)).toBe(false);
  });
});

describe('balancedLines and maxWrappedCapHeight', () => {
  it('split a sentence where its widest line is narrowest', () => {
    expect(balancedLines("I can't breathe. Please come now.", 2)).toEqual(["I can't breathe.", 'Please come now.']);
    expect(balancedLines('GLASSES', 2)).toEqual(['GLASSES']);
    expect(balancedLines('TOO HOT', 5)).toEqual(['TOO', 'HOT']);
    expect(balancedLines('Yes.', 1)).toEqual(['Yes.']);
  });

  it('keep every word in order', () => {
    const text = 'Selection is off. Open the nurse menu and choose Mouse mode or Demo pointer.';
    for (const count of [1, 2, 3, 4]) {
      expect(balancedLines(text, count).join(' ')).toBe(text);
    }
  });

  it('choose one line in a wide, short box and two lines in a narrow, tall one', () => {
    const sentence = 'Please move me.';
    expect(maxWrappedCapHeight({ w: 200, h: 20 }, sentence, 2, BORDERED_PADDING).lines).toEqual([sentence]);
    const narrow = maxWrappedCapHeight({ w: 60, h: 40 }, sentence, 2, BORDERED_PADDING);
    expect(narrow.lines).toEqual(['Please', 'move me.']);
    expect(narrow.cap).toBeCloseTo(maxCapHeight({ w: 60, h: 40 }, ['Please', 'move me.'], BORDERED_PADDING), 12);
  });
});
