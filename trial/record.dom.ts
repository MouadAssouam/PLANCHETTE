// The dev-only pose recorder (spec ghost-trial, task 10; GT-19). It runs the real face tracker on the camera and saves ONLY the
// tracker's output per frame, in the pose-trace format of src/sim/trace.ts: head angles, the tracker's flags and the face's place
// in the frame. It never reads a pixel of the picture, never draws one to a canvas and never keeps a landmark. The file it makes
// is a plain JSON file with no image in it, and the format has no room for one.
//
// Not an input of the production build (vite builds index.html only), so the patient promise "Nothing is recorded" stays true.
import { createFaceTracker } from '../src/tracking/landmarker.dom.ts';
import type { FaceTracker } from '../src/tracking/landmarker.dom.ts';
import { flagsOf, rowFor, TRACE_FORMAT, TRACE_VERSION } from '../src/sim/trace.ts';
import type { PoseTrace, TraceRow } from '../src/sim/trace.ts';

const video = document.getElementById('cam') as HTMLVideoElement;
const startButton = document.getElementById('start') as HTMLButtonElement;
const recButton = document.getElementById('rec') as HTMLButtonElement;
const stopButton = document.getElementById('stop') as HTMLButtonElement;
const seedInput = document.getElementById('seed') as HTMLInputElement;
const log = document.getElementById('log') as HTMLElement;

let tracker: FaceTracker | null = null;
let stream: MediaStream | null = null;
let recording = false;
let rows: TraceRow[] = [];
let t0 = 0;
let raf = 0;

function say(text: string): void {
  log.textContent = text;
}

function loop(): void {
  raf = requestAnimationFrame(loop);
  const now = performance.now();
  if (tracker === null) return;
  const before = tracker.state;
  tracker.poll(now);
  const s = tracker.state;
  if (!recording || s === before) return;   // the tracker makes a new state only for a new video frame
  const pose = s.pose;
  rows.push(rowFor(now - t0, pose, flagsOf(s), pose === null || s.lastFace === null ? -1 : s.lastFace.centreX ?? -1));
  if (rows.length % 30 === 0) say(`Saving angles: ${rows.length} frames.`);
}

startButton.addEventListener('click', async () => {
  startButton.disabled = true;
  say('Asking for the camera...');
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' } });
  } catch {
    say('The camera could not be started. Check the permission and that no other app uses it.');
    startButton.disabled = false;
    return;
  }
  video.srcObject = stream;
  await video.play();
  tracker = createFaceTracker({ video, nowMs: () => performance.now() });
  if (!(await tracker.load())) {
    say('The face model could not be loaded.');
    return;
  }
  say('The camera is on. Press Start saving angles when the volunteer is ready.');
  recButton.disabled = false;
  raf = requestAnimationFrame(loop);
});

recButton.addEventListener('click', () => {
  rows = [];
  t0 = performance.now();
  recording = true;
  recButton.disabled = true;
  stopButton.disabled = false;
  say('Saving angles: 0 frames.');
});

stopButton.addEventListener('click', () => {
  recording = false;
  cancelAnimationFrame(raf);
  tracker?.close();
  stream?.getTracks().forEach((track) => track.stop());
  const seed = Math.max(1, Math.trunc(Number(seedInput.value)) || 900001);
  const trace: PoseTrace = {
    format: TRACE_FORMAT,
    version: TRACE_VERSION,
    source: 'recorder',
    seed,
    note: 'Head angles and tracker flags only. No video, no image.',
    rows,
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(trace)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${seed}.json`;
  a.click();
  URL.revokeObjectURL(url);
  say(`Saved ${rows.length} frames to ${seed}.json. Put the file in public/trial-traces/ and open /?trial=${seed} to replay it through the board.`);
  stopButton.disabled = true;
  startButton.disabled = false;
});
