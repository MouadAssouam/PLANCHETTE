// Text fit (task 5.1): will the board's words fit their rectangles at the sizes Requirement 22.2 and
// accessibility.md ask for? Pure data and pure helpers, so the layout and its tests (task 5.2) can check every
// fit in plain Node, with no browser.
//
// Units. A rectangle is in Board_Units, and 1 Board_Unit = 1% of the Shorter_Side = 1vmin while the Board fills
// the screen. A cap height is the height of a capital letter, in vmin, so it is in Board_Units too.
//
// Where the numbers come from (docs/experiments/text-metrics.md has the method and the raw output):
// - Per-em advance widths of every character the board's strings use, measured with canvas measureText at
//   1000 px in headless Chromium 159.0.8154.6 (the installed playwright-core 1.65.1), for the two fonts the board
//   may fall back to on Windows: Segoe UI Bold (what `system-ui` resolves to) and Arial Bold. Chromium's
//   CSS.getPlatformFontsForNode confirmed that those two font files were the ones drawn.
// - The cap-height ratio of each font, sCapHeight / unitsPerEm from the font file's OS/2 table, which matched
//   the ink height of "H" in Chromium.
// - A line's width is the worse (wider) of the two fonts at the same cap height. Rendered strings were at most
//   0.41% wider than the sum of their characters (kerning, glyph rounding), so every width is multiplied by
//   WIDTH_MARGIN.
// - Line pitch: CSS line-height 1.15 times the font size, taken with the smaller cap-height ratio (Segoe UI), so
//   the taller line of the two fonts.
// - Padding inside a rectangle, per side: 1.5 units for anything with a border or a panel background (targets,
//   the Message_Strip, panels); 0.5 unit for borderless lines (the top bar, the notices).
//
// The fit holds only for these two fonts. A renderer that draws with another font (San Francisco on macOS through
// `system-ui`, Roboto, DejaVu Sans) is not covered by these numbers.
//
// A string with a character that is not in the tables throws, so a new string can never pass the fit unmeasured.
// No DOM, no clock, erasable TypeScript only, named exports only (structure.md).

/** The measured metrics of one font. */
export type FontMetrics = {
  readonly name: string;
  /** sCapHeight / unitsPerEm from the font's OS/2 table: cap height per unit of font size. */
  readonly capHeightRatio: number;
  /** The advance width of each character, in em (per unit of font size). */
  readonly advancePerEm: Readonly<Record<string, number>>;
};

/** Segoe UI Bold (segoeuib.ttf): what `system-ui` and "Segoe UI" at weight 700 draw on Windows. */
export const SEGOE_UI_BOLD: FontMetrics = {
  name: 'Segoe UI Bold',
  capHeightRatio: 1434 / 2048,
  advancePerEm: {
    ' ': 0.27587890625,
    "'": 0.29296875,
    '(': 0.369140625,
    ')': 0.369140625,
    ',': 0.27099609375,
    '.': 0.27099609375,
    '0': 0.5751953125,
    '1': 0.5751953125,
    '2': 0.5751953125,
    '3': 0.5751953125,
    '4': 0.5751953125,
    '5': 0.5751953125,
    '6': 0.5751953125,
    '7': 0.5751953125,
    '8': 0.5751953125,
    '9': 0.5751953125,
    ':': 0.27099609375,
    // j and ? were measured with the method of docs/experiments/text-metrics.md, for the
    // camera-calibration copy ("Adjust", "Continue calibration?").
    '?': 0.43798828125,
    A: 0.703125,
    B: 0.64111328125,
    C: 0.6240234375,
    D: 0.7373046875,
    E: 0.5322265625,
    F: 0.52001953125,
    G: 0.7109375,
    H: 0.76611328125,
    I: 0.31689453125,
    J: 0.4453125,
    K: 0.64892578125,
    L: 0.51123046875,
    M: 0.95703125,
    N: 0.7900390625,
    O: 0.75830078125,
    P: 0.6142578125,
    Q: 0.75830078125,
    R: 0.65283203125,
    S: 0.560546875,
    T: 0.5859375,
    U: 0.72314453125,
    V: 0.6669921875,
    W: 1.0048828125,
    X: 0.6552734375,
    Y: 0.60693359375,
    Z: 0.60693359375,
    a: 0.5380859375,
    b: 0.6201171875,
    c: 0.47998046875,
    d: 0.619140625,
    e: 0.541015625,
    f: 0.38330078125,
    g: 0.619140625,
    h: 0.60205078125,
    i: 0.2841796875,
    j: 0.2841796875,
    k: 0.55908203125,
    l: 0.2841796875,
    m: 0.916015625,
    n: 0.60498046875,
    o: 0.611328125,
    p: 0.6201171875,
    q: 0.619140625,
    r: 0.39794921875,
    s: 0.43994140625,
    t: 0.38916015625,
    u: 0.60498046875,
    v: 0.5419921875,
    w: 0.79736328125,
    x: 0.55615234375,
    y: 0.5380859375,
    z: 0.4912109375,
    // Spec 4 French and Spanish accented glyphs, inverted question mark, slash and hyphen (keeping !, ;, and ~
    // unmeasured so out-of-table refusals stay tested). Accented Latin glyphs share their base letter's advance width
    // in Segoe UI Bold and Arial Bold.
    '/': 0.42578125,
    '-': 0.41796875,
    '¿': 0.43798828125,
    'À': 0.703125, 'Á': 0.703125, 'Â': 0.703125, 'Ç': 0.6240234375,
    'È': 0.5322265625, 'É': 0.5322265625, 'Ê': 0.5322265625,
    'Í': 0.31689453125, 'Ñ': 0.7900390625, 'Ó': 0.75830078125, 'Ô': 0.75830078125, 'Ú': 0.72314453125,
    'à': 0.5380859375, 'á': 0.5380859375, 'â': 0.5380859375, 'ç': 0.47998046875,
    'è': 0.541015625, 'é': 0.541015625, 'ê': 0.541015625,
    'í': 0.2841796875, 'î': 0.2841796875, 'ñ': 0.60498046875, 'ó': 0.611328125, 'ô': 0.611328125,
    'ù': 0.60498046875, 'ú': 0.60498046875, 'ü': 0.60498046875, 'û': 0.60498046875,
  },
};

/** Arial Bold (arialbd.ttf): the fallback, wider than Segoe UI Bold for most capitals. */
export const ARIAL_BOLD: FontMetrics = {
  name: 'Arial Bold',
  capHeightRatio: 1466 / 2048,
  advancePerEm: {
    ' ': 0.27783203125,
    "'": 0.23779296875,
    '(': 0.3330078125,
    ')': 0.3330078125,
    ',': 0.27783203125,
    '.': 0.27783203125,
    '0': 0.55615234375,
    '1': 0.55615234375,
    '2': 0.55615234375,
    '3': 0.55615234375,
    '4': 0.55615234375,
    '5': 0.55615234375,
    '6': 0.55615234375,
    '7': 0.55615234375,
    '8': 0.55615234375,
    '9': 0.55615234375,
    ':': 0.3330078125,
    '?': 0.61083984375,
    A: 0.72216796875,
    B: 0.72216796875,
    C: 0.72216796875,
    D: 0.72216796875,
    E: 0.6669921875,
    F: 0.61083984375,
    G: 0.77783203125,
    H: 0.72216796875,
    I: 0.27783203125,
    J: 0.55615234375,
    K: 0.72216796875,
    L: 0.61083984375,
    M: 0.8330078125,
    N: 0.72216796875,
    O: 0.77783203125,
    P: 0.6669921875,
    Q: 0.77783203125,
    R: 0.72216796875,
    S: 0.6669921875,
    T: 0.61083984375,
    U: 0.72216796875,
    V: 0.6669921875,
    W: 0.94384765625,
    X: 0.6669921875,
    Y: 0.6669921875,
    Z: 0.61083984375,
    a: 0.55615234375,
    b: 0.61083984375,
    c: 0.55615234375,
    d: 0.61083984375,
    e: 0.55615234375,
    f: 0.3330078125,
    g: 0.61083984375,
    h: 0.61083984375,
    i: 0.27783203125,
    j: 0.27783203125,
    k: 0.55615234375,
    l: 0.27783203125,
    m: 0.88916015625,
    n: 0.61083984375,
    o: 0.61083984375,
    p: 0.61083984375,
    q: 0.61083984375,
    r: 0.38916015625,
    s: 0.55615234375,
    t: 0.3330078125,
    u: 0.61083984375,
    v: 0.55615234375,
    w: 0.77783203125,
    x: 0.55615234375,
    y: 0.55615234375,
    z: 0.5,
    '/': 0.27783203125,
    '-': 0.3330078125,
    '¿': 0.61083984375,
    'À': 0.72216796875, 'Á': 0.72216796875, 'Â': 0.72216796875, 'Ç': 0.72216796875,
    'È': 0.6669921875, 'É': 0.6669921875, 'Ê': 0.6669921875,
    'Í': 0.27783203125, 'Ñ': 0.72216796875, 'Ó': 0.77783203125, 'Ô': 0.77783203125, 'Ú': 0.72216796875,
    'à': 0.55615234375, 'á': 0.55615234375, 'â': 0.55615234375, 'ç': 0.55615234375,
    'è': 0.55615234375, 'é': 0.55615234375, 'ê': 0.55615234375,
    'í': 0.27783203125, 'î': 0.27783203125, 'ñ': 0.61083984375, 'ó': 0.61083984375, 'ô': 0.61083984375,
    'ù': 0.61083984375, 'ú': 0.61083984375, 'ü': 0.61083984375, 'û': 0.61083984375,
  },
};

/** The fonts every fit is checked against; a line takes the wider of them. */
export const MEASURED_FONTS: readonly FontMetrics[] = [SEGOE_UI_BOLD, ARIAL_BOLD];

/** CSS line-height of every board text, as a multiple of the font size. */
export const LINE_HEIGHT = 1.15;

/**
 * Every computed width is multiplied by this. In Chromium, rendered strings were up to 0.41% wider than the sum of
 * their characters' advances ("Friday 30 February 23:59" in Segoe UI Bold: kerning and glyph rounding), so 1% covers
 * the worst measured case more than twice over.
 */
export const WIDTH_MARGIN = 1.01;

/** Padding per side inside a rectangle with a border or a panel background (targets, the strip, panels). */
export const BORDERED_PADDING = 1.5;
/** Padding per side inside a borderless line (the top bar's lines, the notices on the Nurse_Handle). */
export const BORDERLESS_PADDING = 0.5;

const SMALLEST_CAP_RATIO = Math.min(...MEASURED_FONTS.map((font) => font.capHeightRatio));

/** The height of one line per unit of cap height: line-height x font size, with the smaller cap ratio (1.6424). */
export const LINE_PITCH_PER_CAP = LINE_HEIGHT / SMALLEST_CAP_RATIO;

/** A rectangle's size in Board_Units. A Rect from src/selection/types.ts has one. */
export type BoxSize = { readonly w: number; readonly h: number };

function advanceEm(font: FontMetrics, text: string): number {
  let em = 0;
  for (const ch of text) {
    const advance = font.advancePerEm[ch];
    if (advance === undefined) {
      throw new Error(`text-fit: no measured width for ${JSON.stringify(ch)} in ${JSON.stringify(text)}`);
    }
    em += advance;
  }
  return em;
}

/**
 * The width of one line per unit of cap height, in Board_Units per vmin: the wider of the measured fonts at the same
 * cap height, times WIDTH_MARGIN. Throws on a character that was not measured.
 */
export function lineWidthPerCap(text: string): number {
  let widest = 0;
  for (const font of MEASURED_FONTS) {
    widest = Math.max(widest, advanceEm(font, text) / font.capHeightRatio);
  }
  return widest * WIDTH_MARGIN;
}

/** The width of one line of `text` at cap height `cap` (vmin), in Board_Units. */
export function lineWidth(text: string, cap: number): number {
  return lineWidthPerCap(text) * cap;
}

/** The height of `lineCount` lines at cap height `cap` (vmin), in Board_Units, padding not included. */
export function linesHeight(lineCount: number, cap: number): number {
  return lineCount * LINE_PITCH_PER_CAP * cap;
}

/** One block of lines drawn at one cap height, for a box that stacks several sizes (a panel). */
export type TextRow = { readonly lines: readonly string[]; readonly cap: number };

/** The height of stacked rows, padding not included. */
export function rowsHeight(rows: readonly TextRow[]): number {
  return rows.reduce((sum, row) => sum + linesHeight(row.lines.length, row.cap), 0);
}

/** The width of the widest line among stacked rows, padding not included. */
export function rowsWidth(rows: readonly TextRow[]): number {
  let widest = 0;
  for (const row of rows) {
    for (const line of row.lines) widest = Math.max(widest, lineWidth(line, row.cap));
  }
  return widest;
}

/** True when stacked rows fit inside `box` with `padding` on every side. */
export function rowsFit(box: BoxSize, rows: readonly TextRow[], padding: number): boolean {
  return rowsWidth(rows) <= box.w - 2 * padding && rowsHeight(rows) <= box.h - 2 * padding;
}

/**
 * The largest cap height (vmin) at which `lines`, one per line and never re-wrapped, fit inside `box` with `padding`
 * on every side. `reservedHeight` is height already taken inside the box by other rows (Board_Units), for a box that
 * stacks a fixed-size row above these lines. Returns 0 when nothing fits.
 */
export function maxCapHeight(box: BoxSize, lines: readonly string[], padding: number, reservedHeight = 0): number {
  if (lines.length === 0) return 0;
  const innerW = box.w - 2 * padding;
  const innerH = box.h - 2 * padding - reservedHeight;
  if (innerW <= 0 || innerH <= 0) return 0;
  const widestPerCap = Math.max(...lines.map(lineWidthPerCap));
  const byWidth = widestPerCap > 0 ? innerW / widestPerCap : Infinity;
  const byHeight = innerH / (lines.length * LINE_PITCH_PER_CAP);
  return Math.min(byWidth, byHeight);
}

/**
 * Splits `text` at spaces into `lineCount` lines (fewer if it has fewer words) so that the widest line is as narrow
 * as it can be. A greedy browser wrap fits a text into k lines at a width exactly when this split's widest line fits
 * that width, so the split also tells whether the browser can lay the text out in k lines.
 */
export function balancedLines(text: string, lineCount: number): string[] {
  const words = text.split(' ').filter((word) => word.length > 0);
  if (words.length === 0) return [''];
  const count = Math.max(1, Math.min(lineCount, words.length));
  if (count === 1) return [words.join(' ')];
  let best: string[] = [];
  let bestWidth = Infinity;
  // Exhaustive over the break positions; board strings have at most a dozen words and the line count is small.
  const search = (start: number, linesLeft: number, acc: readonly string[]): void => {
    if (linesLeft === 1) {
      const lines = [...acc, words.slice(start).join(' ')];
      const width = Math.max(...lines.map(lineWidthPerCap));
      if (width < bestWidth) {
        best = lines;
        bestWidth = width;
      }
      return;
    }
    for (let end = start + 1; end <= words.length - linesLeft + 1; end++) {
      search(end, linesLeft - 1, [...acc, words.slice(start, end).join(' ')]);
    }
  };
  search(0, count, []);
  return best;
}

/** The result of fitting a text that may wrap: the largest cap height and the lines it wraps to at that size. */
export type WrappedFit = { readonly cap: number; readonly lines: readonly string[] };

/**
 * The largest cap height (vmin) at which `text`, wrapped at spaces into at most `maxLines` lines, fits inside `box`
 * with `padding` on every side and `reservedHeight` already taken. Tries every line count from 1 to `maxLines` with
 * its balanced split and keeps the largest size.
 */
export function maxWrappedCapHeight(
  box: BoxSize,
  text: string,
  maxLines: number,
  padding: number,
  reservedHeight = 0,
): WrappedFit {
  let best: WrappedFit = { cap: 0, lines: [text] };
  for (let count = 1; count <= maxLines; count++) {
    const lines = balancedLines(text, count);
    const cap = maxCapHeight(box, lines, padding, reservedHeight);
    if (cap > best.cap) best = { cap, lines };
  }
  return best;
}
