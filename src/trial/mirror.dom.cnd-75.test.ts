// The face's window (src/trial/mirror.dom.ts; spec candlelight-costume, CND-75).
//
// The window itself needs WebGL2 and a document, so it is proven where it is cheap and exact: the colour it reads from its
// own pane — which the renderer then draws behind the patient, so that the picture has no edge of its own in the glass —
// and the caption it writes. Both are pure functions of a string or a document; nothing here makes a renderer.

import { describe, expect, it } from 'vitest';
import { parseCssColour } from './mirror.dom.ts';

describe('CND-75: the pane\'s colour, as a browser reports it, is read without loss', () => {
  it('every form a computed style gives an opaque colour in', () => {
    // The skin's own tokens, and what Chrome answers for a color-mix() of them: floats in color(srgb ...).
    expect(parseCssColour('#0D1826')).toEqual([13, 24, 38]);
    expect(parseCssColour('#0d1826')).toEqual([13, 24, 38]);
    expect(parseCssColour('#abc')).toEqual([170, 187, 204]);
    expect(parseCssColour('rgb(7, 13, 21)')).toEqual([7, 13, 21]);
    expect(parseCssColour('rgb(7, 13, 21)'.replace(/,/g, ''))).toEqual([7, 13, 21]);
    expect(parseCssColour('rgba(7, 13, 21, 0.55)')).toEqual([7, 13, 21]);
    expect(parseCssColour('rgb(7 13 21 / 0.55)')).toEqual([7, 13, 21]);
    expect(parseCssColour('color(srgb 0.0280392 0.0517647 0.0819608)')).toEqual([7, 13, 21]);
    expect(parseCssColour('color(srgb 0.028 0.0518 0.082 / 0.9)')).toEqual([7, 13, 21]);
    expect(parseCssColour('  COLOR(SRGB 1 1 1) ')).toEqual([255, 255, 255]);
  });

  it('and what it cannot read is null, never a guess', () => {
    for (const text of ['', 'transparent', 'color(display-p3 1 0 0)', 'color(oklab 0.5 0 0)', 'var(--x)', 'color-mix(in srgb, red, blue)', 'rgb(1, 2)', 'rgb(a, b, c)', 'inherit']) {
      expect(parseCssColour(text), JSON.stringify(text)).toBeNull();
    }
  });

  it('the board\'s glass as the stylesheet writes it: the board\'s colour at 55 per cent over black', () => {
    // --face-glass: color-mix(in srgb, var(--skin-board) 55%, black), with the board #0D1826 (src/skins/tokens.ts).
    const board = parseCssColour('#0D1826');
    if (board === null) throw new Error('the board\'s colour did not parse');
    const mixed = board.map((channel) => Math.round(channel * 0.55)) as [number, number, number];
    const shown = `color(srgb ${mixed.map((channel) => (channel / 255).toFixed(6)).join(' ')})`;
    expect(parseCssColour(shown)).toEqual(mixed);
  });
});
