// The frost's ferns (spec candlelight-costume, CND-32): where each fern of ice stands on the Breathing Window's frame.
//
// Pure: geometry and a fixed-seed layout, no DOM. src/skins/candlelight.dom.ts draws them. A fern cannot come out of a
// filter — nothing branches in turbulence — so each one is a spine with pairs of leaflets, and the first frost, a smooth
// veil with two noise layers whose alpha was near zero, read as grime on the edges (found in QA).

/** One fern's drawing: a spine a unit long along +x from the root, with pairs of leaflets that lean toward the tip and
 * shorten along it. Pure geometry in the fern's own units; the stylesheet gives it its stroke. */
function fernPath(leaflets: number, spread: number, lean: number): string {
  const f = (n: number): string => n.toFixed(3);
  let d = 'M0 0 L1 0';
  for (let i = 0; i < leaflets; i += 1) {
    const t = 0.08 + (0.8 * i) / (leaflets - 1);
    const len = spread * (1 - t) ** 0.7;
    for (const side of [1, -1]) {
      d += ` M${f(t)} 0 Q${f(t + lean * len * 0.3)} ${f(side * len * 0.6)} ${f(t + lean * len)} ${f(side * len)}`;
    }
  }
  return d;
}

/** The three ferns the layer instances: a full one, a sparse one that leans hard, and a fine one. */
export const FERN_PATHS: readonly string[] = [fernPath(7, 0.3, 0.55), fernPath(5, 0.24, 0.7), fernPath(9, 0.2, 0.4)];

/** Where one fern stands: its root on the frame, its angle in degrees from +x toward +y, its length in Board_Units. */
export type FrostFern = {
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  readonly scale: number;
  readonly kind: 0 | 1 | 2;
  readonly opacity: number;
};

/** The width, in Board_Units, the ferns were sized for (a 4:3 board). */
const FERN_REFERENCE_WIDTH = 160;

/**
 * The ferns along the frame of a board `widthUnits` wide: every one grows in from an edge or out of a corner, never from
 * the middle of the pane. Deterministic — a fixed seed, so the same width always gives the same ferns: the layer can be
 * rebuilt without a flicker, and a pixel check means the same thing from run to run. Pure.
 */
export function frostFerns(widthUnits: number): FrostFern[] {
  let seed = 0x5eed2026;
  const rnd = (): number => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const ferns: FrostFern[] = [];
  // A narrower board gets proportionally smaller ferns, down to 60% of the reference; a wider one keeps the reference.
  const k = Math.max(0.6, Math.min(1, widthUnits / FERN_REFERENCE_WIDTH));
  const put = (x: number, y: number, base: number, spread: number, lo: number, hi: number): void => {
    ferns.push({
      x, y,
      angle: base + (rnd() * 2 - 1) * spread,
      scale: lo + rnd() * (hi - lo),
      kind: Math.floor(rnd() * 3) as 0 | 1 | 2,
      opacity: 0.55 + rnd() * 0.4,
    });
  };
  const W = widthUnits;
  // The side edges, all the way down. The top edge and the bottom one: the bottom band is the shallower.
  for (let y = 1.5; y < 99; y += 2.2) { put(-0.3, y, 0, 14, 6 * k, 13 * k); put(W + 0.3, y, 180, 14, 6 * k, 13 * k); }
  for (let x = 3; x < W - 3; x += 3.2) { put(x, -0.3, 90, 12, 4 * k, 9 * k); put(x, 100.3, -90, 12, 3 * k, 6.5 * k); }
  // The corners, where glass is coldest: a fan from each, sweeping from one edge to the other.
  const corner = (x: number, y: number, from: number, to: number, count: number): void => {
    for (let i = 0; i < count; i += 1) put(x, y, from + ((to - from) * (i + 0.5)) / count, 4, 8 * k, 16 * k);
  };
  // Each fan stays inside its corner's own quadrant, so no fern points back out of the pane.
  corner(-0.3, -0.3, 14, 82, 11);
  corner(W + 0.3, -0.3, 98, 166, 11);
  corner(-0.3, 100.3, -82, -14, 12);
  corner(W + 0.3, 100.3, -166, -98, 12);
  return ferns;
}

