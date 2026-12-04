// Checker for the three candidate board layouts of task 5.1 (.kiro/specs/1-first-slice/reviews/layout-candidates.md).
// Plain Node, no packages. Imports only src/board/text-fit.ts and src/copy/index.ts (Node 26 strips the types).
// Run from the workspace root:  node docs/experiments/layout-candidates-check.mjs
//
// PART 1  the shared frame: label fits, the top bar at the three viewports, and the slow-roll bands.
// PART 2  SPEAK, the MORE/BACK switch targets, and the Level 3 grids for Candidates A and B.
// PART 3  the two walls found while placing Part 2: the Spelling_Line's headroom, and the pause-reason
//         ceiling while an Alert also holds the bottom band.
//
// This is analysis-run-2 of task 5.1 (see reviews/layout-candidates.md's "Where this sits"). It extends
// analysis-run-1's script with the elements that run left unplaced, and the two points that run got wrong.

import * as tf from '../../src/board/text-fit.ts';
import * as copy from '../../src/copy/index.ts';

const P = tf.BORDERED_PADDING, BP = tf.BORDERLESS_PADDING;
const r2 = (n) => Math.round(n * 100) / 100;
const W0 = 160;
const R = (x, y, w, h) => ({ x, y, w, h });
const right = (r) => r.x + r.w, bottom = (r) => r.y + r.h;
const centre = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
const EPS = 1e-9;
const overlaps = (a, b) => a.x < right(b) - EPS && b.x < right(a) - EPS && a.y < bottom(b) - EPS && b.y < bottom(a) - EPS;
function gap(a, b) { if (overlaps(a, b)) return -1; const dx = Math.max(b.x - right(a), a.x - right(b), 0); const dy = Math.max(b.y - bottom(a), a.y - bottom(b), 0); return Math.max(dx, dy); }
const contains = (r, p) => p.x >= r.x - EPS && p.x <= right(r) + EPS && p.y >= r.y - EPS && p.y <= bottom(r) + EPS;
const fmt = (r) => `{${r2(r.x)}, ${r2(r.y)}, ${r2(r.w)}, ${r2(r.h)}}`;

const VIEWPORTS = [{ name: '1280x800', w: 1280, h: 800 }, { name: '1366x768', w: 1366, h: 768 }, { name: '1920x1080', w: 1920, h: 1080 }];
const unitsWide = (vp) => (vp.w / Math.min(vp.w, vp.h)) * 100;
const pxPerUnit = (vp) => Math.min(vp.w, vp.h) / 100;

// Text boxes (Board_Units, padding included).
const lineW = (s, cap) => tf.lineWidth(s, cap);
function textBox(lines, cap, pad) { return { w: Math.max(...lines.map((l) => lineW(l, cap))) + 2 * pad, h: tf.linesHeight(lines.length, cap) + 2 * pad }; }
const fitsBox = (rect, lines, cap, pad) => { const b = textBox(lines, cap, pad); return b.w <= rect.w + EPS && b.h <= rect.h + EPS; };
// Width of text drawn at a CSS px size, in px (the wider measured font, with the width margin).
function pxText(text, fontPx) { let widest = 0; for (const f of tf.MEASURED_FONTS) { let em = 0; for (const ch of text) em += f.advancePerEm[ch]; widest = Math.max(widest, em * fontPx); } return widest * tf.WIDTH_MARGIN; }

const log = [];
const say = (...a) => log.push(a.join(' '));

// =====================================================================================================
// The shared frame at W = 160. Centre-anchored rectangles shift by (W - 160) / 2; edge-anchored ones do not.
// =====================================================================================================
const FRAME = {
  call: R(2, 9, 44, 25), 'cant-breathe': R(114, 9, 44, 25),
  'confirm-call': R(48, 9, 48, 25), 'confirm-cant-breathe': R(48, 9, 64, 26),
  yes: R(39, 37, 25, 26), no: R(96, 37, 25, 26),
};
const REST = R(66, 37, 28, 26);
const REST_C = centre(REST);
const dist = (r) => { const c = centre(r); return Math.hypot(c.x - REST_C.x, c.y - REST_C.y); };

// Top bar (point 6). Nurse controls are sized in CSS px: label at 16 px, 12 px of padding per side, at least 44 x 44 px.
const CONTROL_FONT_PX = 16, CONTROL_PAD_PX = 12, CONTROL_MIN_PX = 44, CONTROL_LINE_PX = tf.LINE_HEIGHT * CONTROL_FONT_PX;
const TOP = {
  handle: { anchor: 'left', rect: R(0, 0, 9.2, 8.5), lines: ['Nurse', 'menu'] },
  hint: { anchor: 'centre', rect: R(9.7, 0.2, 35.2, 7.6), lines: tf.balancedLines(copy.VISITOR_HINT, 2), cap: 2 },
  clock: { anchor: 'centre', rect: R(45.4, 0.2, 88.3, 7.6), lines: ['Wednesday 30 September 23:59'], cap: 4 },
  banner: { anchor: 'centre', rect: R(134.2, 0.2, 16.8, 7.6), lines: tf.balancedLines(copy.DEMO_BANNER, 2), cap: 2 },
  plainLook: { anchor: 'right', rect: R(151.7, 0, 8.3, 8.5), lines: ['Plain', 'look'] },
};
function atW(rect, W, anchor = 'centre') {
  if (anchor === 'left') return { ...rect };
  if (anchor === 'right') return { ...rect, x: W - rect.w };
  return { ...rect, x: rect.x + (W - W0) / 2 };
}

// =====================================================================================================
// PART 1: the shared frame (unchanged from analysis-run-1; the top bar and the slow-roll bands below
// already answer points 5 and 6, which run-1's script computed but run-1's markdown never quoted right).
// =====================================================================================================
say('################ PART 1: shared frame ################');
say("CAN'T BREATHE 'CAN'T'/'BREATHE':", r2(tf.maxCapHeight(FRAME['cant-breathe'], ["CAN'T", 'BREATHE'], P)), '(floor 6)');
say('CALL one line holds:', r2(tf.maxCapHeight(FRAME.call, ['CALL'], P)), "(drawn no larger than CAN'T BREATHE)");
say('YES:', r2(tf.maxCapHeight(FRAME.yes, ['YES'], P)), 'NO:', r2(tf.maxCapHeight(FRAME.no, ['NO'], P)));
say('confirm YES, CALL:', r2(tf.maxCapHeight(FRAME['confirm-call'], ['YES, CALL'], P)), " / YES, CAN'T / BREATHE:", r2(tf.maxCapHeight(FRAME['confirm-cant-breathe'], ["YES, CAN'T", 'BREATHE'], P)));
say('REST word in the rest zone holds:', r2(tf.maxCapHeight(REST, [copy.REST_WORD], P)), 'vmin');

// --- Top bar at the three viewports (point 6: the Nurse_Handle, the clock, the hint, the banner, Plain look) ---
say('\n--- top bar (point 6) ---');
for (const vp of VIEWPORTS) {
  const W = unitsWide(vp), u = pxPerUnit(vp);
  const items = Object.entries(TOP).map(([id, t]) => ({ id, ...t, r: atW(t.rect, W, t.anchor) }));
  const problems = [];
  for (const it of items) {
    if (it.cap) {
      if (!fitsBox(it.r, it.lines, it.cap, BP)) problems.push(`${it.id} text ${r2(textBox(it.lines, it.cap, BP).w)}x${r2(textBox(it.lines, it.cap, BP).h)} > ${fmt(it.r)}`);
    } else {
      const needW = Math.max(...it.lines.map((l) => pxText(l, CONTROL_FONT_PX))) + 2 * CONTROL_PAD_PX;
      const needH = Math.max(CONTROL_MIN_PX, it.lines.length * CONTROL_LINE_PX + 8);
      const haveW = it.r.w * u, haveH = it.r.h * u;
      if (haveW + EPS < Math.max(needW, CONTROL_MIN_PX) || haveH + EPS < needH) problems.push(`${it.id} ${r2(haveW)}x${r2(haveH)}px < ${r2(Math.max(needW, CONTROL_MIN_PX))}x${r2(needH)}px`);
    }
    if (it.r.x < -EPS || right(it.r) > W + EPS || it.r.y < -EPS) problems.push(`${it.id} outside the board`);
    for (const [fid, fr] of Object.entries(FRAME)) { const g = gap(it.r, atW(fr, W)); if (g < 0.5 - EPS) problems.push(`${it.id} within ${r2(g)} of ${fid}`); }
  }
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) { const g = gap(items[i].r, items[j].r); if (g < 0.5 - EPS) problems.push(`${items[i].id}<->${items[j].id} gap ${r2(g)}`); }
  say(`top bar ${vp.name.padEnd(9)} W=${r2(W)}: ${problems.length ? 'FAIL ' + problems.join('; ') : 'PASS'} | ` + items.map((it) => `${it.id} ${fmt(it.r)}`).join(' '));
}
say(`  hint ${tf.balancedLines(copy.VISITOR_HINT, 2).join(' / ')} @2vmin needs ${r2(textBox(TOP.hint.lines, 2, BP).w)}x${r2(textBox(TOP.hint.lines, 2, BP).h)}; banner @2vmin ${r2(textBox(TOP.banner.lines, 2, BP).w)}x${r2(textBox(TOP.banner.lines, 2, BP).h)}; clock @4vmin ${r2(textBox(TOP.clock.lines, 4, BP).w)}x${r2(textBox(TOP.clock.lines, 4, BP).h)}`);
say(`  one-line 'Nurse menu' needs ${r2(pxText('Nurse menu', 16) + 24)}px = ${VIEWPORTS.map((vp) => r2((pxText('Nurse menu', 16) + 24) / pxPerUnit(vp))).join(' / ')} units; 'Nurse'/'menu' ${r2(pxText('Nurse', 16) + 24)}px; 'Plain'/'look' ${r2(pxText('Plain', 16) + 24)}px`);

// --- Slow rolls (point 5): coupling 0.6 deg yaw and 0.3 deg pitch per deg of roll (task 11.1) ---
say('\n--- slow-roll bands at 1280x800 (point 5) ---');
function rollPoint(rollDeg, W = W0) {
  const yaw = Math.max(-10, Math.min(10, 0.6 * rollDeg)), up = Math.max(-8, Math.min(8, 0.3 * rollDeg));
  return { x: W / 2 + (yaw / 10) * (W / 2), y: 50 - (up / 8) * 50 };
}
function rollBand(rect, sign, W = W0, maxDeg = 40) {
  // The roll angles (in 0.001 deg steps) at which the pointer sits inside rect; returns [first, last] runs.
  const runs = []; let start = null, prev = null;
  for (let i = 0; i <= maxDeg * 1000; i++) { const d = i / 1000; const inside = contains(rect, rollPoint(sign * d, W)); if (inside && start === null) start = d; if (!inside && start !== null) { runs.push([start, prev]); start = null; } prev = d; }
  if (start !== null) runs.push([start, prev]);
  return runs;
}
const edgeDeg = 10 / 0.6;  // the roll at which the pointer reaches the side edge of the Board (yaw clamps at 10 deg)
const bandText = (runs) => runs.map(([a, b]) => `${r2(a)}-${r2(b)}`).join(', ') || 'none';
function splitAt10(runs) { const below = [], above = []; for (const [a, b] of runs) { if (a < 10) below.push([a, Math.min(b, 9.999)]); if (b >= 10) above.push([Math.max(a, 10), b]); } return { below, above }; }
for (const [label, rect] of [['current {114, 4, 30, 28}', R(114, 4, 30, 28)], ['frame {114, 9, 44, 25}', FRAME['cant-breathe']]]) {
  const runs = rollBand(rect, +1);
  const { below, above } = splitAt10(runs);
  const span = runs.reduce((s, [a, b]) => s + (b - a), 0);
  say(`CAN'T BREATHE ${label}: right roll on it ${bandText(runs)} deg | below 10 deg: ${bandText(below)} | 10 deg to the edge (${r2(edgeDeg)}): ${bandText(above)} | a ramp slower than ${r2(span / 1.5)} deg/s selects it on the way through at a 1500 ms dwell`);
}
for (const [label, rect] of [['YES current {35, 36, 29, 28}', R(35, 36, 29, 28)], ['YES frame {39, 37, 25, 26}', FRAME.yes]]) say(`${label}: left roll on it ${bandText(rollBand(rect, -1))} deg`);
for (const [label, rect] of [['NO current {96, 36, 29, 28}', R(96, 36, 29, 28)], ['NO frame {96, 37, 25, 26}', FRAME.no]]) say(`${label}: right roll on it ${bandText(rollBand(rect, +1))} deg`);
for (const W of [177.86]) { const cb = atW(FRAME['cant-breathe'], W); const runs = rollBand(cb, +1, W); const { below, above } = splitAt10(runs); say(`CAN'T BREATHE frame at W=${W}: ${bandText(runs)} | below 10: ${bandText(below)} | 10 to edge: ${bandText(above)}`); }
for (const roll of [15, 10, -15]) { const p = rollPoint(roll); say(`  roll ${roll}: pointer (${r2(p.x)}, ${r2(p.y)})`); }

// =====================================================================================================
// PART 2a: SPEAK (point 1). One rectangle, shared by every candidate: above the Rest_Zone (SAF-7, 1.6),
// clear of the top bar and of CALL, CAN'T BREATHE, YES and NO. It sits in the top-centre band, the one
// place in the top band that is not CALL or CAN'T BREATHE, so -- like a top-centre need or letter -- it is
// hidden while a Confirm_Target is shown over it (1.11, 10.10), exactly as every other top-centre element
// in this document already is.
// =====================================================================================================
say('\n################ PART 2a: SPEAK ################');
const SPEAK_RECT = R(62, 9, 36, 18);
{
  const cap = r2(tf.maxCapHeight(SPEAK_RECT, ['SPEAK'], P));
  const checks = {
    gapCall: gap(SPEAK_RECT, FRAME.call), gapCant: gap(SPEAK_RECT, FRAME['cant-breathe']),
    gapYes: gap(SPEAK_RECT, FRAME.yes), gapNo: gap(SPEAK_RECT, FRAME.no), gapRest: gap(SPEAK_RECT, REST),
  };
  const worst = Math.min(...Object.values(checks));
  const inside = SPEAK_RECT.x >= 0 && right(SPEAK_RECT) <= 160 && SPEAK_RECT.y >= 0 && bottom(SPEAK_RECT) <= 100;
  const pass = cap >= 6 && worst >= 2 - EPS && inside;
  say(`SPEAK ${fmt(SPEAK_RECT)}: cap=${cap}vmin (floors: A/B 5, C 6) inside=${inside} worstGap=${r2(worst)} (floor 2) -> ${pass ? 'PASS for every candidate' : 'FAIL'}`);
  say(`  ${Object.entries(checks).map(([k, v]) => `${k}=${r2(v)}`).join(' ')}`);
  say('  Overlaps confirm-call and confirm-cant-breathe footprints: hidden while either is shown (1.11, 10.10), same as a top-centre need or letter.');
}

// =====================================================================================================
// PART 2b: MORE and BACK (point 2). One rectangle per switch target, shared across every page it is
// shown on (LAY-1). No Usage_Tier: like the Confirm_Targets and the Urgent_Targets, MORE and BACK are
// navigation controls, not items from clinical-context.md's needs list, so the frequency ranking in 1.9
// does not rank them against the needs; they are placed in the slot farthest from the Rest_Zone that is
// free on every page, which satisfies 1.9 trivially (farthest is never "farther than a less-used tier"
// in the wrong direction) without having to invent a tier for them.
// =====================================================================================================
say('\n################ PART 2b: MORE / BACK ################');

const A_PAGE1 = {
  suction: R(48, 9, 34.75, 15), pain: R(84.75, 9, 20.48, 15), 'mouth-dry': R(0, 37, 30.34, 19.42),
  'move-me': R(123, 37, 24.02, 19.42), 'too-cold': R(0, 63, 22.99, 19.42), 'too-hot': R(132.12, 63, 18.28, 19.42),
};
const A_PAGE2 = {
  toilet: R(48, 9, 28.08, 15), lights: R(79, 9, 28.87, 15), glasses: R(0, 37, 36.71, 15),
  'hearing-aid': R(123, 37, 35.53, 19.42), noise: R(0, 63, 24.95, 15), 'the-tube': R(132.12, 63, 22.2, 19.42),
};
const A_STRIP = R(29.88, 70.72, 100.24, 29.28);

const B_PAGE1 = {
  'mouth-dry': R(48, 9, 42.36, 15), pain: R(92.36, 9, 18.74, 15), suction: R(4, 36, 31.57, 15),
  'move-me': R(123, 36, 33.38, 15), 'too-cold': R(0, 53, 36.51, 15), lights: R(133.72, 53, 26.28, 15),
  'too-hot': R(0, 72, 16.76, 17.78), toilet: R(132.12, 72, 25.57, 15),
};
const B_PAGE2 = {
  glasses: R(48, 9, 36.71, 15), 'hearing-aid': R(0, 37, 35.53, 19.42), noise: R(123, 37, 24.95, 15),
  'the-tube': R(132.12, 63, 22.2, 19.42),
};
const B_STRIP_STEADY = R(48.11, 80.58, 63.78, 19.42);

const C_PAGE1 = { suction: R(48, 9, 41.1, 15), 'mouth-dry': R(0, 37, 35.81, 22.71), 'move-me': R(123, 37, 28.22, 22.71), pain: R(0, 63, 23.98, 15) };
const C_PAGE2 = { glasses: R(48, 9, 43.46, 15), lights: R(0, 37, 34.04, 15), toilet: R(123, 37, 33.1, 15), 'too-hot': R(0, 63, 21.34, 22.71) };
const C_PAGE3 = { 'hearing-aid': R(48, 9, 42.04, 22.71), noise: R(0, 37, 29.34, 15), 'the-tube': R(123, 37, 26.05, 22.71), 'too-cold': R(0, 63, 26.98, 22.71) };

function checkSwitch(candidate, id, rect, pagesToCheck, extras, floorCap) {
  const cap = r2(tf.maxCapHeight(rect, [id], P));
  const inside = rect.x >= 0 && right(rect) <= 160 && rect.y >= 0 && bottom(rect) <= 100;
  const allOthers = { ...Object.assign({}, ...pagesToCheck), ...extras };
  let worst = Infinity;
  const perId = [];
  for (const [k, r] of Object.entries(allOthers)) { const g = gap(rect, r); worst = Math.min(worst, g); perId.push(`${k}=${r2(g)}`); }
  const pass = cap >= floorCap && worst >= 2 - EPS && inside;
  say(`${candidate} ${id} ${fmt(rect)}: cap=${cap}vmin (floor ${floorCap}) inside=${inside} worstGap=${r2(worst)} (floor 2) -> ${pass ? 'PASS' : 'FAIL'}`);
  say(`  vs every other-page need and the strip: ${perId.join(' ')}`);
  return pass;
}

say('\n-- Candidate A: row 3 of each side column, beyond both pages\' 2 used rows --');
const A_MORE = R(0, 85, 27, 15), A_BACK = R(132.12, 85, 27.88, 15);
checkSwitch('A', 'MORE', A_MORE, [A_PAGE1, A_PAGE2], { strip: A_STRIP, rest: REST, yes: FRAME.yes, no: FRAME.no }, 5);
checkSwitch('A', 'BACK', A_BACK, [A_PAGE1, A_PAGE2], { strip: A_STRIP, rest: REST, yes: FRAME.yes, no: FRAME.no }, 5);
say(`  A MORE<->BACK gap: ${r2(gap(A_MORE, A_BACK))}`);

say('\n-- Candidate B: both switches stacked in the left corridor beside TOO HOT (page 1 already uses all 8 need slots; this corridor is free on both pages without moving a need) --');
const B_MORE = R(18.76, 70, 27, 14), B_BACK = R(18.76, 86, 27, 14);
checkSwitch('B', 'MORE', B_MORE, [B_PAGE1, B_PAGE2], { strip: B_STRIP_STEADY, rest: REST, yes: FRAME.yes, no: FRAME.no }, 4.5);
checkSwitch('B', 'BACK', B_BACK, [B_PAGE1, B_PAGE2], { strip: B_STRIP_STEADY, rest: REST, yes: FRAME.yes, no: FRAME.no }, 4.5);
say(`  B MORE<->BACK gap: ${r2(gap(B_MORE, B_BACK))}`);

say('\n-- Candidate C: the same row-3 slot as A, one row lower (its pages are sparser, but need the extra 3 units because C\'s needs run taller at 6vmin) --');
const C_MORE = R(0, 88, 27, 12), C_BACK = R(132.12, 88, 27.88, 12);
checkSwitch('C', 'MORE', C_MORE, [C_PAGE1, C_PAGE2, C_PAGE3], { rest: REST, yes: FRAME.yes, no: FRAME.no }, 6);
checkSwitch('C', 'BACK', C_BACK, [C_PAGE1, C_PAGE2, C_PAGE3], { rest: REST, yes: FRAME.yes, no: FRAME.no }, 6);
say('  (C floor is its own 6vmin need size; both switches fall short of it -- see the report.)');

// =====================================================================================================
// PART 2c: the Level 3 grids for Candidates A and B (point 3). A shelf packer places SPEAK, SPACE, DELETE
// (the three widest items) first, in the wide top-centre band, then A-Z fill the remaining top-centre
// row and the two side columns in reading order. Candidate C stays unplaced (see the report).
// =====================================================================================================
say('\n################ PART 2c: Level 3 grids (A and B) ################');
const GAP = 2;
function packTiles(regions, items) {
  const placed = [];
  let idx = 0;
  for (const rgn of regions) {
    let y = rgn.y0;
    while (idx < items.length && y < rgn.y1 - 1e-9) {
      let x = rgn.x0, rowH = 0, rowItems = [], probe = idx;
      while (probe < items.length) {
        const it = items[probe];
        const nextX = x + it.w;
        if (nextX > rgn.x1 + 1e-9) break;
        rowItems.push({ ...it, x });
        x = nextX + GAP;
        rowH = Math.max(rowH, it.h);
        probe++;
      }
      if (rowItems.length === 0 || y + rowH > rgn.y1 + 1e-9) break;
      for (const it of rowItems) placed.push({ ...it, y });
      idx += rowItems.length;
      y += rowH + GAP;
    }
  }
  return { placed, remaining: items.slice(idx) };
}
// Req 3.3: every Level 3 tile's smaller side is at least 9% of the Shorter_Side, even a narrow letter
// (I, J, L...) whose text alone would need less. The 9-unit floor is applied to width as well as height.
const LEVEL3_MIN_SIDE = 9;
function level3Items(cap) {
  const labels = ['SPEAK', 'SPACE', 'DELETE', ...copy.LETTER_TARGET_IDS.map((id) => copy.LABELS[id])];
  return labels.map((label) => ({
    label,
    w: r2(Math.max(LEVEL3_MIN_SIDE, tf.lineWidth(label, cap) + 2 * P)),
    h: r2(Math.max(LEVEL3_MIN_SIDE, tf.linesHeight(1, cap) + 2 * P)),
  }));
}
function level3Regions(stripTop, stripLeft, stripRight) {
  return {
    topCentre: { x0: 48, y0: 9, x1: 112, y1: 35 },
    leftUpper: { x0: 0, y0: 36, x1: 37, y1: stripTop - GAP },
    rightUpper: { x0: 123, y0: 36, x1: 160, y1: stripTop - GAP },
    leftCorner: { x0: 0, y0: stripTop, x1: stripLeft - GAP, y1: 98 },
    rightCorner: { x0: stripRight + GAP, y0: stripTop, x1: 160, y1: 98 },
  };
}
function checkGapsAmong(placed) {
  let worst = Infinity;
  for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) {
    const a = R(placed[i].x, placed[i].y, placed[i].w, placed[i].h), b = R(placed[j].x, placed[j].y, placed[j].w, placed[j].h);
    const g = gap(a, b);
    if (g < worst) worst = g;
  }
  return worst;
}
function checkGapsToFrame(placed) {
  let worst = Infinity;
  for (const p of placed) {
    const r = R(p.x, p.y, p.w, p.h);
    for (const fr of [FRAME.call, FRAME['cant-breathe'], FRAME.yes, FRAME.no, REST]) worst = Math.min(worst, gap(r, fr));
  }
  return worst;
}
for (const [label, stripTop, stripLeft, stripRight] of [['Candidate A', 70.72, 29.88, 130.12], ['Candidate B (steady)', 80.58, 48.11, 111.89]]) {
  const cap = 5;
  const items = level3Items(cap);
  const regions = level3Regions(stripTop, stripLeft, stripRight);
  const { placed, remaining } = packTiles(Object.values(regions), items);
  const minTile = Math.min(...placed.map((p) => Math.min(p.w, p.h)));
  const gapsOk = checkGapsAmong(placed) >= 2 - EPS && checkGapsToFrame(placed) >= 2 - EPS;
  const pass = remaining.length === 0 && minTile >= 9 - EPS && gapsOk;
  say(`${label} @ ${cap}vmin: placed ${placed.length}/${items.length} (SPEAK, A-Z, SPACE, DELETE), min tile side ${r2(minTile)} (floor 9), gaps ok: ${gapsOk} -> ${pass ? 'PASS' : 'FAIL'}`);
  say('  ' + placed.map((p) => `${p.label}{${p.x},${p.y},${p.w},${p.h}}`).join(' '));
}

// =====================================================================================================
// PART 3: the two walls found while placing Part 2.
// =====================================================================================================
say('\n################ PART 3: two new walls ################');

// ---- 3a. The Spelling_Line's real headroom between YES/NO (bottom 63) and the Message_Strip's top ----
// (found while placing the Level 3 grid, point 3; it bears on the comparison table, point 9).
say('\n-- 3a. Spelling_Line headroom between y63 (YES/NO) and the Message_Strip --');
for (const [label, stripTop] of [["A and C (strip stays 8vmin on L3, top 70.72)", 70.72], ['B steady (strip 5vmin on L3, top 80.58)', 80.58], ['B swelled for 8s after a selection (strip 8vmin, top 70.72)', 70.72]]) {
  const gapUnits = r2(stripTop - 63);
  const capBorderless = r2((gapUnits - 2 * BP) / tf.LINE_PITCH_PER_CAP);
  const pass = capBorderless >= 5 - EPS;
  say(`${label}: y63 to strip top = ${gapUnits} units -> Spelling_Line cap <= ${capBorderless}vmin (floor 5, Req 14.8) -> ${pass ? 'PASS' : 'FAIL'}`);
}

// ---- 3b. The pause-reason ceiling while an Alert also holds the bottom band (point 4) ----
say('\n-- 3b. Pause reason sharing the top-centre band while an Alert holds the bottom band --');
const TOP_CENTRE_BAND = R(48, 9, 64, 26);
const allReasons = [...Object.values(copy.PAUSE_MESSAGES).map((m) => m.reason), copy.pausedForCareMessage('03:22').reason];
let worstReasonCap = Infinity, worstReasonText = '';
for (const reason of allReasons) {
  const fit = tf.maxWrappedCapHeight(TOP_CENTRE_BAND, reason, 2, P);
  say(`"${reason}" in {48,9,64,26}, up to 2 lines: cap=${r2(fit.cap)} lines=${JSON.stringify(fit.lines)} (floor 8, Req 8.6/22.2)`);
  if (fit.cap < worstReasonCap) { worstReasonCap = fit.cap; worstReasonText = reason; }
}
say(`Worst case: "${worstReasonText}" at ${r2(worstReasonCap)}vmin -> ${worstReasonCap >= 8 - EPS ? 'PASS' : 'FAIL, below the 8vmin floor, for every candidate (the shared frame)'}`);
const BOTTOM_BAND = R(0, 64, 160, 36);
say(`For comparison, alone in the full bottom band {0,64,160,36} (no Alert up): cap=${r2(tf.maxWrappedCapHeight(BOTTOM_BAND, 'Head tilted to one side.', 2, P).cap)}vmin`);

console.log(log.join('\n'));
