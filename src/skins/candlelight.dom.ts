// Candlelight's drawn pieces (the candlelit talking board, spec candlelight-costume): what a stylesheet cannot draw on
// its own: the board's grain, the sun and the moon engraved at the top, the two candles, and the planchette. The one
// skins/ file allowed to touch the document, and all it does is build markup.
//
// Every piece is aria-hidden, click-through and wordless: no Target, no rectangle from layout.ts (LAY-1), and no string a
// person reads (SKN-3, SKN-4). No colour is written here either: each piece carries a class, and candlelight.css colours it
// with the custom properties board.dom.ts writes on the board root. board.css keeps every piece display:none unless
// data-skin is "candlelight", so in Ward they draw nothing.
//
// Nothing here is a ghost, a skull, a bat, a web or anything that frightens (clinical-context.md 15 to 17, tone.md). The
// board is old, warm and quiet.

import { FERN_PATHS, frostFerns } from './frost-ferns.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** One layer of the backdrop. candlelight.css gives it its light. */
function layer(className: string): HTMLElement {
  const div = document.createElement('div');
  div.className = className;
  div.setAttribute('aria-hidden', 'true');
  return div;
}

function svgNode(className: string, viewBox: string, markup: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('viewBox', viewBox);
  svg.innerHTML = markup;
  return svg;
}

/**
 * The pane's glass: two fractal noises run top to bottom, the waviness of old glass. Each is turned into a pattern of
 * streaks by a colour matrix and then used as a stencil for the rect below it, so the streaks take whatever colour
 * candlelight.css gives: dark where the pane is thick, pale where it catches the light. Computed once, never animated.
 */
function woodSvg(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'planchette-candle-wood');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = [
    '<defs>',
    '  <filter id="pl-wood-dark" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">',
    '    <feTurbulence type="fractalNoise" baseFrequency="0.026 0.0024" numOctaves="2" seed="11"/>',
    '    <feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1.15 0 0 0 -0.5" result="grain"/>',
    '    <feGaussianBlur in="grain" stdDeviation="1.8" result="soft"/>',
    '    <feComposite in="SourceGraphic" in2="soft" operator="in"/>',
    '  </filter>',
    '  <filter id="pl-wood-light" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">',
    '    <feTurbulence type="fractalNoise" baseFrequency="0.02 0.0019" numOctaves="2" seed="29"/>',
    '    <feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -2 0 0 0 1.05" result="grain"/>',
    '    <feGaussianBlur in="grain" stdDeviation="1.8" result="soft"/>',
    '    <feComposite in="SourceGraphic" in2="soft" operator="in"/>',
    '  </filter>',
    '</defs>',
    '<rect class="planchette-wood-dark" width="100%" height="100%" filter="url(#pl-wood-dark)"/>',
    '<rect class="planchette-wood-light" width="100%" height="100%" filter="url(#pl-wood-light)" opacity="0.3"/>',
  ].join('');
  return svg;
}

/** A four-point star, as a path: the small ornament that goes with the moon. */
function star(cx: number, cy: number, size: number): string {
  const k = size * 0.26;
  const p = (x: number, y: number): string => `${x.toFixed(2)} ${y.toFixed(2)}`;
  return `<path class="planchette-emblem-fill planchette-emblem-star" d="M${p(cx, cy - size)} L${p(cx + k, cy - k)}`
    + ` L${p(cx + size, cy)} L${p(cx + k, cy + k)} L${p(cx, cy + size)} L${p(cx - k, cy + k)}`
    + ` L${p(cx - size, cy)} L${p(cx - k, cy - k)} Z"/>`;
}

/** The crescent's outline: the outer arc of a circle at (45, 52) r 34 and the inner arc of one at (57, 57.6) r 30 (CND-60). */
const MOON_CRESCENT = 'M72.38 31.84 A30 30 0 1 0 47.14 85.93 A34 34 0 1 1 72.38 31.84 Z';
/** The same two arcs apart: the limb, which the light comes from, and the terminator, where it ends. */
const MOON_LIMB = 'M47.14 85.93 A34 34 0 1 1 72.38 31.84';
const MOON_TERM = 'M72.38 31.84 A30 30 0 1 0 47.14 85.93';

/**
 * An arc of a circle, as a path: the lit side of one of the moon's engraved rings.
 */
function arc(cx: number, cy: number, r: number, fromDeg: number, toDeg: number): string {
  const at = (deg: number): string => `${(cx + r * Math.cos((deg * Math.PI) / 180)).toFixed(2)} ${(cy + r * Math.sin((deg * Math.PI) / 180)).toFixed(2)}`;
  const large = Math.abs(toDeg - fromDeg) > 180 ? 1 : 0;
  return `M${at(fromDeg)} A${r} ${r} 0 ${large} 1 ${at(toDeg)}`;
}

/** The craters engraved on the moon: in the lit crescent, where their lit side catches the light, and in the dark of the body. */
const MOON_CRATERS: readonly (readonly [lit: boolean, x: number, y: number, r: number])[] = [
  [true, 19, 42, 5], [true, 17.4, 58, 4], [true, 25, 30, 3.2], [true, 23.5, 50.5, 2], [true, 30, 71.5, 2.8],
  // None within reach of the word REST (icu-nurse review of the one-skin board, finding 10): below it, and well above it.
  [false, 38, 27, 3.2], [false, 36, 70, 2.4], [false, 45, 79, 2],
];

/**
 * The crescent moon and its stars: a body lit from the upper left, with no face and no figure.
 *
 * The outline is the one CND-60 measured: the outer arc of a circle at (45, 52) r 34 and the inner arc of one at
 * (57, 57.6) r 30, meeting where they cross. Before this change the inner circle sat at (61, 57.6): its rim touched the
 * R of REST, and REST read like CREST without glasses (icu-nurse review of the one-skin board, finding 10). Moving the
 * whole moon left was tried first and reverted: two units left, the crescent reached into YES and its rim lost its
 * 3:1. So the moon kept its outer edge and grew thinner on the side that faces the word: the rim stands 4 units
 * (1.2vmin) further from the R, and the crescent's left edge is one unit nearer YES, not two.
 *
 * How it is painted (the owner: the moon and the lamp "feel like a pic above the UI, like not part of UI").
 * The day before it was a lit sphere, solid silver inside a hairline, with soft maria and big stars — a picture set on
 * the board. The board's own ornament is line: the inlay, the rim of every plate, the small brass diamonds at the ends
 * of the clock line. So the moon is now engraved in the pane in that same line — the limb in the inlay's own weight
 * (candlelight.css: --brass-line), the crater rims as hairlines, brighter on the side the light reaches — and what is
 * inside the crescent is only a tint of moonlight, deepest at the limb and gone at the horns. The dark of the body keeps
 * its faint earthshine and no edge at all: no drawn circle may cross the word REST. The stars are the clock line's
 * diamonds' kin, at their scale. At rest the stylesheet brightens it (CND-15).
 */
function moonSvg(): SVGSVGElement {
  const craters = MOON_CRATERS.map(([lit, x, y, r]) => [
    `<circle class="planchette-moon-crater${lit ? '' : ' planchette-moon-crater-dark'}" cx="${x}" cy="${y}" r="${r}"/>`,
    lit ? `<path class="planchette-moon-crater-lit" d="${arc(x, y, r, 150, 285)}"/>` : '',
  ].join(''));
  return svgNode('planchette-candle-emblem planchette-candle-emblem-moon', '0 0 100 100', [
    '<defs>',
    // The tint of the lit face: one straight run from the lit limb to the dark one, as the light falls on a sphere. The
    // direction is the light's (about 23° above the horizontal).
    '  <linearGradient id="pl-moon-tint" gradientUnits="userSpaceOnUse" x1="13.72" y1="38.74" x2="76.28" y2="65.26">',
    '    <stop class="planchette-moon-tint-limb" offset="0"/>',
    '    <stop class="planchette-moon-tint-mid" offset="0.3"/>',
    '    <stop class="planchette-moon-tint-horn" offset="1"/>',
    '  </linearGradient>',
    // The dark of the moon, lit faintly by the earth: strongest near the lit part, gone before the far limb so no arc
    // of a drawn circle shows at its edge.
    '  <radialGradient id="pl-moon-dark" gradientUnits="userSpaceOnUse" cx="36" cy="52" r="38">',
    '    <stop class="planchette-moon-earth" offset="0"/>',
    '    <stop class="planchette-moon-earth" offset="0.62" style="stop-opacity:0.045"/>',
    '    <stop class="planchette-moon-earth" offset="1" style="stop-opacity:0"/>',
    '  </radialGradient>',
    // Moonlight on the pane round the whole body. Faint, and brighter at rest.
    '  <radialGradient id="pl-moon-halo" gradientUnits="userSpaceOnUse" cx="45" cy="52" r="48">',
    '    <stop class="planchette-moon-halo-in" offset="0"/>',
    '    <stop class="planchette-moon-halo-mid" offset="0.5"/>',
    '    <stop class="planchette-moon-halo-out" offset="1"/>',
    '  </radialGradient>',
    '</defs>',
    '<circle class="planchette-moon-halo" cx="45" cy="52" r="48" fill="url(#pl-moon-halo)"/>',
    // The whole body first: its dark face. The word REST is written over it, so it stays faint and has no edge.
    '  <circle class="planchette-moon-face" cx="45" cy="52" r="34" fill="url(#pl-moon-dark)"/>',
    // The lit face. It keeps the class the frost test finds the crescent by (e2e/costume-frost.spec.ts: the moon must
    // have no frost on it), and it is the crescent's own path, so its box is the crescent's.
    `  <path class="planchette-emblem-wash planchette-moon-tint" d="${MOON_CRESCENT}" fill="url(#pl-moon-tint)"/>`,
    // The rings of the craters, under the light.
    ...craters.map((c) => `  ${c}`),
    // The limb in the inlay's line, and the terminator — the crescent's inner edge — in a hairline: the light seems to
    // end there rather than be cut.
    `  <path class="planchette-moon-term-line" d="${MOON_TERM}"/>`,
    `  <path class="planchette-moon-limb-line" d="${MOON_LIMB}"/>`,
    star(79, 19, 3.4),
    star(88.5, 52, 2.5),
    star(72, 83, 2.2),
    star(61, 10, 2),
  ].join(''));
}

/**
 * The room lamp seen in the glass: a pendant lamp on its cord, hung from the top bar's edge — the warm counterweight to
 * the cold moon. No rays: a lamp's light never cuts across a plate the way the walnut sun's rays did. Its class keeps
 * the walnut board's name (emblem-sun) so nothing that finds it has to change.
 *
 * How it is painted (the owner: with the moon, it felt "like a pic above the UI"). It was a cartoon in
 * solid pewter with a white bulb inside two blurred haloes. Now it is drawn like the rest of the board: the cord, the
 * cap and the shade in the inlay's own line (--brass-line) over a tint of pewter, the rim lit amber by what is under
 * it, the bulb a small warm drop, and the light on the pane a smooth wash that fades as it goes — nothing blurred, and
 * nothing solid. Under it the glass lightens exactly where it did (CND-58): the bulb hangs where the walnut board's sun
 * was, and a first try 12 units lower laid it under MOUTH DRY's edge, and the plate's line fell to 1.9:1.
 */
function sunSvg(): SVGSVGElement {
  return svgNode('planchette-candle-emblem planchette-candle-emblem-sun', '0 0 100 100', [
    '<defs>',
    // The light on the pane: deepest at the bulb, a warmth at the reach of the old halo, and gone without an edge.
    '  <radialGradient id="pl-lamp-halo" gradientUnits="userSpaceOnUse" cx="50" cy="51.5" r="48">',
    '    <stop class="planchette-lamp-halo-in" offset="0"/>',
    '    <stop class="planchette-lamp-halo-mid" offset="0.36"/>',
    '    <stop class="planchette-lamp-halo-out" offset="1"/>',
    '  </radialGradient>',
    // The shade's tint: pewter at the top, next to nothing at its rim, where the bulb's light is.
    '  <linearGradient id="pl-lamp-shade" x1="0" y1="0" x2="0" y2="1">',
    '    <stop class="planchette-lamp-shade-top" offset="0"/>',
    '    <stop class="planchette-lamp-shade-bottom" offset="1"/>',
    '  </linearGradient>',
    '</defs>',
    // The light first: the lamp is drawn over it.
    '<circle class="planchette-lamp-halo" cx="50" cy="51.5" r="48" fill="url(#pl-lamp-halo)"/>',
    // The cord from the top bar's edge, and the cap on the shade.
    '<path class="planchette-lamp-cord" d="M50 0 V29.8"/>',
    '<rect class="planchette-lamp-cap" x="46.6" y="29.8" width="6.8" height="3.2" rx="1.1"/>',
    // The shade: a bell, with the moonlight's hairline down its left.
    '<path class="planchette-lamp-shade" d="M34 52.5 C34 39.5 41 32.8 50 32.8 C59 32.8 66 39.5 66 52.5 Z"/>',
    '<path class="planchette-lamp-shine" d="M38.4 47.5 C38.7 40.8 42.4 36.2 46.4 34.6"/>',
    '<path class="planchette-lamp-rim" d="M34 52.5 H66"/>',
    // The bulb: a small warm drop under the shade, where the walnut board's sun was.
    '<circle class="planchette-lamp-core" cx="50" cy="55.6" r="3.4"/>',
  ].join(''));
}

/**
 * One candle: a pewter chamberstick on a dish, a column of wax that the flame lights through, a wick with an ember, and a
 * flame. The flame is the part that moves: the stylesheet scales it with --planchette-candle (low at rest, full while the
 * board is awake) and leans it toward the slip with --planchette-lean while speech plays. A still candle never flickers:
 * nothing here flashes (ATT-2).
 *
 * How it is painted (the owner: "the candlelight is bad"). It was a cartoon: flat fills inside black
 * outlines. Now nothing has an outline. The wax is lit from the flame: ivory that the light soaks through near the top,
 * with a highlight down its left and a shade down its right, and a melted pool at the lip. The flame is a teardrop that
 * is white where it is hottest, amber at the tip and cool at the wick, inside two halos. The holder is pewter with a lit
 * top and a dark underside. candlelight.css gives every part its colour from the tokens.
 */
function candleSvg(side: 'left' | 'right'): SVGSVGElement {
  const id = (name: string): string => `pl-${name}-${side}`;
  const holder = [
    // The dish: its top lit, its underside dark, and a hairline of light along its back edge.
    `<ellipse cx="50" cy="177" rx="34" ry="7" fill="url(#${id('pewter-v')})"/>`,
    '<path class="planchette-pewter-shine" d="M18 175.4 A34 7 0 0 1 82 175.4"/>',
    // The stem and the cup.
    `<path d="M39 171 H61 L56.5 153 H43.5 Z" fill="url(#${id('pewter-v')})"/>`,
    `<ellipse cx="50" cy="172.5" rx="12.5" ry="3.2" fill="url(#${id('pewter-v')})"/>`,
    `<ellipse cx="50" cy="152.5" rx="17" ry="5.2" fill="url(#${id('pewter-h')})"/>`,
    '<path class="planchette-pewter-shine" d="M34 151.6 A17 5.2 0 0 1 66 151.6"/>',
    // The handle, a loop to the outside, in pewter with a light along its top.
    side === 'left'
      ? '<path class="planchette-pewter-loop" d="M29 169 C7 168 3 150 20 146"/><path class="planchette-pewter-shine" d="M27 167.4 C9 166 6 152 19 147.6"/>'
      : '<path class="planchette-pewter-loop" d="M71 169 C93 168 97 150 80 146"/><path class="planchette-pewter-shine" d="M73 167.4 C91 166 94 152 81 147.6"/>',
  ].join('');
  const wax = [
    // The column.
    `<path d="M38 151 V66 C38 59 42 55 46 55 H54 C58 55 62 59 62 66 V151 Z" fill="url(#${id('wax-h')})"/>`,
    // The light of the flame soaking through the top of the wax.
    `<path d="M38 151 V66 C38 59 42 55 46 55 H54 C58 55 62 59 62 66 V151 Z" fill="url(#${id('wax-warm')})"/>`,
    // Two drips down the left side, each with a bead of light.
    '<path class="planchette-wax" d="M38 96 C35.4 104 36 113 38.6 118 C40.6 114 40.8 106 40 99 Z"/>',
    '<path class="planchette-wax" d="M38 126 C36.4 131 36.6 138 38.2 141 C39.8 138 40 132 39.4 128 Z"/>',
    '<path class="planchette-wax-shine" d="M37.4 99 C36.6 105 36.9 111 38 115"/>',
    // The melted lip: a pool that is brighter than the column, with the glow round the wick.
    '<ellipse class="planchette-wax-pool" cx="50" cy="57.2" rx="11.6" ry="3.4"/>',
    `<ellipse cx="50" cy="56.6" rx="6.4" ry="1.9" fill="url(#${id('pool-warm')})"/>`,
    '<path class="planchette-wax-shine" d="M40.2 55.4 C43 53.6 47 52.8 50 52.9"/>',
    // The wick, and the ember it ends in.
    '<path class="planchette-wick" d="M50 56 C50.1 51 50.6 47 50.2 43.4"/>',
    '<circle class="planchette-ember" cx="50.3" cy="44.2" r="1.5"/>',
  ].join('');
  return svgNode(`planchette-candle-light planchette-candle-light-${side}`, '0 0 100 180', [
    '<defs>',
    // The wax across its width: shaded at the left edge, a highlight a little in from it, the body, shade at the right.
    `  <linearGradient id="${id('wax-h')}" x1="0" y1="0" x2="1" y2="0">`,
    '    <stop class="planchette-wax-shade" offset="0"/>',
    '    <stop class="planchette-wax-light" offset="0.24"/>',
    '    <stop class="planchette-wax-body" offset="0.6"/>',
    '    <stop class="planchette-wax-shade" offset="1"/>',
    '  </linearGradient>',
    // The light of the flame in the wax: amber at the lip, gone a third of the way down.
    `  <linearGradient id="${id('wax-warm')}" x1="0" y1="0" x2="0" y2="1">`,
    '    <stop class="planchette-wax-warm" offset="0"/>',
    '    <stop class="planchette-wax-warm-mid" offset="0.22"/>',
    '    <stop class="planchette-wax-warm" offset="1" style="stop-opacity:0"/>',
    '  </linearGradient>',
    `  <radialGradient id="${id('pool-warm')}" cx="0.5" cy="0.5" r="0.5">`,
    '    <stop class="planchette-wax-warm" offset="0"/>',
    '    <stop class="planchette-wax-warm" offset="1" style="stop-opacity:0"/>',
    '  </radialGradient>',
    // Pewter, top to bottom and left to right.
    `  <linearGradient id="${id('pewter-v')}" x1="0" y1="0" x2="0" y2="1">`,
    '    <stop class="planchette-brass-light" offset="0"/>',
    '    <stop class="planchette-brass" offset="0.45"/>',
    '    <stop class="planchette-brass-dark" offset="1"/>',
    '  </linearGradient>',
    `  <linearGradient id="${id('pewter-h')}" x1="0" y1="0" x2="1" y2="0">`,
    '    <stop class="planchette-brass-dark" offset="0"/>',
    '    <stop class="planchette-brass-light" offset="0.42"/>',
    '    <stop class="planchette-brass" offset="1"/>',
    '  </linearGradient>',
    // The flame: white where it is hottest, low in the flame, amber toward the tip and the edges.
    `  <radialGradient id="${id('flame')}" cx="0.5" cy="0.8" r="0.85">`,
    '    <stop class="planchette-flame-hot" offset="0"/>',
    '    <stop class="planchette-flame-hot" offset="0.4"/>',
    '    <stop class="planchette-flame-mid" offset="0.62"/>',
    '    <stop class="planchette-flame-amber" offset="0.8"/>',
    '    <stop class="planchette-flame-edge" offset="1"/>',
    '  </radialGradient>',
    `  <radialGradient id="${id('halo-tight')}" cx="0.5" cy="0.5" r="0.5">`,
    '    <stop class="planchette-halo-tight" offset="0"/>',
    '    <stop class="planchette-halo-tight" offset="1" style="stop-opacity:0"/>',
    '  </radialGradient>',
    `  <radialGradient id="${id('halo-wide')}" cx="0.5" cy="0.5" r="0.5">`,
    '    <stop class="planchette-halo-wide" offset="0"/>',
    '    <stop class="planchette-halo-wide" offset="0.5" style="stop-opacity:0.05"/>',
    '    <stop class="planchette-halo-wide" offset="1" style="stop-opacity:0"/>',
    '  </radialGradient>',
    '</defs>',
    holder,
    wax,
    // The flame: two halos, the cool root at the wick, the flame itself and its white heart. All scale and lean together.
    '<g class="planchette-flame-group">',
    `  <ellipse cx="50" cy="29" rx="34" ry="41" fill="url(#${id('halo-wide')})"/>`,
    `  <ellipse cx="50" cy="30" rx="15" ry="23" fill="url(#${id('halo-tight')})"/>`,
    '  <ellipse class="planchette-flame-root" cx="50" cy="43.4" rx="4.6" ry="2.1"/>',
    `  <path d="M50.5 3.4 C54.4 13.4 59.6 22.4 59.2 32.4 C58.9 40.6 54.8 45.2 50 45.2 C45.2 45.2 41.1 40.6 40.8 32.4 C40.4 22.8 46.3 13.8 50.5 3.4 Z" fill="url(#${id('flame')})"/>`,
    '  <path class="planchette-flame-inner" d="M50 22.4 C52.6 27.8 54.6 31.8 54.2 36.2 C53.8 39.6 52 41.4 50 41.2 C48 41.4 46.2 39.6 45.8 36.2 C45.4 31.8 47.4 27.8 50 22.4 Z"/>',
    '</g>',
  ].join(''));
}

/**
 * The frost on the pane (CND-32): ferns of ice growing in from the frame, a veil behind them that is coldest at the rim and
 * the corners, and a sparkle between, all under one mask. The mask starts as a plain white rect — frost everywhere — and
 * the renderer blocks out the warm patches with setFrostMask, so the frost can never sit over a letter, a plate, the
 * Rest_Zone, a word on the glass or the notices.
 *
 * The ferns are drawn shapes, not noise. The first frost was a smooth veil with two noise layers whose alpha
 * was near zero, and it read as grime on the edges at any magnification. A fern cannot come out of a filter — nothing
 * branches in turbulence — so each one is a spine with pairs of leaflets (fernPath), and frostFerns() stands them along
 * the frame, the same way every time.
 */
export function frostLayer(): SVGSVGElement {
  const svg = svgNode('planchette-candle-frost', '0 0 160 100', [
    '<defs>',
    // The sparkle between the ferns: two scales of crystal noise, under the rim's falloff like the ferns.
    '  <filter id="pl-frost-coarse" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">',
    '    <feTurbulence type="fractalNoise" baseFrequency="0.14 0.2" numOctaves="3" seed="7"/>',
    '    <feColorMatrix type="matrix" values="0 0 0 0 0.91  0 0 0 0 0.95  0 0 0 0 0.99  0 0 0 1.3 -0.58"/>',
    '  </filter>',
    '  <filter id="pl-frost-fine" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">',
    '    <feTurbulence type="fractalNoise" baseFrequency="0.5 0.7" numOctaves="2" seed="23"/>',
    '    <feColorMatrix type="matrix" values="0 0 0 0 0.94  0 0 0 0 0.97  0 0 0 0 1  0 0 0 0.95 -0.45"/>',
    '  </filter>',
    // The patches' feather: each warm patch is blurred by one Board_Unit, so the frost melts outward from it instead of
    // stopping at a hard box. The filter covers the whole pane (its width follows the Board's, like all that spans it).
    '  <filter id="pl-frost-feather" filterUnits="userSpaceOnUse" x="0" y="0" width="160" height="100" data-frost-span="">',
    '    <feGaussianBlur stdDeviation="1"/>',
    '  </filter>',
    // The cold rim, as a mask: the four edges, then the corners over them. Each sits on its own rect, so a bounding-box
    // gradient lands where it was drawn for; setFrostMask sizes the rects to the Board's width. The stops are white, so a
    // gradient's opacity is the mask: dense at the frame, gone inward.
    rimGradient('top', 0, 0, 0, 1, 0.72),
    rimGradient('bottom', 0, 1, 0, 0, 0.6),
    rimGradient('left', 0, 0, 1, 0, 0.7),
    rimGradient('right', 1, 0, 0, 0, 0.7),
    cornerGradient('tl', 0, 0, 0.95),
    cornerGradient('tr', 1, 0, 0.95),
    cornerGradient('bl', 0, 1, 0.82),
    cornerGradient('br', 1, 1, 0.82),
    '  <mask id="pl-frost-rim">',
    '    <rect data-frost-edge="top" fill="url(#pl-frost-top)"/>',
    '    <rect data-frost-edge="bottom" fill="url(#pl-frost-bottom)"/>',
    '    <rect data-frost-edge="left" fill="url(#pl-frost-left)"/>',
    '    <rect data-frost-edge="right" fill="url(#pl-frost-right)"/>',
    '    <rect data-frost-edge="tl" fill="url(#pl-frost-tl)"/>',
    '    <rect data-frost-edge="tr" fill="url(#pl-frost-tr)"/>',
    '    <rect data-frost-edge="bl" fill="url(#pl-frost-bl)"/>',
    '    <rect data-frost-edge="br" fill="url(#pl-frost-br)"/>',
    '  </mask>',
    // The lace thins toward the middle of the pane, where the warm Targets are, and thickens out to the rim.
    '  <radialGradient id="pl-frost-falloff" cx="0.5" cy="0.5" r="0.5">',
    '    <stop offset="0.25" stop-color="#8c8c8c"/>',
    '    <stop offset="1" stop-color="#ffffff"/>',
    '  </radialGradient>',
    '  <mask id="pl-frost-thin">',
    '    <rect data-frost-span="" x="0" y="0" width="160" height="100" fill="url(#pl-frost-falloff)"/>',
    '  </mask>',
    // The three ferns, a unit long from the root: the stroke does not scale with the shape, so a line stays a line.
    ...FERN_PATHS.map((d, i) => `  <g id="pl-frost-fern-${i}"><path class="planchette-frost-fern" d="${d}" vector-effect="non-scaling-stroke"/></g>`),
    // The thaw the pointer's light makes (CND-50): a soft clear circle under the planchette's pool, softest at its edge.
    '  <radialGradient id="pl-frost-thaw" cx="0.5" cy="0.5" r="0.5">',
    '    <stop offset="0" stop-color="#000000"/>',
    '    <stop offset="0.62" stop-color="#000000" stop-opacity="0.9"/>',
    '    <stop offset="1" stop-color="#000000" stop-opacity="0"/>',
    '  </radialGradient>',
    '  <mask id="pl-frost-mask">',
    // The base: frost everywhere. setFrostMask only ever fills the patches, never touches the base.
    '    <rect data-frost-span="" x="0" y="0" width="160" height="100" fill="white"/>',
    '    <g data-frost-patches="" filter="url(#pl-frost-feather)"/>',
    '    <circle data-frost-thaw="" cx="0" cy="0" r="0" fill="url(#pl-frost-thaw)"/>',
    '  </mask>',
    '</defs>',
    '<g mask="url(#pl-frost-mask)">',
    '  <g mask="url(#pl-frost-rim)">',
    '    <rect data-frost-span="" x="0" y="0" width="160" height="100" class="planchette-frost-veil"/>',
    '    <g data-frost-ferns=""></g>',
    '    <g mask="url(#pl-frost-thin)">',
    '      <rect data-frost-span="" width="160" height="100" filter="url(#pl-frost-coarse)"/>',
    '      <rect data-frost-span="" width="160" height="100" filter="url(#pl-frost-fine)"/>',
    '    </g>',
    '  </g>',
    '</g>',
  ].join(''));
  svg.setAttribute('preserveAspectRatio', 'none');
  return svg;
}

/** Stands the ferns of one width in the layer: one <use> each, placed, turned, scaled and set at its own opacity. */
function fillFerns(svg: SVGSVGElement, widthUnits: number): void {
  const group = svg.querySelector('[data-frost-ferns]');
  if (group === null) return;
  while (group.firstChild !== null) group.removeChild(group.firstChild);
  for (const f of frostFerns(widthUnits)) {
    const use = document.createElementNS(SVG_NS, 'use');
    use.setAttribute('href', `#pl-frost-fern-${f.kind}`);
    use.setAttribute('transform', `translate(${f.x.toFixed(2)} ${f.y.toFixed(2)}) rotate(${f.angle.toFixed(1)}) scale(${f.scale.toFixed(2)})`);
    use.setAttribute('opacity', f.opacity.toFixed(2));
    group.appendChild(use);
  }
}

/**
 * Moves the thaw to where the pointer's light is (CND-50), in Board_Units; r 0 when there is no pointer. Only this one
 * circle is touched, per frame: the patches are rebuilt only when the screen changes (setFrostMask). The ferns never move
 * (CND-33): the thaw is a hole in the frost's mask, the way the warm patches are, and it closes again behind the pointer.
 * Pure DOM: the caller passes what frostThawFor computed.
 */
export function setFrostThaw(svg: SVGSVGElement, thaw: { readonly x: number; readonly y: number; readonly r: number } | null): void {
  const circle = svg.querySelector('[data-frost-thaw]');
  if (circle === null) return;
  circle.setAttribute('cx', (thaw?.x ?? 0).toFixed(2));
  circle.setAttribute('cy', (thaw?.y ?? 0).toFixed(2));
  circle.setAttribute('r', (thaw?.r ?? 0).toFixed(2));
}

/** One edge of the cold rim: a linear gradient from that edge (x1, y1) into the pane (x2, y2), in the rect's own units. */
function rimGradient(id: string, x1: number, y1: number, x2: number, y2: number, opacity: number): string {
  return [
    `  <linearGradient id="pl-frost-${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">`,
    `    <stop offset="0" class="planchette-frost-stop" stop-opacity="${opacity}"/>`,
    '    <stop offset="1" class="planchette-frost-stop" stop-opacity="0"/>',
    '  </linearGradient>',
  ].join('\n');
}

/** One corner of the cold rim: a radial gradient from the rect's corner, gone by 74% of the way to its far edges. */
function cornerGradient(id: string, cx: number, cy: number, opacity: number): string {
  return [
    `  <radialGradient id="pl-frost-${id}" cx="${cx}" cy="${cy}" r="0.5">`,
    `    <stop offset="0" class="planchette-frost-stop" stop-opacity="${opacity}"/>`,
    '    <stop offset="0.74" class="planchette-frost-stop" stop-opacity="0"/>',
    '  </radialGradient>',
  ].join('\n');
}

/**
 * Rebuilds the frost's mask from the warm patches (Board_Units, 1 unit = 1 viewBox unit). The viewBox is reset to the
 * Board's own width, so the blocks line up with the Targets at any aspect; everything that spans the pane follows it: the
 * mask's white base, the two crystal rects and the cold rim; the ferns are stood again when the width changes. Only the
 * patches are rebuilt otherwise. The base is never removed:
 * a mask holding nothing but black patches hides the whole frost (the defect this replaced, found in QA — every
 * pixel of frost was missing while the pure-rectangle tests stayed green; e2e/costume-frost.spec.ts looks at pixels).
 * Pure DOM: the caller passes what frostMaskBlocks computed, and this never reads the layout itself.
 */
export function setFrostMask(svg: SVGSVGElement, blocks: readonly { x: number; y: number; w: number; h: number }[], widthUnits: number): void {
  const W = widthUnits.toFixed(2);
  svg.setAttribute('viewBox', `0 0 ${W} 100`);
  // The ferns follow the width, so they are stood again only when it changes (the first call included).
  if (svg.dataset.frostWidth !== W) {
    svg.dataset.frostWidth = W;
    fillFerns(svg, widthUnits);
  }
  for (const node of svg.querySelectorAll('[data-frost-span]')) node.setAttribute('width', W);
  // The cold rim, in Board_Units. A corner rect spans twice the ellipse it was drawn for, so its bounding-box gradient
  // is that ellipse: 42% x 48% of the pane at the top corners, 36% x 42% at the bottom ones.
  const edge = (name: string, x: number, y: number, w: number, h: number): void => {
    const rect = svg.querySelector(`[data-frost-edge="${name}"]`);
    if (rect === null) return;
    rect.setAttribute('x', x.toFixed(2));
    rect.setAttribute('y', y.toFixed(2));
    rect.setAttribute('width', w.toFixed(2));
    rect.setAttribute('height', h.toFixed(2));
  };
  edge('top', 0, 0, widthUnits, 14);
  edge('bottom', 0, 92, widthUnits, 8);
  edge('left', 0, 0, 0.1 * widthUnits, 100);
  edge('right', 0.9 * widthUnits, 0, 0.1 * widthUnits, 100);
  edge('tl', 0, 0, 0.84 * widthUnits, 96);
  edge('tr', 0.16 * widthUnits, 0, 0.84 * widthUnits, 96);
  edge('bl', 0, 16, 0.72 * widthUnits, 84);
  edge('br', 0.28 * widthUnits, 16, 0.72 * widthUnits, 84);
  const patches = svg.querySelector('[data-frost-patches]');
  if (patches === null) return;
  while (patches.firstChild !== null) patches.removeChild(patches.firstChild);
  for (const b of blocks) {
    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('data-frost-patch', '');
    rect.setAttribute('x', b.x.toFixed(2));
    rect.setAttribute('y', b.y.toFixed(2));
    rect.setAttribute('width', b.w.toFixed(2));
    rect.setAttribute('height', b.h.toFixed(2));
    rect.setAttribute('fill', 'black');
    patches.appendChild(rect);
  }
}

/**
 * The backdrop: the layers under every Target and panel, in the order they are painted. The table first, then the
 * board's shadow and the board itself (its pane streaks, the light that falls on it, the inlaid line, the moon outside
 * and the room lamp in the glass, and the frost that stops where every Target shines through), then the two candles
 * standing on the sill.
 */
export function candlelightBackdrop(): HTMLElement {
  const backdrop = layer('planchette-candle-backdrop');
  const table = layer('planchette-candle-table');
  const board = layer('planchette-candle-slab');
  board.append(
    woodSvg(),
    layer('planchette-candle-sheen'),
    layer('planchette-candle-stars'),
    layer('planchette-candle-inlay'),
    moonSvg(),
    sunSvg(),
    frostLayer(),
  );
  backdrop.append(
    table,
    layer('planchette-candle-board-shadow'),
    board,
    candleSvg('left'),
    candleSvg('right'),
  );
  return backdrop;
}

/** The dark edge of the candlelight: one still inset shadow over the board, under the panels and the pointer. */
export function candlelightVignette(): HTMLElement {
  return layer('planchette-candle-vignette');
}

/** One caster of the planchette: a brass wheel with its pin. */
function caster(cx: number): string {
  return `<circle class="planchette-caster-wheel" cx="${cx}" cy="150" r="7"/>`
    + `<circle class="planchette-caster-pin" cx="${cx}" cy="150" r="2.2"/>`;
}

/**
 * The planchette of the Candlelight pointer: a heart-shaped piece of walnut on two casters, whose glass window is the
 * aiming point and a lens. The window's centre is the centre of the viewBox, (60, 80), and candlelight.css centres the
 * whole drawing on the pointer's position, which board.dom.ts sets in Board_Units; Ward's dot sits on the same point,
 * so no skin moves where the pointer aims.
 *
 * The glass magnifies what is under it: candlelight.css draws the lens with a slight dome and a bright rim, and
 * board.dom.ts sets --planchette-zoom on the Target being aimed at, so the letter under the glass is drawn larger.
 * The flame at the tip is the one part that changes with the charge: the renderer sets --planchette-charge on the
 * pointer to the charge of the Target being held, and the stylesheet scales the flame with it.
 */
export function planchetteSvg(): SVGSVGElement {
  return svgNode('planchette-planchette-shape', '0 0 120 160', [
    '<defs>',
    '  <linearGradient id="pl-brass" x1="0" y1="0" x2="1" y2="1">',
    '    <stop class="planchette-brass-light" offset="0"/>',
    '    <stop class="planchette-brass" offset="0.5"/>',
    '    <stop class="planchette-brass-dark" offset="1"/>',
    '  </linearGradient>',
    '  <linearGradient id="pl-walnut" x1="0" y1="0" x2="0.6" y2="1">',
    '    <stop class="planchette-walnut-light" offset="0"/>',
    '    <stop class="planchette-walnut" offset="0.55"/>',
    '    <stop class="planchette-walnut-dark" offset="1"/>',
    '  </linearGradient>',
    '  <linearGradient id="pl-flame" x1="0" y1="1" x2="0" y2="0">',
    '    <stop class="planchette-flame-core" offset="0"/>',
    '    <stop class="planchette-flame-mid" offset="0.42"/>',
    '    <stop class="planchette-flame-edge" offset="1"/>',
    '  </linearGradient>',
    '  <radialGradient id="pl-glass" cx="0.42" cy="0.38" r="0.7">',
    '    <stop class="planchette-glass-light" offset="0"/>',
    '    <stop class="planchette-glass-dark" offset="1"/>',
    '  </radialGradient>',
    '  <mask id="pl-lens-cut">',
    '    <rect width="120" height="160" fill="white"/>',
    '    <circle cx="60" cy="80" r="30" fill="black"/>',
    '  </mask>',
    '</defs>',
    // The casters, under the two lobes.
    caster(31),
    caster(89),
    // The body: the point forward, the notch at the back, the window cut out of the middle.
    '<path class="planchette-walnut-body" mask="url(#pl-lens-cut)"'
      + ' d="M60 10 C69 30 99 46 107 72 C114 96 103 124 82 129 C71 131 64 123 60 115'
      + ' C56 123 49 131 38 129 C17 124 6 96 13 72 C21 46 51 30 60 10 Z"/>',
    '<g class="planchette-body-grain" mask="url(#pl-lens-cut)">',
    '  <path d="M60 16 C48 40 28 54 22 75 C17 91 23 111 36 120"/>',
    '  <path d="M60 16 C72 40 92 54 98 75 C103 91 97 111 84 120"/>',
    '  <path d="M40 42 C31 59 26 73 26 90"/>',
    '  <path d="M80 42 C89 59 94 73 94 90"/>',
    '</g>',
    // The window: glass, its hairline, a glint on the glass, and the brass rim over the cut edge.
    '<circle class="planchette-glass" cx="60" cy="80" r="30.5"/>',
    '<circle class="planchette-glass-hair" cx="60" cy="80" r="27"/>',
    '<path class="planchette-glass-glint" d="M34.2 70.6 A27 27 0 0 1 50.4 54.4"/>',
    '<circle class="planchette-lens-rim" cx="60" cy="80" r="31.6"/>',
    // The flame at the tip: standing on the point forward, the aiming point under the glass. 30 units tall at full charge.
    '<g class="planchette-tip-flame">',
    '  <path class="planchette-planchette-flame" d="M60 8 C63 16 68 23 67.5 31 C67 36 63.5 39 60 38.5 C56.5 39 53 36 52.5 31 C52 23 57 16 60 8 Z"/>',
    '  <path class="planchette-planchette-flame planchette-flame-inner" d="M60 20 C61.6 25 64 28.5 63.6 32.5 C63.3 35 61.6 36.5 60 36.2 C58.4 36.5 56.7 35 56.4 32.5 C56 28.5 58.4 25 60 20 Z"/>',
    '</g>',
  ].join(''));
}
