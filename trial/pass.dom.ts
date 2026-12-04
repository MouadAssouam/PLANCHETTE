// The page the camera pass drives (spec ghost-trial; dev only). The runner (scripts/trial.mjs) calls window.__trial.
//
// Each frame is drawn by the renderer and then read by the REAL adapter: createFaceTracker from
// src/tracking/landmarker.dom.ts, with its own options and its own poseFromMatrix and tracker reducer. The only
// stand-in is the video element: the canvas, with a currentTime that moves with the simulated clock. The vision
// module is the real one, wrapped only to note which delegate ran.
import { createFaceTracker } from '../src/tracking/landmarker.dom.ts';
import type { FaceTracker, LandmarkerOptionsLike, VisionModuleLike } from '../src/tracking/landmarker.dom.ts';
import { createFaceRenderer } from '../src/sim/face3d/renderer.dom.ts';
import { patientFor } from '../src/sim/face3d/patient.ts';
import type { Patient } from '../src/sim/face3d/patient.ts';
import type { HeadPose } from '../src/tracking/pose.ts';

const canvas = document.getElementById('face') as HTMLCanvasElement;
// blockUntilReady: every frame drawn here is read back at once by the landmarker, so none may be drawn before the shaders
// are compiled (in QA, when the renderer stopped holding the page for them).
const renderer = createFaceRenderer(canvas, { blockUntilReady: true });

type Clock = { currentTime: number; readyState: number };
const clock: Clock = { currentTime: 0, readyState: 4 };
// The canvas is the video: detectForVideo reads its pixels, and the adapter reads currentTime and readyState.
Object.defineProperty(canvas, 'currentTime', { get: () => clock.currentTime });
Object.defineProperty(canvas, 'readyState', { get: () => clock.readyState });

let delegate: 'GPU' | 'CPU' | 'none' = 'none';
let tracker: FaceTracker | null = null;
let frameIndex = 0;

async function visionNoted(): Promise<VisionModuleLike> {
  const real = (await import('@mediapipe/tasks-vision')) as unknown as VisionModuleLike;
  return {
    FilesetResolver: real.FilesetResolver,
    FaceLandmarker: {
      async createFromOptions(fileset: object, options: LandmarkerOptionsLike) {
        const made = await real.FaceLandmarker.createFromOptions(fileset, options);
        delegate = options.baseOptions?.delegate ?? 'none';
        return made;
      },
    },
  };
}

/** One frame of the trace, as the page reports it: the tracker's output and nothing else. */
export type FrameOut = [
  /** yaw, pitch, roll as the tracker reports them, or null when no face */
  number | null, number | null, number | null,
  /** flags: bit 0 yaw jump, bit 1 box jump, bit 2 slow */
  number,
  /** face centre x as a fraction of the frame, or -1 */
  number,
];

const api = {
  gpu: renderer.gpu,
  get delegate(): string {
    return delegate;
  },
  /** Draws a patient's face at a pose and returns a JPEG data URL (the contact sheet and for looking). */
  snapshot(seedOrPatient: number | Patient, pose: HeadPose | null): string {
    const patient = typeof seedOrPatient === 'number' ? patientFor(seedOrPatient) : seedOrPatient;
    renderer.setPatient(patient);
    renderer.draw(pose, 0);
    return canvas.toDataURL('image/jpeg', 0.85);
  },
  /**
   * One picture of several simulated faces, each at rest and 60 cm from the camera in its own light, with its seed and tone under it.
   * The faces are drawn, not people; this is the one picture of them that is kept in the repo.
   */
  contactSheet(patients: readonly Patient[], cols: number, cellW: number, cellH: number): string {
    const rows = Math.ceil(patients.length / cols);
    const sheet = document.createElement('canvas');
    sheet.width = cols * cellW;
    sheet.height = rows * cellH;
    const ctx = sheet.getContext('2d');
    if (ctx === null) throw new Error('no 2d context');
    ctx.fillStyle = '#222';
    ctx.fillRect(0, 0, sheet.width, sheet.height);
    patients.forEach((p, i) => {
      const near: Patient = { ...p, camera: { ...p.camera, distanceCm: 60, yawOffsetDeg: 0, pitchOffsetDeg: 0, frameX: 0, frameY: 0 } };
      renderer.setPatient(near);
      renderer.draw({ yawDeg: 0, pitchDeg: 0, rollDeg: 0 }, i);
      const x = (i % cols) * cellW;
      const y = Math.floor(i / cols) * cellH;
      // crop to the middle of the frame, where the face is, at the cell's shape
      const sw = 360;
      const sh = Math.round((sw * cellH) / cellW);
      ctx.drawImage(canvas, (640 - sw) / 2, 480 / 2 - sh / 2 - 20, sw, sh, x, y, cellW, cellH);
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(x, y + cellH - 22, cellW, 22);
      ctx.fillStyle = '#fff';
      ctx.font = '13px sans-serif';
      ctx.fillText(`seed ${p.seed}  tone ${p.face.skinTone}  ${p.light.kind}  ${p.face.item === 'none' ? '' : p.face.item}`, x + 6, y + cellH - 7);
    });
    return sheet.toDataURL('image/jpeg', 0.82);
  },
  /** Starts a fresh landmarker for a patient: no tracking state carries over from the patient before. */
  async begin(patient: Patient): Promise<string> {
    tracker?.close();
    renderer.setPatient(patient);
    frameIndex = 0;
    clock.currentTime = 0;
    delegate = 'none';
    tracker = createFaceTracker({ video: canvas as unknown as { currentTime: number }, vision: visionNoted, nowMs: () => 0 });
    const ok = await tracker.load();
    if (!ok) throw new Error('landmarker did not load');
    return delegate;
  },
  /**
   * Draws and reads a list of frames: each is [yaw, pitch, roll or null for no face, tMs]. The tracker steps on the
   * simulated clock, so its gaps, frame rate and jumps are the simulated camera's.
   */
  frames(list: readonly (readonly [number | null, number | null, number | null, number])[]): FrameOut[] {
    if (tracker === null) throw new Error('begin() first');
    const out: FrameOut[] = [];
    for (const [yaw, pitch, roll, tMs] of list) {
      const pose = yaw === null || pitch === null || roll === null ? null : { yawDeg: yaw, pitchDeg: pitch, rollDeg: roll };
      renderer.draw(pose, frameIndex++);
      clock.currentTime = tMs / 1000 + 1e-6 * frameIndex;
      tracker.poll(tMs);
      const s = tracker.state;
      const p = s.pose;
      out.push([
        p === null ? null : p.yawDeg, p === null ? null : p.pitchDeg, p === null ? null : p.rollDeg,
        (s.yawJump ? 1 : 0) | (s.boxJump ? 2 : 0) | (s.slow ? 4 : 0),
        s.lastFace === null || p === null ? -1 : s.lastFace.centreX ?? -1,
      ]);
    }
    return out;
  },
  /** Where the time goes: draw (forced to finish) and read, per frame, in ms. */
  profile(n: number): { drawMs: number; readMs: number } {
    if (tracker === null) throw new Error('begin() first');
    const gl = canvas.getContext('webgl2') as WebGL2RenderingContext;
    const px = new Uint8Array(4);
    let draw = 0;
    let read = 0;
    for (let i = 0; i < n; i++) {
      const t0 = performance.now();
      renderer.draw({ yawDeg: 0, pitchDeg: 0, rollDeg: 0 }, frameIndex++);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const t1 = performance.now();
      clock.currentTime = (i + 1) / 30;
      tracker.poll((i + 1) * 33);
      const t2 = performance.now();
      draw += t1 - t0;
      read += t2 - t1;
    }
    return { drawMs: draw / n, readMs: read / n };
  },
  end(): void {
    tracker?.close();
    tracker = null;
  },
};
(window as unknown as { __trial: typeof api }).__trial = api;
export type TrialApi = typeof api;
