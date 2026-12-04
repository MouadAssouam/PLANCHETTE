// The face's window (spec candlelight-costume, CND-19, CND-20; redrawn as CND-75). Loaded only by a dynamic
// import() from src/main.ts on a demo link, so the patient bundle carries neither the face renderer nor this file (GT-2).
//
// A pane of dark glass above the board shows the simulated patient's 3D face from src/sim/face3d, mirrored the way the live
// preview is: the renderer's whole picture, with the trial's pale ward wall and pillow drawn as the board's own glass
// (uGlass), and the planchette moves with it. When the face is out of view the glass clouds over and says "Face out of view".
// It is labelled "Simulated patient. No camera."
//
// It is never shown in a patient session and never while the camera is on (CAM-6): main.ts asks for it only on a demo
// link, and stops it the moment the camera starts. At most 30 frames a second are drawn, none while the tab is hidden, and
// nothing flashes: the clouding fades over the skin's fade time.

import { MIRROR_CLOUD_LINE, MIRROR_LABEL } from '../copy/index.ts';
import { bedsidePatientFor, profileFor } from '../sim/face3d/patient.ts';
import type { Patient } from '../sim/face3d/patient.ts';
import { GHOST_PROFILES } from '../sim/profiles.ts';
import { createFaceRenderer } from '../sim/face3d/renderer.dom.ts';
import type { FaceRenderer } from '../sim/face3d/renderer.dom.ts';
import type { HeadPose } from '../tracking/pose.ts';

/** At most this many frames a second of the drawn face. */
export const MIRROR_FPS = 30;

/**
 * A colour as a browser reports it in a computed style — `#rrggbb`, `rgb(r, g, b)`, `rgba(r, g, b, a)`, `rgb(r g b / a)`
 * or `color(srgb r g b / a)` — as its 8-bit red, green and blue. Null for anything else. Pure; the alpha is not used: the
 * glass is drawn opaque.
 */
export function parseCssColour(text: string): [number, number, number] | null {
  const s = text.trim().toLowerCase();
  const byte = (value: number): number => Math.round(Math.min(255, Math.max(0, value)));
  if (/^#[0-9a-f]{3}$/.test(s)) return [byte(parseInt(s[1]! + s[1]!, 16)), byte(parseInt(s[2]! + s[2]!, 16)), byte(parseInt(s[3]! + s[3]!, 16))];
  if (/^#[0-9a-f]{6}$/.test(s)) return [byte(parseInt(s.slice(1, 3), 16)), byte(parseInt(s.slice(3, 5), 16)), byte(parseInt(s.slice(5, 7), 16))];
  const number = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/;
  const channel = (parts: readonly string[]): [number, number, number] | null => {
    if (parts.length < 3 || parts.some((part) => !number.test(part))) return null;
    return [Number(parts[0]), Number(parts[1]), Number(parts[2])];
  };
  const rgb = /^rgba?\(([^)]*)\)$/.exec(s);
  if (rgb !== null) {
    const triple = channel(rgb[1]!.split(/[\s,/]+/).filter((part) => part.length > 0));
    return triple === null ? null : triple.map(byte) as [number, number, number];
  }
  const color = /^color\(srgb\s+([^)]*)\)$/.exec(s);
  if (color !== null) {
    const triple = channel(color[1]!.split(/[\s/]+/).filter((part) => part.length > 0));
    return triple === null ? null : triple.map((value) => byte(value * 255)) as [number, number, number];
  }
  return null;
}

/**
 * The pane's own colour, as the stylesheet paints it (`--face-glass`, candlelight.css), in the renderer's units: each
 * channel 0 to 1, as it is shown. Null where it cannot be read — no document, or a colour this does not know — and the
 * renderer then draws the ward's wall behind the face, as it always did.
 */
export function glassColour(glass: HTMLElement): [number, number, number] | null {
  let shown: string;
  try {
    shown = getComputedStyle(glass).backgroundColor;
  } catch {
    return null;
  }
  const rgb = parseCssColour(shown);
  return rgb === null ? null : [rgb[0] / 255, rgb[1] / 255, rgb[2] / 255];
}

/** The state of the face in the glass: still being made ready, drawn at least once, or none to draw. */
export type MirrorFace = 'pending' | 'drawn' | 'none';

/** The mirror, once it is on the page. */
export type Mirror = {
  readonly canvas: HTMLCanvasElement;
  /**
   * `pending` while the renderer is there and has not drawn a face yet — its shaders are compiling, which on a real GPU
   * takes seconds; `drawn` once it has; `none` where WebGL2 is missing and the glass stays clouded. The wake-up card waits
   * for the face while it is pending, so that the first screen shows it (src/board/demo-card.ts).
   */
  readonly face: MirrorFace;
  /**
   * Draws the face in `pose`; a null pose clouds the mirror over. Returns whether this call drew a face: false while the
   * shaders are still compiling.
   */
  draw(pose: HeadPose | null, nowMs: number): boolean;
  /** Sets the face the mirror shows, when the simulated patient changes. */
  setSeed(seed: number): void;
  /** Removes the mirror from its slot and lets the graphics context go. */
  stop(): void;
};

/**
 * The patient the window shows for a seed: a simulated patient's own profile (src/sim/profiles), drawn as at the bedside —
 * the same framing for everyone, the breathing tube, and the signs of the condition (bedsidePatientFor).
 */
export function mirrorPatientFor(seed: number): Patient {
  return bedsidePatientFor(seed, GHOST_PROFILES.find((profile) => profile.seed === seed) ?? profileFor(seed));
}

/** The class prefix every element of the board carries (structure.md: targets and pieces are findable by it). */
const CLASS_PREFIX = 'planchette-';

/** One element of the mirror's frame, styled by its class in candlelight.css. */
function part(className: string, tag = 'div'): HTMLElement {
  const node = document.createElement(tag);
  node.className = CLASS_PREFIX + className;
  return node;
}

/**
 * The caption in three pieces — who it is, its number, and that no camera is behind it — so that a narrow place (the
 * Rest_Zone, on Levels 2 and 3; CND-19 as amended) breaks the line between them, never inside a piece:
 * "Simulated patient" over "3604. No camera." The text is the same as MIRROR_LABEL's, to the letter.
 */
function setLabel(label: HTMLElement, seed: number): void {
  const text = MIRROR_LABEL(seed);
  const number = ` ${seed}.`;
  const who = text.indexOf(number);
  const cut = text.indexOf(' No camera.');
  if (who < 0 || cut < 0) {
    label.textContent = text;
    return;
  }
  const nodes: (HTMLElement | string)[] = [];
  [text.slice(0, who), text.slice(who + 1, cut), text.slice(cut + 1)].forEach((piece, i) => {
    const span = part('candle-mirror-piece', 'span');
    span.textContent = piece;
    if (i > 0) nodes.push(' ');
    nodes.push(span);
  });
  label.replaceChildren(...nodes);
}

/**
 * Puts the window into `slot`: a pane of the board's dark glass holding a canvas and its caption. Never throws: without
 * WebGL2 the pane still stands, with the caption, and the glass stays clouded, so the page says what it would have shown.
 */
export function createMirror(slot: HTMLElement, seed: number): Mirror {
  const frame = part('candle-mirror');
  frame.setAttribute('aria-hidden', 'true');
  const glass = part('candle-mirror-glass');
  const canvas = document.createElement('canvas');
  canvas.className = `${CLASS_PREFIX}candle-mirror-face`;
  const cloud = part('candle-mirror-cloud');
  cloud.textContent = MIRROR_CLOUD_LINE;
  const label = part('candle-mirror-label');
  setLabel(label, seed);
  glass.append(canvas, cloud);
  frame.append(glass, label);
  slot.appendChild(frame);

  // The pane's colour is read now that the glass is on the page, and given to the renderer: the wall and the pillow behind
  // the patient are drawn in it, to the bit, so the picture has no edge of its own in the glass (CND-75).
  const glassRgb = glassColour(glass);
  let renderer: FaceRenderer | null = null;
  let frameIndex = 0;
  let lastDrawMs = -Infinity;
  let patient = mirrorPatientFor(seed);
  try {
    renderer = createFaceRenderer(canvas, { glass: glassRgb });
    renderer.setPatient(patient);
  } catch {
    renderer = null;   // no WebGL2 here: the pane stays clouded and says why it has no face
  }

  // Without WebGL2 the glass is clouded from the first frame. With a renderer it stays clear and empty until the face is
  // drawn: "Face out of view" would not be true while the shaders compile.
  let face: MirrorFace = renderer === null ? 'none' : 'pending';
  const setFace = (value: MirrorFace): void => {
    face = value;
    frame.dataset.face = value;
  };
  setFace(face);

  const setCloud = (clouded: boolean): void => {
    frame.dataset.clouded = String(clouded);
  };
  setCloud(renderer === null);

  return {
    canvas,
    get face(): MirrorFace {
      return face;
    },
    setSeed(next: number): void {
      patient = mirrorPatientFor(next);
      renderer?.setPatient(patient);
      setLabel(label, next);
    },
    draw(pose, nowMs): boolean {
      if (renderer === null || document.hidden) return false;
      if (nowMs - lastDrawMs < 1000 / MIRROR_FPS) return false;
      lastDrawMs = nowMs;
      if (pose === null) {
        setCloud(true);
        return false;
      }
      if (!renderer.draw(pose, frameIndex)) return false;   // still compiling: the glass stays clear and empty
      frameIndex += 1;
      setCloud(false);
      if (face !== 'drawn') setFace('drawn');
      return true;
    },
    stop(): void {
      renderer?.dispose();
      frame.remove();
    },
  };
}
