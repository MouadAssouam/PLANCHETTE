// The board renderer (tasks 14.2 and 14.3; Requirements 1.3, 1.10, 3.7, 3.8, 4.1 to 4.5, 7.8, 7.9, 7.11, 7.12,
// 8.6, 8.8, 8.9, 11.1, 11.2, 13.9, 13.14, 13.15, 14.8, 16.11, 16.12, 17, 21.2, 21.3, 22.2 to 22.5).
//
// It draws the screen model (board/model.ts) into the DOM and owns the browser-only pieces of the board: the frame
// loop, the visibility and resize listeners, and the first click or key press, which unlocks sound and speech and
// selects nothing (21.3; mouse mode selects by dwell only, 5.11). main.ts stays wiring only: it feeds the model in and
// receives actions out.
//
// Rules this file carries:
// - Every Target renders with data-target="<id>" (structure.md); nurse controls never do (17.6, ALR-3). The word "REST" is a plain text node with no data-target (7.12).
// - The Charge_Ring is an SVG arc, no numbers (7.8, 22.5). The selected cue is a thick outline plus the cue lines
//   (7.9, 22.5). "YES, CAN'T BREATHE" draws on its fixed two lines and is never shrunk or shortened (10.3).
// - Every screen change fades over --skin-fade-ms, at least 300 ms (22.4); the strip eases between its two sizes.
// - The skin's colours arrive as custom properties from src/skins/tokens.ts; the renderer writes them on the root
//   and switches data-skin, so the stylesheets never move a Target (16.2, 16.12).
// - The Narrow_Screen view shows the pause message in place of the Targets (3.8); the model has already emptied the
//   target list, the renderer only hides the target layer.
// - The chime state is data-chime on the board root ("playing" or "stopped"), for the end-to-end test.

import {
  ASK_FORM_COPY,
  CAMERA_CONTROLS,
  TRY_IT,
  CAMERA_EXPLANATION,
  CLINICAL_CONTROLS,
  HANDOVER_EMPTY_LINE,
  HANDOVER_HEADER,
  LANGUAGE_BUTTON_LABELS,
  LANGUAGE_CODES,
  NIGHT_CONTROLS,
  type AskPresetId,
  type DrawerTabId,
  type LanguageCode,
  type OrientationPlaceId,
} from '../copy/index.ts';
import { ASK_CHOICE_MAX_CHARS, ASK_QUESTION_MAX_CHARS, askQuestionWarning } from '../ask/ask.ts';
import { requestSuggestions } from '../api/suggest.ts';
import type { HandoverReport } from '../log/log.ts';
import type { CalibrationArrow } from './model.ts';
import { cssCustomProperties, SKINS } from '../skins/tokens.ts';
import { fittedBoard, restZone } from './layout.ts';
import type { SkinName } from '../skins/tokens.ts';
import { candlelightBackdrop, candlelightVignette, planchetteSvg, setFrostMask, setFrostThaw } from '../skins/candlelight.dom.ts';
import { balancedLines } from './text-fit.ts';
import { REFERENCE_WIDTH_UNITS } from './layout.ts';
import { frostPatchesFor, frostSignature, frostThawFor } from './costume.ts';
import { planchetteFade } from './planchette.ts';
import type { Rect } from '../selection/types.ts';
import type { ScreenModel, TargetView } from './model.ts';

/** What one nurse control or drawer interaction asks main.ts to do. Keys come from the model's NurseControl. */
export type NurseAction =
  | { readonly kind: 'drawer-toggle' }
  /** Closes the drawer, and only closes it: the Close control, Escape, a click on the board outside it. */
  | { readonly kind: 'drawer-close' }
  | { readonly kind: 'drawer-tab'; readonly tab: DrawerTabId }
  | { readonly kind: 'level'; readonly level: 1 | 2 | 3 }
  | { readonly kind: 'mouse-mode' }
  | { readonly kind: 'demo-pointer'; readonly profile: string }
  | { readonly kind: 'pause-for-care' }
  | { readonly kind: 'resume' }
  | { readonly kind: 'acknowledge' }
  | { readonly kind: 'test-sound' }
  | { readonly kind: 'clear-notice'; readonly index: number }
  // The camera and calibration (spec camera-calibration; Requirements 2, 4, 6, 7, 15).
  | { readonly kind: 'start-camera' }
  | { readonly kind: 'demo-camera' }      // a Start camera outside the drawer: it takes the pointer's place (CND-41)
  | { readonly kind: 'stop-camera' }
  | { readonly kind: 'choose-camera' }
  | { readonly kind: 'camera-device'; readonly deviceId: string }
  | { readonly kind: 'adjust-camera' }
  | { readonly kind: 'calibrate' }
  | { readonly kind: 'skip-calibration' }
  | { readonly kind: 'recalibrate' }
  | { readonly kind: 'stop-calibration' }
  | { readonly kind: 'continue-calibration' }
  | { readonly kind: 'repeat-step' }
  | { readonly kind: 'go-on' }
  // Spec 3 clinical flows (pain-ask-orientation-log; Requirements 1 to 6).
  | { readonly kind: 'pain-recheck' }
  | { readonly kind: 'close-pain' }
  | { readonly kind: 'show-orientation' }
  | { readonly kind: 'close-orientation' }
  | { readonly kind: 'orientation-place'; readonly place: OrientationPlaceId }
  | { readonly kind: 'ask-preset'; readonly presetId: AskPresetId }
  | { readonly kind: 'ask-custom'; readonly question: string; readonly choices: readonly string[] }
  | { readonly kind: 'close-ask' }
  | { readonly kind: 'print-handover' }
  | { readonly kind: 'clear-log' }
  // Spec 4 (night-language-ai-offline; Requirements 1 to 6).
  | { readonly kind: 'night-mode' }
  | { readonly kind: 'wake-board' }
  | { readonly kind: 'keep-awake' }
  | { readonly kind: 'language'; readonly lang: LanguageCode }
  | { readonly kind: 'translate-spelled' };

export type BoardDomOptions = {
  /** The element the board renders into; its children are replaced. */
  readonly host: HTMLElement;
  /** Called on every animation frame with the frame's timestamp in ms. */
  readonly onFrame: (tMs: number) => void;
  /** Called when the tab becomes hidden or visible again. */
  readonly onVisibility: (visible: boolean) => void;
  /** Called when the window is resized, with the board's size in CSS px. */
  readonly onResize: (widthPx: number, heightPx: number) => void;
  /** Called once on the first click or key press anywhere, to unlock sound and speech (21.2). */
  readonly onUnlock: () => void;
  /** Called for every nurse control the user activates. */
  readonly onNurseAction: (action: NurseAction) => void;
};

export type BoardDom = {
  readonly root: HTMLElement;
  /**
   * The slot the live preview's video element goes into (camera-calibration 6.1): main.ts appends the camera
   * adapter's video once; the renderer places the slot with the preview's rectangle and shows it by the model.
   */
  readonly previewVideoSlot: HTMLElement;
  /**
   * The slot the demo mirror's frame goes into (spec candlelight-costume, CND-19): main.ts mounts the lazy module's mirror
   * here once; the renderer places the slot with the mirror's rectangle and shows it only while the model says it may.
   */
  readonly mirrorSlot: HTMLElement;
  /** Draws one screen model. Positions come from the model's rectangles in Board_Units. */
  render(model: ScreenModel, pointer?: { readonly x: number; readonly y: number } | null): void;
  /** The chime state for the end-to-end test: "playing" or "stopped" on the root's data-chime. */
  setChimeState(state: 'playing' | 'stopped'): void;
  /** Populates the @media print handover sheet with non-demo entries and invokes window.print() (SAF-10, Req 5). */
  printHandover(report: HandoverReport, printedAtText: string, invokePrint?: boolean): void;
  /** Stops the frame loop and removes every listener. */
  stop(): void;
};

/** The page's query string, for the address switches (Requirement 25). The one place that reads window.location. */
export function currentQueryString(): string {
  return typeof window === 'undefined' ? '' : window.location.search;
}

/**
 * The Board's size in CSS px, for the Board width in Board_Units (Requirement 3.6): the window, or the 16:10 box fitted in a
 * window narrower than that (layout.ts fittedBoard).
 */
export function windowSize(): { readonly widthPx: number; readonly heightPx: number } {
  if (typeof window === 'undefined') return { widthPx: 1280, heightPx: 800 };
  const fit = fittedBoard(window.innerWidth, window.innerHeight);
  return { widthPx: fit.width, heightPx: fit.height };
}

/**
 * Stands the Board in the window: its box, and --vmin, the board unit every size in the stylesheets is written in (1% of the
 * Board's shorter side, its height). In a window as wide as the table needs that is the window and its own 1vmin, as before.
 */
function fitBoardInWindow(root: HTMLElement): { readonly widthPx: number; readonly heightPx: number } {
  const fit = fittedBoard(window.innerWidth, window.innerHeight);
  const whole = fit.top === 0 && fit.left === 0 && fit.width === window.innerWidth && fit.height === window.innerHeight;
  root.style.left = whole ? '' : `${fit.left}px`;
  root.style.top = whole ? '' : `${fit.top}px`;
  root.style.width = whole ? '' : `${fit.width}px`;
  root.style.height = whole ? '' : `${fit.height}px`;
  root.style.right = whole ? '' : 'auto';
  root.style.bottom = whole ? '' : 'auto';
  root.dataset.letterboxed = String(!whole);
  document.documentElement.style.setProperty('--vmin', `${Math.min(fit.width, fit.height) / 100}px`);
  return { widthPx: fit.width, heightPx: fit.height };
}

/** The class prefix every element this renderer creates carries. */
const CLASS_PREFIX = 'planchette-';
/** How far under the word REST's anchor, in board units, its Re_Arm line starts: the word is 5 units high and centred
 * on the anchor, so the line starts just under it, inside the Rest_Zone (9.6). */
const REST_LINE_BELOW_UNITS = 4;

function el(tag: string, className: string): HTMLElement {
  const node = document.createElement(tag);
  // Every class in the string is prefixed, so multi-class helpers like 'line clock' resolve to the
  // stylesheet's rules (.planchette-line and .planchette-clock both apply).
  node.className = className
    .split(' ')
    .filter((name) => name.length > 0)
    .map((name) => CLASS_PREFIX + name)
    .join(' ');
  return node;
}

/** Positions a box in percentages from a rectangle in Board_Units (x in [0, W], y in [0, 100]). */
function place(node: HTMLElement, rect: { readonly x: number; readonly y: number; readonly w: number; readonly h: number }, widthUnits: number): void {
  node.style.left = `${(rect.x / widthUnits) * 100}%`;
  node.style.top = `${(rect.y / 100) * 100}%`;
  node.style.width = `${(rect.w / widthUnits) * 100}%`;
  node.style.height = `${(rect.h / 100) * 100}%`;
}

/** The arrow of a calibration direction step (7.1): the patient's own sides, one stroke each. */
const ARROW_PATHS: Readonly<Record<CalibrationArrow, string>> = {
  right: 'M1.5 5 H8 M5 2 L8 5 L5 8',
  left: 'M8.5 5 H2 M5 2 L2 5 L5 8',
  up: 'M5 8.5 V2 M2 5 L5 2 L8 5',
  down: 'M5 1.5 V8 M2 5 L5 8 L8 5',
};

/** The calibration arrow as a small SVG, rebuilt only when the direction changes. */
function arrowSvg(): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', `${CLASS_PREFIX}calibration-arrow`);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('viewBox', '0 0 10 10');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', ARROW_PATHS.right);
  svg.appendChild(path);
  return svg;
}

/**
 * The SVG arc of one Target's Charge (7.8, 22.5). No numbers, no countdown: the tile's own border fills as an arc,
 * clockwise from the top-left corner, so the cue is a shape that grows rather than a colour that changes.
 *
 * The viewBox is the Target's rectangle in Board_Units and the element covers exactly that rectangle, so one user
 * unit is one Board_Unit on both axes: no axis scaling, and the dash pattern renders at its true length. (A viewBox of
 * a different size, or `preserveAspectRatio="none"` over a mismatched box, stretches the dashes on a wide tile and
 * the arc breaks into fragments.)
 */
function chargeRingSvg(chargeFraction: number, rect: { readonly w: number; readonly h: number }): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', `${CLASS_PREFIX}charge-ring`);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('viewBox', `0 0 ${rect.w} ${rect.h}`);
  svg.setAttribute('preserveAspectRatio', 'none');

  const inset = 1.6;                       // Board_Units: keeps the arc just inside the tile's border
  const x0 = inset;
  const y0 = inset;
  const w = Math.max(2, rect.w - inset * 2);
  const h = Math.max(2, rect.h - inset * 2);
  const r = Math.min(3, w / 2, h / 2);

  // The rounded-rect outline, from the top-left corner clockwise.
  const d = [
    `M ${x0 + r} ${y0}`,
    `H ${x0 + w - r}`, `A ${r} ${r} 0 0 1 ${x0 + w} ${y0 + r}`,
    `V ${y0 + h - r}`, `A ${r} ${r} 0 0 1 ${x0 + w - r} ${y0 + h}`,
    `H ${x0 + r}`, `A ${r} ${r} 0 0 1 ${x0} ${y0 + h - r}`,
    `V ${y0 + r}`, `A ${r} ${r} 0 0 1 ${x0 + r} ${y0}`,
    'Z',
  ].join(' ');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', d);
  path.setAttribute('fill', 'none');
  // The filled part is a fraction of the outline: dash = charge, gap = the whole perimeter (so only one arc shows).
  const perimeter = 2 * (w - 2 * r) + 2 * (h - 2 * r) + 2 * Math.PI * r;
  path.setAttribute('stroke-dasharray', `${(perimeter * chargeFraction).toFixed(3)} ${perimeter.toFixed(3)}`);
  svg.appendChild(path);

  // The ember at the arc's leading end: the same fraction along the same outline, so it is always where the filling
  // arc is. board.css hides it in Ward; candlelight.css shows it as the flame's tip (16.5).
  const tip = chargeArcPoint(w, h, r, chargeFraction);
  for (const [className, radius] of [['charge-ember', 1.3], ['charge-ember-core', 0.65]] as const) {
    const ember = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    ember.setAttribute('class', `${CLASS_PREFIX}${className}`);
    ember.setAttribute('cx', (x0 + tip.x).toFixed(2));
    ember.setAttribute('cy', (y0 + tip.y).toFixed(2));
    ember.setAttribute('r', String(radius));
    svg.appendChild(ember);
  }
  return svg;
}

/**
 * The point at fraction t (0 to 1) of the Charge arc's outline, in Board_Units from the outline's own top-left
 * corner: the top edge, the top-right bend, the right edge, the bottom-right bend, the bottom edge, the bottom-left
 * bend, the left edge and the top-left bend, which is the order the arc's path draws them.
 */
function chargeArcPoint(w: number, h: number, r: number, t: number): { readonly x: number; readonly y: number } {
  const edgeW = w - 2 * r;
  const edgeH = h - 2 * r;
  const bend = (Math.PI / 2) * r;
  const lengths = [edgeW, bend, edgeH, bend, edgeW, bend, edgeH, bend];
  const total = lengths.reduce((sum, length) => sum + length, 0);
  let left = Math.min(1, Math.max(0, t)) * total;
  let part = 0;
  while (part < lengths.length - 1 && left > lengths[part]!) {
    left -= lengths[part]!;
    part += 1;
  }
  const along = lengths[part]! > 0 ? left / lengths[part]! : 0;
  const onBend = (cx: number, cy: number, from: number): { readonly x: number; readonly y: number } => {
    const angle = from + along * (Math.PI / 2);
    return { x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle) };
  };
  switch (part) {
    case 0: return { x: r + along * edgeW, y: 0 };
    case 1: return onBend(w - r, r, -Math.PI / 2);
    case 2: return { x: w, y: r + along * edgeH };
    case 3: return onBend(w - r, h - r, 0);
    case 4: return { x: w - r - along * edgeW, y: h };
    case 5: return onBend(r, h - r, Math.PI / 2);
    case 6: return { x: 0, y: h - r - along * edgeH };
    default: return onBend(r, r, Math.PI);
  }
}

export function createBoardDom(options: BoardDomOptions): BoardDom {
  const host = options.host;
  const root = el('div', 'board');
  root.setAttribute('role', 'application');
  root.setAttribute('aria-label', 'PLANCHETTE talking board');
  // Dedicated print-only handover sheet beside the board (hidden on screen; only thing shown in @media print, SAF-10).
  const printSheet = el('section', 'print-handover');
  printSheet.setAttribute('aria-label', 'Bedside communication handover');
  host.replaceChildren(root, printSheet);
  fitBoardInWindow(root);

  // ---- Static structure: layers that exist for the whole session; render() fills or toggles them. ----

  // Candlelight's backdrop and its dark edge (src/skins/candlelight.dom.ts): first in the document, so every Target
  // and panel paints over them, and display:none unless the skin is Candlelight.
  root.appendChild(candlelightBackdrop());
  // The frost on the pane (spec candlelight-costume, CND-32): its mask is rebuilt from the live layout, so it can
  // never sit over a letter, the Rest_Zone or the notices. Null where the browser built no such layer (never, but
  // the query is honest).
  const frostNode = root.querySelector('.planchette-candle-frost') as SVGSVGElement | null;
  const pool = el('div', 'candle-pool');
  pool.setAttribute('aria-hidden', 'true');
  const slip = el('div', 'candle-slip');
  slip.setAttribute('aria-hidden', 'true');
  // The slip's own caret, after its last pane: the panes are wider than the letters they hold (CND-34), so the Spelling_Line's
  // caret, which follows that line's text, would no longer sit at the slip's end.
  const slipCaret = el('span', 'candle-slip-caret');
  const mist = el('div', 'candle-mist');
  mist.setAttribute('aria-hidden', 'true');
  // The demo mirror's slot (spec candlelight-costume, CND-19): its own layer over the board, under the panels.
  const mirrorSlot = el('div', 'candle-mirror-slot');
  mirrorSlot.setAttribute('aria-hidden', 'true');
  mirrorSlot.style.display = 'none';

  const topBar = el('div', 'topbar');
  topBar.style.position = 'absolute';
  topBar.style.inset = '0';
  topBar.style.pointerEvents = 'none';
  root.appendChild(topBar);

  const targetLayer = el('div', 'target-layer');
  targetLayer.style.position = 'absolute';
  targetLayer.style.inset = '0';
  // The targets select by dwell, never by click (5.11), and the layers below the pointer must not eat the nurse
  // handle's clicks, so the whole target layer is click-through.
  targetLayer.style.pointerEvents = 'none';
  root.appendChild(targetLayer);

  const panelLayer = el('div', 'panel-layer');
  panelLayer.style.position = 'absolute';
  panelLayer.style.inset = '0';
  panelLayer.style.pointerEvents = 'none';
  root.appendChild(panelLayer);

  const pointerNode = el('div', 'pointer');
  pointerNode.appendChild(planchetteSvg());
  pointerNode.appendChild(el('div', 'pointer-dot'));
  // The pool of light, the mist and the slip paint over the Targets and under the panels and the pointer (spec candlelight-costume).
  root.appendChild(pool);
  root.appendChild(mist);
  root.appendChild(slip);
  root.appendChild(mirrorSlot);
  root.appendChild(candlelightVignette());
  root.appendChild(pointerNode);

  // One element per line of the top bar, created once and placed per render.
  const handle = el('button', 'nurse-handle') as HTMLButtonElement;
  handle.type = 'button';
  handle.style.pointerEvents = 'auto';
  const handleLabel = el('span', 'handle-label');
  const handleNoticeText = el('span', 'handle-notice-text');
  const handleMark = el('span', 'handle-notice');
  handle.append(handleLabel, handleNoticeText, handleMark);
  topBar.appendChild(handle);

  // The Pause-for-care edge control beside the handle (11.4): one click, never a data-target, at least 44x44.
  const careButton = el('button', 'care-control') as HTMLButtonElement;
  careButton.type = 'button';
  careButton.style.pointerEvents = 'auto';
  topBar.appendChild(careButton);

  const visitorHint = el('div', 'line visitor-hint');
  topBar.appendChild(visitorHint);
  const clock = el('div', 'line clock');
  topBar.appendChild(clock);
  const demoBanner = el('div', 'line demo-banner');
  topBar.appendChild(demoBanner);

  // The panel set: at most one of pause / alert / notices / drawer / strip / spelling shows per layer rule;
  // they are created once and shown or hidden per render, so their fades run. The camera's doorway pieces sit
  // above the strip and the spelling line and under the panels, in layout.ts's doorway order.
  const strip = el('div', 'strip');
  const spelling = el('div', 'spelling');
  const spellingText = el('span', 'spelling-text');
  const caret = el('span', 'caret');
  spelling.append(spellingText, caret);
  const cameraSign = el('div', 'line camera-sign');
  const cannotCall = el('div', 'line cannot-call');
  const calibrationView = el('div', 'calibration');
  const calWordRow = el('div', 'calibration-word-row');
  const calArrow = arrowSvg();
  const calWord = el('span', 'calibration-word');
  const calNumber = el('span', 'calibration-number');
  const calBig = el('div', 'calibration-big');
  const calPatient = el('div', 'calibration-patient');
  const calNurse = el('div', 'calibration-nurse');
  const calSmall = el('div', 'calibration-small');
  calWordRow.append(calArrow, calWord, calNumber);
  calibrationView.append(calWordRow, calBig, calPatient, calNurse, calSmall);
  const preview = el('div', 'preview');
  const previewReason = el('div', 'preview-reason');
  const previewVideoSlot = el('div', 'preview-video');
  preview.append(previewReason, previewVideoSlot);
  const pause = el('div', 'pause');
  const pauseReason = el('div', 'reason');
  const pauseDetail = el('div', 'detail');
  // While the panel's message is a camera state's, it offers Start camera with the camera's sentence (CAM-1, 2.1;
  // icu-nurse review of the one-skin board, findings 4 and 5): the message's fix names that button, and before this it
  // lived only in the drawer. A nurse control, never a Target (17.6).
  const pauseCamera = el('div', 'pause-camera');
  const pauseCameraButton = el('button', 'demo-camera') as HTMLButtonElement;
  pauseCameraButton.type = 'button';
  pauseCameraButton.textContent = CAMERA_CONTROLS.startCamera;
  pauseCameraButton.addEventListener('click', () => options.onNurseAction({ kind: 'demo-camera' }));
  const pauseCameraPrivacy = el('span', 'demo-entry-privacy');
  pauseCameraPrivacy.textContent = CAMERA_EXPLANATION;
  pauseCamera.append(pauseCameraButton, pauseCameraPrivacy);
  pause.append(pauseReason, pauseDetail, pauseCamera);
  const alertPanel = el('div', 'alert');
  const notices = el('div', 'notices');
  const modePrompt = el('div', 'mode-prompt');
  const orientationClock = el('div', 'orientation-clock');
  const orientationBody = el('div', 'orientation-body');
  const orientationPlace = el('div', 'orientation-place');
  const orientationTube = el('div', 'orientation-tube');
  const orientationHint = el('div', 'orientation-hint');
  // The way in (the owner's decision, the judge's first screen): under the wake-up card's words, Start camera
  // and the three languages, so nobody has to find the nurse menu to try the board. It shows on a simulated patient's start
  // card and on the first screen's card, where nothing steers the board (icu-nurse review, finding 4). Nurse controls, not
  // Targets (17.6): they take a click and never a dwell. The camera's sentence (CAM-1) sits on the row after the languages
  // (finding 5: it was written in the Copy_Module and rendered nowhere).
  const demoEntry = el('div', 'demo-entry');
  // The plain label over the row (finding 4, CND-50): without it, Start camera and the languages sit in the same
  // dark plates as OK, YES and NO, and a waking patient reads them as head-tracking Targets.
  const demoEntryLabel = el('span', 'demo-entry-label');
  const demoCamera = el('button', 'demo-camera') as HTMLButtonElement;
  demoCamera.type = 'button';
  demoCamera.textContent = CAMERA_CONTROLS.startCamera;
  demoCamera.addEventListener('click', () => options.onNurseAction({ kind: 'demo-camera' }));
  const demoLangs = {} as Record<LanguageCode, HTMLButtonElement>;
  for (const lang of LANGUAGE_CODES) {
    const button = el('button', 'demo-lang') as HTMLButtonElement;
    button.type = 'button';
    button.textContent = LANGUAGE_BUTTON_LABELS[lang];
    button.setAttribute('lang', lang);
    button.addEventListener('click', () => options.onNurseAction({ kind: 'language', lang }));
    demoLangs[lang] = button;
  }
  const demoPrivacy = el('span', 'demo-entry-privacy');
  demoPrivacy.textContent = CAMERA_EXPLANATION;
  demoEntryLabel.style.flexBasis = '100%';
  demoEntry.append(demoEntryLabel, demoCamera, ...LANGUAGE_CODES.map((lang) => demoLangs[lang]), demoPrivacy);
  // The camera's message and fix in one line under the way in, while nothing steers the board and the camera is off (3.2, 8.6).
  const orientationNurseLine = el('p', 'orientation-nurse-line');
  // The one-click way in beside the card (TRY_IT): the mouse, or a simulated patient. Click-only, never a Target.
  const tryIt = el('div', 'try-it');
  const tryItLabel = el('span', 'try-it-label');
  tryItLabel.textContent = TRY_IT.label;
  const tryMouse = el('button', 'try-it-mouse') as HTMLButtonElement;
  tryMouse.type = 'button';
  tryMouse.textContent = TRY_IT.mouse;
  tryMouse.addEventListener('click', () => options.onNurseAction({ kind: 'mouse-mode' }));
  const tryMouseHow = el('span', 'try-it-how');
  tryMouseHow.textContent = TRY_IT.mouseHow;
  const tryGhost = el('button', 'try-it-ghost') as HTMLButtonElement;
  tryGhost.type = 'button';
  tryGhost.textContent = TRY_IT.ghost;
  tryGhost.addEventListener('click', () => options.onNurseAction({ kind: 'demo-pointer', profile: 'fatigue' }));
  tryIt.append(tryItLabel, tryMouse, tryMouseHow, tryGhost);
  orientationBody.append(orientationPlace, orientationTube, orientationHint, demoEntry, orientationNurseLine);
  const drawer = el('div', 'nurse-drawer');
  panelLayer.append(
    modePrompt, orientationClock, orientationBody, tryIt,
    strip, spelling, cameraSign, cannotCall, calibrationView, preview, pause, alertPanel, notices, drawer,
  );

  // ---- The nurse drawer's dynamic content ----
  // Pinned Alert Acknowledge bar (never scrolls off-screen, blocker 7), fixed tab bar, and scrollable body.
  const drawerAlertBar = el('div', 'drawer-alert-bar');
  // The drawer's head: its tabs in the middle and a Close control at the right end. Before this change the only ways out
  // were the handle again, up in the top bar, and Escape: the owner, trying the board, found the drawer "hard to close".
  const drawerHead = el('div', 'drawer-head');
  const drawerTabBar = el('div', 'drawer-tabs');
  const drawerClose = el('button', 'drawer-close') as HTMLButtonElement;
  drawerClose.type = 'button';
  drawerClose.dataset.control = 'close-drawer';
  drawerClose.textContent = 'Close';
  drawerClose.setAttribute('aria-label', 'Close nurse menu');
  drawerClose.addEventListener('click', () => options.onNurseAction({ kind: 'drawer-close' }));
  drawerHead.append(drawerTabBar, drawerClose);
  const drawerBody = el('div', 'drawer-body');
  const drawerBoardPane = el('div', 'drawer-pane');
  const drawerControls = el('div', 'drawer-controls');
  const drawerProfiles = el('div', 'drawer-profiles');
  const drawerDevices = el('div', 'drawer-devices');
  const drawerLines = el('div', 'drawer-lines');
  // Order of the Board tab (icu-nurse second pass, finding 9): the controls with the camera cluster first,
  // then the waiting notices at once — they sat at the very bottom, below every demo profile, and "Camera blocked /
  // More in Nurse menu." made a gloved nurse scroll past all of it. The demo profiles go last, above the disclaimer.
  drawerBoardPane.append(drawerControls, drawerLines, drawerDevices, drawerProfiles);

  // Ask tab: presets + custom question form (inputs stay persistent across frame renders so typing never blurs).
  const drawerAskPane = el('div', 'drawer-pane drawer-ask');
  const askHeading = el('p', 'nurse-line');
  askHeading.textContent = ASK_FORM_COPY.heading;
  const askPresetsBox = el('div', 'drawer-ask-presets');
  const askForm = el('div', 'drawer-ask-form');
  const askQuestionInput = document.createElement('input');
  askQuestionInput.type = 'text';
  askQuestionInput.maxLength = ASK_QUESTION_MAX_CHARS;
  askQuestionInput.placeholder = ASK_FORM_COPY.questionPlaceholder;
  askQuestionInput.className = `${CLASS_PREFIX}ask-input`;
  askQuestionInput.setAttribute('aria-label', ASK_FORM_COPY.questionLabel);
  const askOrWarn = el('p', 'ask-warning');
  const askChoicesRow = el('div', 'drawer-ask-choices');
  const askChoiceInputs: HTMLInputElement[] = [0, 1, 2].map((i) => {
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.maxLength = ASK_CHOICE_MAX_CHARS;
    inp.placeholder = `${ASK_FORM_COPY.choicePlaceholder} ${i + 1}`;
    inp.className = `${CLASS_PREFIX}ask-choice-input`;
    inp.setAttribute('aria-label', `${ASK_FORM_COPY.choicePlaceholder} ${i + 1}`);
    return inp;
  });
  const updateAskWarning = () => {
    const warn = askQuestionWarning(askQuestionInput.value, askChoiceInputs.map((i) => i.value));
    askOrWarn.textContent = warn ?? '';
    askOrWarn.style.display = warn === null ? 'none' : 'block';
  };
  askQuestionInput.addEventListener('input', updateAskWarning);
  for (const inp of askChoiceInputs) {
    inp.addEventListener('input', updateAskWarning);
    askChoicesRow.appendChild(inp);
  }
  askOrWarn.style.display = 'none';
  const askActionsRow = el('div', 'drawer-controls');
  let activeLanguage: LanguageCode = 'en';
  let suggestSeq = 0;
  const askSuggestButton = el('button', 'nurse-control') as HTMLButtonElement;
  askSuggestButton.type = 'button';
  askSuggestButton.dataset.control = 'suggest-options';
  askSuggestButton.textContent = NIGHT_CONTROLS.suggestOptions;
  askSuggestButton.onclick = () => {
    const q = askQuestionInput.value.trim();
    if (q.length === 0) return;
    const seq = ++suggestSeq;
    // Blocker 7 (AI-2, AI-3): suggestions appear first in editable nurse inputs, never auto-sent to the patient,
    // and any in-flight reply is dropped if the nurse already pressed Send question.
    void requestSuggestions({ kind: 'ask-options', text: q, lang: activeLanguage }).then((res) => {
      if (seq !== suggestSeq) return;
      for (let i = 0; i < askChoiceInputs.length; i += 1) {
        askChoiceInputs[i]!.value = res.options[i] ?? '';
      }
      updateAskWarning();
    });
  };

  const askSendButton = el('button', 'nurse-control') as HTMLButtonElement;
  askSendButton.type = 'button';
  askSendButton.dataset.control = 'send-question';
  askSendButton.textContent = CLINICAL_CONTROLS.sendQuestion;
  askSendButton.onclick = () => {
    const q = askQuestionInput.value.trim();
    if (q.length === 0) return;
    suggestSeq += 1;   // drops any in-flight Suggest options reply (AI-3, blocker 7)
    options.onNurseAction({
      kind: 'ask-custom',
      question: q,
      choices: askChoiceInputs.map((i) => i.value.trim()).filter((v) => v.length > 0),
    });
    askQuestionInput.value = '';
    for (const inp of askChoiceInputs) inp.value = '';
    updateAskWarning();
  };
  const askCloseSlot = el('span', 'ask-close-slot');
  askActionsRow.append(askSuggestButton, askSendButton, askCloseSlot);
  askForm.append(askQuestionInput, askOrWarn, askChoicesRow, askActionsRow);
  drawerAskPane.append(askHeading, askPresetsBox, askForm);

  // Log tab: recent entries + Print handover + two-click Clear log + not-a-medical-record notice.
  const drawerLogPane = el('div', 'drawer-pane drawer-log');
  const logActionsRow = el('div', 'drawer-controls');
  const logNoticeLine = el('p', 'nurse-disclaimer');
  const logList = el('div', 'drawer-log-list');
  drawerLogPane.append(logActionsRow, logNoticeLine, logList);

  drawerBody.append(drawerBoardPane, drawerAskPane, drawerLogPane);
  drawer.append(drawerAlertBar, drawerHead, drawerBody);

  const nurseButtons = new Map<string, HTMLButtonElement>();

  // The drawer's DOM is rebuilt only when its content changes, not on every frame: render() runs at frame rate,
  // and replacing the buttons' parent's children would blur a focused control within one frame (17.5).
  let drawerSignature = '';

  /** The board's width and the clock's words as last measured, so the notice panel is sized only when either changes. */
  let noticeFitSignature = '';
  /**
   * The handle's notice panel is written out beside Care (17.9; icu-nurse review finding 7: on hover only, it was a bare
   * dot on a tablet). It wraps inside the room between Care and the clock's words, so it never reaches the clock; where the
   * room cannot hold a line — a language with a longer clock, a narrower board — it keeps to the mark and opens on hover
   * or focus, as it did before. The model caps the lines at three rows (handleWrittenLines); the stylesheet caps the
   * panel at the top bar's height, so nothing of it ever reaches CALL's plate.
   */
  function fitHandleNotice(widthUnits: number, clockText: string): void {
    const signature = `${widthUnits.toFixed(2)}§${clockText}`;
    if (signature === noticeFitSignature) return;
    noticeFitSignature = signature;
    const range = document.createRange();
    range.selectNodeContents(clock);
    const textLeft = range.getBoundingClientRect().left;
    const panelLeft = handleNoticeText.getBoundingClientRect().left;
    const room = textLeft - panelLeft - 10;
    handleNoticeText.style.maxWidth = `${Math.max(120, room).toFixed(0)}px`;
    handleNoticeText.dataset.written = String(room >= 170);
  }

  /** What the drawer shows, as one string: its controls, tabs, ask/log state, lines, profiles and disclaimer. */
  function drawerViewSignature(view: NonNullable<ScreenModel['nurseDrawer']>): string {
    return [
      view.pinnedAcknowledge ? `pin:${view.pinnedAcknowledge.enabled ? 1 : 0}` : '',
      view.activeTab,
      view.tabs.map((t) => `${t.id}:${t.active ? 1 : 0}`).join('|'),
      view.controls.map((c) => `${c.key}:${c.label}:${c.enabled ? 1 : 0}:${c.current ? 1 : 0}`).join('|'),
      view.profiles.map((p) => p.control.label).join('|'),
      view.notices.join('|'),
      view.unconfirmed.map((u) => `${u.text}#${u.clear.key}`).join('|'),
      view.resumeLine ?? '',
      view.cameraLine ?? '',
      view.cameraExplanation ?? '',
      view.calibrationLines.join('|'),
      view.outcomeLine ?? '',
      view.skipAnytime ?? '',
      view.devices.map((d) => `${d.control.key}:${d.control.label}`).join('|'),
      view.ask ? `${view.ask.activeQuestion ?? ''}#${view.ask.closeControl.enabled ? 1 : 0}` : '',
      view.log ? `${view.log.clearControl.label}#${view.log.clearControl.enabled ? 1 : 0}#${view.log.entries.length}#${view.log.entries[0]?.text ?? ''}` : '',
      view.nightWarning ?? '',
      view.disclaimer,
    ].join('§');
  }

  function drawerButton(key: string, label: string, enabled: boolean, action: () => void): HTMLButtonElement {
    let button = nurseButtons.get(key);
    if (button === undefined) {
      button = el('button', 'nurse-control') as HTMLButtonElement;
      button.type = 'button';
      button.dataset.control = key;   // a control key, never a data-target (ALR-3)
      nurseButtons.set(key, button);
    }
    button.textContent = label;
    button.disabled = !enabled;
    button.onclick = enabled ? action : null;
    return button;
  }

  /** The action a drawer control's key asks for. Control keys are never Target ids (ALR-3). */
  function controlAction(key: string): () => void {
    switch (key) {
      case 'acknowledge': return () => options.onNurseAction({ kind: 'acknowledge' });
      case 'test-sound': return () => options.onNurseAction({ kind: 'test-sound' });
      case 'mouse-mode': return () => options.onNurseAction({ kind: 'mouse-mode' });
      case 'pause-for-care': return () => options.onNurseAction({ kind: 'pause-for-care' });
      case 'resume': return () => options.onNurseAction({ kind: 'resume' });
      case 'start-camera': return () => options.onNurseAction({ kind: 'start-camera' });
      case 'stop-camera': return () => options.onNurseAction({ kind: 'stop-camera' });
      case 'choose-camera': return () => options.onNurseAction({ kind: 'choose-camera' });
      case 'adjust-camera': return () => options.onNurseAction({ kind: 'adjust-camera' });
      case 'calibrate': return () => options.onNurseAction({ kind: 'calibrate' });
      case 'skip-calibration': return () => options.onNurseAction({ kind: 'skip-calibration' });
      case 'recalibrate': return () => options.onNurseAction({ kind: 'recalibrate' });
      case 'stop-calibration': return () => options.onNurseAction({ kind: 'stop-calibration' });
      case 'continue-calibration': return () => options.onNurseAction({ kind: 'continue-calibration' });
      case 'repeat-step': return () => options.onNurseAction({ kind: 'repeat-step' });
      case 'go-on': return () => options.onNurseAction({ kind: 'go-on' });
      case 'pain-recheck': return () => options.onNurseAction({ kind: 'pain-recheck' });
      case 'close-pain': return () => options.onNurseAction({ kind: 'close-pain' });
      case 'show-orientation': return () => options.onNurseAction({ kind: 'show-orientation' });
      case 'close-orientation': return () => options.onNurseAction({ kind: 'close-orientation' });
      case 'close-ask': return () => options.onNurseAction({ kind: 'close-ask' });
      case 'print-handover': return () => options.onNurseAction({ kind: 'print-handover' });
      case 'clear-log': return () => options.onNurseAction({ kind: 'clear-log' });
      case 'night-mode': return () => options.onNurseAction({ kind: 'night-mode' });
      case 'wake-board': return () => options.onNurseAction({ kind: 'wake-board' });
      case 'keep-awake': return () => options.onNurseAction({ kind: 'keep-awake' });
      case 'translate-spelled': return () => options.onNurseAction({ kind: 'translate-spelled' });
      default: break;
    }
    if (key.startsWith('lang-')) {
      const lang = key.slice(5) as LanguageCode;
      return () => options.onNurseAction({ kind: 'language', lang });
    }
    if (key.startsWith('orientation-place-')) {
      const placeId = key.slice('orientation-place-'.length) as OrientationPlaceId;
      return () => options.onNurseAction({ kind: 'orientation-place', place: placeId });
    }
    if (key.startsWith('level-')) {
      return () => options.onNurseAction({ kind: 'level', level: Number(key.slice(6)) as 1 | 2 | 3 });
    }
    if (key.startsWith('use-level-')) {
      // The recommendation (8.2): one click shows that level, exactly as a Level control does (2.6).
      return () => options.onNurseAction({ kind: 'level', level: Number(key.slice(10)) as 1 | 2 | 3 });
    }
    return () => undefined;
  }

  /** Fills the drawer from the model. Called only while the drawer is open; skips unchanged content. */
  function renderDrawer(model: ScreenModel): void {
    const view = model.nurseDrawer;
    if (view === null) return;
    const signature = drawerViewSignature(view);
    if (signature === drawerSignature) return;
    drawerSignature = signature;

    // 1. Pinned non-scrolling Alert Acknowledge bar (blocker 7, ALR-1, ALR-3).
    drawerAlertBar.replaceChildren();
    if (view.pinnedAcknowledge !== null) {
      drawerAlertBar.style.display = 'flex';
      const pinBtn = el('button', 'nurse-control pinned-acknowledge') as HTMLButtonElement;
      pinBtn.type = 'button';
      pinBtn.dataset.control = 'acknowledge';
      pinBtn.textContent = view.pinnedAcknowledge.label;
      pinBtn.onclick = () => options.onNurseAction({ kind: 'acknowledge' });
      drawerAlertBar.appendChild(pinBtn);
    } else {
      drawerAlertBar.style.display = 'none';
    }

    // 2. One-click tab bar (Board | Ask | Log).
    drawerTabBar.replaceChildren();
    if (view.tabs.length > 0) {
      drawerTabBar.style.display = 'flex';
      for (const tab of view.tabs) {
        const btn = el('button', 'drawer-tab') as HTMLButtonElement;
        btn.type = 'button';
        btn.dataset.drawerTab = tab.id;
        btn.dataset.active = String(tab.active);
        btn.textContent = tab.label;
        btn.onclick = () => options.onNurseAction({ kind: 'drawer-tab', tab: tab.id });
        drawerTabBar.appendChild(btn);
      }
    } else {
      drawerTabBar.style.display = 'none';
    }

    drawerBoardPane.style.display = view.activeTab === 'board' ? 'flex' : 'none';
    drawerAskPane.style.display = view.activeTab === 'ask' && view.ask !== null ? 'flex' : 'none';
    drawerLogPane.style.display = view.activeTab === 'log' && view.log !== null ? 'flex' : 'none';

    // 3. Board tab content (controls, demo profiles, cameras, notices, disclaimer).
    drawerControls.replaceChildren();
    drawerProfiles.replaceChildren();
    drawerDevices.replaceChildren();
    drawerLines.replaceChildren();
    for (const control of view.controls) {
      // Avoid duplicate data-control="acknowledge" when already pinned at the top bar.
      if (control.key === 'acknowledge' && view.pinnedAcknowledge !== null) continue;
      const btn = drawerButton(control.key, control.label, control.enabled, controlAction(control.key));
      btn.dataset.current = String(control.current);
      drawerControls.appendChild(btn);
      // The camera's sentence under its two controls (CAM-1, 2.1; finding 5), on a row of its own.
      if (control.key === 'stop-camera' && view.cameraExplanation !== null) {
        const explanation = el('p', 'nurse-line camera-explanation');
        explanation.textContent = view.cameraExplanation;
        drawerControls.appendChild(explanation);
      }
    }
    for (const profile of view.profiles) {
      const row = el('div', 'drawer-profile');
      const button = drawerButton(`profile-${profile.control.label}`, profile.control.label, profile.control.enabled, () => options.onNurseAction({ kind: 'demo-pointer', profile: profile.control.label }));
      const description = el('span', 'drawer-profile-description');
      description.textContent = profile.description;
      row.append(button, description);
      drawerProfiles.appendChild(row);
    }
    // The camera picker's rows (4.1): one button per video input, by label where the browser gives one. The
    // device's id travels in the view, so the key alone never has to carry it.
    for (const device of view.devices) {
      const row = el('div', 'drawer-device');
      row.appendChild(drawerButton(
        device.control.key,
        device.control.label,
        device.control.enabled,
        () => options.onNurseAction({ kind: 'camera-device', deviceId: device.deviceId }),
      ));
      drawerDevices.appendChild(row);
    }
    for (const line of view.notices) {
      const p = el('p', 'nurse-line');
      p.textContent = line;
      drawerLines.appendChild(p);
    }
    view.unconfirmed.forEach((notice, order) => {
      const row = el('div', 'nurse-line');
      row.style.display = 'flex';
      row.style.gap = '8px';
      row.style.alignItems = 'center';
      const text = el('span', 'nurse-line-text');
      text.textContent = notice.text;
      // The model's clear key names the notice's index in the engine's list, which the model sorted for display.
      const index = Number(notice.clear.key.slice(6));
      const button = drawerButton(notice.clear.key, notice.clear.label, notice.clear.enabled, () => options.onNurseAction({ kind: 'clear-notice', index }));
      button.dataset.noticeOrder = String(order);
      row.append(text, button);
      drawerLines.appendChild(row);
    });
    if (view.resumeLine !== null) {
      const p = el('p', 'nurse-line');
      p.textContent = view.resumeLine;
      drawerLines.appendChild(p);
    }
    // The camera state's message, the measured range, the outcome line and the skip line (3.2, 7.4 to 7.6, 7.10).
    if (view.cameraLine !== null) {
      const p = el('p', 'nurse-line');
      p.textContent = view.cameraLine;
      drawerLines.appendChild(p);
    }
    for (const line of view.calibrationLines) {
      const p = el('p', 'nurse-line');
      p.textContent = line;
      drawerLines.appendChild(p);
    }
    if (view.outcomeLine !== null) {
      const p = el('p', 'nurse-line');
      p.textContent = view.outcomeLine;
      drawerLines.appendChild(p);
    }
    if (view.skipAnytime !== null) {
      const p = el('p', 'nurse-line');
      p.textContent = view.skipAnytime;
      drawerLines.appendChild(p);
    }
    if (view.nightWarning !== null) {
      const p = el('p', 'nurse-line ask-warning');
      p.textContent = view.nightWarning;
      drawerLines.appendChild(p);
    }
    const disclaimer = el('p', 'nurse-disclaimer');
    disclaimer.textContent = view.disclaimer;
    drawerLines.appendChild(disclaimer);

    // 4. Ask tab content (presets + active close control; custom inputs live persistently above).
    if (view.ask !== null) {
      askPresetsBox.replaceChildren();
      for (const preset of view.ask.presets) {
        const btn = drawerButton(`ask-preset-${preset.id}`, preset.question, true, () =>
          options.onNurseAction({ kind: 'ask-preset', presetId: preset.id }),
        );
        askPresetsBox.appendChild(btn);
      }
      askCloseSlot.replaceChildren(
        drawerButton(view.ask.closeControl.key, view.ask.closeControl.label, view.ask.closeControl.enabled, controlAction('close-ask')),
      );
    }

    // 5. Log tab content (entries, Print handover, two-click Clear log, not-a-medical-record notice).
    if (view.log !== null) {
      logActionsRow.replaceChildren(
        drawerButton(view.log.printControl.key, view.log.printControl.label, view.log.printControl.enabled, controlAction('print-handover')),
        drawerButton(view.log.clearControl.key, view.log.clearControl.label, view.log.clearControl.enabled, controlAction('clear-log')),
      );
      logNoticeLine.textContent = view.log.notice;
      logList.replaceChildren();
      if (view.log.entries.length === 0) {
        const empty = el('p', 'nurse-line');
        empty.textContent = HANDOVER_EMPTY_LINE;
        logList.appendChild(empty);
      } else {
        for (const item of view.log.entries) {
          const row = el('p', 'log-entry');
          row.dataset.demo = String(item.demo);
          row.textContent = `${item.time}  ${item.text}`;
          logList.appendChild(row);
        }
      }
    }
  }

  // ---- The Nurse_Handle's events (17.2) ----

  /** Whether the drawer is on screen this frame (set by render). */
  let drawerShown = false;
  handle.addEventListener('click', () => options.onNurseAction({ kind: 'drawer-toggle' }));
  handle.addEventListener('keydown', (event) => {
    // Enter and Space activate a button natively; this guard only stops the page-level unlock click from also firing.
    if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
  });

  // Escape closes the drawer, wherever the focus is (17.2). It only closes: it used to toggle, so an Escape pressed on a
  // closed drawer — leaving full screen, dismissing a browser prompt — opened one (the QA sweep).
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && drawerShown) options.onNurseAction({ kind: 'drawer-close' });
  };
  document.addEventListener('keydown', onKeyDown);
  // A click on the board outside the drawer closes it too (17.2 as amended): the way every drawer, menu and
  // sheet on a tablet is dismissed. The handle keeps its own toggle, and a click inside the drawer stays the drawer's.
  document.addEventListener('click', (event) => {
    if (!drawerShown) return;
    const target = event.target;
    if (!(target instanceof Node)) return;
    if (drawer.contains(target) || handle.contains(target)) return;
    options.onNurseAction({ kind: 'drawer-close' });
  });

  // ---- The sound-unlock gesture (21.2, 21.3): the first click or key press anywhere. It selects nothing: it is a
  // document-level listener and mouse mode selects by dwell only (5.11), so no click reaches the engine as input. ----

  let unlocked = false;
  const onUnlockGesture = () => {
    if (unlocked) return;
    unlocked = true;
    options.onUnlock();
  };
  document.addEventListener('pointerdown', onUnlockGesture, { capture: true });
  document.addEventListener('keydown', onUnlockGesture, { capture: true });

  // ---- Visibility and resize (SAF-5, 3.6) ----

  const onVisibilityChange = () => options.onVisibility(document.visibilityState === 'visible');
  document.addEventListener('visibilitychange', onVisibilityChange);
  const onWindowResize = () => {
    const fit = fitBoardInWindow(root);
    options.onResize(fit.widthPx, fit.heightPx);
  };
  window.addEventListener('resize', onWindowResize);

  // ---- The frame loop (tech.md: one rAF loop; the caller steps the engine and hands the model back) ----

  let frameHandle = 0;
  let stopped = false;
  const tick = (tMs: number) => {
    if (stopped) return;
    options.onFrame(tMs);
    frameHandle = requestAnimationFrame(tick);
  };
  frameHandle = requestAnimationFrame(tick);

  // ---- Rendering ----

  const targetNodes = new Map<string, HTMLElement>();
  /** The slip's letters as last drawn, so the slip is rebuilt only when a letter changes (CND-13). */
  let slipSignature = '';
  /** The Target under the lens, as last marked. */
  let aimedId: string | null = null;
  /** The frost's patches as last drawn, so the mask is rebuilt only when they change (CND-32). */
  let frostMaskSignature = '';

  function renderTarget(target: TargetView, model: ScreenModel): void {
    let node = targetNodes.get(target.id);
    if (node === undefined) {
      node = el('div', 'target');
      node.dataset.target = target.id;   // the one attribute tests and the auditor find Targets by (structure.md)
      targetLayer.appendChild(node);
      targetNodes.set(target.id, node);
    }
    place(node, target.rect, model.widthUnits);
    // The label's fixed lines, joined with newlines; white-space: pre-line draws them without re-wrapping (10.3).
    // Always derive the selected cue from target.lines so localized labels stay in the active language.
    const lines = target.selectedCue
      ? target.lines.length === 0
        ? target.lines
        : [...target.lines.slice(0, -1), `${target.lines[target.lines.length - 1]}.`]
      : target.lines;
    node.textContent = lines.join('\n');
    node.dataset.chargeable = String(target.chargeable);
    node.dataset.selected = String(target.selectedCue);
    // The Target that appeared under the resting pointer waits (7.13) and says so: a distinct static cue, never a
    // silent refusal (icu-nurse second pass, finding 5).
    if (target.arrivalHeld) node.dataset.arrivalHeld = 'true';
    else delete node.dataset.arrivalHeld;
    // The Charge_Ring: rebuilt while charging, removed when the charge is zero, so its fade is the CSS transition.
    const ring = node.querySelector(`:scope > .${CLASS_PREFIX}charge-ring`);
    if (target.chargeFraction > 0) {
      const svg = chargeRingSvg(target.chargeFraction, target.rect);
      (ring as SVGSVGElement | null)?.replaceWith(svg);
      node.appendChild(svg);
    } else if (ring !== null) {
      ring.remove();
    }
  }

  function render(model: ScreenModel, pointer?: { readonly x: number; readonly y: number } | null): void {
    // The skin: custom properties from tokens.ts, the skin name for the stylesheets, the narrow flag (3.8).
    const tokens = SKINS[model.skin as SkinName];
    for (const [name, value] of Object.entries(cssCustomProperties(tokens))) {
      root.style.setProperty(name, value);
    }
    root.dataset.skin = model.skin;
    root.dataset.narrow = String(model.narrow);
    // The margin beside the layout at this Board width, for the pieces that stand on the table (spec candlelight-costume,
    // CND-7): the layout is REFERENCE_WIDTH_UNITS wide and anchored on the centre, so each side has half the difference.
    root.style.setProperty('--skin-margin', `calc(${Math.max(0, (model.widthUnits - REFERENCE_WIDTH_UNITS) / 2)} * var(--vmin))`);

    // The top bar.
    place(handle, model.nurseHandle.rect, model.widthUnits);
    handleLabel.textContent = 'Nurse\nmenu';
    handleMark.style.display = model.nurseHandle.noticeMark ? 'block' : 'none';
    // With nothing waiting, a hover or a focus opens no panel at all: it was an empty bordered box over the first letter
    // of the family's hint (in QA, seen in the system browser with the drawer open and the pointer still on the
    // handle). The stylesheet reveals the panel on hover and on focus for a waiting notice only.
    handle.dataset.notice = model.nurseHandle.noticeMark ? 'waiting' : 'none';
    // Every waiting notice keeps its hover and focus reveal (17.9 as amended; icu-nurse second pass,
    // finding 8): where the handle's own rows hold the notice they are written out; where the screen passes rows = 0
    // (the board screens do), the notice lines wait for the hover or the focus — the panel's display comes off only
    // then (the CSS rules on .planchette-nurse-handle), never an empty panel and a bare dot.
    const handleWritten = model.nurseHandle.written.length > 0;
    handleNoticeText.style.display = handleWritten ? 'block' : '';
    handleNoticeText.dataset.written = String(handleWritten);
    handleNoticeText.textContent = handleWritten
      ? model.nurseHandle.written.join('\n')
      : model.nurseHandle.noticeLines.join('\n');
    place(careButton, model.careControl.rect, model.widthUnits);
    careButton.textContent = model.careControl.label;
    // One click pauses for care; the same control resumes (11.4). The click asks main, like every nurse control.
    careButton.onclick = model.careControl.paused
      ? () => options.onNurseAction({ kind: 'resume' })
      : () => options.onNurseAction({ kind: 'pause-for-care' });

    if (model.visitorHint !== null) {
      visitorHint.style.display = 'block';
      place(visitorHint, model.visitorHint.rect, model.widthUnits);
      visitorHint.textContent = model.visitorHint.text;
    } else {
      visitorHint.style.display = 'none';
    }
    place(clock, model.clock.rect, model.widthUnits);
    if (clock.textContent !== model.clock.text) clock.textContent = model.clock.text;   // no flash on the minute (4.2)
    // After the clock is placed and filled: the notice panel is sized to the room before its words.
    if (model.nurseHandle.written.length > 0) fitHandleNotice(model.widthUnits, model.clock.text);
    if (model.demoBanner !== null) {
      demoBanner.style.display = 'block';
      place(demoBanner, model.demoBanner.rect, model.widthUnits);
      demoBanner.textContent = model.demoBanner.text;
    } else {
      demoBanner.style.display = 'none';
    }
    // Targets: hide the ones that left, update the rest. A covered or hidden Target keeps its node only while the
    // model lists it, so its fade-out is the CSS transition on removal.
    const shown = new Set(model.targets.map((t) => t.id));
    for (const [id, node] of targetNodes) {
      if (!shown.has(id)) {
        node.remove();
        targetNodes.delete(id);
      }
    }
    if (model.narrow) targetLayer.style.display = 'none';   // the message takes the place of the Targets (3.8)
    else targetLayer.style.display = 'block';
    for (const target of model.targets) renderTarget(target, model);

    // The word REST: a plain text node at the Rest_Zone's centre, never a Target (7.11, 7.12). Where the simulated patient's
    // face stands in the zone, on Levels 2 and 3 (spec candlelight-costume, CND-19 as amended), the model moves
    // the word to the top of the locket, above the face.
    let rest = panelLayer.querySelector(`:scope > .${CLASS_PREFIX}rest`) as HTMLElement | null;
    if (rest === null) {
      rest = el('div', 'rest');
      panelLayer.appendChild(rest);
    }
    if (rest.textContent !== model.rest.text) rest.textContent = model.rest.text;
    rest.style.left = `${(model.rest.x / model.widthUnits) * 100}%`;
    rest.style.top = `${model.rest.y}%`;
    // While Re_Arm holds with the pointer away, the word lights and the way in is said under it (9.6).
    if (model.rest.calling) rest.dataset.calling = 'true';
    else delete rest.dataset.calling;
    let restLine = panelLayer.querySelector(`:scope > .${CLASS_PREFIX}rest-line`) as HTMLElement | null;
    if (restLine === null) {
      restLine = el('div', 'rest-line');
      panelLayer.appendChild(restLine);
    }
    if (model.rest.line === null) {
      restLine.style.display = 'none';
    } else {
      restLine.style.display = '';
      if (restLine.textContent !== model.rest.line) restLine.textContent = model.rest.line;
      restLine.style.left = `${(model.rest.x / model.widthUnits) * 100}%`;
      restLine.style.top = `${model.rest.y + REST_LINE_BELOW_UNITS}%`;
    }

    // Spec 3 & 4 mode, night phase, and language attributes on the board root.
    activeLanguage = model.language;
    root.dataset.mode = model.mode;
    root.dataset.night = model.nightPhase;
    root.dataset.lang = model.language;
    if (model.modePrompt !== null) {
      modePrompt.style.display = 'flex';
      place(modePrompt, model.modePrompt.rect, model.widthUnits);
      if (modePrompt.textContent !== model.modePrompt.text) modePrompt.textContent = model.modePrompt.text;
    } else {
      modePrompt.style.display = 'none';
    }
    if (model.orientation !== null) {
      if (model.orientation.showClock) {
        orientationClock.style.display = 'flex';
        place(orientationClock, model.orientation.clockRect, model.widthUnits);
        if (orientationClock.textContent !== model.orientation.clockText) {
          orientationClock.textContent = model.orientation.clockText;
        }
      } else {
        orientationClock.style.display = 'none';
      }
      if (model.orientation.showBody) {
        orientationBody.style.display = 'flex';
        place(orientationBody, model.orientation.bodyRect, model.widthUnits);
    // The status-hint card packs a little tighter: the doorway line is taller than the action hint, and the fix line
    // under the way in must stay inside the card (icu-nurse second pass, finding 4).
    orientationBody.dataset.status = String(model.orientation.statusHint);
        if (orientationPlace.textContent !== model.orientation.placeLine) {
          orientationPlace.textContent = model.orientation.placeLine;
        }
        if (orientationTube.textContent !== model.orientation.tubeLine) {
          orientationTube.textContent = model.orientation.tubeLine;
        }
        if (orientationHint.textContent !== model.orientation.actionHint) {
          orientationHint.textContent = model.orientation.actionHint;
        }
        // The status hint (the camera's words) reads from the doorway; the action hint keeps its card size (finding 4).
        orientationHint.dataset.status = String(model.orientation.statusHint);
        demoEntry.style.display = model.orientation.demoEntry ? 'flex' : 'none';
        demoEntryLabel.style.display = model.orientation.demoEntryLabel === null ? 'none' : 'block';
        if (model.orientation.demoEntryLabel !== null && demoEntryLabel.textContent !== model.orientation.demoEntryLabel) {
          demoEntryLabel.textContent = model.orientation.demoEntryLabel;
        }
        for (const lang of LANGUAGE_CODES) demoLangs[lang].setAttribute('aria-pressed', String(lang === model.language));
        orientationNurseLine.style.display = model.orientation.nurseLine === null ? 'none' : 'block';
        if (model.orientation.nurseLine !== null && orientationNurseLine.textContent !== model.orientation.nurseLine) {
          orientationNurseLine.textContent = model.orientation.nurseLine;
        }
      } else {
        orientationBody.style.display = 'none';
      }
      const offer = model.orientation.tryIt;
      tryIt.style.display = offer === null ? 'none' : 'flex';
      if (offer !== null) {
        place(tryIt, offer.rect, model.widthUnits);
        tryGhost.style.display = offer.ghost ? '' : 'none';
      }
    } else {
      orientationClock.style.display = 'none';
      orientationBody.style.display = 'none';
      tryIt.style.display = 'none';
    }

    // The Message_Strip: the model gives text, rectangle and cap height; the CSS eases the size change (13.14).
    if (model.strip.text.length > 0) {
      strip.style.display = 'flex';
      place(strip, model.strip.rect, model.widthUnits);
      strip.style.fontSize = `calc(${model.strip.capVmin} * var(--vmin))`;
      if (strip.textContent !== model.strip.text) strip.textContent = model.strip.text;
    } else {
      strip.style.display = 'none';
    }

    // The Spelling_Line at Level 3 with its caret (14.8).
    if (model.spelling !== null) {
      spelling.style.display = 'flex';
      place(spelling, model.spelling.rect, model.widthUnits);
      if (spellingText.textContent !== model.spelling.text) spellingText.textContent = model.spelling.text;
    } else {
      spelling.style.display = 'none';
    }

    // The pause message: placement and opacity come from the model (8.6, 8.9); 'bottom-low' is its lower doorway
    // slot under the camera sign, and the model's rectangle carries that.
    if (model.pause !== null) {
      pause.style.display = 'flex';
      place(pause, model.pause.rect, model.widthUnits);
      pause.dataset.placement = model.pause.placement;
      pause.style.opacity = String(model.pause.opacity);
      if (pauseReason.textContent !== model.pause.reasonLine) pauseReason.textContent = model.pause.reasonLine;
      if (pauseDetail.textContent !== model.pause.detailLine) pauseDetail.textContent = model.pause.detailLine;
      pauseCamera.style.display = model.pause.cameraStart ? 'flex' : 'none';
    } else {
      pause.style.display = 'none';
    }

    // The camera's doorway pieces and the live preview (spec camera-calibration; Requirements 3.5, 5.1, 6, 7).
    if (model.cameraSign !== null) {
      cameraSign.style.display = 'flex';
      place(cameraSign, model.cameraSign.rect, model.widthUnits);
      if (cameraSign.textContent !== model.cameraSign.text) cameraSign.textContent = model.cameraSign.text;
    } else {
      cameraSign.style.display = 'none';
    }
    if (model.cannotCall !== null) {
      cannotCall.style.display = 'flex';
      place(cannotCall, model.cannotCall.rect, model.widthUnits);
      // The balanced two-line split the rectangle was sized for (layout.ts), as literal breaks.
      const lines = balancedLines(model.cannotCall.text, 2).join('\n');
      if (cannotCall.textContent !== lines) cannotCall.textContent = lines;
    } else {
      cannotCall.style.display = 'none';
    }
    if (model.calibration !== null) {
      const view = model.calibration;
      calibrationView.style.display = 'flex';
      place(calibrationView, view.rect, model.widthUnits);
      calArrow.style.display = view.arrow === null ? 'none' : 'block';
      if (view.arrow !== null) {
        const path = calArrow.querySelector('path');
        path?.setAttribute('d', ARROW_PATHS[view.arrow]);
      }
      calWord.style.display = view.word === null ? 'none' : 'block';
      if (view.word !== null && calWord.textContent !== view.word) calWord.textContent = view.word;
      calNumber.style.display = view.number === null ? 'none' : 'block';
      if (view.number !== null && calNumber.textContent !== view.number) calNumber.textContent = view.number;
      calBig.style.display = view.bigLine === null ? 'none' : 'block';
      if (view.bigLine !== null && calBig.textContent !== view.bigLine) calBig.textContent = view.bigLine;
      calPatient.style.display = view.patient === null ? 'none' : 'block';
      if (view.patient !== null && calPatient.textContent !== view.patient) calPatient.textContent = view.patient;
      calNurse.style.display = view.nurse === null ? 'none' : 'block';
      if (view.nurse !== null && calNurse.textContent !== view.nurse) calNurse.textContent = view.nurse;
      calSmall.style.display = view.smallLine === null ? 'none' : 'block';
      if (view.smallLine !== null && calSmall.textContent !== view.smallLine) calSmall.textContent = view.smallLine;
    } else {
      calibrationView.style.display = 'none';
    }
    if (model.preview !== null) {
      preview.style.display = 'flex';
      place(preview, model.preview.rect, model.widthUnits);
      if (previewReason.textContent !== model.preview.reason) previewReason.textContent = model.preview.reason;
    } else {
      preview.style.display = 'none';
    }

    // The Alert_Panel: the model's lines, CAN'T BREATHE first (11.1, 11.2, 11.13).
    if (model.alert !== null) {
      alertPanel.style.display = 'flex';
      place(alertPanel, model.alert.rect, model.widthUnits);
      alertPanel.replaceChildren();
      for (const [index, line] of model.alert.lines.entries()) {
        const row = el('div', index === 0 ? 'alert-name' : 'detail');
        row.textContent = line;
        alertPanel.appendChild(row);
      }
    } else {
      alertPanel.style.display = 'none';
    }

    // The Unconfirmed_Notices on the Board (17.11 as amended).
    if (model.unconfirmedNotices !== null) {
      notices.style.display = 'flex';
      place(notices, model.unconfirmedNotices.rect, model.widthUnits);
      if (notices.textContent !== model.unconfirmedNotices.lines.join('\n')) {
        notices.textContent = model.unconfirmedNotices.lines.join('\n');
      }
    } else {
      notices.style.display = 'none';
    }

    // The Nurse_Drawer: rendered only while open, so it never covers a Target when closed (17.7). It takes clicks,
    // so it opts back into pointer events that its layer, click-through for the overlays below it, turns off.
    if (model.nurseDrawer !== null) {
      drawer.style.display = 'flex';
      drawer.style.pointerEvents = 'auto';
      place(drawer, model.nurseDrawer.rect, model.widthUnits);
      renderDrawer(model);
    } else {
      drawer.style.display = 'none';
    }
    // Whether the drawer is on screen: Escape and a click outside the drawer close it only while it is (17.2).
    drawerShown = model.nurseDrawer !== null;
    handle.setAttribute('aria-expanded', String(drawerShown));

    // The demo mirror's slot (spec candlelight-costume, CND-19): placed and shown only while the model says it may show.
    // What is inside it (the lazy module's frame) is main's; the renderer never builds it, so Ward never loads it.
    if (model.mirror !== null) {
      mirrorSlot.style.display = 'block';
      place(mirrorSlot, model.mirror.rect, model.widthUnits);
      // Where it stands (the model's rule, its `place`): on the wake-up card's clock plate, in the top band on Level 1, or in
      // the Rest_Zone on Levels 2 and 3 — for the whole session, the simulated patient's sweep included. The zone is the
      // narrow one: its caption wraps there (candlelight.css).
      mirrorSlot.dataset.place = model.mirror.place;
    } else {
      mirrorSlot.style.display = 'none';
    }

    // The pointer at the aiming point; the position arrives in Board_Units (16.5: the same point in both skins).
    if (pointer !== undefined && pointer !== null) {
      pointerNode.style.display = 'block';
      pointerNode.style.left = `${(pointer.x / model.widthUnits) * 100}%`;
      pointerNode.style.top = `${pointer.y}%`;
      // At rest in the moon the planchette kneels under it (spec candlelight-costume, CND-42): standing on the aiming point it
      // covered the word REST, which is the one word a resting patient reads. The aiming dot stays exactly where it is.
      const zone = restZone(model.widthUnits);
      const resting = pointer.x >= zone.x && pointer.x <= zone.x + zone.w && pointer.y >= zone.y && pointer.y <= zone.y + zone.h;
      pointerNode.dataset.resting = String(resting);
      // How much of its light the planchette keeps (src/board/planchette.ts, CND-73): it thins out where its body would
      // stand on words, and only there. Over the doorway band's — the day and the time, the hint, the demo plaque, the
      // nurse's handle and the care control — it thins to a quarter so the day and the time keep reading (ATT-4; icu-nurse
      // review, finding 4): the aiming dot still marks the exact point, and the aimed Target's own cue carries the aim.
      // While a pause or a calibration holds the board it goes quiet too: it stood over "Paused for care." and over CALL's
      // word at 3 AM (nurse review). And it quiets further over the bottom band's words — the strip's sentence,
      // the spelling line, a pause message, an Alert panel, the camera's sign, the cannot-call band, the unconfirmed
      // notices, the open drawer and the wake-up card, where it knelt on the words and on the buttons at full ember
      // brightness (icu-nurse second pass, finding 6). Before this change both rules were by zone — all of the
      // top 20 units, and the whole board as soon as any bottom-band piece was on the screen — and the strip keeps its last
      // sentence, so the planchette was never seen at its light after the first sentence, nor on Level 3 at all.
      const band: Rect[] = [model.clock.rect, model.nurseHandle.rect, model.careControl.rect];
      if (model.visitorHint !== null) band.push(model.visitorHint.rect);
      if (model.demoBanner !== null) band.push(model.demoBanner.rect);
      const words: Rect[] = [];
      if (model.orientation !== null) words.push(model.orientation.bodyRect);
      if (model.strip.text.length > 0) words.push(model.strip.rect);
      if (model.spelling !== null) words.push(model.spelling.rect);
      if (model.pause !== null) words.push(model.pause.rect);
      if (model.alert !== null) words.push(model.alert.rect);
      if (model.cameraSign !== null) words.push(model.cameraSign.rect);
      if (model.cannotCall !== null) words.push(model.cannotCall.rect);
      if (model.unconfirmedNotices !== null) words.push(model.unconfirmedNotices.rect);
      if (model.nurseDrawer !== null) words.push(model.nurseDrawer.rect);
      pointerNode.style.setProperty('--pointer-fade', String(planchetteFade({ pointer, resting, held: model.pause !== null || model.costume.calibrating, band, words })));
      // Candlelight's flame in the planchette's window (src/skins/candlelight.dom.ts): as tall as the charge of the
      // Target being held. Only an echo of the arc on the Target, which stays the cue (7.8); Ward draws no flame.
      const charge = model.targets.reduce((tallest, t) => Math.max(tallest, t.chargeFraction), 0);
      pointerNode.style.setProperty('--planchette-charge', charge.toFixed(3));
      // The pool of candlelight follows the planchette (spec candlelight-costume, CND-12): centred on the aiming point.
      pool.style.setProperty('--pool-x', `${(pointer.x / model.widthUnits) * 100}%`);
      pool.style.setProperty('--pool-y', `${pointer.y}%`);
    } else {
      pointerNode.style.display = 'none';
      pool.style.setProperty('--pool-x', '50%');
      pool.style.setProperty('--pool-y', '50%');
    }

    // The living pieces of the candlelit board (spec candlelight-costume, CND-13 to CND-16): the costume view as custom
    // properties. The stylesheet reads them in Candlelight only; in Ward they are set and ignored.
    const costume = model.costume;
    root.style.setProperty('--skin-moon', costume.moon.toFixed(2));
    root.style.setProperty('--planchette-candle', costume.candle.toFixed(2));
    root.style.setProperty('--planchette-lean', costume.lean.toFixed(2));
    root.style.setProperty('--skin-mist', costume.mist.toFixed(3));
    root.dataset.calibrating = String(costume.calibrating);
    // The room lamp in the glass is whole only where nothing stands over it. Under a plate — the clock's on the wake-up
    // card, the needs and SPEAK on Levels 2 and 3, a prompt, an open Confirm_Offer — its bulb was painted on past the
    // plate's edge and read as a shape cut in half (the QA sweep): there only its glow is painted. The demo
    // mirror stands in the Rest_Zone (now on Level 1 too), nowhere near it.
    root.dataset.lamp = model.level === 1 && model.mode === 'board' && !model.targets.some((t) => t.kind === 'confirm') ? 'whole' : 'glow';
    // The simulated patient's face stands in the Rest_Zone (CND-19 as amended): the moon that cradles the zone
    // would show around the frame's edge, so the stylesheet lays it down while the face is there.
    root.dataset.restFace = String(model.mirror?.place === 'rest');

    // The ivory slip (CND-13): each letter on the slip is its own span so a new one fades in and the rest hold still.
    // The slip is the Spelling_Line dressed as ivory: it takes the line's own rectangle from the model, so the skin moves nothing.
    const slipKey = costume.slip.map((l) => l.letter).join('');
    if (slipKey !== slipSignature) {
      slipSignature = slipKey;
      slip.replaceChildren(...costume.slip.map((l) => {
        const span = el('span', 'candle-slip-letter');
        span.textContent = l.letter === ' ' ? '\u00A0' : l.letter;
        return span;
      }), slipCaret);
    }
    // The slip shows only while a word is being spelled, and never under an overlay that covers the line (the model's chargeability says so).
    const slipShown = model.spelling !== null && costume.slip.length > 0 && spelling.style.display !== 'none';
    if (slipShown) {
      slip.style.display = 'flex';
      place(slip, model.spelling.rect, model.widthUnits);
    } else {
      slip.style.display = 'none';
    }

    // The lens (CND-10): the letter under the glass is drawn larger, by the Target the pointer is on.
    let aimed: string | null = null;
    for (const t of model.targets) {
      if (t.chargeFraction > 0 || (pointer !== null && pointer !== undefined && t.chargeable
        && pointer.x >= t.rect.x && pointer.x <= t.rect.x + t.rect.w && pointer.y >= t.rect.y && pointer.y <= t.rect.y + t.rect.h)) {
        aimed = t.id;
      }
    }
    if (aimed !== aimedId) {
      aimedId = aimed;
      for (const [id, node] of targetNodes) node.dataset.aimed = String(id === aimed);
    }

    // The frost's warm exclusions (CND-32): every Target clears the frost round itself — a Target is a warm point behind
    // the pane, and frost cannot form where one shines through. The letter tiles show the pane through their faces; the
    // word plates keep their outline's 3:1 against the glass (frost in the cold corners cut CALL's to 2.67). The slip
    // and the spelled line, the Rest_Zone (the word REST and the moon) and the notices are blocked too. The patches come
    // from the screen as it is now, and the mask is rebuilt whenever they change: the letters arrive only after the
    // Orientation_Card closes.
    if (frostNode !== null) {
      const patches = frostPatchesFor(model, model.strip.rect, model.widthUnits);
      const signature = frostSignature(patches);
      if (signature !== frostMaskSignature) {
        frostMaskSignature = signature;
        setFrostMask(frostNode, patches, model.widthUnits);
      }
      // The thaw the pointer's light makes (CND-50): one soft circle in the same mask, moved to the pointer each frame.
      // It only clears frost, so it never touches what the patches keep clear (CND-32), and the ferns never move (CND-33).
      setFrostThaw(frostNode, frostThawFor(pointer));
    }
  }

  function setChimeState(state: 'playing' | 'stopped'): void {
    root.dataset.chime = state;
  }

  function printHandover(report: HandoverReport, printedAtText: string, invokePrint = true): void {
    printSheet.replaceChildren();
    const header = el('h1', 'print-header');
    header.textContent = HANDOVER_HEADER;
    const meta = el('p', 'print-meta');
    meta.textContent = `Printed: ${printedAtText}`;
    printSheet.append(header, meta);
    if (report.lines.length === 0) {
      const empty = el('p', 'print-empty');
      empty.textContent = HANDOVER_EMPTY_LINE;
      printSheet.appendChild(empty);
    } else {
      const list = document.createElement('ul');
      list.className = `${CLASS_PREFIX}print-list`;
      for (const line of report.lines) {
        const li = document.createElement('li');
        li.textContent = `${line.time} — ${line.text}`;
        list.appendChild(li);
      }
      printSheet.appendChild(list);
    }
    if (report.briefPauseCount > 0) {
      const footer = el('p', 'print-meta');
      footer.textContent = `Brief tracking pauses during period: ${report.briefPauseCount}`;
      printSheet.appendChild(footer);
    }
    if (invokePrint && typeof window !== 'undefined' && typeof window.print === 'function') {
      window.print();
    }
  }

  function stop(): void {
    stopped = true;
    cancelAnimationFrame(frameHandle);
    document.removeEventListener('keydown', onKeyDown);
    document.removeEventListener('pointerdown', onUnlockGesture, { capture: true } as EventListenerOptions);
    document.removeEventListener('keydown', onUnlockGesture, { capture: true } as EventListenerOptions);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('resize', onWindowResize);
  }

  return { root, previewVideoSlot, mirrorSlot, render, setChimeState, printHandover, stop };
}
