// The gate (spec ghost-trial, task 2; GT-4): the real face_landmarker.task, with the exact options of
// src/tracking/landmarker.dom.ts, looks at a rendered plain face at rest in daylight. It must find the face in at least
// 99% of frames and read yaw and pitch within 3 degrees of the drawn ones once the rest offset is removed.
//
//   node scripts/trial-gate.mjs [--url http://localhost:5199] [--out .scratch/gate.json]
import { writeFileSync, mkdirSync } from 'node:fs';
import { launchHeaded, openPassPage, startServer } from './trial-lib.mjs';

const args = process.argv.slice(2);
const flag = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback; };

export const PLAIN_PATIENT = {
  seed: 0,
  face: { headWidth: 1, jaw: 1, noseLength: 1, noseWidth: 1, browHeight: 0, eyeSpacing: 1, age: 0.2, skinTone: Number(flag('--tone', 4)), hair: 'short', hairColour: 1, glasses: false, item: 'none', texture: 0.3 },
  light: { kind: 'daylight', side: 1, strength: 1 },
  camera: { distanceCm: Number(flag('--distance', 60)), angleDeg: 0, yawOffsetDeg: 0, pitchOffsetDeg: 0, fps: 30, noise: 0.005, blurPx: 0.3, frameX: 0, frameY: 0 },
  profile: null,
  rest: { yawDeg: 0, pitchDeg: 0, rollDeg: 0 },
};

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : NaN; };

async function main() {
  const external = flag('--url', null);
  const server = external ? null : await startServer();
  const base = external ?? server.url;
  const browser = await launchHeaded();
  const page = await openPassPage(browser, base);
  const gpu = await page.evaluate(() => window.__trial.gpu);
  const delegate = await page.evaluate((p) => window.__trial.begin(p), PLAIN_PATIENT);

  // rest: 300 frames at 30 fps; then holds at poses (15 frames each, after 10 frames to settle)
  const frames = [];
  let t = 0;
  const push = (pose, n, label) => { for (let i = 0; i < n; i++) { frames.push({ pose, t: Math.round(t), label }); t += 1000 / 30; } };
  push({ yawDeg: 0, pitchDeg: 0, rollDeg: 0 }, 300, 'rest');
  const poses = [];
  for (const yaw of [-24, -15, -8, 8, 15, 24]) poses.push({ yawDeg: yaw, pitchDeg: 0, rollDeg: 0 });
  for (const pitch of [-14, -8, 8, 14]) poses.push({ yawDeg: 0, pitchDeg: pitch, rollDeg: 0 });
  for (const roll of [-12, 12]) poses.push({ yawDeg: 0, pitchDeg: 0, rollDeg: roll });
  for (const pose of poses) { push({ yawDeg: 0, pitchDeg: 0, rollDeg: 0 }, 6, 'return'); push(pose, 24, 'pose'); }
  const out = await page.evaluate((list) => window.__trial.frames(list), frames.map((f) => [f.pose.yawDeg, f.pose.pitchDeg, f.pose.rollDeg, f.t]));
  await browser.close();
  await server?.close();

  const rest = out.slice(0, 300).map((o, i) => ({ o, f: frames[i] }));
  const found = (rows) => rows.filter((r) => r.o[0] !== null).length / rows.length;
  const restRows = rest.slice(30);   // let the tracker settle for 1 s
  const restOffset = { yaw: median(restRows.filter((r) => r.o[0] !== null).map((r) => r.o[0])), pitch: median(restRows.filter((r) => r.o[0] !== null).map((r) => r.o[1])), roll: median(restRows.filter((r) => r.o[0] !== null).map((r) => r.o[2])) };
  const err = (r) => ({ yaw: (r.o[0] - restOffset.yaw) - r.f.pose.yawDeg, pitch: (r.o[1] - restOffset.pitch) - r.f.pose.pitchDeg, roll: (r.o[2] - restOffset.roll) - r.f.pose.rollDeg });
  const restErr = restRows.filter((r) => r.o[0] !== null).map(err);
  const poseRows = out.map((o, i) => ({ o, f: frames[i] })).filter((r) => r.f.label === 'pose').filter((_, i) => i % 24 >= 8);   // the settled part of each hold
  const poseErr = poseRows.filter((r) => r.o[0] !== null).map((r) => ({ ...err(r), drawn: r.f.pose }));
  const worst = (rows, key) => Math.max(...rows.map((e) => Math.abs(e[key])));
  const result = {
    gpu, delegate,
    plain: { tone: PLAIN_PATIENT.face.skinTone, distanceCm: PLAIN_PATIENT.camera.distanceCm },
    restFrames: restRows.length, restFound: found(restRows), restOffsetDeg: restOffset,
    restMaxErrDeg: { yaw: worst(restErr, 'yaw'), pitch: worst(restErr, 'pitch') },
    poseFound: found(poseRows),
    poseMaxErrDeg: { yaw: worst(poseErr, 'yaw'), pitch: worst(poseErr, 'pitch'), roll: worst(poseErr, 'roll') },
    byPose: poses.map((p, k) => {
      const rows = poseErr.filter((e) => e.drawn === undefined ? false : e.drawn.yawDeg === p.yawDeg && e.drawn.pitchDeg === p.pitchDeg && e.drawn.rollDeg === p.rollDeg);
      return { drawn: p, n: rows.length, yawErr: median(rows.map((e) => e.yaw)), pitchErr: median(rows.map((e) => e.pitch)), rollErr: median(rows.map((e) => e.roll)) };
    }),
  };
  result.pass = result.restFound >= 0.99 && result.restMaxErrDeg.yaw < 3 && result.restMaxErrDeg.pitch < 3;
  mkdirSync('.scratch', { recursive: true });
  writeFileSync(flag('--out', '.scratch/gate.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.pass ? 0 : 1);
}
main().catch((e) => { console.error(e); process.exit(2); });
