// One contact sheet of 24 simulated faces (spec ghost-trial, GT-17): docs/experiments/ghost-trial-faces.jpg.
// The faces are drawn, not people. The sheet picks at most three patients of each skin tone, in seed order, so every tone is in it.
import { writeFileSync } from 'node:fs';
import { patientFor } from '../src/sim/face3d/patient.ts';
import { launchHeaded, openPassPage, startServer } from './trial-lib.mjs';

const picked = [];
const perTone = new Array(10).fill(0);
for (let seed = 1; picked.length < 24 && seed < 2000; seed++) {
  const p = patientFor(seed);
  if (perTone[p.face.skinTone] >= (picked.length < 20 ? 2 : 3)) continue;
  perTone[p.face.skinTone]++;
  picked.push(p);
}
picked.sort((a, b) => a.face.skinTone - b.face.skinTone || a.seed - b.seed);

const server = await startServer();
const browser = await launchHeaded();
const page = await openPassPage(browser, server.url);
const url = await page.evaluate(([patients]) => window.__trial.contactSheet(patients, 6, 320, 240), [picked]);
writeFileSync('docs/experiments/ghost-trial-faces.jpg', Buffer.from(url.split(',')[1], 'base64'));
console.log('contact sheet of', picked.length, 'faces; seeds', picked.map((p) => p.seed).join(', '));
await browser.close();
await server.close();
