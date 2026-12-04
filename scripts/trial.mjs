// npm run trial: the ghost trial (spec ghost-trial). Plain Node, no dependencies beyond the repo's own.
//
//   npm run trial -- [--n 10000] [--from 1] [--workers 4] [--cores 16] [--out .scratch/trial] [--resume]
//                    [--stage pass|analyze|report|all] [--time-limit-min 0]
//
// Stages:
//   pass     the camera pass: every patient's own motion is drawn, the real landmarker reads every frame, and the tracker's output is
//            saved as a pose trace in <out>/<seed>.trace.json.gz (headed Chromium, --workers pages at once)
//   analyze  the board on each trace, the fast-path check and the long runs, in worker threads (--cores); <out>/<seed>.result.json.gz
//   report   docs/experiments/ghost-trial.md and ghost-trial.csv, from the results
//   all      the three in turn
// --resume skips patients that already have their output. Without it, a stage starts over. Never fewer than 10,000 patients
// for a full trial; a smaller --n is for timing and for the 200-patient run.
//
// This is not part of check:task and not part of the task gate.
import { existsSync, mkdirSync, readdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { launchHeaded, startServer } from './trial-lib.mjs';
import { hasTrace, runPatientPass, saveTrace } from './trial-pass.mjs';
import { resultPath } from './trial-analyze-one.mjs';

const args = process.argv.slice(2);
const flag = (name, fallback) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] !== undefined && !args[i + 1].startsWith('--') ? args[i + 1] : fallback; };
const has = (name) => args.includes(name);

const N = Number(flag('--n', 10000));
const FROM = Number(flag('--from', 1));
const PAGES = Number(flag('--workers', 4));
const CORES = Number(flag('--cores', Math.max(1, Math.min(cpus().length - 4, 18))));
const OUT = flag('--out', '.scratch/trial');
const RESUME = has('--resume');
const STAGE = flag('--stage', 'all');
const TIME_LIMIT_MS = Number(flag('--time-limit-min', 0)) * 60_000;
const seeds = Array.from({ length: N }, (_, i) => FROM + i);
const started = Date.now();
const stamp = () => `[${Math.round((Date.now() - started) / 1000)}s]`;

mkdirSync(OUT, { recursive: true });

async function passStage() {
  const todo = seeds.filter((s) => !(RESUME && hasTrace(OUT, s)));
  console.log(`${stamp()} pass: ${todo.length} of ${seeds.length} patients, ${PAGES} pages`);
  if (todo.length === 0) return;
  const server = await startServer();
  const browser = await launchHeaded();
  const meta = { gpu: null, delegate: null, frames: 0, patients: 0, ms: 0 };
  let next = 0;
  let frames = 0;
  let done = 0;
  const t0 = Date.now();

  const openPage = async () => {
    const context = await browser.newContext({ viewport: { width: 700, height: 520 } });
    const page = await context.newPage();
    page.on('pageerror', (e) => appendFileSync(join(OUT, 'failed.log'), `pageerror ${String(e).slice(0, 300)}\n`));
    await page.goto(`${server.url}/trial/index.html`);
    await page.waitForFunction(() => window.__trial !== undefined, null, { timeout: 120000 });
    if (meta.gpu === null) meta.gpu = await page.evaluate(() => window.__trial.gpu);
    return { context, page };
  };

  const worker = async () => {
    let handle = await openPage();
    for (;;) {
      if (TIME_LIMIT_MS > 0 && Date.now() - started > TIME_LIMIT_MS) break;
      const seed = todo[next++];
      if (seed === undefined) break;
      let ok = false;
      for (let attempt = 0; attempt < 3 && !ok; attempt++) {
        try {
          const r = await runPatientPass(handle.page, seed);
          saveTrace(OUT, r.trace);
          frames += r.frames;
          meta.delegate = r.delegate;
          ok = true;
        } catch (error) {
          appendFileSync(join(OUT, 'failed.log'), `seed ${seed} attempt ${attempt}: ${String(error).slice(0, 300)}\n`);
          try { await handle.context.close(); } catch { /* the page is gone */ }
          handle = await openPage();
        }
      }
      done++;
      if (done % 25 === 0 || done === todo.length) {
        const sec = (Date.now() - t0) / 1000;
        const fps = frames / sec;
        const left = todo.length - done;
        console.log(`${stamp()} pass: ${done}/${todo.length}  ${Math.round(fps)} frames/s  about ${Math.round(frames / Math.max(1, done))} frames/patient  ETA ${(left * (frames / Math.max(1, done)) / fps / 3600).toFixed(2)} h`);
      }
    }
    try { await handle.context.close(); } catch { /* closed */ }
  };
  await Promise.all(Array.from({ length: PAGES }, worker));
  meta.frames = frames;
  meta.patients = done;
  meta.ms = Date.now() - t0;
  writeFileSync(join(OUT, 'pass-meta.json'), JSON.stringify({ ...meta, pages: PAGES, finished: new Date().toISOString() }, null, 2));
  console.log(`${stamp()} pass finished: ${done} patients, ${frames} frames, ${Math.round(frames / (meta.ms / 1000))} frames/s, GPU ${meta.gpu}, delegate ${meta.delegate}`);
  await browser.close();
  await server.close();
}

async function analyzeStage() {
  const have = new Set(readdirSync(OUT).filter((n) => n.endsWith('.trace.json.gz')).map((n) => Number(n.split('.')[0])));
  const todo = seeds.filter((s) => have.has(s) && !(RESUME && existsSync(resultPath(OUT, s))));
  console.log(`${stamp()} analyze: ${todo.length} patients on ${CORES} worker threads`);
  if (todo.length === 0) return;
  let next = 0;
  let done = 0;
  let failed = 0;
  const t0 = Date.now();
  await new Promise((resolve) => {
    const pool = Array.from({ length: Math.min(CORES, todo.length) }, () => new Worker(new URL('./trial-worker.mjs', import.meta.url), { workerData: { dir: OUT, options: {} } }));
    let live = pool.length;
    const feed = (w) => {
      const seed = todo[next++];
      if (seed === undefined) { w.terminate().then(() => { if (--live === 0) resolve(); }); return; }
      w.postMessage(seed);
    };
    for (const w of pool) {
      w.on('message', (m) => {
        done++;
        if (!m.ok) { failed++; appendFileSync(join(OUT, 'failed.log'), `analyze seed ${m.seed}: ${m.error}\n`); }
        if (done % 50 === 0 || done === todo.length) console.log(`${stamp()} analyze: ${done}/${todo.length}${failed ? `  failed ${failed}` : ''}  ${((Date.now() - t0) / 1000 / done).toFixed(2)} s/patient/pool`);
        feed(w);
      });
      w.on('error', (e) => { appendFileSync(join(OUT, 'failed.log'), `worker error ${String(e).slice(0, 300)}\n`); });
      feed(w);
    }
  });
  console.log(`${stamp()} analyze finished: ${done} patients, ${failed} failed`);
}

async function reportStage() {
  const { writeReport } = await import('./trial-report.mjs');
  await writeReport({ dir: OUT, seeds });
}

if (STAGE === 'pass' || STAGE === 'all') await passStage();
if (STAGE === 'analyze' || STAGE === 'all') await analyzeStage();
if (STAGE === 'report' || STAGE === 'all') await reportStage();
console.log(`${stamp()} done`);
process.exit(0);
