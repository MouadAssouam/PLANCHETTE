// The replay of a simulated patient (spec ghost-trial, task 9; GT-18, GT-19). Loaded only by a dynamic import() from src/main.ts
// on the ?trial=<seed> link, so the patient bundle does not carry the face renderer or the trial code (GT-2).
//
// It plays the camera pass saved in a pose trace: the board moves with the tracker's pose from the trace, through the
// calibration measured on that same trace, in a Demo_Session. The drawn head, in the pose it was drawn at, goes where the
// live preview goes, mirrored like the preview, under the caption "Simulated patient <seed>. No camera.". The preview slot is
// the model's own, so it never covers a Target, an alert or the orientation card, and the model hides it there (CAM-6).
//
// At most 30 frames a second are drawn, none while the tab is hidden, and nothing flashes: the picture moves with the head and
// nothing else. A trace saved by the dev-only recorder (no drawn pose, no patient) plays the same way, with no face to draw.
//
// The replay starts after the calibration sweep and loops back to the end of it when the trace ends.

import { TRIAL_REPLAY_SAVED_LABEL, trialReplayLabel, trialReplayMissing } from '../copy/index.ts';
import { patientFor } from '../sim/face3d/patient.ts';
import { createFaceRenderer } from '../sim/face3d/renderer.dom.ts';
import type { FaceRenderer } from '../sim/face3d/renderer.dom.ts';
import { rowIndexAt, validateTrace } from '../sim/trace.ts';
import type { PoseTrace } from '../sim/trace.ts';
import { calibrateOnTrace, prepareTrace, traceSampler } from '../board/trial-board.ts';
import type { PointerFrame } from '../board/sim-runner.ts';

/** At most this many frames a second of the drawn face (GT-18). */
export const REPLAY_FPS = 30;

export type Replay = {
  readonly seed: number;
  pointer(tMs: number): PointerFrame;
  draw(nowMs: number): void;
  stop(): void;
};

const CALIBRATION_FALLBACK_MS = 25_000;

/**
 * The saved traces: the worst cases the report links to, and any trace the dev-only recorder made, as files in src/trial/traces/.
 * Vite makes one lazy chunk of each, so a trace loads only when its replay is asked for, and nothing here uses the network API.
 */
const savedTraces = import.meta.glob<unknown>('./traces/*.json', { import: 'default' });

async function loadSavedTrace(seed: number): Promise<PoseTrace | null> {
  const load = savedTraces[`./traces/${seed}.json`];
  if (load === undefined) return null;
  try {
    const checked = validateTrace(await load());
    return checked.ok ? checked.trace : null;
  } catch {
    return null;
  }
}

function note(slot: HTMLElement, text: string): HTMLElement {
  const el = document.createElement('div');
  el.textContent = text;
  el.style.cssText = 'font-size:2.5vmin;line-height:1.2;text-align:center;padding:2px 4px;';
  slot.appendChild(el);
  return el;
}

/** Loads the replay for a seed into the preview slot. Never throws: with no saved trace it says so and the board stays as it is. */
export async function loadReplay(seed: number, slot: HTMLElement): Promise<Replay> {
  const trace = await loadSavedTrace(seed);
  const mounted: HTMLElement[] = [];
  if (trace === null) {
    mounted.push(note(slot, trialReplayMissing(seed)));
    return {
      seed,
      pointer: (tMs) => ({ sample: { tMs, position: null, pose: null, source: 'demo' }, targetId: null }),
      draw: () => undefined,
      stop: () => mounted.forEach((el) => el.remove()),
    };
  }

  const run = prepareTrace(trace);
  const last = trace.rows[trace.rows.length - 1];
  const endMs = last === undefined ? 0 : last[0];
  const sweep = trace.marks?.find((m) => m.kind === 'calibration');
  const calEndMs = sweep?.endMs ?? Math.min(CALIBRATION_FALLBACK_MS, endMs / 2);
  const calibration = calibrateOnTrace(run, 0, calEndMs).calibration;
  const spanMs = Math.max(1000, endMs - calEndMs);
  let startedAt: number | null = null;
  const traceTime = (nowMs: number): number => {
    if (startedAt === null) startedAt = nowMs;
    return calEndMs + ((nowMs - startedAt) % spanMs);
  };
  // The camera pointer needs time that only moves forward, and the trace loops: each pass gets a pointer of its own.
  let loop = -1;
  let pointerFn = traceSampler(run, calibration);
  const loopOf = (nowMs: number): number => (startedAt === null ? 0 : Math.floor((nowMs - startedAt) / spanMs));

  // The drawn face, only for a trace that has the drawn poses and a patient to draw (a simulated patient's own pass).
  let renderer: FaceRenderer | null = null;
  if (trace.source === 'trial' && trace.drawn !== undefined) {
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'width:100%;height:100%;object-fit:cover;display:block;transform:scaleX(-1);';
    canvas.setAttribute('aria-hidden', 'true');
    slot.appendChild(canvas);
    mounted.push(canvas);
    try {
      renderer = createFaceRenderer(canvas);
      renderer.setPatient(patientFor(trace.seed ?? seed));
    } catch {
      renderer = null;   // no WebGL2: the caption still says what this is
    }
  }
  mounted.push(note(slot, trace.source === 'trial' ? trialReplayLabel(trace.seed ?? seed) : TRIAL_REPLAY_SAVED_LABEL));

  let lastDrawMs = -Infinity;
  let frameIndex = 0;
  return {
    seed,
    pointer(tMs: number): PointerFrame {
      const t = traceTime(tMs);
      const nowLoop = loopOf(tMs);
      if (nowLoop !== loop) { loop = nowLoop; pointerFn = traceSampler(run, calibration); }
      const frame = pointerFn(t);
      // The engine's clock is the app's; the pose and its age are the trace's. A replay is never the patient (SAF-10).
      return { sample: { ...frame.sample, tMs, source: 'demo' }, targetId: null };
    },
    draw(nowMs: number): void {
      if (renderer === null || document.hidden) return;
      if (nowMs - lastDrawMs < 1000 / REPLAY_FPS) return;
      lastDrawMs = nowMs;
      const i = rowIndexAt(trace.rows, traceTime(nowMs));
      const d = i < 0 ? null : trace.drawn?.[i] ?? null;
      renderer.draw(d === null ? null : { yawDeg: d[0], pitchDeg: d[1], rollDeg: d[2] }, frameIndex++);
    },
    stop(): void {
      renderer?.dispose();
      mounted.forEach((el) => el.remove());
    },
  };
}
